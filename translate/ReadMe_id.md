<div align="center">
  <img src="../icon128.png" alt="StreamGrab" width="96">
  <h1>StreamGrab</h1>
  <p>Ekstensi browser Manifest V3 yang ringan dan lokal serta host Windows Native Messaging untuk menangkap aliran HLS, MPEG-DASH, Vimeo, Meta/Threads, dan MP4/WebM langsung.</p>

  <p>
    <a href="../README.md">English</a> |
    <a href="ReadMe_uk.md">Українська</a> |
    <a href="ReadMe_es.md">Español</a> |
    <a href="ReadMe_pt-BR.md">Português (BR)</a> |
    <a href="ReadMe_hi.md">हिन्दी</a> |
    <strong>Bahasa Indonesia</strong> |
    <a href="ReadMe_tr.md">Türkçe</a> |
    <a href="ReadMe_pl.md">Polski</a> |
    <a href="ReadMe_de.md">Deutsch</a>
  </p>

  <p>
    <img src="https://img.shields.io/badge/version-v2.5.1-blue" alt="Versi">
    <img src="https://img.shields.io/badge/platform-Windows%2010%2F11-0078D6" alt="Platform">
    <img src="https://img.shields.io/badge/manifest-V3-4285F4" alt="Manifest">
    <img src="https://img.shields.io/badge/native%20host-Deno-000000" alt="Runtime">
  </p>
</div>

<p align="center">
  <img src="../docs/screenshots/id/choice.png" alt="Format yang didukung dan preset kualitas StreamGrab" width="32%">
  <img src="../docs/screenshots/id/settings.png" alt="Panel pengaturan StreamGrab" width="32%">
  <img src="../docs/screenshots/id/speed.png" alt="Progres dan kecepatan unduhan StreamGrab" width="32%">
</p>

<details>
<summary>Alur</summary>

<p align="center">
  <em>Pratinjau singkat: aliran terdeteksi &amp; preset kualitas → progres &amp; kecepatan unduhan langsung → Pengaturan (tema gelap) → Pengaturan (tema terang).</em>
</p>
<p align="center">
  <img src="../docs/screenshots/demo-flow.gif" alt="Alur StreamGrab: format, progres, tema gelap dan terang" width="380">
</p>

</details>

## Ringkasan & Fitur

- **Deteksi Aliran Adaptif & Deduplikasi**: Menyaring potongan fMP4/TS yang terfragmentasi sambil memprioritaskan manifes dan menggabungkan token CDN duplikat menjadi satu kartu.
- **Integrasi Jembatan YT-Sniper**: Di rute YouTube yang didukung (`/watch`, `/shorts`, `/playlist`, `/show`, `/@handle`, `/channel`), menampilkan kartu **"Unduh di YT-Sniper"** yang didukung oleh `com.streamgrab.host` (`bridge-check` / `bridge-launch`) dengan tautan lokal **"Dapatkan di GitHub"** ([YT-Sniper](https://github.com/nublosta/YT-Sniper)). Jumlah item koleksi dibaca dari lencana durasi thumbnail (`badge-shape.ytBadgeShapeThumbnailBadge`) dan dicerminkan ke header popup serta lencana ikon toolbar (batas `50+` untuk koleksi, `1` untuk `/watch` dan `/shorts`).
- **Aliran MSE Meta / Threads**: Mendeteksi permintaan media tersegmen `fbcdn.net` / `cdninstagram.com` (`bytestart`/`byteend` atau `video/mp4`/`audio/mp4`), mempertahankan token kueri bertanda tangan apa adanya, mengelompokkan trek video dan audio, serta menggabungkannya di `%TEMP%` dengan `ffmpeg` (`Video + Audio`, `Video saja`, atau `Audio saja`).
- **Penyaringan `BLOB VIDEO` yang Bersih**: Mendukung unduhan `blob:` dalam tab di situs seperti Telegram Web sambil menekan duplikat MSE `BLOB VIDEO` liar di rute YouTube dan Meta/Threads.
- **Unduhan MP4 Berautentikasi Cookie & Anti-Bot**: Mendeteksi penyimpanan cookie penyamaran/pribadi (`chrome.cookies.getAllCookieStores`) dan meneruskan header `Referer`, `User-Agent`, `Accept-Encoding: identity`, serta `Sec-Fetch-*` ke `aria2c`, lengkap dengan validasi integritas pasca-unduh.
- **Log Selalu Aktif & Kontrol**: Menyimpan `streamgrab.log` berotasi harian di `%LOCALAPPDATA%\StreamGrab\logs` dengan ringkasan error `aria2c`, **Buka folder** (`reveal-log`), **Salin log**, dan **Hapus log** 2 langkah.
- **Privasi / Redaksi 3 Level (`off` | `basic` | `max`)**: Baris khusus **Privasi** untuk menyensor domain, path/query, URL penuh, nama file, dan path pengguna di log, clipboard, dan UI tanpa mengubah unduhan maupun nama file asli di disk.
- **Cek Pembaruan Dependensi Sesuai Permintaan**: Pemeriksaan lokal cepat saat popup dibuka plus tombol manual **Periksa pembaruan** (`winget upgrade` / cadangan GitHub Releases) untuk `aria2c`, `yt-dlp`, dan `ffmpeg`.
- **Tombol Segarkan & Indikator Status Langsung**: Pindai ulang tab aktif tanpa memuat ulang dan pantau 5 status prioritas (merah `ffmpeg` hilang, sian berkedip bridge YT-Sniper, hijau berkedip unduhan aktif, hijau solid media ditemukan, abu-abu siaga).
- **Pengunduh Hibrida MP4/WebM 3 Tingkat**: Secara otomatis beralih dari `aria2c` native multi-koneksi ke streaming `Range` browser multi-thread (`transfer.html`) dan fallback `chrome.downloads` standar.
- **Inspeksi Manifes HLS**: Mengurai daftar putar HLS non-DRM untuk menampilkan jumlah segmen, durasi, jenis wadah (`TS` / `fMP4`), jumlah varian, status `LIVE`, dan deteksi DRM.
- **Unduhan `yt-dlp` Native Sekali Klik**: Menjalankan `yt-dlp` + `ffmpeg` secara lokal untuk menggabungkan video dan audio ke `%USERPROFILE%\Downloads` dengan progres langsung, kecepatan, ETA, pemeriksaan duplikat, dan pembatalan bersih.
- **Preset Kualitas & Nama File Bersih**: Pemilih preset tema gelap (`Terbaik`, `1080p`, `720p`, `480p`, `Audio saja` `.m4a`) dengan nama file berlabel kualitas, penghapusan otomatis jumlah notifikasi belum dibaca di awal judul (mis. `(2) `, `[3] `), dan templat output aman untuk Windows `MAX_PATH`.
- **Salin Perintah `yt-dlp`**: Menghasilkan perintah siap jalan yang kompatibel dengan Windows `cmd.exe` maupun PowerShell.
- **9 Bahasa Runtime**: Menyediakan terjemahan `chrome.i18n` (`_locales/`) untuk English, Українська, Español, Português (BR), हिन्दी, Bahasa Indonesia, Türkçe, Polski, dan Deutsch.

<details>
<summary>Di balik layar / Detail teknis</summary>

### Arsitektur

```text
Popup UI (index.js)  ──▶  Transfer Window (transfer.html / transfer.js) [Tier 2 Range + FileSystem API]
  ↕  chrome.runtime messages + chrome.storage.{session,local}
Service Worker (background.js) + Stream Filters (stream-filters.js) + MP4 Engine (mp4-downloader.js)
  ↕  chrome.runtime.connectNative("com.streamgrab.host")
Native Messaging Host (native-host/host.bat → Deno native-host/host.js)
  ├─▶ yt-dlp (+ ffmpeg / ffprobe) → %USERPROFILE%\Downloads   [HLS / DASH / Vimeo]
  └─▶ aria2c (-x 8 -s 8 -k 1M)    → %USERPROFILE%\Downloads   [Tier 1 MP4 / WebM]
```

### Detail Teknis

- **Penyaringan Aliran Adaptif**: Mengabaikan potongan terfragmentasi (`range=`, `/sep/`, `/parcel/`, `/segment`, `.m4s`, `.ts`, fragmen `Content-Range`, dan potongan `< 2 MB`) sambil memprioritaskan manifes aliran dan menggabungkan token CDN duplikat.
- **Pengunduh MP4/WebM Multi-Thread Hibrida 3 Tingkat**:
  1. **Tingkat 1 — Host Native (`aria2c`):** Unduhan multi-koneksi (`-x 8 -s 8 -k 1M`) langsung ke `%USERPROFILE%\Downloads` dengan `Referer`, `User-Agent`, dan cookie domain yang ditangkap (`chrome.cookies`), isolasi `%TEMP%`, dan pembatalan bersih.
  2. **Tingkat 2 — Multi-Thread Browser (`Range` + `showSaveFilePicker`):** Memeriksa `Accept-Ranges: bytes` / `206 Partial Content` dan mengunduh potongan secara paralel (6 worker dengan percobaan ulang & backoff) di jendela transfer ekstensi khusus (`transfer.html`) agar menutup popup toolbar tidak pernah mengganggu transfer, menulis byte langsung ke disk pada offset byte tanpa membebani RAM.
  3. **Tingkat 3 — Single-Thread Standar (`chrome.downloads`):** Fallback otomatis jika server tidak mendukung rentang byte atau membatasi koneksi paralel (`429` / `403`), atau dapat dipilih manual di pengaturan popup (`⚙`, disimpan di `chrome.storage.local`).
- **Mesin `yt-dlp` Native Messaging**: Menggabungkan video dan audio secara lokal melalui `yt-dlp` + `ffmpeg`, melaporkan progres/kecepatan/ETA langsung, menjalankan pemeriksaan duplikat sebelum mengunduh, dan melakukan pembatalan pohon proses dengan pembersihan `%TEMP%`.
- **Preset Kualitas & Templat Output**: Dropdown tema gelap kustom (`Terbaik`, `1080p`, `720p`, `480p`, `Audio saja` `.m4a`) dengan nama file berlabel kualitas, penghapusan lencana notifikasi di awal (`stripLeadingNotificationCount`), dan templat output aman untuk Windows `MAX_PATH` (`%(title).80B [%(id).32B]`).
- **Salin Perintah `yt-dlp`**: Menghasilkan `--referer`, `-N 8`, `-P "%USERPROFILE%\Downloads"`, dan flag bertanda kutip ganda yang kompatibel dengan `cmd.exe` maupun PowerShell.
- **Lokalisasi (`chrome.i18n`)**: Terjemahan `_locales/` untuk `en`, `uk`, `es`, `pt_BR`, `hi`, `id`, `tr`, `pl`, dan `de`.

</details>

## Prasyarat

- **Windows 10 / 11**
- Browser berbasis Chromium (**Google Chrome**, **Vivaldi**, atau **Microsoft Edge**)
- [**Deno**](https://deno.com/) (menjalankan `native-host/host.js`)
- [**yt-dlp**](https://github.com/yt-dlp/yt-dlp), [**ffmpeg**](https://ffmpeg.org/) (`ffmpeg.exe` & `ffprobe.exe`), dan opsional [**aria2c**](https://aria2.github.io/) (`aria2c.exe` untuk unduhan MP4 multi-koneksi Tingkat 1) — baik di `PATH` sistem maupun ditempatkan di root repositori di sebelah `manifest.json`

Instalasi cepat melalui Windows Package Manager (`winget`) di PowerShell atau Command Prompt:

```powershell
winget install DenoLand.Deno yt-dlp.yt-dlp Gyan.FFmpeg aria2.aria2
```

*(Mulai ulang terminal dan browser setelahnya agar `PATH` yang diperbarui berlaku.)*

## Instalasi & Pengaturan

1. **Muat ekstensi yang belum dipaketkan:**
   - Buka `chrome://extensions` (atau `vivaldi://extensions` / `edge://extensions`).
   - Aktifkan **Mode pengembang**, klik **Muat yang belum dipaketkan**, lalu pilih folder repositori ini.
   - Salin **ID Ekstensi** yang dihasilkan.
2. **Daftarkan host Native Messaging:**
   - Jalankan `native-host\install.bat` (atau kirimkan ID secara langsung):
     ```bat
     native-host\install.bat <EXTENSION_ID>
     ```
   - Perintah ini menulis `native-host\com.streamgrab.host.json` dan mendaftarkannya di:
     `HKCU\Software\Google\Chrome\NativeMessagingHosts\com.streamgrab.host`
   - *Pengguna Microsoft Edge:* daftarkan juga jalur manifes yang sama di bawah kunci Edge di PowerShell:
     ```powershell
     reg add "HKCU\Software\Microsoft\Edge\NativeMessagingHosts\com.streamgrab.host" /ve /t REG_SZ /d "$PWD\native-host\com.streamgrab.host.json" /f
     ```
3. **Muat ulang & gunakan:**
   - Klik ikon muat ulang pada StreamGrab di `chrome://extensions`, buka halaman dengan pemutaran video, lalu klik **Unduh** di popup.

## Menjaga `yt-dlp` Tetap Terbaru

Platform video sering mengubah format alirannya. Jika unduhan tiba-tiba gagal, perbarui `yt-dlp` terlebih dahulu:

```powershell
# Jika diinstal melalui winget
winget upgrade yt-dlp.yt-dlp

# Jika menggunakan biner yt-dlp.exe mandiri
yt-dlp -U
```

<details>
<summary>Struktur Proyek & Verifikasi</summary>

### Struktur Proyek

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

### Verifikasi

Periksa tipe semua modul JavaScript dan jalankan rangkaian verifikasi dengan Deno:

```powershell
deno check --no-lock i18n.js stream-filters.js mp4-downloader.js background.js index.js transfer.js native-host/host.js native-host/host-utils.js tests/verify_streamgrab.mjs tests/verify_mp4_and_i18n.mjs tests/verify_meta_and_errors.mjs tests/verify_native_host.mjs
deno run --allow-read tests/verify_streamgrab.mjs
deno run --allow-read --allow-net tests/verify_mp4_and_i18n.mjs
deno run --allow-read tests/verify_meta_and_errors.mjs
deno run --allow-run --allow-read --allow-write --allow-env --allow-net tests/verify_native_host.mjs
```

</details>
