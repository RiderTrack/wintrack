import { useEffect, useState } from 'react'
import { MousePointerClick, ShieldAlert } from 'lucide-react'
import { esNativo, vibrar } from '@/core/natives/plataforma'
import { permisoBurbuja, abrirAjustesBurbuja } from '@/core/audio/burbuja'
import { useMotorEstado } from '@/core/audio/useMotor'
import { Boton } from '@/components/ui/Boton'
import { useToast } from '@/components/ui/Toast'

// ═══════════════════════════════════════════════════════════
// 🫧 r19 — AVISO DE PERMISO PARA LA BURBUJITA ♪ (port del
// PermisoBurbuja de PowerTrack v1.0.8): mientras la música
// suena y falta el permiso «Mostrar sobre otras apps», este
// cartel amarillo aparece solo en la pestaña Tocar. Con el
// permiso, la bolita verde ♪ flota sobre la app en uso y al
// tocarla abre WinTrack — igual que la burbujita ON de
// PowerTrack, pero para la música.
// ═══════════════════════════════════════════════════════════

export function PermisoBurbuja() {
  const { mostrar } = useToast()
  const nativo = esNativo()
  const e = useMotorEstado()
  const [falta, setFalta] = useState(false)

  // latido + re-chequeo al volver de los ajustes (igual que PowerTrack)
  useEffect(() => {
    if (!nativo) return
    const chequear = () => {
      void permisoBurbuja().then((ok) => setFalta(!ok))
    }
    chequear()
    const t = window.setInterval(chequear, 4000)
    document.addEventListener('visibilitychange', chequear)
    return () => {
      window.clearInterval(t)
      document.removeEventListener('visibilitychange', chequear)
    }
  }, [nativo])

  // sin música cargada no hace falta molestar (igual que PowerTrack,
  // que solo avisa cuando el vigilante corre)
  if (!nativo || !falta || !e.idCancion) return null

  async function pedir() {
    vibrar('ligera')
    const ok = await abrirAjudtesSeguro()
    if (!ok) {
      mostrar('No pude abrir el ajuste — buscá «Mostrar sobre otras apps»', 'error', 4000)
      return
    }
    mostrar('Activá «Permitir mostrar sobre otras apps» para WinTrack', 'info', 5000)
  }

  async function abrirAjudtesSeguro(): Promise<boolean> {
    try {
      return await abrirAjustesBurbuja()
    } catch {
      return false
    }
  }

  return (
    <div className="rounded-2xl border border-amber-400/40 bg-amber-400/10 p-4 text-xs leading-relaxed text-amber-700 dark:text-amber-300">
      <div className="flex items-start gap-2">
        <ShieldAlert className="mt-0.5 h-4 w-4 shrink-0" />
        <div className="min-w-0">
          <p>
            <b>Un permisito más para la burbujita ♪</b> — para que la bolita verde flote{' '}
            <b>sobre las otras apps</b> mientras escuchás (como la de PowerTrack 🟢), Android pide
            activar <b>«Mostrar sobre otras apps»</b> — <b>una sola vez</b>. La burbujita se arrastra
            con el dedo y al tocarla abre WinTrack.
          </p>
          <p className="mt-1 flex items-center gap-1 text-[11px] opacity-80">
            <MousePointerClick className="h-3 w-3" /> sin el permiso la música suena igual, solo no
            hay bolita.
          </p>
          <Boton variante="primario" tamano="sm" className="mt-2 w-full" onClick={() => void pedir()}>
            Permitir burbujita (una sola vez)
          </Boton>
        </div>
      </div>
    </div>
  )
}
