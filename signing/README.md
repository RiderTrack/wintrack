# 🔑 Firma estable del APK — `signing/`

`trackstack.keystore.b64` es la clave RSA que firma **todos** los release APKs de TrackStack/WinTrack. `build-apk.yml` la usa **siempre que exista** (prioridad sobre el secret `KEYSTORE_BASE64`).

> ⚠️ **2026-12-20**: los Secrets del repo (`KEYSTORE_BASE64`, `KEY_ALIAS`, `KEYSTORE_PASSWORD`, `KEY_PASSWORD`) se actualizaron a las 15:00 UTC con un keystore **nuevo** ("WinTrack"), cuya firma no coincide con la de las instalaciones existentes → el APK r7 firmado con ella se cerraba al abrir / no instalaba encima. El workflow ahora prioriza SIEMPRE esta clave original. Para volver a usar Secrets, primero verificá que el secret contenga ESTA misma clave (o desinstalá la app una vez y aceptá la firma nueva para siempre).

| Dato | Valor |
| --- | --- |
| Alias | `trackstack` |
| Contraseña (store y key) | `trackstack123` |
| Tipo | PKCS12, RSA 2048 (SHA384withRSA) |
| Vigencia | hasta 2054-05-07 (10000 días) |
| SHA1 | `BC:49:1B:58:27:EC:66:F7:54:A5:6B:3E:4F:8B:26:A9:6A:FB:F7:DC` |
| SHA256 | `46:84:26:2E:8F:0F:50:0F:95:AC:42:0E:21:3C:2A:C2:75:2C:AB:7F:F2:81:71:EA:CE:FB:69:BB:5E:F9:3D:64` |

## Por qué vive dentro del repo

Android exige que una APK se instale **encima** de la anterior solo si ambas tienen la misma firma. Con la clave siempre disponible en CI, cada build sale con la firma idéntica → las actualizaciones se instalan sin desinstalar. Como los Secrets del repo solo se pueden configurar desde la pestaña de configuración (paso manual del dueño), la clave vive acá para que CI la use sin pasos manuales.

⚠️ Consecuencia: el repo es público, así que cualquiera con este archivo podría firmar APKs "oficiales". Para un app personal sideloaded el riesgo es aceptable; si algún día querés cerrarlo: guardá la clave como secret `KEYSTORE_BASE64` (Settings → Secrets and variables → Actions) y borrá esta carpeta — el workflow prioriza el secret automáticamente.

## ⚠️ No la pierdas

Si la clave se pierde (esta carpeta + tu copia local), la próxima APK firmada distinto **no** instalará encima — volvería a exigir desinstalar. Mantené una copia fuera del repo y fuera de GitHub.

Para ver huellas/vigencia de la clave actual: Actions → "Generate Keystore & Secrets" (con el secret configurado entra en modo recuperación y no la reemplaza).
