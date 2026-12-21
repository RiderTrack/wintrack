import { useEffect, useState } from 'react'
import { Download, RefreshCw, X } from 'lucide-react'
import {
  buscarUltimaVersion,
  esMasNueva,
  ignorarVersion,
  versionIgnorada,
  abrirDescargaApk,
  type InfoActualizacion,
} from '@/core/actualizacion/actualizacion'

// ═══════════════════════════════════════════════════════════
// 🔄 BANNER + PANTALLITA DE ACTUALIZACIÓN (r13) — mismo patrón
// que RiderTrack/MusicTrack: chequeo silencioso al abrir; si
// hay release más nuevo → pantallita al centro «¡Hay una nueva
// versión!» (imposible de perder) + banner verde arriba como
// recordatorio. «Actualizar ahora» abre el link del APK en el
// navegador → se instala ENCIMA (misma firma → datos intactos).
// La ✖ del banner pospone hasta el PRÓXIMO release.
// ═══════════════════════════════════════════════════════════

export const BannerActualizacion: React.FC = () => {
  const [info, setInfo] = useState<InfoActualizacion | null>(null)
  const [pantallitaAbierta, setPantallitaAbierta] = useState(false)

  useEffect(() => {
    let vivo = true
    void buscarUltimaVersion().then((i) => {
      if (vivo && i && esMasNueva(i) && versionIgnorada() !== i.tag) {
        setInfo(i)
        setPantallitaAbierta(true)
      }
    })
    return () => {
      vivo = false
    }
  }, [])

  if (!info) return null

  // pantallita al centro — salta sola al abrir la app
  if (pantallitaAbierta) {
    const notas = (info.notas || '').trim()
    return (
      <div
        className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4 backdrop-blur-sm"
        role="dialog"
        aria-modal="true"
        aria-label="Nueva versión disponible"
        onClick={() => setPantallitaAbierta(false)}
      >
        <div
          className="w-full max-w-sm rounded-2xl border border-lime-400/40 bg-neutral-900 p-5 shadow-2xl"
          onClick={(e) => e.stopPropagation()}
        >
          <div className="flex items-center gap-3">
            <div className="flex h-12 w-12 flex-shrink-0 items-center justify-center rounded-2xl border border-lime-400/40 bg-lime-400/20">
              <RefreshCw className="h-6 w-6 text-lime-400" />
            </div>
            <div className="min-w-0">
              <p className="text-sm font-black leading-tight text-lime-300">🔄 ¡Hay una nueva versión!</p>
              <p className="mt-0.5 text-lg font-black leading-tight text-white">WinTrack {info.tag}</p>
            </div>
          </div>

          <p className="mt-3 text-[12px] leading-relaxed text-neutral-300">
            Se instala <b className="text-lime-300">encima</b> de la que tenés: tu biblioteca, historias y el ecualizador
            quedan igual.
          </p>

          {notas && (
            <p className="mt-2 max-h-24 overflow-y-auto rounded-xl border border-neutral-700 bg-neutral-800/70 p-2.5 text-[11px] leading-snug text-neutral-400">
              {notas.slice(0, 400)}
              {notas.length > 400 ? '…' : ''}
            </p>
          )}

          <button
            onClick={() => {
              abrirDescargaApk(info.urlApk)
              setPantallitaAbierta(false)
            }}
            className="mt-4 flex w-full items-center justify-center gap-2 rounded-xl bg-lime-500 py-3 text-sm font-bold text-black transition-all hover:bg-lime-400 active:scale-[0.98]"
            data-testid="boton-actualizar-ahora"
          >
            <Download className="h-4 w-4" /> Actualizar ahora
          </button>

          <button
            onClick={() => {
              ignorarVersion(info.tag)
              setPantallitaAbierta(false)
            }}
            className="mt-2 w-full rounded-xl py-2 text-xs font-semibold text-neutral-400 transition-colors hover:text-neutral-200"
          >
            Más tarde
          </button>
        </div>
      </div>
    )
  }

  // banner compacto arriba — recordatorio permanente
  return (
    <div className="flex items-center justify-between gap-2 border-b border-lime-400/30 bg-lime-400/10 px-3 py-1.5 text-xs">
      <span className="min-w-0 truncate text-lime-700 dark:text-lime-300">
        🔄 Nueva versión: {info.tag} — tocá para descargar
      </span>
      <span className="flex items-center gap-1">
        <button
          onClick={() => abrirDescargaApk(info.urlApk)}
          aria-label="Descargar actualización"
          className="rounded-lg p-1 text-lime-700 hover:bg-lime-400/20 dark:text-lime-300"
        >
          <Download className="h-4 w-4" />
        </button>
        <button
          onClick={() => {
            ignorarVersion(info.tag)
            setInfo(null)
          }}
          aria-label="Posponer hasta el próximo release"
          className="rounded-lg p-1 text-neutral-400 hover:bg-neutral-200 dark:hover:bg-neutral-800"
        >
          <X className="h-4 w-4" />
        </button>
      </span>
    </div>
  )
}
