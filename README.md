# StreamGrab

Lightweight, local-first Manifest V3 browser extension and Windows Native Messaging host for capturing HLS (`.m3u8`), MPEG-DASH (`.mpd`), embedded Vimeo (`player.vimeo.com/video/<id>`), and direct MP4/WebM streams.

## Key Features

- **Adaptive stream detection & deduplication:** Filters out fragmented fMP4/TS chunks (`range=`, `/sep/`, `/parcel/`, `/segment`, `.m4s`, `.ts`, `Content-Range` fragments, and `< 2 MB` chunks) while prioritizing stream manifests and collapsing duplicate CDN tokens into a single card.
- **3-Tier Hybrid Multi-Threaded MP4/WebM Downloader:**
  1. **Tier 1 — Native Host (`aria2c`):** Multi-connection (`-x 8 -s 8 -k 1M`) downloads straight into `%USERPROFILE%\Downloads` with captured `Referer`, `User-Agent`, and domain cookies (`chrome.cookies`), `%TEMP%` isolation, and clean cancellation.
  2. **Tier 2 — Browser Multi-Thread (`Range` + `showSaveFilePicker`):** Probes `Accept-Ranges: bytes` / `206 Partial Content` and downloads chunks concurrently (6 workers with retry & backoff) in a dedicated extension transfer window (`transfer.html`) so closing the toolbar popup never interrupts transfers, streaming bytes directly to disk at byte offsets without RAM bloat.
  3. **Tier 3 — Standard Single-Thread (`chrome.downloads`):** Automatic fallback if the server does not support byte ranges or rate-limits parallel connections (`429` / `403`), or selectable manually in popup settings (`⚙`, persisted in `chrome.storage.local`).
- **HLS manifest inspection:** Parses non-DRM HLS playlists for segment count, duration, container type (`TS` / `fMP4`), variant count, `LIVE` status, and DRM detection.
- **One-click Native Messaging `yt-dlp` downloads:** Runs `yt-dlp` + `ffmpeg` locally to merge video and audio into `%USERPROFILE%\Downloads`, with live progress bar, speed, ETA, pre-download duplicate checks, and process-tree cancellation (`%TEMP%` cleanup).
- **Quality preset selector:** Custom dark-theme dropdown (`Best`, `1080p`, `720p`, `480p`, `Audio only` `.m4a`) with quality-tagged filenames and Windows `MAX_PATH`-safe output templates (`%(title).80B [%(id).32B]`).
- **Copy `yt-dlp` command:** Generates ready-to-run commands with `--referer`, `-N 8`, `-P "%USERPROFILE%\Downloads"`, and double-quoted flags compatible with both Windows `cmd.exe` and PowerShell.
- **Automatic browser localization (`chrome.i18n`):** Ships `_locales/` translations for `en`, `uk`, `es`, `pt_BR`, `hi`, `id`, `tr`, `pl`, and `de`.

## Architecture

```text
Popup UI (index.js)  ──▶  Transfer Window (transfer.html / transfer.js) [Tier 2 Range + FileSystem API]
  ↕  chrome.runtime messages + chrome.storage.{session,local}
Service Worker (background.js) + Stream Filters (stream-filters.js) + MP4 Engine (mp4-downloader.js)
  ↕  chrome.runtime.connectNative("com.streamgrab.host")
Native Messaging Host (native-host/host.bat → Deno native-host/host.js)
  ├─▶ yt-dlp (+ ffmpeg / ffprobe) → %USERPROFILE%\Downloads   [HLS / DASH / Vimeo]
  └─▶ aria2c (-x 8 -s 8 -k 1M)    → %USERPROFILE%\Downloads   [Tier 1 MP4 / WebM]
```

## Prerequisites (Windows)

- Chromium-based browser (**Google Chrome**, **Vivaldi**, or **Microsoft Edge**)
- [**Deno**](https://deno.com/) (runs `native-host/host.js`)
- [**yt-dlp**](https://github.com/yt-dlp/yt-dlp), [**ffmpeg**](https://ffmpeg.org/) (`ffmpeg.exe` & `ffprobe.exe`), and optionally [**aria2c**](https://aria2.github.io/) (`aria2c.exe` for Tier 1 multi-connection MP4 downloads) — either on your system `PATH` or placed in the repository root alongside `manifest.json`

Quick install via Windows Package Manager (`winget`) in PowerShell or Command Prompt:

```powershell
winget install DenoLand.Deno yt-dlp.yt-dlp Gyan.FFmpeg aria2.aria2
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
│   ├── host.js                # Deno Native Messaging host (probe, aria2c, yt-dlp, cleanup)
│   ├── host.bat               # Windows stdio launcher for Deno
│   └── install.bat            # Interactive manifest generator & HKCU registry installer
└── tests/
    ├── verify_streamgrab.mjs  # Unit tests for filtering, dedupe, yt-dlp commands, and UI CSS
    ├── verify_mp4_and_i18n.mjs# Locale parity, chunk math, range probe, cascade & worker pool tests
    └── verify_native_host.mjs # End-to-end host tests (probe, aria2c, yt-dlp presets, long URLs, cancel)
```

## Verification

Type-check all JavaScript modules and run the verification suite with Deno:

```powershell
deno check --no-lock i18n.js stream-filters.js mp4-downloader.js background.js index.js transfer.js native-host/host.js tests/verify_streamgrab.mjs tests/verify_mp4_and_i18n.mjs tests/verify_native_host.mjs
deno run --allow-read tests/verify_streamgrab.mjs
deno run --allow-read --allow-net tests/verify_mp4_and_i18n.mjs
deno run --allow-run --allow-read --allow-write --allow-env --allow-net tests/verify_native_host.mjs
```
