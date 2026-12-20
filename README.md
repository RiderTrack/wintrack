# 🎵 WinTrack

**El reproductor estilo Winamp de la familia Track** — la rama `wintrack` convierte el esqueleto TrackStack en una app completa de música: motor de audio real (Web Audio), ecualizador de 10 bandas, visualizador, biblioteca propia con descargas de internet e historias por capítulos. Nacida del esqueleto **TrackStack**: `npm run fork -- …` sigue disponible en el repo para clonar la próxima app de la familia.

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

- APK **firmado con la clave estable** (`signing/`) → **link directo siempre vigente**: [releases/latest/download/WinTrack.apk](https://github.com/RiderTrack/trackstack/releases/latest/download/WinTrack.apk). Cada build instala encima de la APK anterior, sin desinstalar.
- También artifact **WinTrack-APK** (descarga con login GitHub) y la web en `docs/` (GitHub Pages).
- Secret opcional `KEYSTORE_BASE64` (si existe, tiene prioridad sobre `signing/`) y `GOOGLE_SERVICES_JSON` para Firebase.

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
