// ═══════════════════════════════════════════════════════════
// 🔢 FORMATO — helpers de presentación para toda la UI.
// ═══════════════════════════════════════════════════════════

/** Segundos → "m:ss" (o "h:mm:ss" si pasa de una hora) */
export function formatearSegundos(seg: number): string {
  if (!isFinite(seg) || seg < 0) seg = 0
  const total = Math.floor(seg)
  const h = Math.floor(total / 3600)
  const m = Math.floor((total % 3600) / 60)
  const s = total % 60
  const dos = (n: number) => String(n).padStart(2, '0')
  return h > 0 ? `${h}:${dos(m)}:${dos(s)}` : `${m}:${dos(s)}`
}

/** Bytes legibles: 4.2 MB, 1.1 GB… */
export function formatearBytes(bytes: number): string {
  if (!isFinite(bytes) || bytes <= 0) return '0 B'
  const unidades = ['B', 'KB', 'MB', 'GB']
  const i = Math.min(unidades.length - 1, Math.floor(Math.log(bytes) / Math.log(1024)))
  const valor = bytes / Math.pow(1024, i)
  return `${valor >= 100 ? Math.round(valor) : valor.toFixed(1)} ${unidades[i]}`
}

/** Fecha corta tipo "3 mar 2025" */
export function formatearFecha(ts: number): string {
  return new Date(ts).toLocaleDateString('es-PE', { day: 'numeric', month: 'short', year: 'numeric' })
}
