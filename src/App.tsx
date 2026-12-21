import { useEffect, useState } from 'react'
import { TemaProvider } from '@/core/theme/TemaProvider'
import { AuthProvider } from '@/core/auth/useAuth'
import { ToastProvider } from '@/components/ui/Toast'
import { Header } from '@/components/layout/Header'
import { BottomNav } from '@/components/layout/BottomNav'
import { DashboardView } from '@/views/DashboardView'
import { ReproductorView } from '@/views/ReproductorView'
import { PlaylistView } from '@/views/PlaylistView'
import { HistoriasView } from '@/views/HistoriasView'
import { BibliotecaView } from '@/views/BibliotecaView'
import { AjustesView } from '@/views/AjustesView'
import { arranqueNativo } from '@/core/natives/plataforma'
import { pedirPermisoNotificaciones } from '@/core/notificaciones/notificaciones'
import type { PestannaId } from '@/types'

// ═══════════════════════════════════════════════════════════
// 🎵 Orquestador WinTrack — mismo patrón del esqueleto:
// providers → pestañas + toasts + arranque nativo.
// La pestaña "playlist" no vive en la barra inferior: se abre
// desde el reproductor o desde el inicio (irA('playlist')).
// ═══════════════════════════════════════════════════════════

export default function App() {
  return (
    <TemaProvider>
      <AuthProvider>
        <ToastProvider>
          <Contenido />
        </ToastProvider>
      </AuthProvider>
    </TemaProvider>
  )
}

function Contenido() {
  const [pestanna, setPestanna] = useState<PestannaId>('inicio')

  useEffect(() => {
    // arranque a prueba de fallos: nada de acá puede tumbar la app
    arranqueNativo().catch((e) => console.warn('[arranque] nativo:', e))
    pedirPermisoNotificaciones().catch((e) => console.warn('[arranque] permisos:', e))
  }, [])

  return (
    <div className="flex min-h-screen flex-col bg-neutral-50 text-neutral-900 dark:bg-neutral-950 dark:text-neutral-100">
      <Header />
      <main className="mx-auto w-full max-w-2xl flex-1 px-4 pb-28 pt-5">
        {pestanna === 'inicio' && <DashboardView irA={setPestanna} />}
        {pestanna === 'reproductor' && <ReproductorView irA={setPestanna} />}
        {pestanna === 'playlist' && <PlaylistView irA={setPestanna} />}
        {pestanna === 'historias' && <HistoriasView irA={setPestanna} />}
        {pestanna === 'biblioteca' && <BibliotecaView irA={setPestanna} />}
        {pestanna === 'ajustes' && <AjustesView />}
      </main>
      <BottomNav activa={pestanna} alCambiar={setPestanna} />
    </div>
  )
}
