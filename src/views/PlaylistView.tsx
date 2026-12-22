import { useEffect, useMemo, useRef, useState } from 'react'
import { ArrowDown, ArrowLeft, ArrowUp, Download, Play, Search, Shuffle, Trash2, Upload, X } from 'lucide-react'
import { motor } from '@/core/audio/motor'
import { useMotorEstado } from '@/core/audio/useMotor'
import { listarCanciones } from '@/core/audio/biblioteca'
import { exportarM3U, importarM3U } from '@/core/historias/m3u'
import { formatearSegundos } from '@/core/audio/formato'
import { Boton } from '@/components/ui/Boton'
import { EmptyState } from '@/components/ui/EmptyState'
import { useToast } from '@/components/ui/Toast'
import { vibrar } from '@/core/natives/plataforma'
import type { Cancion, PestannaId } from '@/types'

// ═══════════════════════════════════════════════════════════
// 📃 PLAYLIST — la ventana de lista del Winamp: tocar para
// sonar, mover/quitter temas, importar/exportar M3U, barajar.
// La lista vive en el motor (persistida en localStorage).
// ═══════════════════════════════════════════════════════════

export function PlaylistView({ irA }: { irA: (p: PestannaId) => void }) {
  const e = useMotorEstado()
  const { mostrar } = useToast()
  const [biblioteca, setBiblioteca] = useState<Cancion[]>([])
  const [busqueda, setBusqueda] = useState('')
  const inputM3U = useRef<HTMLInputElement>(null)

  useEffect(() => {
    void listarCanciones().then(setBiblioteca)
  }, [])

  const mapa = useMemo(() => new Map(biblioteca.map((c) => [c.id, c])), [biblioteca])
  const ids = motor.obtenerLista() // se relee en cada render: el motor notifica cada cambio
  const filtro = busqueda.trim().toLowerCase()
  const filas = ids
    .map((id, i) => ({ id, i, c: mapa.get(id) }))
    .filter((f) => (f.c ? `${f.c.titulo} ${f.c.artista}`.toLowerCase().includes(filtro) : true))
  const duracionTotal = ids.reduce((s, id) => s + (mapa.get(id)?.duracionSeg ?? 0), 0)

  async function importar(ev: React.ChangeEvent<HTMLInputElement>) {
    const archivo = ev.target.files?.[0]
    if (!archivo) return
    try {
      const traIds = await importarM3U(archivo)
      if (traIds.length === 0) mostrar('El M3U no trajo canciones conocidas', 'info', 3200)
      else {
        motor.agregarALista(traIds)
        mostrar(`${traIds.length} canciones agregadas a la lista`, 'ok')
      }
    } catch (err) {
      mostrar(err instanceof Error ? err.message : 'No se pudo leer el M3U', 'error', 4000)
    }
    ev.target.value = ''
  }

  function exportar() {
    const canciones = ids.map((id) => mapa.get(id)).filter((c): c is Cancion => Boolean(c))
    try {
      exportarM3U(canciones, 'wintrack-lista')
      mostrar('M3U exportado', 'ok')
    } catch (err) {
      mostrar(err instanceof Error ? err.message : 'No se pudo exportar', 'error', 4000)
    }
  }

  function barajar() {
    const copia = [...ids]
    for (let i = copia.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1))
      ;[copia[i], copia[j]] = [copia[j], copia[i]]
    }
    motor.fijarLista(copia)
    mostrar('Lista barajada', 'ok')
  }

  return (
    <div className="space-y-4">
      {/* Encabezado */}
      <div className="flex items-center justify-between gap-2">
        <Boton variante="fantasma" icono={<ArrowLeft className="h-4 w-4" />} onClick={() => irA('reproductor')}>
          Reproductor
        </Boton>
        <p className="text-xs font-semibold text-neutral-400">
          {ids.length} {ids.length === 1 ? 'tema' : 'temas'} · {formatearSegundos(duracionTotal)}
        </p>
      </div>

      {/* Herramientas */}
      <div className="flex gap-2">
        <div className="relative flex-1">
          <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-neutral-400" />
          <input
            value={busqueda}
            onChange={(ev) => setBusqueda(ev.target.value)}
            placeholder="Buscar en la lista…"
            className="h-10 w-full rounded-xl border border-neutral-300 bg-transparent pl-9 pr-3 text-sm outline-none placeholder:text-neutral-400 focus:border-acento dark:border-neutral-700"
          />
        </div>
        <Boton variante="secundario" onClick={() => inputM3U.current?.click()} aria-label="Importar M3U">
          <Upload className="h-4 w-4" />
        </Boton>
        <Boton variante="secundario" onClick={exportar} disabled={ids.length === 0} aria-label="Exportar M3U">
          <Download className="h-4 w-4" />
        </Boton>
      </div>
      <input ref={inputM3U} type="file" accept=".m3u,.m3u8,audio/x-mpegurl" className="hidden" onChange={importar} />

      {/* Filas */}
      {ids.length === 0 ? (
        <EmptyState
          icono={<Play className="h-7 w-7" />}
          titulo="La lista está vacía"
          descripcion="Tocá una canción en la biblioteca para mandarla a la lista, o importá un M3U."
          accion={<Boton onClick={() => irA('biblioteca')}>Ir a la biblioteca</Boton>}
        />
      ) : (
        <ol className="space-y-1.5">
          {filas.map(({ id, i, c }) => {
            const activa = i === e.indice
            return (
              <li
                key={`${id}-${i}`}
                className={`flex items-center gap-2 rounded-xl px-2 py-2 ${
                  activa ? 'bg-acento/10 ring-1 ring-acento/30' : 'hover:bg-neutral-100 dark:hover:bg-neutral-800/60'
                }`}
              >
                <button
                  onClick={() => {
                    vibrar()
                    motor.reproducirEn(i)
                  }}
                  className="flex min-w-0 flex-1 items-center gap-2 text-left"
                >
                  <span className={`w-6 shrink-0 text-center text-[11px] font-bold tabular-nums ${activa ? 'text-acento' : 'text-neutral-400'}`}>
                    {activa && e.reproduciendo ? '▶' : i + 1}
                  </span>
                  <span className="min-w-0 flex-1">
                    <span className={`block truncate text-sm font-semibold ${activa ? 'text-acento' : 'text-neutral-900 dark:text-neutral-100'}`}>
                      {c?.titulo ?? '♪ faltante en la biblioteca'}
                    </span>
                    <span className="block truncate text-xs text-neutral-400">
                      {c ? `${c.artista || '—'} · ${formatearSegundos(c.duracionSeg)}` : id}
                    </span>
                  </span>
                </button>
                <span className="flex shrink-0 items-center gap-0.5">
                  <button
                    aria-label="Subir"
                    onClick={() => motor.moverEnLista(i, i - 1)}
                    className="rounded-lg p-1.5 text-neutral-400 hover:bg-neutral-200 dark:hover:bg-neutral-700"
                  >
                    <ArrowUp className="h-3.5 w-3.5" />
                  </button>
                  <button
                    aria-label="Bajar"
                    onClick={() => motor.moverEnLista(i, i + 1)}
                    className="rounded-lg p-1.5 text-neutral-400 hover:bg-neutral-200 dark:hover:bg-neutral-700"
                  >
                    <ArrowDown className="h-3.5 w-3.5" />
                  </button>
                  <button
                    aria-label="Quitar"
                    onClick={() => {
                      motor.quitarDeLista(i)
                      mostrar('Quitada de la lista', 'info', 1200)
                    }}
                    className="rounded-lg p-1.5 text-neutral-400 hover:text-red-500"
                  >
                    <X className="h-3.5 w-3.5" />
                  </button>
                </span>
              </li>
            )
          })}
        </ol>
      )}

      {/* Acciones */}
      {ids.length > 1 && (
        <div className="grid grid-cols-2 gap-2">
          <Boton variante="secundario" icono={<Shuffle className="h-4 w-4" />} onClick={barajar}>
            Barajar
          </Boton>
          <Boton
            variante="peligro"
            icono={<Trash2 className="h-4 w-4" />}
            onClick={() => {
              motor.limpiarLista()
              mostrar('Lista limpiada', 'info')
            }}
          >
            Limpiar
          </Boton>
        </div>
      )}
    </div>
  )
}
