import { useEffect, useState } from 'react'
import { TemaProvider } from '@/core/theme/TemaProvider'
import { AuthProvider } from '@/core/auth/useAuth'
import { ToastProvider } from '@/components/ui/Toast'
import { Header } from '@/components/layout/Header'
import { BottomNav } from '@/components/layout/BottomNav'
import { MiniReproductor } from '@/components/reproductor/MiniReproductor'
import { DashboardView } from '@/views/DashboardView'
import { ReproductorView } from '@/views/ReproductorView'
import { PlaylistView } from '@/views/PlaylistView'
import { HistoriasView } from '@/views/HistoriasView'
import { BibliotecaView } from '@/views/BibliotecaView'
import { AjustesView } from '@/views/AjustesView'
import { arranqueNativo } from '@/core/natives/plataforma'
import { iniciarSesionMedia } from '@/core/audio/sesionMedia'
import { BannerActualizacion } from '@/components/actualizacion/BannerActualizacion'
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
    // arranque a prueba de fallos: nada de acá puede tumbar la app.
    // OJO: acá NUNCA se piden permisos en el arranque (ni notificaciones
    // ni nada) — pedir un permiso al abrir crasheaba la app en Android
    // al concederlo (r10 y anteriores). Las apps de la familia que
    // funcionan (ridertrack-v2, musictrack) no piden permisos al abrir.
    arranqueNativo().catch((e) => console.warn('[arranque] nativo:', e))
    // 📻 sesión de medios: notificación con play/pausa/next y la música
    // viva al abrir otras apps (r13). Web-safe: si no existe, silencio.
    iniciarSesionMedia().catch((e) => console.warn('[arranque] media:', e))
  }, [])

  return (
    <div className="flex min-h-screen flex-col bg-neutral-50 text-neutral-900 dark:bg-neutral-950 dark:text-neutral-100">
      <BannerActualizacion />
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
      {/* 🎯 mini-reproductor flotante (r18): pastilla sobre la barra
          mientras suena y no estás en Tocar/Lista (patrón YT Music) */}
      <MiniReproductor pestanna={pestanna} irA={setPestanna} />
    </div>
  )
}
