import { useRef, useState } from 'react'

// ═══════════════════════════════════════════════════════════
// 🎚️ DESLIZADOR VERTICAL — al estilo del EQ de Winamp.
// Puntero directo (funciona igual en WebView Android, iOS y
// desktop) + teclado (↑↓ ±paso). Sin <input range> rotado ni
// hacks de vendor. El valor viaja del min (abajo) al max
// (arriba), con línea de centro para dB.
// ═══════════════════════════════════════════════════════════

interface Props {
  valor: number
  min: number
  max: number
  paso?: number
  alCambiar: (v: number) => void
  etiqueta: string
  altura?: number
}

export function DeslizadorV({ valor, min, max, paso = 1, alCambiar, etiqueta, altura = 116 }: Props) {
  const ref = useRef<HTMLDivElement>(null)
  const [arrastrando, setArrastrando] = useState(false)
  const rango = max - min
  const pct = rango === 0 ? 0 : (valor - min) / rango

  function valorDesde(clientY: number): number {
    const caja = ref.current?.getBoundingClientRect()
    if (!caja) return valor
    const y = Math.min(caja.bottom, Math.max(caja.top, clientY))
    const bruto = min + ((caja.bottom - y) / caja.height) * rango
    const escalonado = Math.round(bruto / paso) * paso
    return Math.min(max, Math.max(min, escalonado))
  }

  function mover(e: React.PointerEvent<HTMLDivElement>) {
    alCambiar(valorDesde(e.clientY))
  }

  function tecla(e: React.KeyboardEvent<HTMLDivElement>) {
    if (e.key === 'ArrowUp' || e.key === 'ArrowRight') {
      e.preventDefault()
      alCambiar(Math.min(max, valor + paso))
    } else if (e.key === 'ArrowDown' || e.key === 'ArrowLeft') {
      e.preventDefault()
      alCambiar(Math.max(min, valor - paso))
    }
  }

  return (
    <div className="flex select-none flex-col items-center gap-1.5">
      <div
        ref={ref}
        role="slider"
        tabIndex={0}
        aria-label={etiqueta}
        aria-valuemin={min}
        aria-valuemax={max}
        aria-valuenow={valor}
        onKeyDown={tecla}
        onPointerDown={(e) => {
          e.currentTarget.setPointerCapture(e.pointerId)
          setArrastrando(true)
          mover(e)
        }}
        onPointerMove={(e) => {
          if (arrastrando) mover(e)
        }}
        onPointerUp={() => setArrastrando(false)}
        onPointerCancel={() => setArrastrando(false)}
        className="relative w-5 cursor-ns-resize touch-none rounded-full border border-neutral-700 bg-neutral-950 focus:outline-none focus-visible:ring-2 focus-visible:ring-acento"
        style={{ height: altura }}
      >
        {/* línea del centro (0 dB) */}
        <span className="absolute inset-x-1 top-1/2 h-px -translate-y-1/2 bg-neutral-700" />
        {/* cursor */}
        <span
          className={`absolute inset-x-0.5 h-2 rounded-full transition-colors ${
            arrastrando ? 'bg-white' : 'bg-acento'
          }`}
          style={{ top: `${((1 - pct) * (altura - 8)).toFixed(1)}px` }}
        />
      </div>
      <span className="text-[9px] font-semibold tabular-nums text-neutral-400">{etiqueta}</span>
    </div>
  )
}
