import { useEffect, useMemo, useState } from 'react'
import { ArrowDown, ArrowUp, BookOpen, ChevronDown, Music, Package, Play, Plus, Search, Trash2, X } from 'lucide-react'
import { motor } from '@/core/audio/motor'
import { listarCanciones } from '@/core/audio/biblioteca'
import {
  crearCapitulo,
  crearHistoria,
  cancionesDeCapitulo,
  cancionesDeHistoria,
  guardarHistorias,
  leerHistorias,
} from '@/core/historias/historias'
import { exportarPaquete } from '@/core/historias/paquete'
import { formatearFecha, formatearSegundos } from '@/core/audio/formato'
import { Boton } from '@/components/ui/Boton'
import { EmptyState } from '@/components/ui/EmptyState'
import { Modal } from '@/components/ui/Modal'
import { useToast } from '@/components/ui/Toast'
import { vibrar } from '@/core/natives/plataforma'
import type { Cancion, Capitulo, Historia, PestannaId } from '@/types'

// ═══════════════════════════════════════════════════════════
// 📚 HISTORIAS — el caso estrella de WinTrack: "la historia
// de fulano" con sus capítulos (texto + canciones). Sonar un
// capítulo o la historia completa manda la lista al motor.
// ═══════════════════════════════════════════════════════════

const EMOJIS_PORTADA = ['📖', '🎧', '🕺', '💔', '🌙', '🔥', '🎻', '📷']

export function HistoriasView({ irA }: { irA: (p: PestannaId) => void }) {
  const { mostrar } = useToast()
  const [historias, setHistorias] = useState<Historia[]>(() => leerHistorias())
  const [biblioteca, setBiblioteca] = useState<Cancion[]>([])
  const [abierta, setAbierta] = useState<string | null>(null)
  const [porBorrarHistoria, setPorBorrarHistoria] = useState<string | null>(null)
  const [porBorrarCapitulo, setPorBorrarCapitulo] = useState<string | null>(null)

  const [nuevaHistoria, setNuevaHistoria] = useState(false)
  const [fTitulo, setFTitulo] = useState('')
  const [fDescripcion, setFDescripcion] = useState('')
  const [fPortada, setFPortada] = useState('📖')

  const [nuevoCapitulo, setNuevoCapitulo] = useState<string | null>(null)
  const [cTitulo, setCTitulo] = useState('')
  const [cTexto, setCTexto] = useState('')

  const [elegirEn, setElegirEn] = useState<{ historiaId: string; capituloId: string } | null>(null)
  const [busqueda, setBusqueda] = useState('')

  useEffect(() => {
    void listarCanciones().then(setBiblioteca)
  }, [])

  const mapa = useMemo(() => new Map(biblioteca.map((c) => [c.id, c])), [biblioteca])

  function persistir(siguientes: Historia[]) {
    setHistorias(siguientes)
    guardarHistorias(siguientes)
  }

  function conHistoria(id: string, fn: (h: Historia) => Historia): void {
    persistir(historias.map((h) => (h.id === id ? fn(h) : h)))
  }

  function crearLaHistoria() {
    if (!fTitulo.trim()) {
      mostrar('Poné un título a la historia', 'info')
      return
    }
    const h = crearHistoria(fTitulo, fDescripcion, fPortada)
    persistir([...historias, h])
    setNuevaHistoria(false)
    setFTitulo('')
    setFDescripcion('')
    setFPortada('📖')
    setAbierta(h.id)
    mostrar('Historia creada — ahora agregale capítulos', 'ok', 3000)
  }

  function agregarCapitulo() {
    if (!nuevoCapitulo) return
    const idHistoria = nuevoCapitulo
    conHistoria(idHistoria, (h) => ({ ...h, capitulos: [...h.capitulos, crearCapitulo(h, cTitulo, cTexto)] }))
    setNuevoCapitulo(null)
    setCTitulo('')
    setCTexto('')
    mostrar('Capítulo agregado', 'ok')
  }

  function borrarCapitulo(h: Historia, capituloId: string) {
    if (porBorrarCapitulo !== capituloId) {
      setPorBorrarCapitulo(capituloId)
      window.setTimeout(() => setPorBorrarCapitulo(null), 3000)
      return
    }
    const capitulos = h.capitulos.filter((c) => c.id !== capituloId).map((c, i) => ({ ...c, numero: i + 1 }))
    conHistoria(h.id, (hh) => ({ ...hh, capitulos }))
    setPorBorrarCapitulo(null)
    mostrar('Capítulo borrado', 'info')
  }

  function borrarHistoria(id: string) {
    if (porBorrarHistoria !== id) {
      setPorBorrarHistoria(id)
      window.setTimeout(() => setPorBorrarHistoria(null), 3000)
      return
    }
    persistir(historias.filter((h) => h.id !== id))
    setPorBorrarHistoria(null)
    if (abierta === id) setAbierta(null)
    mostrar('Historia borrada', 'info')
  }

  function agregarCancion(historiaId: string, capituloId: string, cancionId: string) {
    conHistoria(historiaId, (h) => ({
      ...h,
      capitulos: h.capitulos.map((c) => (c.id === capituloId ? { ...c, canciones: [...c.canciones, cancionId] } : c)),
    }))
    mostrar(`Agregada: ${mapa.get(cancionId)?.titulo ?? 'canción'}`, 'ok', 1500)
  }

  function quitarCancion(historiaId: string, capitulo: Capitulo, indice: number) {
    conHistoria(historiaId, (h) => ({
      ...h,
      capitulos: h.capitulos.map((c) =>
        c.id === capitulo.id ? { ...c, canciones: c.canciones.filter((_, i) => i !== indice) } : c,
      ),
    }))
  }

  function moverCancion(historiaId: string, capitulo: Capitulo, desde: number, hasta: number) {
    const objetivo = Math.max(0, Math.min(capitulo.canciones.length - 1, hasta))
    conHistoria(historiaId, (h) => ({
      ...h,
      capitulos: h.capitulos.map((c) => {
        if (c.id !== capitulo.id) return c
        const canciones = [...c.canciones]
        const [id] = canciones.splice(desde, 1)
        canciones.splice(objetivo, 0, id)
        return { ...c, canciones }
      }),
    }))
  }

  function sonarCapitulo(h: Historia, capitulo: Capitulo) {
    const ids = cancionesDeCapitulo(h, capitulo.id)
    if (ids.length === 0) {
      mostrar('Ese capítulo no tiene canciones todavía', 'info')
      return
    }
    vibrar()
    motor.fijarLista(ids, 0)
    irA('reproductor')
    mostrar(`Capítulo ${capitulo.numero} sonando`, 'ok')
  }

  function sonarHistoria(h: Historia) {
    const ids = cancionesDeHistoria(h)
    if (ids.length === 0) {
      mostrar('Esa historia no tiene canciones todavía', 'info')
      return
    }
    vibrar()
    motor.fijarLista(ids, 0)
    irA('reproductor')
    mostrar(`${h.titulo} — ${ids.length} canciones sonando`, 'ok', 3200)
  }

  async function exportarLaHistoria(h: Historia) {
    try {
      const n = await exportarPaquete(cancionesDeHistoria(h))
      mostrar(`${n} canciones exportadas (.wintrack.json)`, 'ok', 3200)
    } catch (err) {
      mostrar(err instanceof Error ? err.message : 'No se pudo exportar', 'error', 4000)
    }
  }

  const filtroBusqueda = busqueda.trim().toLowerCase()
  const bibliotecaFiltrada = biblioteca.filter((c) => `${c.titulo} ${c.artista}`.toLowerCase().includes(filtroBusqueda))

  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between gap-2">
        <h2 className="text-lg font-bold text-neutral-900 dark:text-white">Historias</h2>
        <Boton icono={<Plus className="h-4 w-4" />} onClick={() => setNuevaHistoria(true)}>
          Nueva
        </Boton>
      </div>

      {historias.length === 0 ? (
        <EmptyState
          icono={<BookOpen className="h-7 w-7" />}
          titulo="Aún no hay historias"
          descripcion='Creá "La historia de fulano": capítulos con su texto y las canciones de cada momento.'
          accion={<Boton onClick={() => setNuevaHistoria(true)}>Crear la primera</Boton>}
        />
      ) : (
        historias.map((h) => {
          const expandida = abierta === h.id
          const totalCanciones = cancionesDeHistoria(h).length
          return (
            <section
              key={h.id}
              className="overflow-hidden rounded-2xl border border-neutral-200 bg-white dark:border-neutral-800 dark:bg-neutral-900"
            >
              <button onClick={() => setAbierta(expandida ? null : h.id)} className="flex w-full items-center gap-3 p-3 text-left">
                <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-acento/15 text-2xl">{h.portada}</span>
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-sm font-bold text-neutral-900 dark:text-white">{h.titulo}</span>
                  <span className="block truncate text-xs text-neutral-400">
                    {h.capitulos.length} capítulos · {totalCanciones} canciones · {formatearFecha(h.fechaCreacion)}
                  </span>
                </span>
                <ChevronDown className={`h-5 w-5 shrink-0 text-neutral-400 transition-transform ${expandida ? 'rotate-180' : ''}`} />
              </button>

              {expandida && (
                <div className="space-y-3 border-t border-neutral-200 p-3 dark:border-neutral-800">
                  {h.descripcion && (
                    <p className="text-sm leading-relaxed text-neutral-500 dark:text-neutral-400">{h.descripcion}</p>
                  )}

                  {h.capitulos.map((cap) => (
                    <div key={cap.id} className="rounded-xl border border-neutral-200 p-3 dark:border-neutral-800">
                      <div className="flex items-center justify-between gap-2">
                        <h4 className="min-w-0 truncate text-sm font-bold text-neutral-900 dark:text-white">
                          {cap.numero}. {cap.titulo}
                        </h4>
                        <div className="flex shrink-0 items-center gap-1">
                          <button
                            aria-label="Reproducir capítulo"
                            onClick={() => sonarCapitulo(h, cap)}
                            className="rounded-lg p-1.5 text-acento hover:bg-acento/10"
                          >
                            <Play className="h-4 w-4" />
                          </button>
                          <button
                            aria-label="Agregar canción"
                            onClick={() => {
                              setElegirEn({ historiaId: h.id, capituloId: cap.id })
                              setBusqueda('')
                            }}
                            className="rounded-lg p-1.5 text-neutral-400 hover:bg-neutral-100 dark:hover:bg-neutral-800"
                          >
                            <Music className="h-4 w-4" />
                          </button>
                          <button
                            aria-label="Borrar capítulo"
                            onClick={() => borrarCapitulo(h, cap.id)}
                            className={`rounded-lg p-1.5 ${
                              porBorrarCapitulo === cap.id ? 'animate-pulse text-red-500' : 'text-neutral-400 hover:text-red-500'
                            }`}
                          >
                            <Trash2 className="h-4 w-4" />
                          </button>
                        </div>
                      </div>

                      {cap.texto && (
                        <p className="mt-2 whitespace-pre-line text-sm leading-relaxed text-neutral-500 dark:text-neutral-400">{cap.texto}</p>
                      )}

                      {cap.canciones.length > 0 && (
                        <ol className="mt-2 space-y-1">
                          {cap.canciones.map((idCancion, i) => {
                            const c = mapa.get(idCancion)
                            return (
                              <li
                                key={`${idCancion}-${i}`}
                                className="flex items-center gap-2 rounded-lg bg-neutral-50 px-2 py-1.5 dark:bg-neutral-800/60"
                              >
                                <span className="w-5 text-center text-[10px] font-bold tabular-nums text-neutral-400">{i + 1}</span>
                                <span className="min-w-0 flex-1 truncate text-xs">
                                  {c ? (
                                    <span className="text-neutral-800 dark:text-neutral-100">
                                      {c.titulo}
                                      <span className="text-neutral-400"> · {formatearSegundos(c.duracionSeg)}</span>
                                    </span>
                                  ) : (
                                    <span className="text-amber-600 dark:text-amber-400">♪ faltante en la biblioteca</span>
                                  )}
                                </span>
                                <button
                                  aria-label="Subir"
                                  onClick={() => moverCancion(h.id, cap, i, i - 1)}
                                  className="rounded p-1 text-neutral-400 hover:text-neutral-600 dark:hover:text-neutral-200"
                                >
                                  <ArrowUp className="h-3 w-3" />
                                </button>
                                <button
                                  aria-label="Bajar"
                                  onClick={() => moverCancion(h.id, cap, i, i + 1)}
                                  className="rounded p-1 text-neutral-400 hover:text-neutral-600 dark:hover:text-neutral-200"
                                >
                                  <ArrowDown className="h-3 w-3" />
                                </button>
                                <button
                                  aria-label="Quitar"
                                  onClick={() => quitarCancion(h.id, cap, i)}
                                  className="rounded p-1 text-neutral-400 hover:text-red-500"
                                >
                                  <X className="h-3 w-3" />
                                </button>
                              </li>
                            )
                          })}
                        </ol>
                      )}
                    </div>
                  ))}

                  <div className="grid grid-cols-2 gap-2">
                    <Boton variante="secundario" icono={<Plus className="h-4 w-4" />} onClick={() => setNuevoCapitulo(h.id)}>
                      Capítulo
                    </Boton>
                    <Boton variante="secundario" icono={<Play className="h-4 w-4" />} onClick={() => sonarHistoria(h)}>
                      Historia completa
                    </Boton>
                    <Boton variante="secundario" icono={<Package className="h-4 w-4" />} onClick={() => void exportarLaHistoria(h)}>
                      Exportar paquete
                    </Boton>
                    <Boton
                      variante={porBorrarHistoria === h.id ? 'peligro' : 'fantasma'}
                      icono={<Trash2 className="h-4 w-4" />}
                      onClick={() => borrarHistoria(h.id)}
                    >
                      {porBorrarHistoria === h.id ? '¿Seguro?' : 'Borrar historia'}
                    </Boton>
                  </div>
                </div>
              )}
            </section>
          )
        })
      )}

      {/* Modal: nueva historia */}
      <Modal abierto={nuevaHistoria} onCerrar={() => setNuevaHistoria(false)} titulo="Nueva historia">
        <div className="space-y-3">
          <div>
            <label className="mb-1 block text-xs font-semibold text-neutral-500 dark:text-neutral-400">Título</label>
            <input
              autoFocus
              value={fTitulo}
              onChange={(ev) => setFTitulo(ev.target.value)}
              placeholder="La historia de fulano"
              className="h-11 w-full rounded-xl border border-neutral-300 bg-transparent px-3 text-sm outline-none placeholder:text-neutral-400 focus:border-acento dark:border-neutral-700"
            />
          </div>
          <div>
            <label className="mb-1 block text-xs font-semibold text-neutral-500 dark:text-neutral-400">Descripción</label>
            <textarea
              value={fDescripcion}
              onChange={(ev) => setFDescripcion(ev.target.value)}
              rows={2}
              placeholder="De qué va…"
              className="w-full rounded-xl border border-neutral-300 bg-transparent px-3 py-2 text-sm outline-none placeholder:text-neutral-400 focus:border-acento dark:border-neutral-700"
            />
          </div>
          <div>
            <label className="mb-1 block text-xs font-semibold text-neutral-500 dark:text-neutral-400">Portada</label>
            <div className="flex flex-wrap gap-1.5">
              {EMOJIS_PORTADA.map((emoji) => (
                <button
                  key={emoji}
                  onClick={() => setFPortada(emoji)}
                  className={`h-10 w-10 rounded-xl text-xl transition-all active:scale-90 ${
                    fPortada === emoji ? 'bg-acento/20 ring-1 ring-acento' : 'bg-neutral-100 dark:bg-neutral-800'
                  }`}
                >
                  {emoji}
                </button>
              ))}
            </div>
          </div>
          <Boton className="w-full" onClick={crearLaHistoria}>
            Crear historia
          </Boton>
        </div>
      </Modal>

      {/* Modal: nuevo capítulo */}
      <Modal abierto={nuevoCapitulo !== null} onCerrar={() => setNuevoCapitulo(null)} titulo="Nuevo capítulo">
        <div className="space-y-3">
          <div>
            <label className="mb-1 block text-xs font-semibold text-neutral-500 dark:text-neutral-400">Título del capítulo</label>
            <input
              autoFocus
              value={cTitulo}
              onChange={(ev) => setCTitulo(ev.target.value)}
              placeholder="Capítulo 1 — el comienzo"
              className="h-11 w-full rounded-xl border border-neutral-300 bg-transparent px-3 text-sm outline-none placeholder:text-neutral-400 focus:border-acento dark:border-neutral-700"
            />
          </div>
          <div>
            <label className="mb-1 block text-xs font-semibold text-neutral-500 dark:text-neutral-400">Narración</label>
            <textarea
              value={cTexto}
              onChange={(ev) => setCTexto(ev.target.value)}
              rows={4}
              placeholder="Contá el momento… después le sumás las canciones que lo acompañan."
              className="w-full rounded-xl border border-neutral-300 bg-transparent px-3 py-2 text-sm outline-none placeholder:text-neutral-400 focus:border-acento dark:border-neutral-700"
            />
          </div>
          <Boton className="w-full" onClick={agregarCapitulo}>
            Agregar capítulo
          </Boton>
        </div>
      </Modal>

      {/* Modal: elegir canción */}
      <Modal abierto={elegirEn !== null} onCerrar={() => setElegirEn(null)} titulo="Agregar canción al capítulo">
        <div className="space-y-3">
          {biblioteca.length === 0 ? (
            <p className="text-sm text-neutral-500 dark:text-neutral-400">
              Tu biblioteca está vacía — descargá o importá canciones primero.
            </p>
          ) : (
            <>
              <div className="relative">
                <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-neutral-400" />
                <input
                  autoFocus
                  value={busqueda}
                  onChange={(ev) => setBusqueda(ev.target.value)}
                  placeholder="Buscar canción…"
                  className="h-10 w-full rounded-xl border border-neutral-300 bg-transparent pl-9 pr-3 text-sm outline-none placeholder:text-neutral-400 focus:border-acento dark:border-neutral-700"
                />
              </div>
              <ol className="max-h-64 space-y-1 overflow-y-auto">
                {bibliotecaFiltrada.map((c) => (
                  <li key={c.id}>
                    <button
                      onClick={() => {
                        if (elegirEn) {
                          agregarCancion(elegirEn.historiaId, elegirEn.capituloId, c.id)
                          setElegirEn(null)
                        }
                      }}
                      className="flex w-full items-center gap-2 rounded-lg px-2 py-2 text-left hover:bg-neutral-100 dark:hover:bg-neutral-800"
                    >
                      <Music className="h-4 w-4 shrink-0 text-acento" />
                      <span className="min-w-0 flex-1">
                        <span className="block truncate text-sm font-semibold text-neutral-900 dark:text-neutral-100">{c.titulo}</span>
                        <span className="block truncate text-xs text-neutral-400">
                          {c.artista || '—'} · {formatearSegundos(c.duracionSeg)}
                        </span>
                      </span>
                      <Plus className="h-4 w-4 shrink-0 text-neutral-400" />
                    </button>
                  </li>
                ))}
              </ol>
            </>
          )}
        </div>
      </Modal>
    </div>
  )
}
