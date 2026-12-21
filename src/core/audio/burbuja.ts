import { registerPlugin } from '@capacitor/core'
import { esNativo } from '@/core/natives/plataforma'

// ═══════════════════════════════════════════════════════════
// 🫧 BURBUJA FLOTANTE (r19) — la bolita ♪ verde que flota SOBRE
// otras apps mientras la música suena, arrastrable con el dedo;
// tap corto → abre WinTrack. Es el MISMO mecanismo de la
// burbujita «ON» de PowerTrack (v1.0.8), portado a WinTrack.
//
// • La burbujita la dibuja el servicio de medios NATIVO con
//   TYPE_APPLICATION_OVERLAY → aparece estés donde estés, incluso
//   con la pantalla de bloqueo o dentro de otra app.
// • Requiere el permiso ESPECIAL «Mostrar sobre otras apps»
//   (SYSTEM_ALERT_WINDOW): no sale cartel del sistema — se pide
//   una sola vez llevando al usuario al ajuste (como PowerTrack).
// • Sin permiso: todo funciona igual, solo no hay bolita.
// ═══════════════════════════════════════════════════════════

interface BurbujaPlugin {
  /** ¿Ya concedió «Mostrar sobre otras apps»? */
  permisoEncima(): Promise<{ concedido: boolean }>
  /** Abre el ajuste «Mostrar sobre otras apps» de WinTrack (una sola vez). */
  abrirAjustesEncima(): Promise<void>
}

const plugin = registerPlugin<BurbujaPlugin>('MediaSession')

/** ¿Ya concedió el permiso «Mostrar sobre otras apps»? (web: false) */
export async function permisoBurbuja(): Promise<boolean> {
  if (!esNativo()) return false
  try {
    const r = await plugin.permisoEncima()
    return r.concedido === true
  } catch {
    return false
  }
}

/**
 * Lleva al ajuste «Mostrar sobre otras apps» para WinTrack.
 * Devuelve false si no se pudo abrir (no nativo / error).
 */
export async function abrirAjustesBurbuja(): Promise<boolean> {
  if (!esNativo()) return false
  try {
    await plugin.abrirAjustesEncima()
    return true
  } catch {
    return false
  }
}
