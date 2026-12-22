import { useEffect, useState } from 'react'
import {
  BookOpen,
  Clock,
  Download,
  HardDrive,
  Headphones,
  ListMusic,
  Music,
  Pause,
  Play,
  SkipForward,
  SlidersHorizontal,
} from 'lucide-react'
import { motor } from '@/core/audio/motor'
import { useMotorEstado } from '@/core/audio/useMotor'
import { listarCanciones } from '@/core/audio/biblioteca'
import { leerHistorias } from '@/core/historias/historias'
import { formatearBytes, formatearSegundos } from '@/core/audio/formato'
import { KPI } from '@/components/ui/KPI'
import { Boton } from '@/components/ui/Boton'
import { EmptyState } from '@/components/ui/EmptyState'
import { vibrar } from '@/core/natives/plataforma'
import type { Cancion, Historia, PestannaId } from '@/types'

// ═══════════════════════════════════════════════════════════
// 🏠 INICIO — el panel de WinTrack: qué está sonando (mini
// reproductor con marquesina), KPIs de la biblioteca y
// accesos directos a historias / biblioteca / lista / EQ.
// ═══════════════════════════════════════════════════════════

export function DashboardView({ irA }: { irA: (p: PestannaId) => void }) {
  const e = useMotorEstado()
  const [canciones, setCanciones] = useState<Cancion[]>([])
  const [historias, setHistorias] = useState<Historia[]>(() => leerHistorias())

  useEffect(() => {
    void listarCanciones().then(setCanciones)
    setHistorias(leerHistorias())
  }, [])

  const duracionTotal = canciones.reduce((s, c) => s + c.duracionSeg, 0)
  const enDisco = canciones.reduce((s, c) => s + c.tamanoBytes, 0)
  const hora = new Date().getHours()
  const saludo = hora < 12 ? 'Buenos días' : hora < 19 ? 'Buenas tardes' : 'Buenas noches'
  const sonando = e.totalLista > 0 && e.idCancion !== null
  const progreso = e.duracionSeg > 0 ? (e.posicionSeg / e.duracionSeg) * 100 : 0

  return (
    <div className="space-y-5">
      {/* Saludo */}
      <section>
        <h2 className="text-xl font-bold text-neutral-900 dark:text-white">{saludo} 👋</h2>
        <p className="text-sm text-neutral-500 dark:text-neutral-400">
          {new Date().toLocaleDateString('es-PE', { weekday: 'long', day: 'numeric', month: 'long' })}
        </p>
      </section>

      {/* Qué está sonando */}
      {sonando ? (
        <button
          onClick={() => irA('reproductor')}
          className="block w-full rounded-2xl border border-neutral-800 bg-[#050704] p-4 text-left text-[#9ef01a] shadow-[inset_0_2px_12px_rgba(0,0,0,.6)]"
        >
          <div className="flex items-center justify-between gap-3">
            <div className="min-w-0 flex-1">
              <div className="overflow-hidden font-mono text-[11px] uppercase tracking-wide text-[#9ef01a]/70">
                <span className="marquesina">{`${e.titulo} — ${e.artista}  ✦  ${e.titulo} — ${e.artista}`}</span>
              </div>
              <p className="mt-1.5 font-mono text-lg font-bold tabular-nums">
                {formatearSegundos(e.posicionSeg)} / {formatearSegundos(e.duracionSeg)} · {e.kbps} kbps
              </p>
              <div className="mt-2 h-1 overflow-hidden rounded-full bg-neutral-800">
                <div
                  className="h-full rounded-full bg-acento transition-all"
                  style={{ width: `${Math.min(100, Math.max(0, progreso))}%` }}
                />
              </div>
            </div>
            <div className="flex shrink-0 items-center gap-1.5">
              <span
                onClick={(ev) => {
                  ev.stopPropagation()
                  vibrar()
                  if (e.reproduciendo) motor.pausar()
                  else void motor.reproducir()
                }}
                className="flex h-11 w-11 items-center justify-center rounded-full bg-acento text-black"
              >
                {e.reproduciendo ? <Pause className="h-5 w-5" /> : <Play className="h-5 w-5" />}
              </span>
              <span
                onClick={(ev) => {
                  ev.stopPropagation()
                  motor.siguiente()
                }}
                className="flex h-11 w-11 items-center justify-center rounded-full bg-neutral-800 text-[#9ef01a]"
              >
                <SkipForward className="h-5 w-5" />
              </span>
            </div>
          </div>
        </button>
      ) : (
        <EmptyState
          icono={<Headphones className="h-7 w-7" />}
          titulo="Nada está sonando"
          descripcion="Armá una lista o mandale una historia por capítulos — WinTrack la hace sonar estilo Winamp."
          accion={<Boton icono={<Music className="h-4 w-4" />} onClick={() => irA('biblioteca')}>Ir a la biblioteca</Boton>}
        />
      )}

      {/* KPIs */}
      <section className="grid grid-cols-2 gap-3">
        <KPI icono={<Music className="h-4 w-4" />} etiqueta="Canciones" valor={String(canciones.length)} detalle="en la biblioteca" />
        <KPI
          icono={<BookOpen className="h-4 w-4" />}
          etiqueta="Historias"
          valor={String(historias.length)}
          detalle={`${historias.reduce((s, h) => s + h.capitulos.length, 0)} capítulos`}
        />
        <KPI icono={<Clock className="h-4 w-4" />} etiqueta="Duración total" valor={formatearSegundos(duracionTotal)} detalle="de música lista" />
        <KPI icono={<HardDrive className="h-4 w-4" />} etiqueta="Disco" valor={formatearBytes(enDisco)} detalle="guardada en IndexedDB" />
      </section>

      {/* Accesos */}
      <section>
        <h3 className="mb-2 text-xs font-bold uppercase tracking-wider text-neutral-400">Accesos</h3>
        <div className="grid grid-cols-2 gap-3">
          <Boton icono={<Download className="h-4 w-4" />} onClick={() => irA('biblioteca')}>
            Descargar canciones
          </Boton>
          <Boton variante="secundario" icono={<BookOpen className="h-4 w-4" />} onClick={() => irA('historias')}>
            Historias
          </Boton>
          <Boton variante="secundario" icono={<ListMusic className="h-4 w-4" />} onClick={() => irA('playlist')}>
            La lista
          </Boton>
          <Boton variante="secundario" icono={<SlidersHorizontal className="h-4 w-4" />} onClick={() => irA('reproductor')}>
            Ecualizador
          </Boton>
        </div>
      </section>
    </div>
  )
}
