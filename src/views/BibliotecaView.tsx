import { useEffect, useMemo, useRef, useState } from 'react'
import { Cloud, Download, FileAudio, Package, Play, Plus, Search, Trash2, Upload } from 'lucide-react'
import { motor } from '@/core/audio/motor'
import { agregarCancion, borrarCancion, listarCanciones } from '@/core/audio/biblioteca'
import { descargarDeURL } from '@/core/audio/descarga'
import { exportarPaquete, importarPaquete } from '@/core/historias/paquete'
import { importarDesdeMusictrack } from '@/core/musictrack/puenteMusictrack'
import { firebaseConfigurado } from '@/services/firebase'
import { useAuth } from '@/core/auth/useAuth'
import { formatearBytes, formatearSegundos } from '@/core/audio/formato'
import { KPI } from '@/components/ui/KPI'
import { Boton } from '@/components/ui/Boton'
import { EmptyState } from '@/components/ui/EmptyState'
import { useToast } from '@/components/ui/Toast'
import { vibrar } from '@/core/natives/plataforma'
import type { Cancion, OrigenCancion, PestannaId } from '@/types'

// ═══════════════════════════════════════════════════════════
// 💿 BIBLIOTECA — tus canciones: descargar de internet, subir
// archivos del teléfono, importar paquetes de musictrack,
// exportar tu biblioteca, mandar a la lista o borrar.
// ═══════════════════════════════════════════════════════════

const CHIP_ORIGEN: Record<OrigenCancion, { icono: string; clase: string; texto: string }> = {
  internet: { icono: '🌐', clase: 'bg-sky-500/10 text-sky-600 dark:text-sky-400', texto: 'internet' },
  musictrack: { icono: '📦', clase: 'bg-violet-500/10 text-violet-600 dark:text-violet-400', texto: 'musictrack' },
  archivo: { icono: '📁', clase: 'bg-neutral-500/10 text-neutral-600 dark:text-neutral-300', texto: 'archivo' },
}

export function BibliotecaView({ irA }: { irA: (p: PestannaId) => void }) {
  const { mostrar } = useToast()
  const [canciones, setCanciones] = useState<Cancion[]>([])
  const [cargando, setCargando] = useState(false)
  const [url, setUrl] = useState('')
  const [titulo, setTitulo] = useState('')
  const [artista, setArtista] = useState('')
  const [busqueda, setBusqueda] = useState('')
  const [porBorrar, setPorBorrar] = useState<string | null>(null)
  const [generoFiltro, setGeneroFiltro] = useState<string>('')
  const [importandoNube, setImportandoNube] = useState(false)
  const [progresoNube, setProgresoNube] = useState('')
  const { sesion } = useAuth()
  const inputPaquete = useRef<HTMLInputElement>(null)
  const inputArchivos = useRef<HTMLInputElement>(null)

  const refrescar = () => {
    void listarCanciones().then(setCanciones)
  }
  useEffect(refrescar, [])

  const filtro = busqueda.trim().toLowerCase()
  const filtradas = useMemo(
    () =>
      canciones.filter((c) => {
        const texto = `${c.titulo} ${c.artista} ${c.album} ${c.genero ?? ''}`.toLowerCase()
        return texto.includes(filtro) && (!generoFiltro || (c.genero ?? '') === generoFiltro)
      }),
    [canciones, filtro, generoFiltro],
  )
  const generos = useMemo(() => {
    const cuenta = new Map<string, number>()
    for (const c of canciones) {
      const g = (c.genero ?? '').trim()
      if (g) cuenta.set(g, (cuenta.get(g) ?? 0) + 1)
    }
    return [...cuenta.entries()].sort((a, b) => b[1] - a[1])
  }, [canciones])
  const duracionTotal = useMemo(() => canciones.reduce((s, c) => s + c.duracionSeg, 0), [canciones])
  const enDisco = useMemo(() => canciones.reduce((s, c) => s + c.tamanoBytes, 0), [canciones])

  async function traerDeInternet() {
    if (!url.trim()) {
      mostrar('Pegá la URL del audio', 'info')
      return
    }
    setCargando(true)
    try {
      const c = await descargarDeURL(url, { titulo: titulo || undefined, artista: artista || undefined })
      mostrar(`Agregada: ${c.titulo}`, 'ok')
      setUrl('')
      setTitulo('')
      setArtista('')
      refrescar()
    } catch (err) {
      mostrar(err instanceof Error ? err.message : 'Falló la descarga', 'error', 4500)
    } finally {
      setCargando(false)
    }
  }

  async function traerArchivos(ev: React.ChangeEvent<HTMLInputElement>) {
    const archivos = ev.target.files
    if (!archivos || archivos.length === 0) return
    setCargando(true)
    try {
      let n = 0
      for (const archivo of archivos) {
        const nombre = archivo.name.replace(/\.[a-z0-9]+$/i, '')
        await agregarCancion(archivo, { titulo: nombre, origen: 'archivo' })
        n++
      }
      mostrar(`${n} ${n === 1 ? 'canción agregada' : 'canciones agregadas'}`, 'ok')
      refrescar()
    } catch (err) {
      mostrar(err instanceof Error ? err.message : 'No se pudo agregar', 'error', 4000)
    } finally {
      setCargando(false)
      ev.target.value = ''
    }
  }

  async function traerPaquete(ev: React.ChangeEvent<HTMLInputElement>) {
    const archivo = ev.target.files?.[0]
    if (!archivo) return
    setCargando(true)
    try {
      const agregadas = await importarPaquete(archivo)
      mostrar(`${agregadas.length} canciones llegaron de musictrack`, 'ok', 3200)
      refrescar()
    } catch (err) {
      mostrar(err instanceof Error ? err.message : 'Paquete inválido', 'error', 4500)
    } finally {
      setCargando(false)
      ev.target.value = ''
    }
  }

  async function exportar() {
    if (canciones.length === 0) return
    try {
      const n = await exportarPaquete(canciones.map((c) => c.id))
      mostrar(`${n} canciones exportadas (.wintrack.json)`, 'ok', 3200)
    } catch (err) {
      mostrar(err instanceof Error ? err.message : 'No se pudo exportar', 'error', 4000)
    }
  }

  async function traerDeMusictrack() {
    if (!sesion) {
      mostrar('Ingresá con tu cuenta Google primero (Ajustes)', 'info', 3600)
      return
    }
    vibrar()
    setImportandoNube(true)
    setProgresoNube('Leyendo tu respaldo de musictrack…')
    try {
      const r = await importarDesdeMusictrack(sesion.uid, (p) => {
        if (p.etapa === 'canciones') setProgresoNube(`Bajando ${p.hecho}/${p.total} — ${p.detalle ?? ''}`)
        else if (p.etapa === 'historias') setProgresoNube('Creando las historias de tus sagas…')
        else setProgresoNube('Leyendo tu respaldo de musictrack…')
      })
      refrescar()
      if (r.conError) {
        mostrar(r.conError, 'info', 4500)
      } else {
        const partes: string[] = []
        partes.push(`${r.cancionesNuevas} nuevas`)
        if (r.yaEstaban > 0) partes.push(`${r.yaEstaban} ya estaban`)
        if (r.historias > 0) partes.push(`${r.historias} historias`)
        if (r.sinAudio > 0) partes.push(`${r.sinAudio} sin MP3 en la nube`)
        mostrar(`De musictrack: ${partes.join(' · ')}`, 'ok', 4200)
      }
    } catch (err) {
      mostrar(err instanceof Error ? err.message : 'Falló la importación', 'error', 4000)
    } finally {
      setImportandoNube(false)
      setProgresoNube('')
    }
  }

  function sonarTodo() {
    if (canciones.length === 0) return
    vibrar()
    motor.fijarLista(
      canciones.map((c) => c.id),
      0,
    )
    irA('reproductor')
    mostrar('Sonando toda la biblioteca', 'ok')
  }

  function borrar(id: string) {
    if (porBorrar !== id) {
      setPorBorrar(id)
      window.setTimeout(() => setPorBorrar((p) => (p === id ? null : p)), 3000)
      return
    }
    setPorBorrar(null)
    void borrarCancion(id).then(() => {
      refrescar()
      mostrar('Canción borrada de la biblioteca', 'info')
    })
  }

  return (
    <div className="space-y-4">
      {/* KPIs */}
      <section className="grid grid-cols-3 gap-3">
        <KPI icono={<Play className="h-4 w-4" />} etiqueta="Canciones" valor={String(canciones.length)} detalle="en la biblioteca" />
        <KPI icono={<FileAudio className="h-4 w-4" />} etiqueta="Duración" valor={formatearSegundos(duracionTotal)} detalle="total" />
        <KPI icono={<Download className="h-4 w-4" />} etiqueta="Disco" valor={formatearBytes(enDisco)} detalle="en IndexedDB" />
      </section>

      {/* Descarga por URL */}
      <section className="rounded-2xl border border-neutral-200 bg-white p-4 dark:border-neutral-800 dark:bg-neutral-900">
        <h2 className="mb-3 text-sm font-bold uppercase tracking-wider text-neutral-400">Traer de internet</h2>
        <div className="space-y-2">
          <input
            value={url}
            onChange={(ev) => setUrl(ev.target.value)}
            placeholder="https://…/cancion.mp3"
            inputMode="url"
            className="h-11 w-full rounded-xl border border-neutral-300 bg-transparent px-3 text-sm outline-none placeholder:text-neutral-400 focus:border-acento dark:border-neutral-700"
          />
          <div className="grid grid-cols-2 gap-2">
            <input
              value={titulo}
              onChange={(ev) => setTitulo(ev.target.value)}
              placeholder="Título (opcional)"
              className="h-11 w-full rounded-xl border border-neutral-300 bg-transparent px-3 text-sm outline-none placeholder:text-neutral-400 focus:border-acento dark:border-neutral-700"
            />
            <input
              value={artista}
              onChange={(ev) => setArtista(ev.target.value)}
              placeholder="Artista (opcional)"
              className="h-11 w-full rounded-xl border border-neutral-300 bg-transparent px-3 text-sm outline-none placeholder:text-neutral-400 focus:border-acento dark:border-neutral-700"
            />
          </div>
          <Boton className="w-full" icono={<Download className="h-4 w-4" />} onClick={() => void traerDeInternet()} cargando={cargando}>
            Descargar y agregar
          </Boton>
        </div>
      </section>

      {/* Importar / exportar */}
      <section className="space-y-2">
        {firebaseConfigurado && (
          <Boton
            className="w-full"
            icono={<Cloud className="h-4 w-4" />}
            onClick={() => void traerDeMusictrack()}
            cargando={importandoNube}
            disabled={cargando}
          >
            {importandoNube ? progresoNube || 'Trayendo de musictrack…' : 'Traer de musictrack (nube)'}
          </Boton>
        )}
        {importandoNube && progresoNube && (
          <p className="text-center text-xs text-neutral-400">{progresoNube}</p>
        )}
        <div className="grid grid-cols-3 gap-2">
          <Boton variante="secundario" icono={<FileAudio className="h-4 w-4" />} onClick={() => inputArchivos.current?.click()} disabled={cargando || importandoNube}>
            Archivos
          </Boton>
          <Boton variante="secundario" icono={<Package className="h-4 w-4" />} onClick={() => inputPaquete.current?.click()} disabled={cargando || importandoNube}>
            Paquete
          </Boton>
          <Boton variante="secundario" icono={<Upload className="h-4 w-4" />} onClick={() => void exportar()} disabled={canciones.length === 0 || importandoNube}>
            Exportar
          </Boton>
        </div>
      </section>

      {/* Chips de género (r13) — la clasificación viene de musictrack */}
      {generos.length > 0 && (
        <section className="flex flex-wrap gap-1.5">
          <button
            onClick={() => setGeneroFiltro('')}
            className={`rounded-full px-3 py-1 text-xs font-bold transition-colors ${
              generoFiltro === ''
                ? 'bg-acento text-black'
                : 'bg-neutral-100 text-neutral-500 hover:bg-neutral-200 dark:bg-neutral-800 dark:text-neutral-400 dark:hover:bg-neutral-700'
            }`}
          >
            Todo ({canciones.length})
          </button>
          {generos.map(([g, n]) => (
            <button
              key={g}
              onClick={() => {
                vibrar()
                setGeneroFiltro((prev) => (prev === g ? '' : g))
              }}
              className={`rounded-full px-3 py-1 text-xs font-bold transition-colors ${
                generoFiltro === g
                  ? 'bg-acento text-black'
                  : 'bg-neutral-100 text-neutral-500 hover:bg-neutral-200 dark:bg-neutral-800 dark:text-neutral-400 dark:hover:bg-neutral-700'
              }`}
            >
              {g} ({n})
            </button>
          ))}
        </section>
      )}
      <input ref={inputArchivos} type="file" accept="audio/*" multiple className="hidden" onChange={(ev) => void traerArchivos(ev)} />
      <input ref={inputPaquete} type="file" accept="application/json,.json" className="hidden" onChange={(ev) => void traerPaquete(ev)} />

      {/* Sonar todo */}
      {canciones.length > 0 && (
        <Boton className="w-full" icono={<Play className="h-4 w-4" />} onClick={sonarTodo}>
          Reproducir toda la biblioteca
        </Boton>
      )}

      {/* Buscador */}
      {canciones.length > 0 && (
        <div className="relative">
          <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-neutral-400" />
          <input
            value={busqueda}
            onChange={(ev) => setBusqueda(ev.target.value)}
            placeholder={`Buscar entre ${canciones.length} canciones…`}
            className="h-10 w-full rounded-xl border border-neutral-300 bg-transparent pl-9 pr-3 text-sm outline-none placeholder:text-neutral-400 focus:border-acento dark:border-neutral-700"
          />
        </div>
      )}

      {/* Lista */}
      {canciones.length === 0 ? (
        <EmptyState
          icono={<FileAudio className="h-7 w-7" />}
          titulo="Biblioteca vacía"
          descripcion="Descargá una canción de internet, importá archivos del teléfono o traete un paquete de musictrack."
        />
      ) : filtradas.length === 0 ? (
        <p className="py-6 text-center text-sm text-neutral-400">Nada coincide con «{busqueda}»</p>
      ) : (
        <ol className="space-y-1.5">
          {filtradas.map((c) => {
            const chip = CHIP_ORIGEN[c.origen]
            return (
              <li key={c.id} className="flex items-center gap-2 rounded-xl px-2 py-2 hover:bg-neutral-100 dark:hover:bg-neutral-800/60">
                <button
                  onClick={() => {
                    vibrar()
                    motor.agregarALista([c.id])
                    mostrar(`A la lista: ${c.titulo}`, 'ok', 1500)
                  }}
                  className="flex min-w-0 flex-1 items-center gap-2 text-left"
                  aria-label={`Agregar ${c.titulo} a la lista`}
                >
                  <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-acento/10 text-acento">
                    <Plus className="h-4 w-4" />
                  </span>
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-sm font-semibold text-neutral-900 dark:text-neutral-100">{c.titulo}</span>
                    <span className="block truncate text-xs text-neutral-400">
                      {c.artista || '—'} · {formatearSegundos(c.duracionSeg)} · {c.kbps || '?'} kbps · {formatearBytes(c.tamanoBytes)}
                      {c.genero ? ` · 🎼 ${c.genero}` : ''}
                    </span>
                  </span>
                  <span className={`shrink-0 rounded-full px-2 py-0.5 text-[10px] font-bold ${chip.clase}`}>
                    {chip.icono} {chip.texto}
                  </span>
                </button>
                <button
                  aria-label="Borrar canción"
                  onClick={() => borrar(c.id)}
                  className={`shrink-0 rounded-lg p-1.5 ${porBorrar === c.id ? 'animate-pulse text-red-500' : 'text-neutral-400 hover:text-red-500'}`}
                >
                  {porBorrar === c.id ? '¿?' : <Trash2 className="h-4 w-4" />}
                </button>
              </li>
            )
          })}
        </ol>
      )}
    </div>
  )
}
