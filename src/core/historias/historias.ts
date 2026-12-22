import { leer, guardar } from '@/core/storage/almacenamiento'
import type { Capitulo, Historia } from '@/types'

// ═══════════════════════════════════════════════════════════
// 📚 HISTORIAS — "la historia de fulano", capítulo por capítulo,
// cada uno con sus canciones (ids de la biblioteca). El caso
// estrella de WinTrack: sonar una narrativa como si fuera un
// disco con lados. Persiste en localStorage con prefijo
// (`wintrack_historias`) — mismo patrón del Módulo 1 del esqueleto.
// ═══════════════════════════════════════════════════════════

const CLAVE = 'historias'

function nuevoId(): string {
  return crypto.randomUUID?.() ?? `h-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`
}

export function leerHistorias(): Historia[] {
  return leer<Historia[]>(CLAVE, [])
}

export function guardarHistorias(historias: Historia[]): void {
  guardar(CLAVE, historias)
}

export function crearHistoria(titulo: string, descripcion: string, portada: string): Historia {
  return {
    id: nuevoId(),
    titulo: titulo.trim() || 'Historia sin título',
    descripcion: descripcion.trim(),
    portada: portada.trim() || '📖',
    fechaCreacion: Date.now(),
    capitulos: [],
  }
}

export function crearCapitulo(historia: Historia, titulo: string, texto: string): Capitulo {
  const numero = historia.capitulos.length + 1
  return {
    id: nuevoId(),
    numero,
    titulo: titulo.trim() || `Capítulo ${numero}`,
    texto: texto.trim(),
    canciones: [],
  }
}

/** Todos los ids de canciones de la historia, en orden de capítulos */
export function cancionesDeHistoria(historia: Historia): string[] {
  return historia.capitulos.flatMap((c) => c.canciones)
}

/** Los ids de un capítulo concreto */
export function cancionesDeCapitulo(historia: Historia, capituloId: string): string[] {
  return historia.capitulos.find((c) => c.id === capituloId)?.canciones ?? []
}
