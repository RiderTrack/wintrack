import { MediaSession } from '@jofr/capacitor-media-session'
import { motor } from '@/core/audio/motor'
import { PRESETS } from '@/core/audio/ecualizador'

// ═══════════════════════════════════════════════════════════
// 📻 SESIÓN DE MEDIOS (r13) — el reproductor "flotante" de verdad:
// la música SIGUE SONANDO cuando abrís otra app o bloqueás el
// celular, con los CONTROLES en la notificación y en la pantalla
// de bloqueo (play/pausa, siguiente, anterior, adelantar, barra
// de progreso), igual que Spotify o el Winamp de toda la vida.
//
// • El plugin @jofr/capacitor-media-session arranca un servicio
//   en primer plano (mediaPlayback) en Android → el sistema ya
//   no mata la app por estar "en segundo plano".
// • Los botones de la notificación llaman de vuelta al motor
//   (play/pause/next/prev/seek) — todo pasa por el singleton.
// • En web degrada al Media Session API del navegador (igual
//   funciona en Chrome/Edge); si no existe, silencio total.
//
// Por qué WebView: Capacitor pausa el <audio> al pausar la
// actividad SOLO si la app no está sonando; con el servicio de
// medios activo el audio sigue vivo.
//
// 🔔 r18: en Android 13+ las notificaciones del servicio de
// medios (MediaStyle en primer plano) están EXENTAS del permiso
// POST_NOTIFICATIONS — salen siempre. Aun así, el permiso se pide
// CONTEXTO: en el PRIMER play (una sola vez, persistido), porque
// (a) algunos fabricantes (MIUI etc.) igual la filtran sin permiso
// y (b) así los avisos de la app también funcionan. NUNCA en el
// arranque: pedir permiso al abrir crasheaba en r10.
// ═══════════════════════════════════════════════════════════

let instalado = false
let estadoAnterior = ''
/** 🎛️ r21: última huella de modos enviada al panel de la burbuja. */
let modosAnteriores = ''

/** Ensambla el MediaSession parcheado con los métodos r21/r22. */
type MediaSessionConModos = typeof MediaSession & {
  setModos: (opciones: { aleatorio: boolean; repetir: string; volumen: number; presetEq: string }) => Promise<void>
  fijarPresetsEq: (opciones: { presets: string[] }) => Promise<void>
}

type Suscriptor = (estado: string) => void
const suscriptores = new Set<Suscriptor>()

function avisar(estado: string): void {
  for (const cb of suscriptores) cb(estado)
}

async function seguro<T>(promesa: Promise<T>): Promise<T | null> {
  try {
    return await promesa
  } catch {
    return null // sin mediaSession (web vieja) — no pasa nada
  }
}

/** Configura los handlers de los botones de la notificación. */
async function instalarHandlers(): Promise<void> {
  interface DefAccion {
    accion: string
    fn: (seg?: number) => void
  }
  const acciones: DefAccion[] = [
    { accion: 'play', fn: () => void motor.reproducir() },
    { accion: 'pause', fn: () => motor.pausar() },
    { accion: 'nexttrack', fn: () => motor.siguiente() },
    { accion: 'previoustrack', fn: () => motor.anterior() },
    { accion: 'stop', fn: () => motor.detener() },
    { accion: 'seekto', fn: (seg) => { if (typeof seg === 'number') motor.buscar(seg) } },
    { accion: 'seekbackward', fn: () => motor.buscar(Math.max(0, motorEstadoPosicion() - 10)) },
    { accion: 'seekforward', fn: () => motor.buscar(motorEstadoPosicion() + 10) },
    // 🎛️ r21: botones del PANEL de la burbujita (no salen en la
    // notificación, possibleActions es fijo en el service) — el
    // motor notifica y publicarEstado empuja el estado de vuelta
    // al panel, que repinta 🔀/🔁/VOL al instante.
    { accion: 'shuffle', fn: () => motor.alternarAleatorio() },
    { accion: 'repeat', fn: () => motor.ciclarRepetir() },
    { accion: 'volumenmas', fn: () => { const e = motor.estado(); motor.fijarVolumen(Math.min(100, e.volumen + 10)) } },
    { accion: 'volumenmenos', fn: () => { const e = motor.estado(); motor.fijarVolumen(Math.max(0, e.volumen - 10)) } },
    // 🎲 r22: presets de EQ del panel (◄ ►) — el motor aplica y
    // notifica; publicarEstado empuja el nombre del preset al panel.
    { accion: 'eqanterior', fn: () => motor.ciclarPresetEq(-1) },
    { accion: 'eqsiguiente', fn: () => motor.ciclarPresetEq(1) },
  ]
  for (const { accion, fn } of acciones) {
    await seguro(
      MediaSession.setActionHandler(
        { action: accion as never },
        (detalles) => {
          if (accion === 'seekto') {
            const seg = (detalles as { seekTime?: number | null }).seekTime
            if (typeof seg === 'number') fn(seg)
          } else {
            fn()
          }
        },
      ),
    )
  }
  // 🎲 r22: la lista de presets viaja UNA vez al panel (para
  // ContentDescription y orden estable entre reinstalaciones).
  await seguro((MediaSession as MediaSessionConModos).fijarPresetsEq({ presets: Object.keys(PRESETS) }))
}

/** Posición actual del motor (para seek ±10s de la notificación). */
function motorEstadoPosicion(): number {
  return motor.estado().posicionSeg
}

// 🔔 permiso de notificaciones: se pide UNA sola vez en el primer
// play. Persistido en localStorage (independiente de Ajustes para
// no migrar el esquema): 'ya-pedi' no molesta de nuevo si el
// usuario lo negó — Android solo lo deja preguntar una vez igual.
let permisoEnCurso = false
async function pedirPermisoUnaVez(): Promise<void> {
  try {
    if (permisoEnCurso) return
    if (localStorage.getItem('wt-permiso-notif') === 'pedida') return
    permisoEnCurso = true
    localStorage.setItem('wt-permiso-notif', 'pedida')
    // solo en Android nativo: la web no tiene este permiso separado
    const { esNativo } = await import('@/core/natives/plataforma')
    if (!esNativo()) return
    const { pedirPermisoNotificaciones } = await import('@/core/notificaciones/notificaciones')
    await pedirPermisoNotificaciones()
  } catch {
    /* sin permiso la música suena igual, solo falta la cortinilla */
  } finally {
    permisoEnCurso = false
  }
}

/** Publica el estado actual del motor en la notificación/lock screen. */
async function publicarEstado(): Promise<void> {
  const e = motor.estado()

  // 🎛️ r21+r22: modos del panel PRIMERO y con huella propia — así
  // alternar 🔀/🔁, el volumen o el preset de EQ se entera el
  // panel aunque la posición no se haya movido (p.ej. en pausa)
  // y sin spamear el bridge cada segundo que avanza la canción.
  const huellaModos = `${e.aleatorio}|${e.repetir}|${e.volumen}|${e.presetEq}`
  if (huellaModos !== modosAnteriores) {
    modosAnteriores = huellaModos
    void publicarModos(e.aleatorio, e.repetir, e.volumen, e.presetEq)
  }

  const huella = `${e.idCancion}|${e.reproduciendo}|${Math.floor(e.posicionSeg)}`
  if (huella === estadoAnterior) return
  estadoAnterior = huella

  if (!e.idCancion) {
    await seguro(MediaSession.setPlaybackState({ playbackState: 'none' }))
    return
  }
  // 🔔 r18: al PRIMER play pedimos el permiso de notificaciones
  // (contextual, una sola vez): en Android 13+ sin permiso algunos
  // fabricantes filtran hasta las de medios, y con él también
  // salen los avisos de la app. Nunca en el arranque (r10).
  if (e.reproduciendo) void pedirPermisoUnaVez()
  await seguro(
    MediaSession.setMetadata({
      title: e.titulo,
      artist: e.artista || 'WinTrack',
    }),
  )
  await seguro(
    MediaSession.setPositionState({
      position: e.posicionSeg,
      duration: e.duracionSeg > 0 ? e.duracionSeg : undefined,
      playbackRate: e.reproduciendo ? 1 : 0,
    }),
  )
  await seguro(MediaSession.setPlaybackState({ playbackState: e.reproduciendo ? 'playing' : 'paused' }))
}

/** Arranca la sesión de medios (lo llama App al montar, una vez). */
export async function iniciarSesionMedia(): Promise<void> {
  if (instalado) return
  instalado = true
  await instalarHandlers()
  motor.suscribir(() => void publicarEstado())
}

/** Para la sesión de medios (cierra la notificación). */
export async function detenerSesionMedia(): Promise<void> {
  estadoAnterior = ''
  await seguro(MediaSession.setPlaybackState({ playbackState: 'none' }))
}

/** Suscribirse al estado de la sesión (diagnóstico). */
export function suscribirSesionMedia(cb: Suscriptor): () => void {
  suscriptores.add(cb)
  return () => suscriptores.delete(cb)
}

/**
 * 🎛️ r21+r22: empuja los modos del motor al panel de la burbujita
 * (🔀 aleatorio, 🔁 repetir, volumen, preset de EQ). El plugin
 * Java los recibe con setModos() y repinta el panel al instante.
 */
async function publicarModos(aleatorio: boolean, repetir: string, volumen: number, presetEq: string): Promise<void> {
  await seguro((MediaSession as MediaSessionConModos).setModos({
    aleatorio,
    repetir,
    volumen: Math.round(volumen),
    presetEq,
  }))
}

export function sesionMediaActiva(): boolean {
  return instalado && estadoAnterior !== ''
}
