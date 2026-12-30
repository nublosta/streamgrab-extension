<div align="center">
  <img src="../icon128.png" alt="StreamGrab" width="96">
  <h1>StreamGrab</h1>
  <p>Una extensión ligera y local para navegadores Manifest V3 y host de Native Messaging para Windows que captura flujos HLS, MPEG-DASH, Vimeo, Meta/Threads y MP4/WebM directos.</p>

  <p>
    <a href="../README.md">English</a> |
    <a href="ReadMe_uk.md">Українська</a> |
    <strong>Español</strong> |
    <a href="ReadMe_pt-BR.md">Português (BR)</a> |
    <a href="ReadMe_hi.md">हिन्दी</a> |
    <a href="ReadMe_id.md">Bahasa Indonesia</a> |
    <a href="ReadMe_tr.md">Türkçe</a> |
    <a href="ReadMe_pl.md">Polski</a> |
    <a href="ReadMe_de.md">Deutsch</a>
  </p>

  <p>
    <img src="https://img.shields.io/badge/version-v2.5.0-blue" alt="Versión">
    <img src="https://img.shields.io/badge/platform-Windows%2010%2F11-0078D6" alt="Plataforma">
    <img src="https://img.shields.io/badge/manifest-V3-4285F4" alt="Manifiesto">
    <img src="https://img.shields.io/badge/native%20host-Deno-000000" alt="Entorno">
  </p>
</div>

<p align="center">
  <img src="../docs/screenshots/es/choice.png" alt="Formatos compatibles y calidad en StreamGrab" width="32%">
  <img src="../docs/screenshots/es/settings.png" alt="Panel de ajustes de StreamGrab" width="32%">
  <img src="../docs/screenshots/es/speed.png" alt="Progreso y velocidad de descarga en StreamGrab" width="32%">
</p>

<details>
<summary>Flujo</summary>

<p align="center">
  <em>Recorrido rápido: flujos detectados y preajustes de calidad → progreso y velocidad en vivo → Ajustes (tema oscuro) → Ajustes (tema claro).</em>
</p>
<p align="center">
  <img src="../docs/screenshots/demo-flow.gif" alt="Flujo de StreamGrab: formatos, progreso, temas oscuro y claro" width="380">
</p>

</details>

## Descripción y funciones

- **Detección y deduplicación adaptativa**: Filtra fragmentos fMP4/TS mientras prioriza manifiestos y agrupa tokens CDN duplicados en una sola tarjeta.
- **Integración con el puente YT-Sniper**: En rutas compatibles de YouTube (`/watch`, `/shorts`, `/playlist`, `/show`, `/@handle`, `/channel`), muestra una tarjeta **"Descargar en YT-Sniper"** respaldada por `com.streamgrab.host` (`bridge-check` / `bridge-launch`) con el enlace localizado **"Consíguelo en GitHub"** ([YT-Sniper](https://github.com/nublosta/YT-Sniper)). El conteo de colecciones se lee desde las insignias de duración (`badge-shape.ytBadgeShapeThumbnailBadge`) y se refleja en el encabezado emergente y el icono de la barra (`50+` máximo en colecciones, `1` en `/watch` y `/shorts`).
- **Flujos MSE de Meta / Threads**: Detecta solicitudes segmentadas de `fbcdn.net` / `cdninstagram.com` (`bytestart`/`byteend` o `video/mp4`/`audio/mp4`), conserva los parámetros firmados intactos, agrupa pistas de video y audio, y las combina en `%TEMP%` con `ffmpeg` (`Video + Audio`, `Solo video` o `Solo audio`).
- **Filtrado limpio de `BLOB VIDEO`**: Admite descargas `blob:` en la pestaña en sitios como Telegram Web mientras suprime duplicados MSE `BLOB VIDEO` en YouTube y Meta/Threads.
- **Descargas MP4 con cookies y anti-bot**: Resuelve almacenes de cookies de incógnito/privados (`chrome.cookies.getAllCookieStores`) y reenvía `Referer`, `User-Agent`, `Accept-Encoding: identity` y `Sec-Fetch-*` a `aria2c`, con validación de integridad tras descargar.
- **Registros siempre activos y controles**: Guarda `streamgrab.log` con rotación diaria en `%LOCALAPPDATA%\StreamGrab\logs`, errores legibles de `aria2c`, **Abrir carpeta** (`reveal-log`), **Copiar registro** y **Limpiar registros** en 2 pasos.
- **Privacidad / Redacción de 3 niveles (`off` | `basic` | `max`)**: Fila dedicada **Privacidad** para redactar dominios, rutas/consultas, URL completas, nombres de archivo y rutas de usuario en registros, portapapeles e interfaz sin alterar descargas ni nombres reales en disco.
- **Comprobación de actualizaciones bajo demanda**: Verificación local rápida al abrir la ventana y botón manual **Buscar actualizaciones** (`winget upgrade` / respaldo de GitHub Releases) para `aria2c`, `yt-dlp` y `ffmpeg`.
- **Botón Actualizar e indicador de estado en vivo**: Reescanea la pestaña activa sin recargar y muestra un indicador de 5 estados (rojo sin `ffmpeg`, cian pulsante puente YT-Sniper, verde pulsante descarga activa, verde fijo medios detectados, gris inactivo).
- **Descargador híbrido MP4/WebM de 3 niveles**: Pasa automáticamente de `aria2c` nativo multiconexión a transferencia `Range` multihilo en navegador (`transfer.html`) y a `chrome.downloads` estándar.
- **Inspección de manifiestos HLS**: Analiza listas HLS sin DRM para mostrar cantidad de segmentos, duración, contenedor (`TS` / `fMP4`), variantes, estado `LIVE` y detección DRM.
- **Descargas nativas con `yt-dlp` en un clic**: Ejecuta `yt-dlp` + `ffmpeg` localmente para unir video y audio en `%USERPROFILE%\Downloads` con progreso en vivo, velocidad, ETA, verificación de duplicados y cancelación limpia.
- **Preajustes de calidad y nombres limpios**: Selector oscuro (`Mejor`, `1080p`, `720p`, `480p`, `Solo audio` `.m4a`) con etiquetas de calidad, eliminación automática de contadores de notificaciones al inicio (p. ej., `(2) `, `[3] `) y plantillas seguras para `MAX_PATH` en Windows.
- **Copiar comando `yt-dlp`**: Genera comandos listos para Windows `cmd.exe` y PowerShell.
- **9 idiomas de ejecución**: Incluye traducciones `chrome.i18n` (`_locales/`) para English, Українська, Español, Português (BR), हिन्दी, Bahasa Indonesia, Türkçe, Polski y Deutsch.

<details>
<summary>Bajo el capó / Detalles técnicos</summary>

### Arquitectura

```text
Popup UI (index.js)  ──▶  Transfer Window (transfer.html / transfer.js) [Tier 2 Range + FileSystem API]
  ↕  chrome.runtime messages + chrome.storage.{session,local}
Service Worker (background.js) + Stream Filters (stream-filters.js) + MP4 Engine (mp4-downloader.js)
  ↕  chrome.runtime.connectNative("com.streamgrab.host")
Native Messaging Host (native-host/host.bat → Deno native-host/host.js)
  ├─▶ yt-dlp (+ ffmpeg / ffprobe) → %USERPROFILE%\Downloads   [HLS / DASH / Vimeo]
  └─▶ aria2c (-x 8 -s 8 -k 1M)    → %USERPROFILE%\Downloads   [Tier 1 MP4 / WebM]
```

### Detalles técnicos

- **Filtrado adaptativo**: Ignora fragmentos (`range=`, `/sep/`, `/parcel/`, `/segment`, `.m4s`, `.ts`, `Content-Range` y `< 2 MB`) priorizando manifiestos y deduplicando tokens CDN.
- **Descargador híbrido MP4/WebM de 3 niveles**:
  1. **Nivel 1 — Host nativo (`aria2c`):** Descargas multiconexión (`-x 8 -s 8 -k 1M`) hacia `%USERPROFILE%\Downloads` con `Referer`, `User-Agent` y cookies (`chrome.cookies`), aislamiento en `%TEMP%` y cancelación limpia.
  2. **Nivel 2 — Multihilo en navegador (`Range` + `showSaveFilePicker`):** Comprueba `Accept-Ranges: bytes` / `206 Partial Content` y descarga bloques en paralelo (6 trabajadores con reintentos) en `transfer.html` para no interrumpir transferencias al cerrar el popup.
  3. **Nivel 3 — Estándar (`chrome.downloads`):** Respaldo automático si el servidor no admite rangos o limita conexiones (`429` / `403`), o seleccionable manualmente en ajustes (`⚙`, `chrome.storage.local`).
- **Motor nativo `yt-dlp`**: Combina video y audio localmente con `yt-dlp` + `ffmpeg`, informa progreso/velocidad/ETA en vivo, comprueba duplicados y limpia `%TEMP%` al cancelar.
- **Preajustes de calidad y plantillas**: Menú oscuro (`Mejor`, `1080p`, `720p`, `480p`, `Solo audio` `.m4a`), limpieza de insignias (`stripLeadingNotificationCount`) y plantillas `MAX_PATH` (`%(title).80B [%(id).32B]`).
- **Comando `yt-dlp`**: Incluye `--referer`, `-N 8`, `-P "%USERPROFILE%\Downloads"` y comillas dobles compatibles con `cmd.exe` y PowerShell.
- **Localización (`chrome.i18n`)**: `_locales/` para `en`, `uk`, `es`, `pt_BR`, `hi`, `id`, `tr`, `pl` y `de`.

</details>

## Requisitos previos

- **Windows 10 / 11**
- Navegador basado en Chromium (**Google Chrome**, **Vivaldi** o **Microsoft Edge**)
- [**Deno**](https://deno.com/) (ejecuta `native-host/host.js`)
- [**yt-dlp**](https://github.com/yt-dlp/yt-dlp), [**ffmpeg**](https://ffmpeg.org/) (`ffmpeg.exe` y `ffprobe.exe`), y opcionalmente [**aria2c**](https://aria2.github.io/) (`aria2c.exe`) en `PATH` o en la raíz del repositorio junto a `manifest.json`

Instalación rápida con `winget`:

```powershell
winget install DenoLand.Deno yt-dlp.yt-dlp Gyan.FFmpeg aria2.aria2
```

*(Reinicia tu terminal y navegador para aplicar el `PATH` actualizado.)*

## Instalación y configuración

1. **Carga la extensión descomprimida:**
   - Abre `chrome://extensions` (o `vivaldi://extensions` / `edge://extensions`).
   - Activa **Modo desarrollador**, pulsa **Cargar descomprimida** y selecciona esta carpeta.
   - Copia el **ID de extensión** generado.
2. **Registra el host de Native Messaging:**
   - Ejecuta `native-host\install.bat` (o pasa el ID directamente):
     ```bat
     native-host\install.bat <EXTENSION_ID>
     ```
   - Esto crea `native-host\com.streamgrab.host.json` y lo registra en:
     `HKCU\Software\Google\Chrome\NativeMessagingHosts\com.streamgrab.host`
   - *Usuarios de Microsoft Edge:* registra también la misma ruta en PowerShell:
     ```powershell
     reg add "HKCU\Software\Microsoft\Edge\NativeMessagingHosts\com.streamgrab.host" /ve /t REG_SZ /d "$PWD\native-host\com.streamgrab.host.json" /f
     ```
3. **Recarga y usa:**
   - Pulsa recargar en StreamGrab dentro de `chrome://extensions`, abre una página con video y haz clic en **Descargar**.

## Mantener `yt-dlp` actualizado

Si las descargas fallan repentinamente, actualiza `yt-dlp` primero:

```powershell
# Si se instaló con winget
winget upgrade yt-dlp.yt-dlp

# Si usas el binario independiente yt-dlp.exe
yt-dlp -U
```

<details>
<summary>Estructura del proyecto y verificación</summary>

### Estructura del proyecto

```text
.
├── manifest.json              # Extension manifest (MV3, default_locale: "en")
├── _locales/                  # Localized UI messages (en, uk, es, pt_BR, hi, id, tr, pl, de)
├── i18n.js                    # chrome.i18n helper and HTML data-i18n applier
├── background.js              # webRequest interception, 3-tier MP4 cascade, native port bridge
├── content.js                 # Classic content script for <video>, <iframe>, and resource timing
├── stream-filters.js          # Shared manifest detection, chunk filtering, dedupe, and yt-dlp args
├── mp4-downloader.js          # Range probe, chunk math, tier cascade logic, browser worker pool
├── index.html / index.js      # Popup UI (React, settings bar, custom quality dropdown)
├── transfer.html / .js        # Dedicated Tier 2 multi-thread transfer window
├── assets/index-FPc2ogcP.css  # Popup & transfer stylesheet
├── chunks/m3u8-De5WsbHI.js    # M3U8 parser & formatting helpers
├── offscreen.html / .js       # Offscreen HLS muxing support
├── native-host/
│   ├── host.js                # Deno Native Messaging host (probe, aria2c, meta, ytdlp, deps, bridge-check/launch, reveal-log)
│   ├── host-utils.js          # Pure error-parsing, log-tail, path-guard, and ffmpeg arg helpers
│   ├── host.bat               # Windows stdio launcher for Deno
│   └── install.bat            # Interactive manifest generator & HKCU registry installer
└── tests/
    ├── verify_streamgrab.mjs  # Unit tests for filtering, dedupe, yt-dlp commands, and UI CSS
    ├── verify_mp4_and_i18n.mjs# Locale parity, chunk math, range probe, cascade & worker pool tests
    ├── verify_meta_and_errors.mjs # Error-noise stripping, path guards, and Meta stream grouping tests
    └── verify_native_host.mjs # End-to-end host tests (probe, aria2c, meta mux, 403 logs, ytdlp, cancel)
```

### Verificación

Comprueba los tipos y ejecuta la suite de pruebas con Deno:

```powershell
deno check --no-lock i18n.js stream-filters.js mp4-downloader.js background.js index.js transfer.js native-host/host.js native-host/host-utils.js tests/verify_streamgrab.mjs tests/verify_mp4_and_i18n.mjs tests/verify_meta_and_errors.mjs tests/verify_native_host.mjs
deno run --allow-read tests/verify_streamgrab.mjs
deno run --allow-read --allow-net tests/verify_mp4_and_i18n.mjs
deno run --allow-read tests/verify_meta_and_errors.mjs
deno run --allow-run --allow-read --allow-write --allow-env --allow-net tests/verify_native_host.mjs
```

</details>
