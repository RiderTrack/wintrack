import { useEffect, useState } from 'react'
import { motor, type EstadoMotor } from './motor'

// ═══════════════════════════════════════════════════════════
// 🔌 HOOK — conectá cualquier vista al motor:
//   const estado = useMotorEstado()
// Se re-renderiza con cada timeupdate/play/pause/ended.
// ═══════════════════════════════════════════════════════════

export function useMotorEstado(): EstadoMotor {
  const [estado, setEstado] = useState<EstadoMotor>(() => motor.estado())
  useEffect(() => motor.suscribir(setEstado), [])
  return estado
}
