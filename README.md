# StreamGrab

Lightweight, local-first Manifest V3 browser extension and Windows Native Messaging host for capturing HLS (`.m3u8`), MPEG-DASH (`.mpd`), embedded Vimeo (`[player.vimeo.com/video/](https://player.vimeo.com/video/)<id>`), and direct MP4/WebM streams.

## Key Features

- **Adaptive stream detection & deduplication:** Filters out fragmented fMP4/TS chunks (`range=`, `/sep/`, `/parcel/`, `/segment`, `.m4s`, `.ts`, `Content-Range` fragments, and `< 2 MB` chunks) while prioritizing stream manifests and collapsing duplicate CDN tokens into a single card.
- **HLS manifest inspection:** Parses non-DRM HLS playlists for segment count, duration, container type (`TS` / `fMP4`), variant count, `LIVE` status, and DRM detection.
- **One-click Native Messaging downloads:** Runs `yt-dlp` + `ffmpeg` locally to download and merge video and audio straight into `%USERPROFILE%\Downloads`, with live progress bar, download speed, ETA, pre-download duplicate checks, and process-tree cancellation (`%TEMP%` isolation with automatic cleanup).
- **Quality preset selector:** Custom dark-theme dropdown (`Best`, `1080p`, `720p`, `480p`, `Audio only` `.m4a`) with quality-tagged filenames and Windows `MAX_PATH`-safe output templates (`%(title).80B [%(id).32B]`).
- **Copy `yt-dlp` command:** Generates ready-to-run commands with `--referer`, `-N 8`, `-P "%USERPROFILE%\Downloads"`, and double-quoted flags compatible with both Windows `cmd.exe` and PowerShell.
- **Direct MP4/WebM fallback:** Progressive files trigger a direct browser `Save As` download.

## Architecture

```text
Popup UI (index.js)
  ↕  chrome.runtime messages + chrome.storage.session
Service Worker (background.js) + Stream Filters (stream-filters.js)
  ↕  chrome.runtime.connectNative("com.streamgrab.host")
Native Messaging Host (native-host/host.bat → Deno native-host/host.js)
  └─▶ yt-dlp (+ ffmpeg / ffprobe) → %USERPROFILE%\Downloads
```

## Prerequisites (Windows)

- Chromium-based browser (**Google Chrome**, **Vivaldi**, or **Microsoft Edge**)
- [**Deno**](https://deno.com/) (runs `native-host/host.js`)
- [**yt-dlp**](https://github.com/yt-dlp/yt-dlp) and [**ffmpeg**](https://ffmpeg.org/) (`ffmpeg.exe` & `ffprobe.exe`) — either available on your system `PATH` or placed in the repository root alongside `manifest.json`

Quick install via Windows Package Manager (`winget`) in PowerShell or Command Prompt:

```powershell
winget install DenoLand.Deno yt-dlp.yt-dlp Gyan.FFmpeg
```

*(Restart your terminal and browser afterward so the updated `PATH` takes effect.)*

## Installation (Windows)

1. **Load the unpacked extension:**
   - Open `chrome://extensions` (or `vivaldi://extensions` / `edge://extensions`).
   - Enable **Developer mode**, click **Load unpacked**, and select this repository folder.
   - Copy the generated **Extension ID**.

2. **Register the Native Messaging host:**
   - Run `native-host\install.bat` (or pass the ID directly):
     ```bat
     native-host\install.bat <EXTENSION_ID>
     ```
   - This writes `native-host\com.streamgrab.host.json` and registers it at:
     `HKCU\Software\Google\Chrome\NativeMessagingHosts\com.streamgrab.host`
   - *Microsoft Edge users:* also register the same manifest path under Edge's key in PowerShell:
     ```powershell
     reg add "HKCU\Software\Microsoft\Edge\NativeMessagingHosts\com.streamgrab.host" /ve /t REG_SZ /d "$PWD\native-host\com.streamgrab.host.json" /f
     ```

3. **Reload & use:**
   - Click the reload icon on StreamGrab in `chrome://extensions`, open a page with video playback, and click **Download** in the popup.
  
### Keeping `yt-dlp` Up to Date

Video platforms frequently change their stream formats. If downloads suddenly start failing, update `yt-dlp` first:

```powershell
# If installed via winget
winget upgrade yt-dlp.yt-dlp

# If using a standalone yt-dlp.exe binary
yt-dlp -U
```

## Project Structure

```text
.
├── manifest.json              # Extension manifest (MV3)
├── background.js              # webRequest interception, session state, native port bridge
├── content.js                 # Classic content script for <video>, <iframe>, and resource timing
├── stream-filters.js          # Shared manifest detection, chunk filtering, dedupe, and yt-dlp args
├── index.html / index.js      # Popup UI (React + custom quality dropdown)
├── assets/index-FPc2ogcP.css  # Popup stylesheet
├── chunks/m3u8-De5WsbHI.js    # M3U8 parser & formatting helpers
├── offscreen.html / .js       # Offscreen HLS muxing support
├── native-host/
│   ├── host.js                # Deno Native Messaging host (streaming progress & process cleanup)
│   ├── host.bat               # Windows stdio launcher for Deno
│   └── install.bat            # Interactive manifest generator & HKCU registry installer
└── tests/
    ├── verify_streamgrab.mjs  # Unit tests for filtering, dedupe, yt-dlp commands, and UI CSS
    └── verify_native_host.mjs # End-to-end host tests (quality presets, long URLs, cancel)
```

## Verification

Type-check all JavaScript modules and run the verification suite with Deno:

```powershell
deno check --no-lock stream-filters.js background.js index.js native-host/host.js tests/verify_streamgrab.mjs tests/verify_native_host.mjs
deno run --allow-read tests/verify_streamgrab.mjs
deno run --allow-run --allow-read --allow-write --allow-env --allow-net tests/verify_native_host.mjs
```
