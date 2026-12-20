import { agregarCancion, obtenerBlob, obtenerCancion } from '@/core/audio/biblioteca'
import type { Cancion } from '@/types'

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
  version: 1
  fecha: string
  canciones: Array<{
    id?: string
    titulo: string
    artista?: string
    album?: string
    duracionSeg?: number
    audioBase64: string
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
  for (const id of ids) {
    const meta = await obtenerCancion(id)
    const blob = await obtenerBlob(id)
    if (!meta || !blob) continue
    canciones.push({
      id: meta.id,
      titulo: meta.titulo,
      artista: meta.artista,
      album: meta.album,
      duracionSeg: meta.duracionSeg,
      audioBase64: await blobABase64(blob),
    })
  }
  if (canciones.length === 0) throw new Error('No hay canciones para exportar')

  const paquete: PaqueteAudio = {
    app: 'wintrack',
    tipo: 'paquete-audio',
    version: 1,
    fecha: new Date().toISOString(),
    canciones,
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
      }),
    )
  }
  if (agregadas.length === 0) throw new Error('El paquete no traía canciones válidas')
  return agregadas
}
