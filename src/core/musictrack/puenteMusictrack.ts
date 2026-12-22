import { doc, getDoc } from 'firebase/firestore'
import { getBlob, ref } from 'firebase/storage'
import { obtenerFirestore, obtenerStorage } from '@/services/firebase'
import { agregarCancion, listarCanciones } from '@/core/audio/biblioteca'
import { leerHistorias, guardarHistorias } from '@/core/historias/historias'
import type { Cancion, Capitulo, Historia } from '@/types'

// ═══════════════════════════════════════════════════════════
// 🌉 PUENTE MUSICTRACK → WINTRACK (r13).
// El usuario crea canciones en musictrack (Suno/Lyria) con su
// clasificación (estilo: rock, jarana, criolla…) y sagas por
// capítulos. WinTrack es el reproductor de la familia: este
// módulo trae TODO desde la nube de musictrack (mismo proyecto
// Firebase, misma cuenta Google) sin cables ni archivos.
//
// CÓMO LO GUARDA MUSICTRACK EN LA NUBE (su sync v0.15.0):
//   musictrack_sync/{uid}             → meta v2 {v, trozos, audiosNube}
//   musictrack_sync/{uid}/trozos/{i}  → {p: "…pedazo de JSON…"}
//   musictrack/{uid}/{idCanción}      → el MP3 (Firebase Storage)
// El JSON de los trozos es la instantánea del localStorage de
// musictrack: `musictrack_canciones` (con su estilo), las sagas
// en `musictrack_historias`, y más. El formato VIEJO (todo en un
// solo doc con {datos}) también se lee, por si la cuenta quedó
// en la versión anterior de musictrack.
//
// Conversión al modelo WinTrack:
//   canción → biblioteca IndexedDB, origen 'musictrack',
//             genero = estilo de musictrack (rock, jarana…)
//   saga    → Historia (portada 📖; un capítulo WinTrack por
//             capítulo de saga; texto = resumen narrativo)
//
// IDEMPOTENTE: se puede ejecutar mil veces — las canciones ya
// importadas se reconocen por `idMt` (el id de musictrack, que
// viaja guardado en el registro) y no se duplican. Las sagas se
// regeneran desde la nube (la nube manda) sin tocar las
// historias creadas a mano en WinTrack (las de id propio).
// ═══════════════════════(CLAVE)════════════════════════════

const PREFIJO_MT = 'musictrack'
const COLECCION_SYNC = `${PREFIJO_MT}_sync`

/** Cómo viene una canción en el respaldo de musictrack (solo los campos que usamos). */
interface CancionMt {
  id: string
  titulo: string
  estilo?: string
  estado?: string
}

/** r24 — ¿el error es de conexión (vale la pena reintentar)? */
function esErrorConexion(mensaje: string): boolean {
  return (
    mensaje.includes('offline') ||
    mensaje.includes('unavailable') ||
    mensaje.includes('network') ||
    mensaje.includes('fetch')
  )
}

/** r24 — reintenta UNA vez si el primer intento se cayó por conexión. */
async function conReintento<T>(leer: () => Promise<T>): Promise<T> {
  try {
    return await leer()
  } catch (e) {
    const m = (e instanceof Error ? e.message : String(e)).toLowerCase()
    if (!esErrorConexion(m)) throw e
    // dejar que el canal de Firestore levante y reintentar una sola vez
    await new Promise((res) => setTimeout(res, 1500))
    return leer()
  }
}

/** r24 — traduce los errores crudos de Firestore a algo humano. */
function traducirErrorNube(e: unknown): string {
  const m = e instanceof Error ? e.message : String(e ?? '')
  const c = String((e as { code?: string })?.code ?? '')
  if (m.includes('offline') || c.endsWith('unavailable')) {
    return 'No se pudo conectar con la nube de musictrack — revisá tu internet y tocá de nuevo (si sigue, cerrá y abrí WinTrack)'
  }
  if (m.includes('permission') || c.endsWith('permission-denied')) {
    return 'Tu cuenta no tiene permiso para leer el respaldo — avisame y lo resolvemos juntos'
  }
  if (m.toLowerCase().includes('network') || m.toLowerCase().includes('fetch')) {
    return 'Sin conexión a internet — revisá tus datos o el wifi y reintentá'
  }
  return m || 'No se pudo leer la nube de musictrack'
}

/** Capítulo de saga tal como lo guarda musictrack. */
interface CapituloMt {
  numero?: number
  titulo?: string
  resumen?: string
  fecha?: number
}

/** Saga/historia tal como la guarda musictrack. */
interface HistoriaMt {
  id: string
  nombre?: string
  premisa?: string
  capitulos?: CapituloMt[]
}

/** Meta v2 del respaldo de musictrack. */
interface MetaNubeMt {
  v?: number
  trozos?: number
  audiosNube?: string[]
  datos?: Record<string, string>
}

export interface ProgresoPuente {
  etapa: 'claves' | 'canciones' | 'historias'
  hecho: number
  total: number
  detalle?: string
}

export type NotificarPuente = (p: ProgresoPuente) => void

export interface ResultadoPuente {
  /** Canciones nuevas agregadas a la biblioteca. */
  cancionesNuevas: number
  /** Ya estaban (importadas antes) — no se duplican. */
  yaEstaban: number
  /** MP3 traídos de la nube. */
  audiosBajados: number
  /** Metadatos sin MP3 en la nube (no respaldados aún). */
  sinAudio: number
  /** Sagas importadas como historias. */
  historias: number
  /** Error amable si algo falló (null = todo bien). */
  conError: string | null
}

/** Lee la instantánea completa de musictrack en la nube (v2 por trozos + fallback v1). */
async function leerInstantaneaMt(uid: string): Promise<Record<string, string> | null> {
  const db = obtenerFirestore()
  const metaSnap = await getDoc(doc(db, COLECCION_SYNC, uid))
  if (!metaSnap.exists()) return null

  const meta = metaSnap.data() as Partial<MetaNubeMt>

  // formato v2: juntar los trozos en orden
  if (meta.v === 2 && typeof meta.trozos === 'number') {
    let json = ''
    for (let i = 0; i < meta.trozos; i++) {
      const trozoSnap = await getDoc(doc(db, COLECCION_SYNC, uid, 'trozos', String(i)))
      json += (trozoSnap.data() as { p?: string } | undefined)?.p ?? ''
    }
    try {
      return JSON.parse(json) as Record<string, string>
    } catch {
      return null // JSON corrupto en la nube
    }
  }

  // formato viejo: todo en un doc
  if (meta.datos && typeof meta.datos === 'object') return meta.datos
  return null
}

function parsearJSON<T>(crudo: string | undefined, defecto: T): T {
  if (!crudo) return defecto
  try {
    return JSON.parse(crudo) as T
  } catch {
    return defecto
  }
}

/**
 * Importa canciones + sagas de musictrack desde la nube.
 * Nunca revienta: lo que falla queda descripto en `conError`.
 */
export async function importarDesdeMusictrack(
  uid: string,
  notificar?: NotificarPuente,
): Promise<ResultadoPuente> {
  const r: ResultadoPuente = {
    cancionesNuevas: 0,
    yaEstaban: 0,
    audiosBajados: 0,
    sinAudio: 0,
    historias: 0,
    conError: null,
  }

  // ── 1) instantánea de musictrack en la nube ──
  notificar?.({ etapa: 'claves', hecho: 0, total: 1 })
  let instantanea: Record<string, string> | null = null
  try {
    // r24: reintento si la primera lectura cae por conexión (canal frío)
    instantanea = await conReintento(() => leerInstantaneaMt(uid))
  } catch (e) {
    r.conError = traducirErrorNube(e)
    return r
  }
  if (!instantanea) {
    r.conError = 'Tu cuenta no tiene respaldo de musictrack en la nube (abri musictrack y tocá Respaldo una vez)'
    return r
  }

  const cancionesMt = parsearJSON<CancionMt[]>(instantanea[`${PREFIJO_MT}_canciones`], [])
  const historiasMt = parsearJSON<HistoriaMt[]>(instantanea[`${PREFIJO_MT}_historias`], [])

  // ids con MP3 en la nube (la meta v2 los lista; v1 no tenía audio)
  let audiosNube: string[] = []
  try {
    const metaSnap = await getDoc(doc(obtenerFirestore(), COLECCION_SYNC, uid))
    const audios = (metaSnap.data() as MetaNubeMt | undefined)?.audiosNube
    if (Array.isArray(audios)) audiosNube = audios
  } catch {
    /* sin meta de audios → solo se importan los que sepamos que existen */
  }
  const setAudios = new Set(audiosNube)

  // ── 2) canciones → biblioteca (idempotente por idMt) ──
  const locales = await listarCanciones()
  const yaEnBiblioteca = new Set(locales.map((c) => c.idMt).filter((x): x is string => Boolean(x)))

  const listas = cancionesMt.filter((c) => c.estado === 'lista')
  const importables = listas.filter((c) => setAudios.has(c.id))
  r.sinAudio = listas.length - importables.length

  for (let i = 0; i < importables.length; i++) {
    const c = importables[i]
    notificar?.({ etapa: 'canciones', hecho: i + 1, total: importables.length, detalle: c.titulo })
    if (yaEnBiblioteca.has(c.id)) {
      r.yaEstaban++
      continue
    }
    try {
      const blob = await getBlob(ref(obtenerStorage(), `${PREFIJO_MT}/${uid}/${c.id}`))
      await agregarCancion(blob, {
        titulo: c.titulo,
        artista: 'musictrack',
        album: 'MusicTrack',
        origen: 'musictrack',
        genero: c.estilo,
        idMt: c.id,
      })
      r.audiosBajados++
      r.cancionesNuevas++
    } catch {
      // audio inaccesible en la nube — se cuenta y se sigue
      r.sinAudio++
    }
  }

  // ── 3) sagas → historias (la nube manda; las manuales intactas) ──
  notificar?.({ etapa: 'historias', hecho: 0, total: Math.max(historiasMt.length, 1) })
  const historias = historiasMt.map((h, j) => {
    const caps: Capitulo[] = (h.capitulos ?? []).map((cap, i) => ({
      id: `mt-${h.id}-${cap.numero ?? i + 1}`,
      numero: cap.numero ?? i + 1,
      titulo: cap.titulo ?? `Capítulo ${cap.numero ?? i + 1}`,
      texto: (cap.resumen ?? '').trim() || 'Capítulo de la saga creado en musictrack.',
      canciones: [],
    }))
    return {
      id: `mt-${h.id}`,
      titulo: h.nombre ?? 'Historia de musictrack',
      descripcion: (h.premisa ?? '').trim(),
      portada: '📖',
      fechaCreacion: Date.now() + j,
      capitulos: caps,
    } satisfies Historia
  })
  if (historias.length > 0) {
    const manuales = leerHistorias().filter((x) => !x.id.startsWith('mt-'))
    guardarHistorias([...historias, ...manuales])
    r.historias = historias.length
  }
  notificar?.({ etapa: 'historias', hecho: 1, total: Math.max(historiasMt.length, 1) })

  return r
}
