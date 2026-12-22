import { agregarCancion, obtenerBlob, obtenerCancion } from '@/core/audio/biblioteca'
import { leerHistorias, guardarHistorias } from '@/core/historias/historias'
import type { Cancion, Historia } from '@/types'

// ═══════════════════════════════════════════════════════════
// 📦 PAQUETE — el puente con musictrack.
// Un archivo .wintrack.json lleva las canciones embebidas en
// base64: musictrack lo EXPORTA y WinTrack lo IMPORTA (o al
// revés — el formato es simétrico). Ver docs/PAQUETE-MUSICTRACK.md
// para implementar el lado de musictrack.
//
// Nota honesta: un MP3 de 4 MB se vuelve ~5.3 MB de base64.
// Para v1 está bien; trocear en chunks queda en el roadmap
// (mismo problema que ya resuelve musictrack en Firestore).
// ═══════════════════════════════════════════════════════════

export interface PaqueteAudio {
  app: string // 'wintrack' | 'musictrack'
  tipo: 'paquete-audio'
  version: 1 | 2
  fecha: string
  canciones: Array<{
    id?: string
    titulo: string
    artista?: string
    album?: string
    /** v2 — clasificación (rock, jarana, criolla…). */
    genero?: string
    /** v2 — id de la canción en musictrack (idempotencia del puente). */
    idMt?: string
    duracionSeg?: number
    audioBase64: string
  }>
  /** v2 — historias/sagas embebidas (cada capítulo con los ids de
   *  las canciones del paquete en orden). */
  historias?: Array<{
    idMt?: string
    titulo: string
    descripcion?: string
    portada?: string
    capitulos?: Array<{ titulo: string; texto?: string; idsCanciones?: string[] }>
  }>
}

export function descargarTexto(nombre: string, contenido: string, tipo: string): void {
  const blob = new Blob([contenido], { type: tipo })
  const url = URL.createObjectURL(blob)
  const a = document.createElement('a')
  a.href = url
  a.download = nombre
  a.click()
  URL.revokeObjectURL(url)
}

function blobABase64(blob: Blob): Promise<string> {
  return new Promise((resolver, rechazar) => {
    const lector = new FileReader()
    lector.onload = () => {
      const resultado = String(lector.result ?? '')
      const coma = resultado.indexOf(',')
      resolver(coma >= 0 ? resultado.slice(coma + 1) : '')
    }
    lector.onerror = () => rechazar(lector.error ?? new Error('No se pudo leer el audio'))
    lector.readAsDataURL(blob)
  })
}

function base64ABlob(b64: string): Blob {
  const binario = atob(b64)
  const bytes = new Uint8Array(binario.length)
  for (let i = 0; i < binario.length; i++) bytes[i] = binario.charCodeAt(i)
  return new Blob([bytes], { type: 'audio/mpeg' })
}

/** Exporta las canciones pedidas como .wintrack.json (se descarga) */
export async function exportarPaquete(ids: string[]): Promise<number> {
  const canciones: PaqueteAudio['canciones'] = []
  const idAMt = new Map<string, string>()
  for (const id of ids) {
    const meta = await obtenerCancion(id)
    const blob = await obtenerBlob(id)
    if (!meta || !blob) continue
    if (meta.idMt) idAMt.set(meta.id, meta.idMt)
    canciones.push({
      id: meta.id,
      titulo: meta.titulo,
      artista: meta.artista,
      album: meta.album,
      ...(meta.genero ? { genero: meta.genero } : {}),
      ...(meta.idMt ? { idMt: meta.idMt } : {}),
      duracionSeg: meta.duracionSeg,
      audioBase64: await blobABase64(blob),
    })
  }
  if (canciones.length === 0) throw new Error('No hay canciones para exportar')

  // v2 — historias que usan las canciones exportadas, con el idMt de cada una
  const exportadas = new Set(ids)
  const historias = leerHistorias()
    .filter((h) => h.capitulos.some((c) => c.canciones.some((x) => exportadas.has(x))))
    .map((h) => ({
      idMt: h.id.startsWith('mt-') ? h.id.slice(3) : undefined,
      titulo: h.titulo,
      descripcion: h.descripcion,
      portada: h.portada,
      capitulos: h.capitulos.map((c) => ({
        titulo: c.titulo,
        texto: c.texto,
        idsCanciones: c.canciones.filter((x) => exportadas.has(x)).map((x) => idAMt.get(x) ?? x),
      })),
    }))

  const paquete: PaqueteAudio = {
    app: 'wintrack',
    tipo: 'paquete-audio',
    version: 2,
    fecha: new Date().toISOString(),
    canciones,
    ...(historias.length > 0 ? { historias } : {}),
  }
  const hoy = new Date().toISOString().slice(0, 10)
  descargarTexto(`wintrack-paquete-${hoy}.wintrack.json`, JSON.stringify(paquete), 'application/json')
  return canciones.length
}

/** Importa un paquete (.wintrack.json) y agrega todo a la biblioteca */
export async function importarPaquete(archivo: File): Promise<Cancion[]> {
  const texto = await archivo.text()
  let paquete: Partial<PaqueteAudio>
  try {
    paquete = JSON.parse(texto) as Partial<PaqueteAudio>
  } catch {
    throw new Error('El archivo no es un JSON válido')
  }
  if (paquete.tipo !== 'paquete-audio' || !Array.isArray(paquete.canciones)) {
    throw new Error('No parece un paquete de audio (wintrack/musictrack)')
  }

  const agregadas: Cancion[] = []
  for (const c of paquete.canciones) {
    if (!c.audioBase64 || !c.titulo) continue
    agregadas.push(
      await agregarCancion(base64ABlob(c.audioBase64), {
        titulo: c.titulo,
        artista: c.artista,
        album: c.album,
        origen: 'musictrack',
        ...(c.genero ? { genero: c.genero } : {}),
        ...(c.idMt ? { idMt: c.idMt } : {}),
      }),
    )
  }
  if (agregadas.length === 0) throw new Error('El paquete no traía canciones válidas')

  // v2 — reconstruir las historias embebidas (solo las de musictrack)
  if (Array.isArray(paquete.historias) && paquete.historias.length > 0) {
    const idPorMt = new Map(agregadas.filter((c) => c.idMt).map((c) => [c.idMt as string, c.id]))
    const nuevas = paquete.historias
      .map((h): Historia | null => {
        if (!h.idMt) return null
        const capitulos = (h.capitulos ?? []).map((c, i) => ({
          id: `mt-${h.idMt}-${i + 1}`,
          numero: i + 1,
          titulo: c.titulo || `Capítulo ${i + 1}`,
          texto: c.texto ?? '',
          canciones: (c.idsCanciones ?? []).map((x) => idPorMt.get(x)).filter((x): x is string => Boolean(x)),
        }))
        return {
          id: `mt-${h.idMt}`,
          titulo: h.titulo || 'Historia de musictrack',
          descripcion: h.descripcion ?? '',
          portada: h.portada || '📖',
          fechaCreacion: Date.now(),
          capitulos,
        }
      })
      .filter((h): h is Historia => h !== null)
    if (nuevas.length > 0) {
      const manuales = leerHistorias().filter((x) => !x.id.startsWith('mt-'))
      guardarHistorias([...nuevas, ...manuales])
    }
  }
  return agregadas
}
