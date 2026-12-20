import { listarCanciones } from '@/core/audio/biblioteca'
import { descargarTexto } from './paquete'
import type { Cancion } from '@/types'

// ═══════════════════════════════════════════════════════════
// 📃 M3U — listas de reproducción al estilo clásico.
// Export: .m3u8 con una extensión propia (#WINTRACK-ID:) para
// re-importar la MISMA lista en este dispositivo; el título
// (#EXTINF) queda human-readable para cualquier otro reproductor.
// ═══════════════════════════════════════════════════════════

function etiqueta(c: Cancion): string {
  return `${c.artista ? `${c.artista} - ` : ''}${c.titulo}`
}

export function exportarM3U(canciones: Cancion[], nombre = 'lista'): void {
  if (canciones.length === 0) throw new Error('La lista está vacía')
  const lineas: string[] = ['#EXTM3U']
  for (const c of canciones) {
    lineas.push(`#EXTINF:${Math.round(c.duracionSeg)},${etiqueta(c)}`)
    lineas.push(`#WINTRACK-ID:${c.id}`)
    lineas.push(`wintrack://${c.id}`)
  }
  descargarTexto(`${nombre}.m3u8`, lineas.join('\n'), 'audio/x-mpegurl')
}

/** Importa un .m3u/.m3u8 y devuelve los ids que están en la biblioteca */
export async function importarM3U(archivo: File): Promise<string[]> {
  const texto = await archivo.text()
  const biblioteca = await listarCanciones()
  const porId = new Map(biblioteca.map((c) => [c.id, c.id]))
  const porTitulo = new Map(biblioteca.map((c) => [etiqueta(c).toLowerCase(), c.id]))

  const ids: string[] = []
  let idPendiente: string | null = null
  let tituloPendiente: string | null = null

  for (const cruda of texto.split(/\r?\n/)) {
    const linea = cruda.trim()
    if (!linea || linea === '#EXTM3U') continue
    if (linea.startsWith('#EXTINF:')) {
      tituloPendiente = linea.slice(8).split(',').pop()?.trim() ?? null
      continue
    }
    if (linea.startsWith('#WINTRACK-ID:')) {
      idPendiente = linea.slice(13).trim()
      continue
    }
    if (linea.startsWith('#')) continue

    // línea de entrada: resolvemos por id propio o por título
    if (idPendiente && porId.has(idPendiente)) ids.push(porId.get(idPendiente) as string)
    else if (tituloPendiente) {
      const id = porTitulo.get(tituloPendiente.toLowerCase())
      if (id) ids.push(id)
    }
    idPendiente = null
    tituloPendiente = null
  }
  return ids
}
