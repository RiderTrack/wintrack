import { useEffect, useRef, useState } from 'react'
import { Activity, BarChart3 } from 'lucide-react'
import { motor } from '@/core/audio/motor'

// ═══════════════════════════════════════════════════════════
// 📈 VISUALIZADOR — el corazón visual de Winamp. Dos modos
// como el clásico: barras de espectro (con picos que caen) y
// osciloscopio. Se dibuja en canvas con requestAnimationFrame
// leyendo el AnalyserNode del motor (aparece con el primer
// play). Tocá el canvas para cambiar de modo, como en el
// Winamp de verdad.
// ═══════════════════════════════════════════════════════════

type Modo = 'barras' | 'onda'

const N_BARRAS = 28

export function Visualizador({ alto = 148 }: { alto?: number }) {
  const lienzo = useRef<HTMLCanvasElement>(null)
  const [modo, setModo] = useState<Modo>('barras')
  const modoRef = useRef<Modo>('barras')

  useEffect(() => {
    modoRef.current = modo
  }, [modo])

  useEffect(() => {
    let raf = 0
    const picos = new Array<number>(N_BARRAS).fill(0)

    function dibujar() {
      raf = requestAnimationFrame(dibujar)
      const cv = lienzo.current
      if (!cv) return
      const ctx = cv.getContext('2d')
      if (!ctx) return

      const dpr = window.devicePixelRatio || 1
      const ancho = cv.clientWidth
      const altoPx = cv.clientHeight
      if (ancho === 0 || altoPx === 0) return
      if (cv.width !== Math.round(ancho * dpr) || cv.height !== Math.round(altoPx * dpr)) {
        cv.width = Math.round(ancho * dpr)
        cv.height = Math.round(altoPx * dpr)
      }
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0)
      ctx.clearRect(0, 0, ancho, altoPx)

      const analizador = motor.obtenerAnalizador()
      if (!analizador) {
        // dormido: línea tenue al medio
        ctx.fillStyle = 'rgba(158,240,26,.25)'
        ctx.fillRect(0, altoPx / 2 - 1, ancho, 2)
        return
      }

      if (modoRef.current === 'barras') {
        const datos = new Uint8Array(analizador.frequencyBinCount)
        analizador.getByteFrequencyData(datos)
        const paso = Math.max(1, Math.floor(datos.length / N_BARRAS))
        const anchoBarra = ancho / N_BARRAS
        const hueco = anchoBarra * 0.28
        const relleno = ctx.createLinearGradient(0, altoPx, 0, 0)
        relleno.addColorStop(0, '#9ef01a')
        relleno.addColorStop(0.55, '#facc15')
        relleno.addColorStop(1, '#f97316')
        ctx.fillStyle = relleno
        for (let i = 0; i < N_BARRAS; i++) {
          let maximo = 0
          for (let j = i * paso; j < (i + 1) * paso && j < datos.length; j++) {
            if (datos[j] > maximo) maximo = datos[j]
          }
          const v = maximo / 255
          picos[i] = Math.max(v, picos[i] - 0.022)
          const h = v * (altoPx - 6)
          if (h > 0) ctx.fillRect(i * anchoBarra + hueco / 2, altoPx - h, anchoBarra - hueco, h)
        }
        // picos que caen — la marca del Winamp clásico
        ctx.fillStyle = '#fde047'
        for (let i = 0; i < N_BARRAS; i++) {
          if (picos[i] > 0.02) {
            const y = Math.max(0, altoPx - picos[i] * (altoPx - 6) - 3)
            ctx.fillRect(i * anchoBarra + hueco / 2, y, anchoBarra - hueco, 2)
          }
        }
      } else {
        const datos = new Uint8Array(analizador.fftSize)
        analizador.getByteTimeDomainData(datos)
        ctx.strokeStyle = '#9ef01a'
        ctx.lineWidth = 2
        ctx.shadowColor = 'rgba(158,240,26,.8)'
        ctx.shadowBlur = 6
        ctx.beginPath()
        const pasoX = ancho / (datos.length - 1)
        for (let i = 0; i < datos.length; i++) {
          const y = (datos[i] / 255) * altoPx
          if (i === 0) ctx.moveTo(0, y)
          else ctx.lineTo(i * pasoX, y)
        }
        ctx.stroke()
        ctx.shadowBlur = 0
      }
    }

    raf = requestAnimationFrame(dibujar)
    return () => cancelAnimationFrame(raf)
  }, [])

  return (
    <div className="overflow-hidden rounded-2xl border border-neutral-800 bg-[#050704]">
      <canvas
        ref={lienzo}
        onClick={() => setModo((m) => (m === 'barras' ? 'onda' : 'barras'))}
        className="block w-full cursor-pointer"
        style={{ height: alto }}
        aria-label="Visualizador — tocá para cambiar de modo"
      />
      <button
        onClick={() => setModo((m) => (m === 'barras' ? 'onda' : 'barras'))}
        className="flex w-full items-center justify-center gap-1.5 border-t border-neutral-800 py-1.5 text-[10px] font-bold uppercase tracking-wider text-neutral-500 transition-colors hover:text-acento"
      >
        {modo === 'barras' ? <BarChart3 className="h-3 w-3" /> : <Activity className="h-3 w-3" />}
        {modo === 'barras' ? 'Barras — tocá para onda' : 'Onda — tocá para barras'}
      </button>
    </div>
  )
}
