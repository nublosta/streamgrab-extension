# StreamGrab

![Version](https://img.shields.io/badge/version-v2.3.0-blue)
![Platform](https://img.shields.io/badge/platform-Windows%2010%2F11-0078D6)
![Manifest](https://img.shields.io/badge/manifest-V3-4285F4)
![Runtime](https://img.shields.io/badge/native%20host-Deno-000000)

A lightweight, local-first Manifest V3 browser extension and Windows Native Messaging host for capturing HLS (`.m3u8`), MPEG-DASH (`.mpd`), embedded Vimeo (`player.vimeo.com/video/<id>`), and direct MP4/WebM streams.

<p align="center">
  <img src="docs/screenshots/Choice.png" alt="StreamGrab stream and quality selector" width="48%">
  <img src="docs/screenshots/Speed.png" alt="StreamGrab download progress and speed" width="48%">
</p>

## Overview & Features

- **Adaptive Stream Detection & Deduplication**: Filters out fragmented fMP4/TS chunks while prioritizing manifests and collapsing duplicate CDN tokens into a single card.
- **YT-Sniper Bridge Integration**: On supported YouTube routes (`/watch`, `/shorts`, `/playlist`, `/show`, `/@handle`, `/channel`), displays a **"Download in YT-Sniper"** card backed by `com.streamgrab.host` (`bridge-check` / `bridge-launch`) with a localized **"Get it on GitHub"** link ([YT-Sniper](https://github.com/nublosta/YT-Sniper)). Collection counts are read from thumbnail duration badges (`badge-shape.ytBadgeShapeThumbnailBadge`) and mirrored to the popup header and toolbar icon badge (`50+` cap on collections, `1` on `/watch` and `/shorts`).
- **Meta / Threads MSE Streams**: Detects segmented `fbcdn.net` / `cdninstagram.com` media requests (`bytestart`/`byteend` or `video/mp4`/`audio/mp4`), preserves signed query tokens verbatim, groups video and audio tracks, and muxes them in `%TEMP%` with `ffmpeg` (`Video + Audio`, `Video only`, or `Audio only`).
- **Clean `BLOB VIDEO` Filtering**: Supports in-tab `blob:` downloads on sites like Telegram Web while suppressing stray MSE `BLOB VIDEO` duplicates on YouTube and Meta/Threads routes.
- **Readable `aria2c` Errors & Logs**: Strips noisy `aria2c` footers/tables in favor of localized failure reasons (HTTP status, range error, timeout, DNS, disk full), saving error logs to `%LOCALAPPDATA%\StreamGrab\logs` with **Show log** and **Copy log** actions.
- **3-Tier Hybrid MP4/WebM Downloader**: Automatically cascades from multi-connection native `aria2c` to multi-threaded browser `Range` streaming (`transfer.html`) and standard `chrome.downloads` fallback.
- **HLS Manifest Inspection**: Parses non-DRM HLS playlists to show segment count, duration, container type (`TS` / `fMP4`), variant count, `LIVE` status, and DRM detection.
- **One-Click Native `yt-dlp` Downloads**: Runs `yt-dlp` + `ffmpeg` locally to merge video and audio into `%USERPROFILE%\Downloads` with live progress, speed, ETA, duplicate checks, and clean cancellation.
- **Quality Presets & Clean Filenames**: Dark-theme preset selector (`Best`, `1080p`, `720p`, `480p`, `Audio only` `.m4a`) with quality-tagged filenames, automatic stripping of leading unread notification counts (e.g., `(2) `, `[3] `), and Windows `MAX_PATH`-safe output templates.
- **Copy `yt-dlp` Command**: Generates ready-to-run commands compatible with both Windows `cmd.exe` and PowerShell.
- **9 Runtime Languages**: Ships `chrome.i18n` translations (`_locales/`) for English, Українська, Español, Português (BR), हिन्दी, Bahasa Indonesia, Türkçe, Polski, and Deutsch.

<details>
<summary>Under the hood / Technical details</summary>

### Architecture

```text
Popup UI (index.js)  ──▶  Transfer Window (transfer.html / transfer.js) [Tier 2 Range + FileSystem API]
  ↕  chrome.runtime messages + chrome.storage.{session,local}
Service Worker (background.js) + Stream Filters (stream-filters.js) + MP4 Engine (mp4-downloader.js)
  ↕  chrome.runtime.connectNative("com.streamgrab.host")
Native Messaging Host (native-host/host.bat → Deno native-host/host.js)
  ├─▶ yt-dlp (+ ffmpeg / ffprobe) → %USERPROFILE%\Downloads   [HLS / DASH / Vimeo]
  └─▶ aria2c (-x 8 -s 8 -k 1M)    → %USERPROFILE%\Downloads   [Tier 1 MP4 / WebM]
```

### Technical Details

- **Adaptive Stream Filtering**: Ignores fragmented chunks (`range=`, `/sep/`, `/parcel/`, `/segment`, `.m4s`, `.ts`, `Content-Range` fragments, and `< 2 MB` chunks) while prioritizing stream manifests and collapsing duplicate CDN tokens.
- **3-Tier Hybrid Multi-Threaded MP4/WebM Downloader**:
  1. **Tier 1 — Native Host (`aria2c`):** Multi-connection (`-x 8 -s 8 -k 1M`) downloads straight into `%USERPROFILE%\Downloads` with captured `Referer`, `User-Agent`, and domain cookies (`chrome.cookies`), `%TEMP%` isolation, and clean cancellation.
  2. **Tier 2 — Browser Multi-Thread (`Range` + `showSaveFilePicker`):** Probes `Accept-Ranges: bytes` / `206 Partial Content` and downloads chunks concurrently (6 workers with retry & backoff) in a dedicated extension transfer window (`transfer.html`) so closing the toolbar popup never interrupts transfers, streaming bytes directly to disk at byte offsets without RAM bloat.
  3. **Tier 3 — Standard Single-Thread (`chrome.downloads`):** Automatic fallback if the server does not support byte ranges or rate-limits parallel connections (`429` / `403`), or selectable manually in popup settings (`⚙`, persisted in `chrome.storage.local`).
- **Native Messaging `yt-dlp` Engine**: Merges video and audio locally via `yt-dlp` + `ffmpeg`, reports live progress/speed/ETA, runs pre-download duplicate checks, and performs process-tree cancellation with `%TEMP%` cleanup.
- **Quality Presets & Output Templates**: Custom dark-theme dropdown (`Best`, `1080p`, `720p`, `480p`, `Audio only` `.m4a`) with quality-tagged filenames, leading notification-badge stripping (`stripLeadingNotificationCount`), and Windows `MAX_PATH`-safe output templates (`%(title).80B [%(id).32B]`).
- **Copy `yt-dlp` Command**: Outputs `--referer`, `-N 8`, `-P "%USERPROFILE%\Downloads"`, and double-quoted flags compatible with both `cmd.exe` and PowerShell.
- **Localization (`chrome.i18n`)**: `_locales/` translations for `en`, `uk`, `es`, `pt_BR`, `hi`, `id`, `tr`, `pl`, and `de`.

</details>

## Prerequisites

- **Windows 10 / 11**
- Chromium-based browser (**Google Chrome**, **Vivaldi**, or **Microsoft Edge**)
- [**Deno**](https://deno.com/) (runs `native-host/host.js`)
- [**yt-dlp**](https://github.com/yt-dlp/yt-dlp), [**ffmpeg**](https://ffmpeg.org/) (`ffmpeg.exe` & `ffprobe.exe`), and optionally [**aria2c**](https://aria2.github.io/) (`aria2c.exe` for Tier 1 multi-connection MP4 downloads) — either on your system `PATH` or placed in the repository root alongside `manifest.json`

Quick install via Windows Package Manager (`winget`) in PowerShell or Command Prompt:

```powershell
winget install DenoLand.Deno yt-dlp.yt-dlp Gyan.FFmpeg aria2.aria2
```

*(Restart your terminal and browser afterward so the updated `PATH` takes effect.)*

## Installation & Setup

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

## Keeping `yt-dlp` Up to Date

Video platforms frequently change their stream formats. If downloads suddenly start failing, update `yt-dlp` first:

```powershell
# If installed via winget
winget upgrade yt-dlp.yt-dlp

# If using a standalone yt-dlp.exe binary
yt-dlp -U
```

<details>
<summary>Project Structure & Verification</summary>

### Project Structure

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

### Verification

Type-check all JavaScript modules and run the verification suite with Deno:

```powershell
deno check --no-lock i18n.js stream-filters.js mp4-downloader.js background.js index.js transfer.js native-host/host.js native-host/host-utils.js tests/verify_streamgrab.mjs tests/verify_mp4_and_i18n.mjs tests/verify_meta_and_errors.mjs tests/verify_native_host.mjs
deno run --allow-read tests/verify_streamgrab.mjs
deno run --allow-read --allow-net tests/verify_mp4_and_i18n.mjs
deno run --allow-read tests/verify_meta_and_errors.mjs
deno run --allow-run --allow-read --allow-write --allow-env --allow-net tests/verify_native_host.mjs
```

</details>