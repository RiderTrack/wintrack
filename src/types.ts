// ═══════════════════════════════════════════════════════════
// 🎵 WINTRACK — tipos compartidos de toda la app
// ═══════════════════════════════════════════════════════════

export type Tema = 'oscuro' | 'claro' | 'auto'

export type PestannaId = 'inicio' | 'reproductor' | 'playlist' | 'historias' | 'biblioteca' | 'ajustes'

export interface Ajustes {
  tokenIA: string
  modeloIA: string
  onboardingVisto: boolean
}

export const AJUSTES_POR_DEFECTO: Ajustes = {
  tokenIA: '',
  modeloIA: 'claude-sonnet-4-5-20250929',
  onboardingVisto: false,
}

export interface Sesion {
  uid: string
  nombre: string
  foto?: string
  esLocal: boolean
}

// ─── WinTrack ───────────────────────────────────────────────

/** De dónde vino una canción de la biblioteca */
export type OrigenCancion = 'internet' | 'musictrack' | 'archivo'

/** Canción de la biblioteca — el audio vive en IndexedDB, esto es el metadato */
export interface Cancion {
  id: string
  titulo: string
  artista: string
  album: string
  duracionSeg: number
  kbps: number
  tamanoBytes: number
  agregadoEn: number
  origen: OrigenCancion
  /** r13 — clasificación (rock, jarana, criolla…) — viene del estilo
   *  de musictrack o se elige al agregar una canción. */
  genero?: string
  /** r13 — si vino del puente con musictrack: su id allá (idempotencia). */
  idMt?: string
}

/** Capítulo de una historia: narración + sus canciones (ids de la biblioteca) */
export interface Capitulo {
  id: string
  numero: number
  titulo: string
  texto: string
  canciones: string[]
}

/** "La historia de fulano" — capítulos ordenados, cada uno con sus canciones */
export interface Historia {
  id: string
  titulo: string
  descripcion: string
  portada: string
  fechaCreacion: number
  capitulos: Capitulo[]
}

export type ModoRepetir = 'off' | 'uno' | 'todo'
