// ═══════════════════════════════════════════════════════════
// ☁️ FIREBASE — pegá acá las claves de TU proyecto (las mismas
// que usan tus otras apps Track).
//
// • Sin claves → la app funciona 100% LOCAL: login y sync en la
//   nube quedan deshabilitados (con aviso amable en la UI).
// • Para Android además: guardá el google-services.json en el
//   secret GOOGLE_SERVICES_JSON de GitHub y la CI lo inyecta
//   sola (ver README, sección Firebase).
// ═══════════════════════════════════════════════════════════

import { getApps, initializeApp, type FirebaseApp } from 'firebase/app'
import { getAuth, type Auth } from 'firebase/auth'
import { getFirestore, type Firestore } from 'firebase/firestore'
import { getStorage, type FirebaseStorage } from 'firebase/storage'

// r13 — el MISMO proyecto de musictrack: WinTrack lee el respaldo
// de musictrack en la nube (sus canciones con estilo + sus sagas)
// con la misma cuenta Google. Cliente web = el del APK de
// musictrack (extraído de su resources.arsc).
const configFirebase = {
  apiKey: 'AIzaSyBraxE4Ua4j1ekbo0nBu5w_IZ_lHWvlmyA',
  authDomain: 'musictrack-3b623.firebaseapp.com',
  projectId: 'musictrack-3b623',
  storageBucket: 'musictrack-3b623.firebasestorage.app',
  messagingSenderId: '933357872708',
  appId: '1:933357872708:web:3f1ac88489c05ce2d3fe11',
}

/** ¿Hay claves? Si es false, todo lo que toca Firebase se desactiva. */
export const firebaseConfigurado = Boolean(configFirebase.apiKey && configFirebase.projectId)

let app: FirebaseApp | null = null

function obtenerApp(): FirebaseApp {
  if (!firebaseConfigurado) {
    throw new Error('Firebase sin configurar — completá las claves en src/services/firebase.ts')
  }
  if (!app) {
    app = getApps().length ? getApps()[0] : initializeApp(configFirebase)
  }
  return app
}

export function obtenerAuth(): Auth {
  return getAuth(obtenerApp())
}

export function obtenerFirestore(): Firestore {
  return getFirestore(obtenerApp())
}

/** r13 — Firebase Storage: ahí viven los MP3 respaldados de musictrack. */
export function obtenerStorage(): FirebaseStorage {
  return getStorage(obtenerApp())
}
