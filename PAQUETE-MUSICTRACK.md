# 📦 El puente WinTrack ↔ musictrack — paquete `.wintrack.json`

WinTrack y musictrack comparten canciones por medio de un archivo JSON con el **audio embebido en base64**. El formato es simétrico: cualquiera de las dos apps lo exporta y la otra lo importa.

- **En WinTrack**: *Biblioteca → Exportar* (baja `wintrack-paquete-AAAA-MM-DD.wintrack.json`) y *Biblioteca → Paquete* para importar. También desde una historia: *Exportar paquete* (solo las canciones de esa historia).
- **En musictrack**: implementación sugerida abajo.

## Formato (versión 1)

```json
{
  "app": "wintrack",
  "tipo": "paquete-audio",
  "version": 1,
  "fecha": "2026-12-19T12:00:00.000Z",
  "canciones": [
    {
      "id": "uuid (opcional)",
      "titulo": "Canción del capítulo 1",
      "artista": "Fulano",
      "album": "",
      "duracionSeg": 212.4,
      "audioBase64": "//9vZGUA… (el MP3/M4A/OGG entero, base64 puro)"
    }
  ]
}
```

Reglas:

| Campo | Regla |
| --- | --- |
| `app` | quién generó el archivo: `wintrack` o `musictrack` (informativo; el importador no lo exige) |
| `tipo` | siempre `paquete-audio` — sin esto el archivo se rechaza |
| `version` | `1` |
| `canciones[].titulo` | obligatorio; `artista`, `album`, `duracionSeg`, `id` opcionales |
| `canciones[].audioBase64` | base64 **puro**, sin prefijo `data:` ni comas |

WinTrack marca lo importado con origen **musictrack** (chip 📦 violeta en la biblioteca) y le recalcula duración y kbps al guardarlo en IndexedDB.

## Lado musictrack — implementación sugerida

musictrack ya maneja blobs de audio; exportar es convertir cada blob a base64 y armar el JSON:

```ts
async function blobABase64(blob: Blob): Promise<string> {
  return new Promise((resolver, rechazar) => {
    const lector = new FileReader()
    lector.onload = () => {
      const s = String(lector.result ?? '')
      const coma = s.indexOf(',')
      resolver(coma >= 0 ? s.slice(coma + 1) : '')
    }
    lector.onerror = () => rechazar(lector.error)
    lector.readAsDataURL(blob)
  })
}

export async function exportarPaqueteMusictrack(canciones: Array<{ titulo: string; artista?: string; blob: Blob }>) {
  const paquete = {
    app: 'musictrack',
    tipo: 'paquete-audio',
    version: 1,
    fecha: new Date().toISOString(),
    canciones: await Promise.all(
      canciones.map(async (c) => ({
        titulo: c.titulo,
        artista: c.artista ?? '',
        audioBase64: await blobABase64(c.blob),
      })),
    ),
  }
  const blob = new Blob([JSON.stringify(paquete)], { type: 'application/json' })
  const url = URL.createObjectURL(blob)
  const a = document.createElement('a')
  a.href = url
  a.download = 'musictrack-paquete.wintrack.json'
  a.click()
  URL.revokeObjectURL(url)
}
```

Para **importar** en musictrack un paquete de WinTrack: leer el JSON, decodificar `atob(audioBase64)` → `Uint8Array` → `new Blob([bytes], { type: 'audio/mpeg' })` y guardarlo donde ya guardás los MP3. La referencia completa en TypeScript vive en `src/core/historias/paquete.ts` de WinTrack (mismas funciones al revés).

## Límites conocidos (v1, siendo honestos)

- **+33% de tamaño**: base64 infla el archivo — un MP3 de 4 MB viaja como ~5.3 MB.
- **Un solo JSON**: paquetes con muchas canciones pueden comer RAM en móviles viejos al `JSON.parse`.
- **Roadmap v2**: trocear el audio en chunks (`partes: [{ n, data }]`) o transferir directo por Firestore/Storage dejando en el paquete solo referencias + metadatos.

## M3U aparte

WinTrack también exporta/importa **.m3u8** (Playlist → ⬆/⬇): es solo la lista, sin audio, y sirve en cualquier reproductor. La línea extra `#WINTRACK-ID:` hace que al re-importarlo **en este dispositivo** se recupere la lista exacta; en otros reproductores se ignora y queda el `#EXTINF` human-readable.
