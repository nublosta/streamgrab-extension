<div align="center">
  <img src="../icon128.png" alt="StreamGrab" width="96">
  <h1>StreamGrab</h1>
  <p>Eine schlanke, lokal arbeitende Manifest-V3-Browsererweiterung und ein Windows Native Messaging Host zum Erfassen von HLS-, MPEG-DASH-, Vimeo-, Meta/Threads- und direkten MP4/WebM-Streams.</p>

  <p>
    <a href="../README.md">English</a> |
    <a href="ReadMe_uk.md">Українська</a> |
    <a href="ReadMe_es.md">Español</a> |
    <a href="ReadMe_pt-BR.md">Português (BR)</a> |
    <a href="ReadMe_hi.md">हिन्दी</a> |
    <a href="ReadMe_id.md">Bahasa Indonesia</a> |
    <a href="ReadMe_tr.md">Türkçe</a> |
    <a href="ReadMe_pl.md">Polski</a> |
    <strong>Deutsch</strong>
  </p>

  <p>
    <img src="https://img.shields.io/badge/version-v2.5.1-blue" alt="Version">
    <img src="https://img.shields.io/badge/platform-Windows%2010%2F11-0078D6" alt="Plattform">
    <img src="https://img.shields.io/badge/manifest-V3-4285F4" alt="Manifest">
    <img src="https://img.shields.io/badge/native%20host-Deno-000000" alt="Laufzeit">
  </p>
</div>

<p align="center">
  <img src="../docs/screenshots/de/choice.png" alt="Unterstützte Formate und Qualitätsvorgaben in StreamGrab" width="32%">
  <img src="../docs/screenshots/de/settings.png" alt="StreamGrab-Einstellungen" width="32%">
  <img src="../docs/screenshots/de/speed.png" alt="Download-Fortschritt und Geschwindigkeiten in StreamGrab" width="32%">
</p>

<details>
<summary>Ablauf</summary>

<p align="center">
  <em>Kurzer Überblick: erkannte Streams &amp; Qualitätsvorgaben → Live-Download-Fortschritt &amp; Geschwindigkeiten → Einstellungen (dunkles Design) → Einstellungen (helles Design).</em>
</p>
<p align="center">
  <img src="../docs/screenshots/demo-flow.gif" alt="StreamGrab-Ablauf: Formate, Fortschritt, dunkles und helles Design" width="380">
</p>

</details>

## Überblick & Funktionen

- **Adaptive Stream-Erkennung & Deduplizierung**: Filtert fragmentierte fMP4/TS-Chunks heraus, priorisiert Manifeste und fasst doppelte CDN-Tokens in einer einzigen Karte zusammen.
- **YT-Sniper-Bridge-Integration**: Auf unterstützten YouTube-Routen (`/watch`, `/shorts`, `/playlist`, `/show`, `/@handle`, `/channel`) wird eine Karte **„In YT-Sniper herunterladen“** über `com.streamgrab.host` (`bridge-check` / `bridge-launch`) mit einem lokalisierten Link **„Auf GitHub holen“** ([YT-Sniper](https://github.com/nublosta/YT-Sniper)) angezeigt. Sammlungsanzahlen werden aus den Dauer-Badges der Vorschaubilder (`badge-shape.ytBadgeShapeThumbnailBadge`) gelesen und im Popup-Header sowie auf dem Symbol-Badge gespiegelt (Limit `50+` bei Sammlungen, `1` bei `/watch` und `/shorts`).
- **Meta / Threads MSE-Streams**: Erkennt segmentierte `fbcdn.net`- / `cdninstagram.com`-Medienanfragen (`bytestart`/`byteend` oder `video/mp4`/`audio/mp4`), bewahrt signierte Abfrage-Tokens unverändert auf, gruppiert Video- und Audiospuren und muxt sie in `%TEMP%` mit `ffmpeg` (`Video + Audio`, `Nur Video` oder `Nur Audio`).
- **Saubere `BLOB VIDEO`-Filterung**: Unterstützt In-Tab-`blob:`-Downloads auf Seiten wie Telegram Web und unterdrückt gleichzeitig verirrte MSE-`BLOB VIDEO`-Duplikate auf YouTube- und Meta/Threads-Routen.
- **Cookie-authentifizierte & Anti-Bot-MP4-Downloads**: Erkennt Inkognito-/Privat-Cookie-Speicher (`chrome.cookies.getAllCookieStores`) und leitet `Referer`, `User-Agent`, `Accept-Encoding: identity` sowie `Sec-Fetch-*` samt Integritätsprüfung an `aria2c` weiter.
- **Dauerhafte Protokolle & Steuerung**: Speichert täglich rotierende Protokolle unter `%LOCALAPPDATA%\StreamGrab\logs\streamgrab.log` mit lesbaren `aria2c`-Fehlern, **Ordner öffnen** (`reveal-log`), **Protokoll kopieren** und 2-stufigem **Protokolle leeren**.
- **3-stufiger Datenschutz / Schwärzung (`off` | `basic` | `max`)**: Eigene Zeile **Datenschutz** steuert die Schwärzung von Domains, Pfaden/Parametern, vollständigen URLs, Dateinamen und Benutzerpfaden in Protokollen, Zwischenablage und UI ohne Einfluss auf echte Downloads.
- **Optionale Update-Prüfung für Abhängigkeiten**: Schnelle lokale Prüfung beim Öffnen des Popups plus manueller Button **Nach Updates suchen** (`winget upgrade` / GitHub-Releases-Fallback) für `aria2c`, `yt-dlp` und `ffmpeg`.
- **Aktualisieren-Button & Live-Statuspunkt**: Scannt den aktiven Tab ohne Neuladen neu und zeigt 5 Prioritätszustände (Rot: `ffmpeg` fehlt, pulsierendes Cyan: YT-Sniper-Bridge, pulsierendes Grün: aktiver Download, Grün: Medien erkannt, Grau: bereit).
- **3-stufiger hybrider MP4/WebM-Downloader**: Wechselt automatisch vom nativen Multi-Connection-`aria2c` zum mehrthreadigen Browser-`Range`-Streaming (`transfer.html`) und dem Standard-Fallback `chrome.downloads`.
- **HLS-Manifest-Inspektion**: Analysiert DRM-freie HLS-Playlists und zeigt Segmentanzahl, Dauer, Containertyp (`TS` / `fMP4`), Variantenanzahl, `LIVE`-Status und DRM-Erkennung an.
- **Native `yt-dlp`-Downloads mit einem Klick**: Führt `yt-dlp` + `ffmpeg` lokal aus, um Video und Audio in `%USERPROFILE%\Downloads` zusammenzuführen — mit Live-Fortschritt, Geschwindigkeit, ETA, Duplikatsprüfung und sauberem Abbruch.
- **Qualitätsvoreinstellungen & saubere Dateinamen**: Dunkles Auswahlmenü (`Beste`, `1080p`, `720p`, `480p`, `Nur Audio` `.m4a`) mit qualitätsmarkierten Dateinamen, automatischem Entfernen führender Zähler für ungelesene Benachrichtigungen (z. B. `(2) `, `[3] `) und Windows-`MAX_PATH`-sicheren Ausgabevorlagen.
- **`yt-dlp`-Befehl kopieren**: Erstellt sofort ausführbare Befehle, die sowohl mit Windows `cmd.exe` als auch mit PowerShell kompatibel sind.
- **9 Laufzeitsprachen**: Enthält `chrome.i18n`-Übersetzungen (`_locales/`) für English, Українська, Español, Português (BR), हिन्दी, Bahasa Indonesia, Türkçe, Polski und Deutsch.

<details>
<summary>Unter der Haube / Technische Details</summary>

### Architektur

```text
Popup UI (index.js)  ──▶  Transfer Window (transfer.html / transfer.js) [Tier 2 Range + FileSystem API]
  ↕  chrome.runtime messages + chrome.storage.{session,local}
Service Worker (background.js) + Stream Filters (stream-filters.js) + MP4 Engine (mp4-downloader.js)
  ↕  chrome.runtime.connectNative("com.streamgrab.host")
Native Messaging Host (native-host/host.bat → Deno native-host/host.js)
  ├─▶ yt-dlp (+ ffmpeg / ffprobe) → %USERPROFILE%\Downloads   [HLS / DASH / Vimeo]
  └─▶ aria2c (-x 8 -s 8 -k 1M)    → %USERPROFILE%\Downloads   [Tier 1 MP4 / WebM]
```

### Technische Details

- **Adaptive Stream-Filterung**: Ignoriert fragmentierte Chunks (`range=`, `/sep/`, `/parcel/`, `/segment`, `.m4s`, `.ts`, `Content-Range`-Fragmente und Chunks `< 2 MB`), priorisiert Stream-Manifeste und fasst doppelte CDN-Tokens zusammen.
- **3-stufiger hybrider Multi-Thread-MP4/WebM-Downloader**:
  1. **Stufe 1 — Nativer Host (`aria2c`):** Multi-Connection-Downloads (`-x 8 -s 8 -k 1M`) direkt nach `%USERPROFILE%\Downloads` mit erfasstem `Referer`, `User-Agent` und Domain-Cookies (`chrome.cookies`), `%TEMP%`-Isolierung und sauberem Abbruch.
  2. **Stufe 2 — Browser Multi-Thread (`Range` + `showSaveFilePicker`):** Prüft `Accept-Ranges: bytes` / `206 Partial Content` und lädt Chunks parallel (6 Worker mit Wiederholungsversuchen & Backoff) in einem eigenen Erweiterungs-Transferfenster (`transfer.html`), sodass das Schließen des Popups laufende Transfers nicht unterbricht; Bytes werden ohne RAM-Aufblähung direkt an ihre Byte-Offsets auf die Festplatte geschrieben.
  3. **Stufe 3 — Standard Single-Thread (`chrome.downloads`):** Automatischer Fallback, falls der Server keine Byte-Ranges unterstützt oder parallele Verbindungen drosselt (`429` / `403`); auch manuell in den Popup-Einstellungen (`⚙`, gespeichert in `chrome.storage.local`) wählbar.
- **Native-Messaging-`yt-dlp`-Engine**: Führt Video und Audio lokal über `yt-dlp` + `ffmpeg` zusammen, meldet Live-Fortschritt/Geschwindigkeit/ETA, prüft vor dem Download auf Duplikate und bricht den gesamten Prozessbaum inklusive `%TEMP%`-Bereinigung ab.
- **Qualitätsvoreinstellungen & Ausgabevorlagen**: Dunkles Dropdown (`Beste`, `1080p`, `720p`, `480p`, `Nur Audio` `.m4a`) mit qualitätsmarkierten Dateinamen, Entfernen führender Benachrichtigungszähler (`stripLeadingNotificationCount`) und Windows-`MAX_PATH`-sicheren Vorlagen (`%(title).80B [%(id).32B]`).
- **`yt-dlp`-Befehl kopieren**: Gibt `--referer`, `-N 8`, `-P "%USERPROFILE%\Downloads"` und doppelt zitierte Flags aus, die sowohl mit `cmd.exe` als auch mit PowerShell kompatibel sind.
- **Lokalisierung (`chrome.i18n`)**: `_locales/`-Übersetzungen für `en`, `uk`, `es`, `pt_BR`, `hi`, `id`, `tr`, `pl` und `de`.

</details>

## Voraussetzungen

- **Windows 10 / 11**
- Chromium-basierter Browser (**Google Chrome**, **Vivaldi** oder **Microsoft Edge**)
- [**Deno**](https://deno.com/) (führt `native-host/host.js` aus)
- [**yt-dlp**](https://github.com/yt-dlp/yt-dlp), [**ffmpeg**](https://ffmpeg.org/) (`ffmpeg.exe` & `ffprobe.exe`) und optional [**aria2c**](https://aria2.github.io/) (`aria2c.exe` für Stufe-1-Multi-Connection-MP4-Downloads) — entweder im System-`PATH` oder im Stammverzeichnis des Repositorys neben `manifest.json`

Schnellinstallation über den Windows Package Manager (`winget`) in PowerShell oder der Eingabeaufforderung:

```powershell
winget install DenoLand.Deno yt-dlp.yt-dlp Gyan.FFmpeg aria2.aria2
```

*(Starten Sie Terminal und Browser anschließend neu, damit der aktualisierte `PATH` wirksam wird.)*

## Installation & Einrichtung

1. **Entpackte Erweiterung laden:**
   - Öffnen Sie `chrome://extensions` (oder `vivaldi://extensions` / `edge://extensions`).
   - Aktivieren Sie den **Entwicklermodus**, klicken Sie auf **Entpackte Erweiterung laden** und wählen Sie diesen Repository-Ordner aus.
   - Kopieren Sie die generierte **Erweiterungs-ID (Extension ID)**.
2. **Native Messaging Host registrieren:**
   - Führen Sie `native-host\install.bat` aus (oder übergeben Sie die ID direkt):
     ```bat
     native-host\install.bat <EXTENSION_ID>
     ```
   - Dies schreibt `native-host\com.streamgrab.host.json` und registriert die Datei unter:
     `HKCU\Software\Google\Chrome\NativeMessagingHosts\com.streamgrab.host`
   - *Microsoft-Edge-Nutzer:* Registrieren Sie denselben Manifestpfad zusätzlich in PowerShell unter dem Edge-Schlüssel:
     ```powershell
     reg add "HKCU\Software\Microsoft\Edge\NativeMessagingHosts\com.streamgrab.host" /ve /t REG_SZ /d "$PWD\native-host\com.streamgrab.host.json" /f
     ```
3. **Neu laden & verwenden:**
   - Klicken Sie in `chrome://extensions` bei StreamGrab auf das Neu-laden-Symbol, öffnen Sie eine Seite mit Videowiedergabe und klicken Sie im Popup auf **Herunterladen**.

## `yt-dlp` aktuell halten

Videoplattformen ändern ihre Stream-Formate häufig. Wenn Downloads plötzlich fehlschlagen, aktualisieren Sie zuerst `yt-dlp`:

```powershell
# Bei Installation über winget
winget upgrade yt-dlp.yt-dlp

# Bei Verwendung einer eigenständigen yt-dlp.exe
yt-dlp -U
```

<details>
<summary>Projektstruktur & Verifizierung</summary>

### Projektstruktur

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

### Verifizierung

Typprüfen Sie alle JavaScript-Module und führen Sie die Testsuite mit Deno aus:

```powershell
deno check --no-lock i18n.js stream-filters.js mp4-downloader.js background.js index.js transfer.js native-host/host.js native-host/host-utils.js tests/verify_streamgrab.mjs tests/verify_mp4_and_i18n.mjs tests/verify_meta_and_errors.mjs tests/verify_native_host.mjs
deno run --allow-read tests/verify_streamgrab.mjs
deno run --allow-read --allow-net tests/verify_mp4_and_i18n.mjs
deno run --allow-read tests/verify_meta_and_errors.mjs
deno run --allow-run --allow-read --allow-write --allow-env --allow-net tests/verify_native_host.mjs
```

</details>
