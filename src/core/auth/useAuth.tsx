import { createContext, useContext, useEffect, useMemo, useState, type ReactNode } from 'react'
import { GoogleAuthProvider, onAuthStateChanged, signInWithCredential, signInWithPopup, signOut, type User } from 'firebase/auth'
import { GoogleAuth } from '@codetrix-studio/capacitor-google-auth'
import { esNativo, inicializarGoogleAuth } from '@/core/natives/plataforma'
import { firebaseConfigurado, obtenerAuth } from '@/services/firebase'
import type { Sesion } from '@/types'

// ═══════════════════════════════════════════════════════════
// 👤 SESIÓN — patrón familia Track:
// • Web: popup de Google (Firebase Auth).
// • Android: plugin nativo @codetrix-studio (necesita el
//   google-services.json en la CI + SHA-1 del keystore en
//   Firebase Console — el workflow generate-keystore te da
//   las huellas).
// • Sin Firebase configurado: modo local, sin sesión (la app
//   funciona igual, solo sin sync en la nube).
// ═══════════════════════════════════════════════════════════

interface CtxAuth {
  sesion: Sesion | null
  cargando: boolean
  loginGoogle: () => Promise<void>
  salir: () => Promise<void>
}

const Ctx = createContext<CtxAuth | null>(null)

function mapearUsuario(u: User): Sesion {
  return {
    uid: u.uid,
    nombre: u.displayName || u.email?.split('@')[0] || 'Usuario',
    foto: u.photoURL || undefined,
    esLocal: false,
  }
}

/**
 * 🌐 r23 — traduce los errores crudos de Google ("Something went
 * wrong", código 10…) a algo humano. El caso más común (10) es
 * que la app todavía no está registrada en el proyecto Firebase
 * con la huella SHA-1 del APK — ver README, sección Firebase.
 */
function traducirErrorGoogle(e: unknown): Error {
  const err = e as { code?: string | number; message?: string }
  const codigo = String(err?.code ?? '')
  if (codigo === '10') {
    return new Error('Google no reconoce la app aún: falta el SHA-1 en Firebase — avisame y te guío')
  }
  if (codigo === '12500' || codigo === '12502') {
    return new Error('El inicio de sesión falló: actualizá Google Play Services desde la Play Store y probá de nuevo')
  }
  if (codigo === '12501') {
    return new Error('Cancelaste el inicio de sesión')
  }
  if (codigo === '12503') {
    return new Error('Sin conexión con Google — revisá tu internet')
  }
  const firebase = String(err?.message ?? '')
  if (firebase.includes('auth/invalid-credential') || firebase.includes('invalid-credential')) {
    return new Error('Google rechazó el token — probablemente falta la huella SHA-1 en Firebase (ver README)')
  }
  if (firebase.includes('auth/network-request-failed')) {
    return new Error('Sin conexión a internet — reintentá')
  }
  return e instanceof Error ? e : new Error('No se pudo iniciar sesión')
}

export function AuthProvider({ children }: { children: ReactNode }) {
  const [sesion, setSesion] = useState<Sesion | null>(null)
  const [cargando, setCargando] = useState(firebaseConfigurado)

  useEffect(() => {
    if (!firebaseConfigurado) return
    const unsubscribe = onAuthStateChanged(obtenerAuth(), (u) => {
      setSesion(u ? mapearUsuario(u) : null)
      setCargando(false)
    })
    return unsubscribe
  }, [])

  async function loginGoogle(): Promise<void> {
    if (!firebaseConfigurado) {
      throw new Error('Firebase sin configurar — completá src/services/firebase.ts')
    }
    try {
      if (esNativo()) {
        // el plugin se inicializa AQUI (lazy), no en el arranque: sin esto
        // el initialize() al abrir la app era una promesa rechazada suelta
        await inicializarGoogleAuth()
        const resultado = await GoogleAuth.signIn()
        const credencial = GoogleAuthProvider.credential(resultado.authentication?.idToken)
        await signInWithCredential(obtenerAuth(), credencial)
      } else {
        await signInWithPopup(obtenerAuth(), new GoogleAuthProvider())
      }
    } catch (e) {
      // 🌐 r23: "Something went wrong" no le dice nada a nadie
      throw traducirErrorGoogle(e)
    }
  }

  async function salir(): Promise<void> {
    if (firebaseConfigurado) await signOut(obtenerAuth())
    try {
      await GoogleAuth.signOut()
    } catch {
      /* web: no aplica */
    }
    setSesion(null)
  }

  const valor = useMemo<CtxAuth>(() => ({ sesion, cargando, loginGoogle, salir }), [sesion, cargando])

  return <Ctx.Provider value={valor}>{children}</Ctx.Provider>
}

export function useAuth(): CtxAuth {
  const ctx = useContext(Ctx)
  if (!ctx) throw new Error('useAuth debe usarse dentro de <AuthProvider>')
  return ctx
}
