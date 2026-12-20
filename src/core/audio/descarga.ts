import { agregarCancion } from './biblioteca'
import type { Cancion } from '@/types'

// ═══════════════════════════════════════════════════════════
// ⬇️ DESCARGA — trae una canción de internet por URL y la guarda
// en la biblioteca. El audio queda LOCAL (blob), así el Web
// Audio (ecualizador + visor) funciona sin líos de CORS.
// ═══════════════════════════════════════════════════════════

const EXTENSIONES_AUDIO = /\.(mp3|m4a|aac|ogg|oga|opus|wav|flac|webm|mp4)(\?|#|$)/i

function nombreDesdeURL(url: string): string {
  try {
    const ultimo = url.split('?')[0].split('#')[0].split('/').filter(Boolean).pop() ?? ''
    return decodeURIComponent(ultimo)
  } catch {
    return ''
  }
}

export async function descargarDeURL(
  url: string,
  meta?: { titulo?: string; artista?: string; album?: string },
): Promise<Cancion> {
  const limpia = url.trim()
  if (!/^https?:\/\//i.test(limpia)) throw new Error('Pegá una URL http(s) válida')

  const respuesta = await fetch(limpia)
  if (!respuesta.ok) throw new Error(`El servidor respondió ${respuesta.status}`)

  const blob = await respuesta.blob()
  if (blob.size === 0) throw new Error('La descarga vino vacía')

  const tipo = respuesta.headers.get('content-type') ?? ''
  const nombre = nombreDesdeURL(limpia)
  const pareceAudio =
    tipo.startsWith('audio/') || tipo.includes('octet-stream') || EXTENSIONES_AUDIO.test(nombre)
  if (!pareceAudio) throw new Error('Esa URL no parece un archivo de audio')

  const titulo = meta?.titulo?.trim() || nombre.replace(/\.[a-z0-9]+$/i, '') || 'Sin título'
  return agregarCancion(blob, {
    titulo,
    artista: meta?.artista,
    album: meta?.album,
    origen: 'internet',
  })
}
