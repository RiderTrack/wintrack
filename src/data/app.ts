// ═══════════════════════════════════════════════════════════
// 🧱 IDENTIDAD DE LA APP — única fuente de verdad.
//
// Nacida del esqueleto TrackStack (familia Track) — desde
// dic 2026 vive en su propio repo: RiderTrack/wintrack.
//
// prefijoClaves: TODAS las claves de localStorage llevan este
// prefijo (`wintrack_ajustes`, `wintrack_lista`…). Así el
// respaldo, la sync en la nube y la migración entre versiones
// quedan aisladas por app (patrón wallettrack_* de WalletTrack).
// ═══════════════════════════════════════════════════════════

export interface IdentidadApp {
  nombre: string
  id: string
  version: string
  prefijoClaves: string
  acento: string
  descripcion: string
}

export const APP: IdentidadApp = {
  nombre: 'WinTrack',
  id: 'com.wintrack.app',
  version: '1.0.0',
  prefijoClaves: 'wintrack',
  acento: '#9ef01a',
  descripcion:
    'Reproductor estilo Winamp con historias por capítulos — biblioteca IndexedDB, descargas de internet, ecualizador de 10 bandas, visualizador y puente con musictrack.',
}
