import { MediaSession } from '@jofr/capacitor-media-session'
import { motor } from '@/core/audio/motor'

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
// medios activo el audio sigue vivo. La notificación la pone
// Android solo, sin permisos pedidos al usuario (los de medios
// son automáticos, no como POST_NOTIFICATIONS).
// ═══════════════════════════════════════════════════════════

let instalado = false
let estadoAnterior = ''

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
}

/** Posición actual del motor (para seek ±10s de la notificación). */
function motorEstadoPosicion(): number {
  return motor.estado().posicionSeg
}

/** Publica el estado actual del motor en la notificación/lock screen. */
async function publicarEstado(): Promise<void> {
  const e = motor.estado()
  const huella = `${e.idCancion}|${e.reproduciendo}|${Math.floor(e.posicionSeg)}`
  if (huella === estadoAnterior) return
  estadoAnterior = huella

  if (!e.idCancion) {
    await seguro(MediaSession.setPlaybackState({ playbackState: 'none' }))
    return
  }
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

export function sesionMediaActiva(): boolean {
  return instalado && estadoAnterior !== ''
}
