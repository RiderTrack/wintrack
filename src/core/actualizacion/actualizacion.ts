import { APP } from '@/data/app'
import { leer, guardar } from '@/core/storage/almacenamiento'
import { NUMERO_BUILD } from '@/core/build'

// ═══════════════════════════════════════════════════════════
// 🔄 ACTUALIZACIÓN — aviso DENTRO de la app (r13).
// Al abrir, pregunta por el último release del repo en GitHub
// (público, la API permite CORS) y compara con la versión del
// build (NUMERO_BUILD, en src/core/build.ts — la CI la estampa
// con el número de release; package.json solo es informativo).
//
// Convención de tags de ESTE repo: wintrack-r9, wintrack-r10…
// → la versión comparable es el NÚMERO después de la r.
// Si hay una más nueva → pantallita al centro «¡Hay una nueva
// versión!» + banner verde arriba (como RiderTrack/musictrack).
// ═══════════════════════════════════════════════════════════

const REPO_GITHUB = 'RiderTrack/wintrack'
const CLAVE_IGNORADA = 'actualizacion_ignorada'
const TIMEOUT_MS = 8000

/** La versión de este binario — la estampa la CI en src/core/build.ts
 *  (número de release r{run_number+8}); localmente es 0. */
export function versionDeBuild(): number {
  return NUMERO_BUILD
}

function numeroDeBuildInterno(): number {
  return NUMERO_BUILD
}

export interface InfoActualizacion {
  /** tag completo (wintrack-r12) */
  tag: string
  /** número comparable (12) */
  numero: number
  /** link directo al APK firmado */
  urlApk: string
  /** notas del release */
  notas: string
  /** fecha de publicación (ISO) */
  fecha: string
}

interface AssetGitHub {
  name?: string
  browser_download_url?: string
}

interface ReleaseGitHub {
  tag_name?: string
  body?: unknown
  published_at?: string
  assets?: AssetGitHub[]
}

/** "wintrack-r12" → 12 (devuelve -1 si el tag no es comparable). */
function numeroDesdeTag(tag: string): number {
  const m = /^wintrack-r(\d+)$/i.exec(tag.trim())
  return m ? Number.parseInt(m[1] ?? '', 10) : -1
}

/** Último release con APK del repo. null si sin internet, rate-limit o sin asset. */
export async function buscarUltimaVersion(): Promise<InfoActualizacion | null> {
  const controlador = new AbortController()
  const temporizador = setTimeout(() => controlador.abort(), TIMEOUT_MS)
  try {
    const r = await fetch(`https://api.github.com/repos/${REPO_GITHUB}/releases/latest`, {
      headers: { Accept: 'application/vnd.github+json' },
      signal: controlador.signal,
    })
    if (!r.ok) return null
    const d = (await r.json()) as ReleaseGitHub
    const apk = (Array.isArray(d.assets) ? d.assets : []).find((a) => a.name?.endsWith('.apk'))
    const numero = d.tag_name ? numeroDesdeTag(d.tag_name) : -1
    if (!d.tag_name || numero < 0 || !apk?.browser_download_url) return null
    return {
      tag: d.tag_name,
      numero,
      urlApk: apk.browser_download_url,
      notas: typeof d.body === 'string' ? d.body : '',
      fecha: d.published_at ?? '',
    }
  } catch {
    return null // sin internet / timeout → silencio
  } finally {
    clearTimeout(temporizador)
  }
}

/** ¿El release es más nuevo que el build instalado? */
export function esMasNueva(info: InfoActualizacion): boolean {
  return info.numero > NUMERO_BUILD
}

/** El usuario pospuso este release: no molestar hasta el próximo. */
export function ignorarVersion(tag: string): void {
  guardar(CLAVE_IGNORADA, tag)
}

/** Tag que el usuario pospuso ('' si nunca). */
export function versionIgnorada(): string {
  return leer<string>(CLAVE_IGNORADA, '')
}

/** Abre el link del APK — en el WebView de Android los dominios
 *  externos abren en el navegador del sistema, que es quien baja
 *  el archivo; en la web abre una pestaña. */
export function abrirDescargaApk(url: string): boolean {
  try {
    window.open(url, '_blank', 'noopener')
    return true
  } catch {
    return false
  }
}

/** No usada directamente — APP.version se mantiene informativo. */
export const VERSION_APP = APP.version
