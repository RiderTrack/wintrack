import { leer, guardar } from '@/core/storage/almacenamiento'

// ═══════════════════════════════════════════════════════════
// 🎚️ ECUALIZADOR — 10 bandas al estilo Winamp clásico.
// Ganancias en dB (−12 … +12) + preamplificación aparte.
// El estado persiste en localStorage (`wintrack_ecualizador`)
// y el motor lo aplica sobre BiquadFilters de Web Audio.
// ═══════════════════════════════════════════════════════════

export const FRECUENCIAS_EQ = [60, 170, 310, 600, 1000, 3000, 6000, 12000, 14000, 16000]
export const ETIQUETAS_EQ = ['60', '170', '310', '600', '1k', '3k', '6k', '12k', '14k', '16k']

export interface EstadoEQ {
  activo: boolean
  preamp: number
  bandas: number[]
}

const CLAVE = 'ecualizador'

export const EQ_POR_DEFECTO: EstadoEQ = {
  activo: true,
  preamp: 0,
  bandas: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0],
}

/** Presets clásicos (dB por banda, 10 valores) */
export const PRESETS: Record<string, number[]> = {
  Plano: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0],
  Rock: [5, 4, 2, -1, -2, 1, 4, 5, 5, 5],
  Pop: [-1, 1, 3, 4, 3, 0, -1, -1, -1, -1],
  Jazz: [3, 2, 0, 1, -1, -1, 0, 1, 2, 3],
  Clásica: [4, 3, 2, 0, -1, -1, 0, 2, 3, 4],
  Techno: [5, 4, 0, -2, -2, 2, 4, 6, 6, 5],
  Voz: [-2, -1, 0, 2, 4, 5, 4, 2, 0, -1],
  Suave: [2, 1, 0, -1, -2, -1, 0, 1, 2, 3],
}

export function leerEQ(): EstadoEQ {
  const crudo = leer<Partial<EstadoEQ>>(CLAVE, EQ_POR_DEFECTO)
  // tolerante: mezcla con el defecto por si faltan bandas
  return {
    activo: crudo.activo ?? EQ_POR_DEFECTO.activo,
    preamp: crudo.preamp ?? 0,
    bandas: FRECUENCIAS_EQ.map((_, i) => crudo.bandas?.[i] ?? 0),
  }
}

export function guardarEQ(estado: EstadoEQ): void {
  guardar(CLAVE, estado)
}
