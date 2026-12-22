import { leer, guardar } from '@/core/storage/almacenamiento'
import { FRECUENCIAS_EQ, PRESETS, leerEQ, guardarEQ, type EstadoEQ } from './ecualizador'
import { obtenerBlob, obtenerCancion } from './biblioteca'
import type { Cancion, ModoRepetir } from '@/types'

// ═══════════════════════════════════════════════════════════
// 🎛️ MOTOR — el corazón de WinTrack.
// <audio> para reproducir + AudioContext (Web Audio) para todo
// lo demás: ecualizador de 10 bandas, preamp, balance y el
// analizador que alimenta el visor. Singleton: una sola lista
// suena a la vez, como el Winamp de verdad.
//
// Cadena: <audio> → preamp → 10 BiquadFilters → StereoPanner
//         → Analyser → bocinas
// ═══════════════════════════════════════════════════════════

export interface EstadoMotor {
  idCancion: string | null
  titulo: string
  artista: string
  reproduciendo: boolean
  cargando: boolean
  posicionSeg: number
  duracionSeg: number
  indice: number
  totalLista: number
  volumen: number
  balance: number
  aleatorio: boolean
  repetir: ModoRepetir
  /** 🎲 r22: nombre del preset de EQ activo ('' si Personalizado). */
  presetEq: string
  kbps: number
  khz: number
  error: string | null
}

const CLAVE_LISTA = 'lista'

type Suscriptor = (estado: EstadoMotor) => void

/** dB → factor lineal (para el GainNode del preamp) */
function dbALineal(db: number): number {
  return Math.pow(10, db / 20)
}

class MotorAudio {
  private audio = new Audio()
  private ctx: AudioContext | null = null
  private nodoPreamp: GainNode | null = null
  private nodosBandas: BiquadFilterNode[] = []
  private nodoBalance: StereoPannerNode | null = null
  private analizador: AnalyserNode | null = null
  private urlActual: string | null = null

  private lista: string[] = leer<string[]>(CLAVE_LISTA, [])
  private indice = -1
  private meta: Cancion | null = null
  private eq: EstadoEQ = leerEQ()
  private aleatorio = false
  private repetir: ModoRepetir = 'off'
  private error: string | null = null
  private cargando = false
  private suscriptores = new Set<Suscriptor>()

  constructor() {
    this.audio.preload = 'auto'
    this.audio.volume = 0.8
    this.audio.addEventListener('timeupdate', () => this.notificar())
    this.audio.addEventListener('loadedmetadata', () => this.notificar())
    this.audio.addEventListener('play', () => this.notificar())
    this.audio.addEventListener('pause', () => this.notificar())
    this.audio.addEventListener('ended', () => this.alTerminar())
    this.audio.addEventListener('error', () => {
      if (this.audio.src) {
        this.error = 'No se pudo reproducir esta canción'
        this.notificar()
      }
    })
  }

  // ── Suscripción (la usa useMotorEstado) ─────────────────

  suscribir(cb: Suscriptor): () => void {
    this.suscriptores.add(cb)
    cb(this.estado())
    return () => this.suscriptores.delete(cb)
  }

  estado(): EstadoMotor {
    return {
      idCancion: this.indice >= 0 ? (this.lista[this.indice] ?? null) : null,
      titulo: this.meta?.titulo ?? 'Nada en la lista',
      artista: this.meta?.artista ?? '',
      reproduciendo: !this.audio.paused && !!this.audio.src,
      cargando: this.cargando,
      posicionSeg: this.audio.currentTime || 0,
      duracionSeg: isFinite(this.audio.duration) ? this.audio.duration : 0,
      indice: this.indice,
      totalLista: this.lista.length,
      volumen: Math.round(this.audio.volume * 100),
      balance: this.nodoBalance ? Math.round(this.nodoBalance.pan.value * 100) : 0,
      aleatorio: this.aleatorio,
      repetir: this.repetir,
      presetEq: this.presetActivo(),
      kbps: this.meta?.kbps ?? 0,
      khz: this.ctx ? Math.round(this.ctx.sampleRate / 1000) : 0,
      error: this.error,
    }
  }

  private notificar(): void {
    const e = this.estado()
    for (const cb of this.suscriptores) cb(e)
  }

  limpiarError(): void {
    this.error = null
    this.notificar()
  }

  obtenerAnalizador(): AnalyserNode | null {
    return this.analizador
  }

  obtenerLista(): string[] {
    return [...this.lista]
  }

  // ── Grafo de Web Audio (se arma con el primer play) ─────

  private asegurarGrafo(): void {
    if (this.ctx) return
    const AC =
      window.AudioContext ??
      (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext
    if (!AC) return // navegador sin Web Audio: suena plano, sin EQ ni visor

    const ctx = new AC()
    const fuente = ctx.createMediaElementSource(this.audio)
    const preamp = ctx.createGain()
    const bandas = FRECUENCIAS_EQ.map((frecuencia, i) => {
      const filtro = ctx.createBiquadFilter()
      filtro.type = frecuencia >= 12000 ? 'highshelf' : 'peaking'
      filtro.frequency.value = frecuencia
      filtro.Q.value = 1
      filtro.gain.value = this.eq.activo ? this.eq.bandas[i] : 0
      return filtro
    })
    const balance =
      typeof ctx.createStereoPanner === 'function' ? ctx.createStereoPanner() : null
    const analizador = ctx.createAnalyser()
    analizador.fftSize = 512
    analizador.smoothingTimeConstant = 0.75

    // <audio> → preamp → bandas… → balance → analizador → salida
    fuente.connect(preamp)
    let ultimo: AudioNode = preamp
    for (const filtro of bandas) {
      ultimo.connect(filtro)
      ultimo = filtro
    }
    if (balance) {
      ultimo.connect(balance)
      ultimo = balance
    }
    ultimo.connect(analizador)
    analizador.connect(ctx.destination)

    preamp.gain.value = this.eq.activo ? dbALineal(this.eq.preamp) : 1

    this.ctx = ctx
    this.nodoPreamp = preamp
    this.nodosBandas = bandas
    this.nodoBalance = balance
    this.analizador = analizador
  }

  // ── Reproducción ───────────────────────────────────────

  async reproducir(): Promise<void> {
    if (this.lista.length === 0) return
    if (this.indice < 0 || !this.audio.src) {
      await this.reproducirEn(0)
      return
    }
    this.asegurarGrafo()
    if (this.ctx?.state === 'suspended') await this.ctx.resume()
    try {
      await this.audio.play()
      this.error = null
    } catch (e) {
      this.error = e instanceof Error ? e.message : 'No se pudo reproducir'
    }
    this.notificar()
  }

  pausar(): void {
    this.audio.pause()
  }

  detener(): void {
    this.audio.pause()
    this.audio.currentTime = 0
    this.notificar()
  }

  async reproducirEn(indice: number): Promise<void> {
    if (this.lista.length === 0) return
    const i = ((indice % this.lista.length) + this.lista.length) % this.lista.length
    this.indice = i
    await this.cargarActual()
  }

  siguiente(): void {
    if (this.lista.length === 0) return
    if (this.aleatorio && this.lista.length > 1) {
      let n = this.indice
      while (n === this.indice) n = Math.floor(Math.random() * this.lista.length)
      void this.reproducirEn(n)
      return
    }
    if (this.indice >= this.lista.length - 1) {
      if (this.repetir === 'todo') void this.reproducirEn(0)
      else this.detener()
      return
    }
    void this.reproducirEn(this.indice + 1)
  }

  anterior(): void {
    if (this.lista.length === 0) return
    if (this.audio.currentTime > 3) {
      this.audio.currentTime = 0
      this.notificar()
      return
    }
    if (this.indice <= 0) {
      if (this.repetir === 'todo') void this.reproducirEn(this.lista.length - 1)
      else {
        this.audio.currentTime = 0
        this.notificar()
      }
      return
    }
    void this.reproducirEn(this.indice - 1)
  }

  private async cargarActual(): Promise<void> {
    const id = this.lista[this.indice]
    if (!id) return
    this.cargando = true
    this.error = null
    this.notificar()
    try {
      this.meta = await obtenerCancion(id)
      const blob = await obtenerBlob(id)
      if (!blob) throw new Error('La canción no está en la biblioteca (¿la borraste?)')
      if (this.urlActual) URL.revokeObjectURL(this.urlActual)
      this.urlActual = URL.createObjectURL(blob)
      this.audio.src = this.urlActual
      this.asegurarGrafo()
      if (this.ctx?.state === 'suspended') await this.ctx.resume()
      await this.audio.play()
    } catch (e) {
      this.error = e instanceof Error ? e.message : 'No se pudo reproducir'
    } finally {
      this.cargando = false
      this.notificar()
    }
  }

  private alTerminar(): void {
    if (this.repetir === 'uno') {
      this.audio.currentTime = 0
      void this.audio.play()
      return
    }
    this.siguiente()
  }

  buscar(seg: number): void {
    if (!isFinite(seg) || seg < 0) return
    const duracion = isFinite(this.audio.duration) ? this.audio.duration : 0
    this.audio.currentTime = duracion > 0 ? Math.min(seg, duracion) : seg
    this.notificar()
  }

  fijarVolumen(v: number): void {
    this.audio.volume = Math.min(1, Math.max(0, v / 100))
    this.notificar()
  }

  fijarBalance(b: number): void {
    if (this.nodoBalance) this.nodoBalance.pan.value = Math.min(1, Math.max(-1, b / 100))
    this.notificar()
  }

  alternarAleatorio(): void {
    this.aleatorio = !this.aleatorio
    this.notificar()
  }

  ciclarRepetir(): void {
    this.repetir = this.repetir === 'off' ? 'todo' : this.repetir === 'todo' ? 'uno' : 'off'
    this.notificar()
  }

  // ── Playlist ───────────────────────────────────────────

  fijarLista(ids: string[], indiceInicial?: number): void {
    this.lista = [...ids]
    guardar(CLAVE_LISTA, this.lista)
    if (typeof indiceInicial === 'number' && this.lista.length > 0) {
      void this.reproducirEn(indiceInicial)
    } else {
      this.reiniciarAudio()
      this.notificar()
    }
  }

  agregarALista(ids: string[]): void {
    if (ids.length === 0) return
    this.lista.push(...ids)
    guardar(CLAVE_LISTA, this.lista)
    this.notificar()
  }

  quitarDeLista(posicion: number): void {
    const eraLaActual = posicion === this.indice
    this.lista.splice(posicion, 1)
    if (posicion < this.indice) this.indice -= 1
    if (eraLaActual) {
      this.reiniciarAudio()
      this.meta = null
      this.indice = Math.min(posicion, this.lista.length - 1)
      if (this.lista.length === 0) this.indice = -1
    }
    guardar(CLAVE_LISTA, this.lista)
    this.notificar()
  }

  moverEnLista(desde: number, hasta: number): void {
    if (desde === hasta || desde < 0 || desde >= this.lista.length) return
    const limite = Math.max(0, Math.min(this.lista.length - 1, hasta))
    const [id] = this.lista.splice(desde, 1)
    this.lista.splice(limite, 0, id)
    if (this.indice === desde) this.indice = limite
    else if (desde < this.indice && limite >= this.indice) this.indice -= 1
    else if (desde > this.indice && limite <= this.indice) this.indice += 1
    guardar(CLAVE_LISTA, this.lista)
    this.notificar()
  }

  limpiarLista(): void {
    this.fijarLista([])
  }

  private reiniciarAudio(): void {
    this.audio.pause()
    this.audio.removeAttribute('src')
    this.audio.load()
  }

  // ── Ecualizador ────────────────────────────────────────

  obtenerEQ(): EstadoEQ {
    return { activo: this.eq.activo, preamp: this.eq.preamp, bandas: [...this.eq.bandas] }
  }

  fijarEQActivo(activo: boolean): void {
    this.eq.activo = activo
    guardarEQ(this.eq)
    this.aplicarEQ()
  }

  fijarPreamp(db: number): void {
    this.eq.preamp = db
    guardarEQ(this.eq)
    if (this.nodoPreamp) this.nodoPreamp.gain.value = this.eq.activo ? dbALineal(db) : 1
  }

  fijarEQ(banda: number, db: number): void {
    this.eq.bandas[banda] = db
    guardarEQ(this.eq)
    if (this.nodosBandas[banda]) this.nodosBandas[banda].gain.value = this.eq.activo ? db : 0
  }

  aplicarPreset(bandas: number[]): void {
    this.eq.bandas = FRECUENCIAS_EQ.map((_, i) => bandas[i] ?? 0)
    guardarEQ(this.eq)
    this.aplicarEQ()
    this.notificar()
  }

  /** 🎲 r22: ¿las bandas actuales coinciden con algún preset? ('' = no) */
  private presetActivo(): string {
    for (const [nombre, bandas] of Object.entries(PRESETS)) {
      if (
        this.eq.bandas.length === bandas.length &&
        this.eq.bandas.every((v, i) => Math.abs(v - bandas[i]) < 0.01)
      ) {
        return nombre
      }
    }
    return ''
  }

  /** 🎲 r22: aplica un preset POR NOMBRE (ficha de la burbujita). */
  fijarPresetEq(nombre: string): void {
    if (!(nombre in PRESETS)) return
    this.aplicarPreset(PRESETS[nombre])
  }

  /**
   * 🎲 r22: cicla presets para los ◄ ► del panel de la burbuja.
   * Desde '' (Personalizado) o un preset salta al vecino en la
   * dirección dada; la lista es la MISMA que el selector de la
   * vista (PRESETS de ecualizador.ts).
   */
  ciclarPresetEq(direccion: number): void {
    const nombres = Object.keys(PRESETS)
    if (nombres.length === 0) return
    const actual = this.presetActivo()
    const i = actual ? nombres.indexOf(actual) : -1
    // desde Personalizado entramos por Plano (el primero)
    const siguiente = i < 0 ? (direccion >= 0 ? 0 : nombres.length - 1) : (i + direccion + nombres.length) % nombres.length
    this.aplicarPreset(PRESETS[nombres[siguiente]])
  }

  private aplicarEQ(): void {
    if (this.nodoPreamp) this.nodoPreamp.gain.value = this.eq.activo ? dbALineal(this.eq.preamp) : 1
    this.nodosBandas.forEach((filtro, i) => {
      filtro.gain.value = this.eq.activo ? this.eq.bandas[i] : 0
    })
  }
}

/** El único motor de la app — importalo donde lo necesites */
export const motor = new MotorAudio()
