# 🎵 WinTrack

**El reproductor estilo Winamp de la familia Track**: motor de audio real (Web Audio), ecualizador de 10 bandas, visualizador, biblioteca propia con descargas de internet e historias por capítulos. Nacida del esqueleto **[TrackStack](https://github.com/RiderTrack/trackstack)** — desde diciembre 2026 vive en su propio repo, con toda la historia git desde el commit del esqueleto.

> Diseñada para dialogar con **musictrack**: los paquetes `.wintrack.json` entran y salen con el audio embebido — ver [`PAQUETE-MUSICTRACK.md`](PAQUETE-MUSICTRACK.md).

## 🤔 ¿Qué tiene?

| Área | Qué hace |
|------|----------|
| 🔊 Motor Winamp | Web Audio: `MediaElementSource → preamp → 10×BiquadFilter → StereoPanner → Analyser → destination`. Volumen, balance L/R, aleatorio y repetir (off/todo/uno) |
| 📊 Visualizador | Canvas sobre el `AnalyserNode` (fftSize 512) — barras con picos que caen y osciloscopio; tocá el visor para cambiar de modo |
| 🎚 Ecualizador | 10 bandas (60 Hz – 16 kHz) + preamp, 8 presets (Plano, Rock, Pop, Jazz, Clásica, Techno, Voz, Suave) — persiste en localStorage |
| 📟 LCD | Marquesina con título/artista, tiempo transcurrido/restante, **kbps** y **kHz** como el Winamp de verdad |
| 📃 Playlist | Editable (subir/bajar/quitar), buscar, importar/exportar **M3U** con líneas `#WINTRACK-ID:` para no perder las canciones |
| 📚 Biblioteca | IndexedDB (`wintrack_biblioteca`, blobs locales) — duración y kbps se detectan solos al guardar |
| ⬇️ Descargas | "Traer de internet": pegás una URL http(s) de audio, valida tipo, la baja y la guarda local |
| 📖 Historias | Cada historia tiene capítulos con su texto y las canciones del momento — se reproduce capítulo por capítulo |
| 📦 Puente musictrack | Exportá/importá paquetes `.wintrack.json` (base64) — así WinTrack se lleva una historia completa a otro dispositivo o a musictrack |

## 📁 Estructura

```
src/
├── App.tsx                 # Orquestador: providers + pestañas (Inicio · Tocar · Historias · Biblioteca · Ajustes)
├── core/
│   ├── audio/
│   │   ├── motor.ts        # 🔊 MotorAudio: grafo Web Audio, lista, transport, kbps/kHz
│   │   ├── useMotor.ts     # 🔌 Hook useMotorEstado() — conectá cualquier vista
│   │   ├── ecualizador.ts  # 🎚 10 bandas + presets + persistencia
│   │   ├── biblioteca.ts   # 📚 IndexedDB: canciones como blobs
│   │   ├── descarga.ts     # ⬇️ fetch → validar → guardar
│   │   └── formato.ts      # ⏱ formatos de tiempo/tamaño
│   ├── historias/
│   │   ├── historias.ts    # 📖 CRUD de historias y capítulos
│   │   ├── paquete.ts      # 📦 .wintrack.json (audio en base64) — puente musictrack
│   │   └── m3u.ts          # 📃 importar/exportar M3U con #WINTRACK-ID
│   └── …                   # theme, auth, storage, sync, IA, nativos (del esqueleto)
├── views/                  # Dashboard, Reproductor, Playlist, Historias, Biblioteca, Ajustes
└── components/audio/       # Visualizador (canvas) + DeslizadorV (del EQ)
```

## 💻 Desarrollo local

```bash
npm install
npm run dev      # http://localhost:3300
npm run lint     # tsc --noEmit
npm run build    # vite build → dist/
```

## 🔄 CI

Push a `main` → `build-apk.yml`:

- APK **firmado con la clave estable** (`signing/`) → **link directo siempre vigente**: [releases/latest/download/WinTrack.apk](https://github.com/RiderTrack/wintrack/releases/latest/download/WinTrack.apk). Cada build instala encima de la APK anterior, sin desinstalar.
- También artifact **WinTrack-APK** (descarga con login GitHub) y la web en `docs/` (GitHub Pages).
- `google-services.json` va en el repo (valores públicos, igual que `firebase.ts`); el secret opcional `GOOGLE_SERVICES_JSON` tiene prioridad si existe, y `KEYSTORE_BASE64` manda sobre `signing/`.

## ☁️ Firebase — conexión con musictrack

WinTrack usa el MISMO proyecto Firebase que musictrack (`musictrack-3b623`) para leer el respaldo en la nube con la misma cuenta Google. El lado de la app ya está completo (clientId en `capacitor.config.json`, `google-services.json` en el repo, claves en `src/services/firebase.ts`).

**Lo único que queda (una vez, desde la consola):** registrar la app Android en Firebase con las huellas del keystore de la CI:

1. [console.firebase.google.com](https://console.firebase.google.com) → proyecto **musictrack-3b623** → ⚙️ *Configuración del proyecto* → *Tus apps*.
2. Si **no** aparece la app Android `com.wintrack.app`: *Agregar app* → Android → package `com.wintrack.app` → crear. Si ya aparece: elegila.
3. En *Huella de certificado SHA-1*, agregar las DOS huellas del keystore de la CI:
   - SHA-1: `BC:49:1B:58:27:EC:66:F7:54:A5:6B:3E:4F:8B:26:A9:6A:FB:F7:DC`
   - SHA-256: `46:84:26:2E:8F:0F:50:0F:95:AC:42:0E:21:3C:2A:C2:75:2C:AB:7F:F2:81:71:EA:CE:FB:69:BB:5E:F9:3D:64`
4. (Opcional pero recomendado) Descargar el `google-services.json` REAL desde esa pantalla y guardarlo como secret `GOOGLE_SERVICES_JSON` en GitHub — así también queda el `mobilesdk_app_id` auténtico.
5. Sin rebuild: el cambio en Google tarda unos minutos en propagar. Después *Ajustes → Ingresar con Google* tiene que entrar directo.

¿Cómo saber si falta este paso? El login dice **"Google no reconoce la app aún: falta el SHA-1 en Firebase"** (antes decía "Something went wrong").

## ⚠️ Limitaciones conocidas

- **Paquete base64**: un MP3 de 4 MB se vuelve ~5,3 MB dentro del `.wintrack.json`. El troceo en chunks queda para la roadmap.
- El ecualizador necesita Web Audio — sin él la app suena plano (sin EQ ni visor).
- El audio de internet queda como blob local: la biblioteca no es streaming.

## 🗺️ Roadmap

| Pendiente | Idea |
|-----------|------|
| Chunking del paquete | Partir el base64 en bloques para no inflar el .wintrack.json |
| Skins | Temas de colores para el LCD/visor (clasico/ónix/retro) |
| musictrack ↔ WinTrack | Página/acción en musictrack para recibir y exportar paquetes directamente |

## 🧱 Familia Track

- 🛡️ [RiderTrack v2](https://github.com/RiderTrack/ridertrack-v2) — gestión para riders
- 🪙 [WalletTrack v2](https://github.com/RiderTrack/wallettrack-v2) — finanzas personales
- 💪 [FitTrack v2](https://github.com/RiderTrack/fittrack-v2) — entrenamiento + salud
- 🌿 [PlantTrack v2](https://github.com/RiderTrack/planttrack-v2) — jardín con IA
- 🧱 [TrackStack](https://github.com/RiderTrack/trackstack) — el esqueleto del que nació WinTrack

---

*WinTrack — porque el MP3 de los 2000 merecía una segunda vuelta.*
