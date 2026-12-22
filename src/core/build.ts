// ═══════════════════════════════════════════════════════════
// 🏷️ BUILD — la versión de ESTE binario.
// La CI la sobreescribe en cada build (paso «Stamp build» del
// workflow: escribe acá el número de release r{run_number+8}).
// Localmente (npm run dev / lint) vale 0 → el aviso de
// actualización no molesta en desarrollo.
// ═══════════════════════════════════════════════════════════

/** Número de release de este build (r13 → 13). 0 = local. */
export const NUMERO_BUILD = 0
