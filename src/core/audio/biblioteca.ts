import type { Cancion, OrigenCancion } from '@/types'

// ═══════════════════════════════════════════════════════════
// 💿 BIBLIOTECA — el audio vive en IndexedDB (mismo patrón que
// musictrack usa para sus MP3s). localStorage quedó chico para
// blobs: acá entra la biblioteca entera, con metadatos incluidos.
// ═══════════════════════════════════════════════════════════

const NOMBRE_BD = 'wintrack_biblioteca'
const TIENDA = 'canciones'
const VERSION_BD = 1

/** Registro guardado en IndexedDB: metadatos + el blob de audio */
interface CancionGuardada extends Cancion {
  blob: Blob
}

function abrirBD(): Promise<IDBDatabase> {
  return new Promise((resolver, rechazar) => {
    const pedido = indexedDB.open(NOMBRE_BD, VERSION_BD)
    pedido.onupgradeneeded = () => {
      const db = pedido.result
      if (!db.objectStoreNames.contains(TIENDA)) db.createObjectStore(TIENDA, { keyPath: 'id' })
    }
    pedido.onsuccess = () => resolver(pedido.result)
    pedido.onerror = () => rechazar(pedido.error ?? new Error('No se pudo abrir la biblioteca'))
  })
}

let bdCorrupta = false

async function operarConBD<T>(
  modo: IDBTransactionMode,
  tarea: (tienda: IDBObjectStore) => IDBRequest<T>,
): Promise<T> {
  const db = await abrirBD()
  return new Promise<T>((resolver, rechazar) => {
    const tx = db.transaction(TIENDA, modo)
    const pedido = tarea(tx.objectStore(TIENDA))
    pedido.onsuccess = () => resolver(pedido.result)
    pedido.onerror = () => rechazar(pedido.error ?? new Error('Falló la operación en la biblioteca'))
    tx.oncomplete = () => db.close()
  })
}

/** Borra una base corrupta (instalaciones previas dañadas) y la recrea. */
async function reconstruirBD(): Promise<void> {
  await new Promise<void>((resolver) => {
    const pedido = indexedDB.deleteDatabase(NOMBRE_BD)
    pedido.onsuccess = pedido.onerror = pedido.onblocked = () => resolver()
  })
}

/**
 * operar con auto-reparación: si la base abre corrupta (datos de una
 * instalación vieja, bloqueo de versión, etc.), se borra y se reintenta
 * UNA vez — la biblioteca se pierde pero la app arranca.
 */
function operar<T>(modo: IDBTransactionMode, tarea: (tienda: IDBObjectStore) => IDBRequest<T>): Promise<T> {
  const intentar = bdCorrupta
    ? Promise.reject(new Error('biblioteca marcada como corrupta'))
    : operarConBD(modo, tarea)
  return intentar.catch(async (e) => {
    if (bdCorrupta) throw e // ya se intentó reparar: no entrar en loop
    console.warn('[biblioteca] base corrupta — reconstruyendo:', e)
    bdCorrupta = true
    await reconstruirBD()
    return operarConBD(modo, tarea)
  })
}

function nuevoId(): string {
  return crypto.randomUUID?.() ?? `c-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`
}

/** Sondea la duración real del archivo con un <audio> temporal */
function sondearDuracion(blob: Blob): Promise<number> {
  return new Promise((resolver) => {
    const url = URL.createObjectURL(blob)
    const a = new Audio()
    a.preload = 'metadata'
    let listo = false
    const terminar = (valor: number) => {
      if (listo) return
      listo = true
      URL.revokeObjectURL(url)
      resolver(valor)
    }
    a.onloadedmetadata = () => terminar(isFinite(a.duration) ? a.duration : 0)
    a.onerror = () => terminar(0)
    window.setTimeout(() => terminar(isFinite(a.duration) ? a.duration : 0), 5000)
    a.src = url
  })
}

/** Le saca el blob a un registro para devolver metadatos limpios */
function pelar(g: CancionGuardada): Cancion {
  return {
    id: g.id,
    titulo: g.titulo,
    artista: g.artista,
    album: g.album,
    duracionSeg: g.duracionSeg,
    kbps: g.kbps,
    tamanoBytes: g.tamanoBytes,
    agregadoEn: g.agregadoEn,
    origen: g.origen,
    ...(g.genero ? { genero: g.genero } : {}),
    ...(g.idMt ? { idMt: g.idMt } : {}),
  }
}

export interface MetaCancion {
  titulo: string
  artista?: string
  album?: string
  origen: OrigenCancion
  /** Clasificación de la canción (rock, jarana, criolla…). */
  genero?: string
  /** Id de la canción en musictrack (para no duplicar en el puente). */
  idMt?: string
}

/** Agrega una canción a la biblioteca (sondea duración y calcula kbps) */
export async function agregarCancion(blob: Blob, meta: MetaCancion): Promise<Cancion> {
  const duracion = await sondearDuracion(blob)
  const guardada: CancionGuardada = {
    id: meta.idMt ? `mt-${meta.idMt}` : nuevoId(),
    titulo: meta.titulo.trim() || 'Sin título',
    artista: meta.artista?.trim() ?? '',
    album: meta.album?.trim() ?? '',
    duracionSeg: duracion,
    kbps: duracion > 0 ? Math.round((blob.size * 8) / 1000 / duracion) : 0,
    tamanoBytes: blob.size,
    agregadoEn: Date.now(),
    origen: meta.origen,
    ...(meta.genero ? { genero: meta.genero } : {}),
    ...(meta.idMt ? { idMt: meta.idMt } : {}),
    blob,
  }
  await operar('readwrite', (t) => t.put(guardada))
  return pelar(guardada)
}

export async function listarCanciones(): Promise<Cancion[]> {
  const guardadas = await operar('readonly', (t) => t.getAll() as IDBRequest<CancionGuardada[]>)
  return guardadas
    .map(pelar)
    .sort((a, b) => b.agregadoEn - a.agregadoEn)
}

export async function obtenerCancion(id: string): Promise<Cancion | null> {
  const g = await operar<CancionGuardada | undefined>('readonly', (t) => t.get(id))
  return g ? pelar(g) : null
}

export async function obtenerBlob(id: string): Promise<Blob | null> {
  const g = await operar<CancionGuardada | undefined>('readonly', (t) => t.get(id))
  return g ? g.blob : null
}

export async function borrarCancion(id: string): Promise<void> {
  await operar('readwrite', (t) => t.delete(id))
}

export async function contarCanciones(): Promise<number> {
  return operar<number>('readonly', (t) => t.count())
}

/** Cuánto disco usa la biblioteca (bytes) */
export async function usoDisco(): Promise<number> {
  const todas = await operar('readonly', (t) => t.getAll() as IDBRequest<CancionGuardada[]>)
  return todas.reduce((suma, c) => suma + (c.blob?.size ?? 0), 0)
}
