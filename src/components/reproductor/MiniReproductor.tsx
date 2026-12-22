import { Disc3, Pause, Play, SkipForward, X } from 'lucide-react'
import { motor } from '@/core/audio/motor'
import { useMotorEstado } from '@/core/audio/useMotor'
import { vibrar } from '@/core/natives/plataforma'
import type { PestannaId } from '@/types'

// ═══════════════════════════════════════════════════════════
// 🎯 MINI-REPRODUCTOR FLOTANTE (r18) — la pastillita que queda
// flotando encima de la barra de navegación mientras la música
// suena y estás en otra pestaña (patrón YouTube Music / Spotify):
// tap en la pastilla → reproductor completo, botones de
// play/pausa y siguiente sin salir de donde estés, y una barrita
// de progreso que avanza. En "Tocar" se oculta (está el grande).
// ═══════════════════════════════════════════════════════════

interface Props {
  pestanna: PestannaId
  irA: (p: PestannaId) => void
}

export function MiniReproductor({ pestanna, irA }: Props) {
  const e = useMotorEstado()

  // sin canción cargada no hay nada que flotar; en el
  // reproductor completo tampoco (sería redundante)
  if (!e.idCancion || pestanna === 'reproductor' || pestanna === 'playlist') return null

  const progreso = e.duracionSeg > 0 ? Math.min(100, (e.posicionSeg / e.duracionSeg) * 100) : 0

  return (
    <div
      className="fixed inset-x-0 bottom-[76px] z-40 flex justify-center px-4"
      role="complementary"
      aria-label="Mini reproductor"
    >
      <div className="relative flex w-full max-w-md items-center gap-1 overflow-hidden rounded-2xl border border-neutral-200/80 bg-white/95 py-1.5 pl-1.5 pr-2 shadow-xl backdrop-blur dark:border-neutral-700/80 dark:bg-neutral-900/95">
        {/* barrita de progreso abajo, sutil */}
        <div
          className="absolute bottom-0 left-0 h-[3px] bg-acento"
          style={{ width: `${progreso}%` }}
          aria-hidden="true"
        />

        {/* tap en la zona info → abrir reproductor completo */}
        <button
          type="button"
          onClick={() => {
            vibrar('ligera')
            irA('reproductor')
          }}
          className="flex min-w-0 flex-1 items-center gap-2.5 rounded-xl px-1.5 py-1 text-left transition-colors hover:bg-neutral-100 dark:hover:bg-neutral-800"
          aria-label={`Abrir el reproductor: ${e.titulo}`}
        >
          <span className="grid h-9 w-9 shrink-0 place-items-center rounded-xl bg-acento/15 text-acento">
            <Disc3 className={`h-5 w-5 ${e.reproduciendo ? 'animate-spin [animation-duration:3s]' : ''}`} />
          </span>
          <span className="min-w-0 flex-1">
            <span className="block truncate text-[13px] font-semibold text-neutral-900 dark:text-neutral-100">
              {e.titulo}
            </span>
            <span className="block truncate text-[11px] text-neutral-500 dark:text-neutral-400">
              {e.artista || 'WinTrack'}
            </span>
          </span>
        </button>

        {/* play/pausa + siguiente sin salir de la pestaña */}
        <button
          type="button"
          onClick={() => {
            vibrar('ligera')
            e.reproduciendo ? motor.pausar() : void motor.reproducir()
          }}
          aria-label={e.reproduciendo ? 'Pausar' : 'Reproducir'}
          className="grid h-10 w-10 shrink-0 place-items-center rounded-xl text-acento transition-colors hover:bg-neutral-100 dark:hover:bg-neutral-800"
        >
          {e.reproduciendo ? <Pause className="h-5 w-5" /> : <Play className="h-5 w-5" />}
        </button>
        <button
          type="button"
          onClick={() => {
            vibrar('ligera')
            motor.siguiente()
          }}
          aria-label="Siguiente canción"
          className="grid h-10 w-10 shrink-0 place-items-center rounded-xl text-neutral-600 transition-colors hover:bg-neutral-100 dark:text-neutral-400 dark:hover:bg-neutral-800"
        >
          <SkipForward className="h-5 w-5" />
        </button>
        <button
          type="button"
          onClick={() => {
            vibrar('ligera')
            motor.detener()
          }}
          aria-label="Cerrar mini reproductor"
          className="grid h-10 w-8 shrink-0 place-items-center rounded-xl text-neutral-400 transition-colors hover:bg-neutral-100 hover:text-neutral-600 dark:hover:bg-neutral-800 dark:hover:text-neutral-200"
        >
          <X className="h-4 w-4" />
        </button>
      </div>
    </div>
  )
}
