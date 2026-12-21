import { useState } from 'react'
import {
  ChevronDown,
  ListMusic,
  Pause,
  Play,
  Repeat,
  Repeat1,
  Shuffle,
  SkipBack,
  SkipForward,
  SlidersHorizontal,
  Square,
} from 'lucide-react'
import { motor } from '@/core/audio/motor'
import { useMotorEstado } from '@/core/audio/useMotor'
import { ETIQUETAS_EQ, PRESETS, type EstadoEQ } from '@/core/audio/ecualizador'
import { formatearSegundos } from '@/core/audio/formato'
import { DeslizadorV } from '@/components/audio/DeslizadorV'
import { Visualizador } from '@/components/audio/Visualizador'
import { EmptyState } from '@/components/ui/EmptyState'
import { Boton } from '@/components/ui/Boton'
import { PermisoBurbuja } from '@/components/reproductor/PermisoBurbuja'
import { useToast } from '@/components/ui/Toast'
import { vibrar } from '@/core/natives/plataforma'
import type { PestannaId } from '@/types'

// ═══════════════════════════════════════════════════════════
// 🎵 REPRODUCTOR — la ventana principal de Winamp: visualizador
// arriba, LCD con marquesina/tiempo/kbps, transporte, volumen y
// balance, y el ecualizador de 10 bandas con presets.
// ═══════════════════════════════════════════════════════════

export function ReproductorView({ irA }: { irA: (p: PestannaId) => void }) {
  const e = useMotorEstado()
  const { mostrar } = useToast()
  const [eq, setEq] = useState<EstadoEQ>(() => motor.obtenerEQ())
  const [preset, setPreset] = useState('Plano')
  const [eqAbierto, setEqAbierto] = useState(false)

  const texto =
    e.totalLista > 0 ? `${e.titulo}${e.artista ? ' — ' + e.artista : ''}` : 'WinTrack 🎵 — la lista está vacía'
  const textoLargo = `${texto}  ✦  ${texto}`

  function fijarBanda(i: number, db: number) {
    motor.fijarEQ(i, db)
    setEq(motor.obtenerEQ())
    setPreset('Personalizado')
  }

  function aplicarPreset(nombre: string) {
    if (!(nombre in PRESETS)) return
    motor.aplicarPreset(PRESETS[nombre])
    setEq(motor.obtenerEQ())
    setPreset(nombre)
    mostrar(`Preset: ${nombre}`, 'info', 1400)
  }

  const IB =
    'flex h-10 w-10 items-center justify-center rounded-xl bg-neutral-100 text-neutral-700 transition-all active:scale-90 hover:bg-neutral-200 dark:bg-neutral-800 dark:text-neutral-200 dark:hover:bg-neutral-700'
  const IB_ACTIVO =
    'flex h-10 w-10 items-center justify-center rounded-xl bg-acento/15 text-acento ring-1 ring-acento/40 transition-all active:scale-90'

  return (
    <div className="space-y-4">
      {/* 🫧 permiso de la burbujita ♪ (r19) — cartel amarillo solo
          mientras suena y falte «Mostrar sobre otras apps» */}
      <PermisoBurbuja />

      {/* Visualizador */}
      <Visualizador alto={148} />

      {/* LCD estilo Winamp */}
      <section className="rounded-2xl border border-neutral-800 bg-[#050704] p-4 text-[#9ef01a] shadow-[inset_0_2px_12px_rgba(0,0,0,.6)]">
        <div className="flex items-start justify-between gap-3">
          <div className="min-w-0 flex-1">
            <div className="overflow-hidden font-mono text-[11px] uppercase tracking-wide text-[#9ef01a]/70">
              <span className="marquesina">{textoLargo}</span>
            </div>
            <div className="mt-1 flex items-baseline gap-2">
              {e.cargando ? (
                <span className="font-mono text-3xl font-bold tabular-nums">··:··</span>
              ) : (
                <span className="font-mono text-3xl font-bold tabular-nums">{formatearSegundos(e.posicionSeg)}</span>
              )}
              <span className="font-mono text-sm tabular-nums text-[#9ef01a]/60">
                -{formatearSegundos(Math.max(0, e.duracionSeg - e.posicionSeg))}
              </span>
            </div>
          </div>
          <div className="shrink-0 text-right font-mono text-[10px] leading-relaxed text-[#9ef01a]/70">
            <div className={e.kbps > 0 ? '' : 'opacity-40'}>{e.kbps || '—'} kbps</div>
            <div className={e.khz > 0 ? '' : 'opacity-40'}>{e.khz || '—'} kHz</div>
            <div className={e.reproduciendo ? 'text-acento' : 'opacity-40'}>
              ▶ {e.indice + 1 > 0 ? `${e.indice + 1}/${e.totalLista}` : '0/0'}
            </div>
          </div>
        </div>

        {/* Barra de posición */}
        <input
          type="range"
          min={0}
          max={Math.max(e.duracionSeg, 0.1)}
          step={0.1}
          value={Math.min(e.posicionSeg, e.duracionSeg || 0)}
          disabled={e.duracionSeg === 0}
          onChange={(ev) => motor.buscar(Number(ev.target.value))}
          aria-label="Posición de la canción"
          className="mt-3 h-1.5 w-full accent-[#9ef01a]"
        />
      </section>

      {e.error && (
        <button
          onClick={() => motor.limpiarError()}
          className="w-full rounded-xl bg-red-500/15 px-4 py-2.5 text-left text-sm text-red-600 dark:text-red-400"
        >
          ⚠ {e.error} — tocá para cerrar
        </button>
      )}

      {/* Transporte */}
      <section className="flex items-center justify-center gap-2">
        <button
          aria-label="Anterior"
          className={IB}
          onClick={() => {
            vibrar()
            motor.anterior()
          }}
        >
          <SkipBack className="h-5 w-5" />
        </button>
        <button
          aria-label={e.reproduciendo ? 'Pausar' : 'Reproducir'}
          onClick={() => {
            vibrar()
            if (e.reproduciendo) motor.pausar()
            else void motor.reproducir()
          }}
          className="flex h-14 w-14 items-center justify-center rounded-full bg-acento text-black shadow-lg transition-all hover:brightness-110 active:scale-90"
        >
          {e.cargando ? (
            <svg className="h-6 w-6 animate-spin" viewBox="0 0 24 24" fill="none" aria-hidden="true">
              <circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4" />
              <path className="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8v4a4 4 0 00-4 4H4z" />
            </svg>
          ) : e.reproduciendo ? (
            <Pause className="h-6 w-6" />
          ) : (
            <Play className="h-6 w-6" />
          )}
        </button>
        <button
          aria-label="Detener"
          className={IB}
          onClick={() => {
            vibrar()
            motor.detener()
          }}
        >
          <Square className="h-4 w-4" />
        </button>
        <button
          aria-label="Siguiente"
          className={IB}
          onClick={() => {
            vibrar()
            motor.siguiente()
          }}
        >
          <SkipForward className="h-5 w-5" />
        </button>
      </section>

      {/* Aleatorio / repetir / ir a la lista */}
      <section className="flex items-center justify-center gap-2">
        <button
          aria-label="Aleatorio"
          className={e.aleatorio ? IB_ACTIVO : IB}
          onClick={() => {
            vibrar()
            motor.alternarAleatorio()
          }}
        >
          <Shuffle className="h-4 w-4" />
        </button>
        <button
          aria-label={`Repetir: ${e.repetir}`}
          className={e.repetir !== 'off' ? IB_ACTIVO : IB}
          onClick={() => {
            vibrar()
            motor.ciclarRepetir()
          }}
        >
          {e.repetir === 'uno' ? <Repeat1 className="h-4 w-4" /> : <Repeat className="h-4 w-4" />}
          <span className="text-[10px] font-bold">{e.repetir === 'off' ? 'off' : e.repetir === 'todo' ? 'todo' : 'uno'}</span>
        </button>
        <button aria-label="Ver la lista" className={IB} onClick={() => irA('playlist')}>
          <ListMusic className="h-4 w-4" />
        </button>
      </section>

      {/* Volumen y balance */}
      <section className="grid grid-cols-2 gap-4 rounded-2xl border border-neutral-200 bg-white p-3 dark:border-neutral-800 dark:bg-neutral-900">
        <label className="block">
          <span className="mb-1 block text-[10px] font-bold uppercase tracking-wider text-neutral-400">Volumen {e.volumen}%</span>
          <input
            type="range"
            min={0}
            max={100}
            value={e.volumen}
            onChange={(ev) => motor.fijarVolumen(Number(ev.target.value))}
            className="w-full accent-acento"
            aria-label="Volumen"
          />
        </label>
        <label className="block">
          <span className="mb-1 block text-[10px] font-bold uppercase tracking-wider text-neutral-400">
            Balance {e.balance === 0 ? 'centro' : e.balance < 0 ? `I${Math.abs(e.balance)}` : `D${e.balance}`}
          </span>
          <input
            type="range"
            min={-100}
            max={100}
            value={e.balance}
            onChange={(ev) => motor.fijarBalance(Number(ev.target.value))}
            className="w-full accent-acento"
            aria-label="Balance"
          />
        </label>
      </section>

      {/* Ecualizador */}
      <section className="rounded-2xl border border-neutral-200 bg-white dark:border-neutral-800 dark:bg-neutral-900">
        <div className="flex items-center justify-between gap-2 p-3">
          <button
            onClick={() => setEqAbierto((a) => !a)}
            className="flex items-center gap-2 text-sm font-bold text-neutral-900 dark:text-white"
          >
            <SlidersHorizontal className="h-4 w-4 text-acento" /> Ecualizador
            <ChevronDown className={`h-4 w-4 text-neutral-400 transition-transform ${eqAbierto ? 'rotate-180' : ''}`} />
          </button>
          <button
            onClick={() => {
              motor.fijarEQActivo(!eq.activo)
              setEq(motor.obtenerEQ())
            }}
            role="switch"
            aria-checked={eq.activo}
            aria-label="Activar ecualizador"
            className={`relative h-6 w-11 rounded-full transition-colors ${eq.activo ? 'bg-acento' : 'bg-neutral-300 dark:bg-neutral-700'}`}
          >
            <span
              className={`absolute top-0.5 h-5 w-5 rounded-full bg-white shadow transition-all ${eq.activo ? 'left-[22px]' : 'left-0.5'}`}
            />
          </button>
        </div>
        {eqAbierto && (
          <div className="border-t border-neutral-200 p-3 dark:border-neutral-800">
            <div className="mb-3 flex items-center gap-2">
              <label htmlFor="preset-eq" className="text-[10px] font-bold uppercase tracking-wider text-neutral-400">
                Preset
              </label>
              <select
                id="preset-eq"
                value={preset in PRESETS ? preset : 'Personalizado'}
                onChange={(ev) => aplicarPreset(ev.target.value)}
                className="h-9 flex-1 rounded-xl border border-neutral-300 bg-transparent px-2 text-sm outline-none focus:border-acento dark:border-neutral-700 dark:bg-neutral-900"
              >
                {Object.keys(PRESETS).map((n) => (
                  <option key={n} value={n}>
                    {n}
                  </option>
                ))}
                <option value="Personalizado">Personalizado</option>
              </select>
            </div>
            <div className="flex items-end justify-between gap-1 overflow-x-auto pb-1">
              <div className="flex shrink-0 items-end gap-1 border-r border-neutral-200 pr-2 dark:border-neutral-700">
                <DeslizadorV
                  etiqueta="Pre"
                  valor={eq.preamp}
                  min={-12}
                  max={12}
                  alCambiar={(db) => {
                    motor.fijarPreamp(db)
                    setEq(motor.obtenerEQ())
                  }}
                />
              </div>
              {ETIQUETAS_EQ.map((et, i) => (
                <DeslizadorV key={et} etiqueta={et} valor={eq.bandas[i] ?? 0} min={-12} max={12} alCambiar={(db) => fijarBanda(i, db)} />
              ))}
            </div>
          </div>
        )}
      </section>

      {/* Lista vacía */}
      {e.totalLista === 0 && (
        <EmptyState
          icono={<ListMusic className="h-7 w-7" />}
          titulo="Nada en la lista"
          descripcion="Agregá canciones de tu biblioteca o descargá alguna de internet para empezar a sonar."
          accion={<Boton onClick={() => irA('biblioteca')}>Ir a la biblioteca</Boton>}
        />
      )}
    </div>
  )
}
