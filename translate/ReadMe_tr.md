<div align="center">
  <img src="../icon128.png" alt="StreamGrab" width="96">
  <h1>StreamGrab</h1>
  <p>HLS, MPEG-DASH, Vimeo, Meta/Threads ve doğrudan MP4/WebM akışlarını yakalamak için hafif, yerel öncelikli bir Manifest V3 tarayıcı uzantısı ve Windows Native Messaging ana bilgisayarı.</p>

  <p>
    <a href="../README.md">English</a> |
    <a href="ReadMe_uk.md">Українська</a> |
    <a href="ReadMe_es.md">Español</a> |
    <a href="ReadMe_pt-BR.md">Português (BR)</a> |
    <a href="ReadMe_hi.md">हिन्दी</a> |
    <a href="ReadMe_id.md">Bahasa Indonesia</a> |
    <strong>Türkçe</strong> |
    <a href="ReadMe_pl.md">Polski</a> |
    <a href="ReadMe_de.md">Deutsch</a>
  </p>

  <p>
    <img src="https://img.shields.io/badge/version-v2.5.0-blue" alt="Sürüm">
    <img src="https://img.shields.io/badge/platform-Windows%2010%2F11-0078D6" alt="Platform">
    <img src="https://img.shields.io/badge/manifest-V3-4285F4" alt="Manifest">
    <img src="https://img.shields.io/badge/native%20host-Deno-000000" alt="Çalışma zamanı">
  </p>
</div>

<p align="center">
  <img src="../docs/screenshots/tr/choice.png" alt="StreamGrab desteklenen biçimler ve kalite ön ayarları" width="32%">
  <img src="../docs/screenshots/tr/settings.png" alt="StreamGrab ayarlar paneli" width="32%">
  <img src="../docs/screenshots/tr/speed.png" alt="StreamGrab indirme ilerlemesi ve hızları" width="32%">
</p>

<details>
<summary>Akış</summary>

<p align="center">
  <em>Kısa önizleme: algılanan akışlar ve kalite ön ayarları → canlı indirme ilerlemesi ve hız → Ayarlar (koyu tema) → Ayarlar (açık tema).</em>
</p>
<p align="center">
  <img src="../docs/screenshots/demo-flow.gif" alt="StreamGrab akışı: biçimler, ilerleme, koyu ve açık temalar" width="380">
</p>

</details>

## Genel Bakış ve Özellikler

- **Uyarlanabilir Akış Algılama ve Tekilleştirme**: Parçalanmış fMP4/TS yığınlarını filtrelerken manifestlere öncelik verir ve yinelenen CDN belirteçlerini tek bir kartta birleştirir.
- **YT-Sniper Köprü Entegrasyonu**: Desteklenen YouTube yollarında (`/watch`, `/shorts`, `/playlist`, `/show`, `/@handle`, `/channel`), yerelleştirilmiş **"GitHub'dan edinin"** bağlantısı ([YT-Sniper](https://github.com/nublosta/YT-Sniper)) ile `com.streamgrab.host` (`bridge-check` / `bridge-launch`) destekli bir **"YT-Sniper ile İndir"** kartı gösterir. Koleksiyon öğe sayıları küçük resim süre rozetlerinden (`badge-shape.ytBadgeShapeThumbnailBadge`) okunur ve açılır pencere başlığına ile araç çubuğu simge rozetine yansıtılır (koleksiyonlarda `50+` sınırı, `/watch` ve `/shorts` için `1`).
- **Meta / Threads MSE Akışları**: Bölünmüş `fbcdn.net` / `cdninstagram.com` medya isteklerini (`bytestart`/`byteend` veya `video/mp4`/`audio/mp4`) algılar, imzalı sorgu belirteçlerini aynen korur, video ve ses parçalarını gruplar ve bunları `%TEMP%` içinde `ffmpeg` ile birleştirir (`Video + Ses`, `Yalnızca video` veya `Yalnızca ses`).
- **Temiz `BLOB VIDEO` Filtreleme**: Telegram Web gibi sitelerde sekme içi `blob:` indirmelerini desteklerken YouTube ve Meta/Threads rotalarındaki başıboş MSE `BLOB VIDEO` kopyalarını gizler.
- **Çerez Kimlik Doğrulamalı ve Anti-Bot MP4 İndirmeleri**: Gizli/özel pencere çerez depolarını (`chrome.cookies.getAllCookieStores`) çözümler ve `Referer`, `User-Agent`, `Accept-Encoding: identity` ile `Sec-Fetch-*` üstbilgilerini bütünlük doğrulamasıyla `aria2c` aracına iletir.
- **Sürekli Günlük Kaydı ve Denetimler**: `%LOCALAPPDATA%\StreamGrab\logs\streamgrab.log` dosyasında günlük döndürme, okunabilir `aria2c` hata özetleri, **Klasörü aç** (`reveal-log`), **Günlüğü kopyala** ve 2 adımlı **Günlükleri temizle** düğmelerini sunar.
- **3 Düzeyli Gizlilik / Maskeleme (`off` | `basic` | `max`)**: Ayrı **Gizlilik** satırı, gerçek indirmeleri veya diskteki dosya adlarını etkilemeden günlüklerde, panoda ve arayüzde alan adlarını, yolları/sorguları, tam URL'leri, dosya adlarını ve kullanıcı yollarını maskeler.
- **İsteğe Bağlı Bağımlılık Güncelleme Kontrolü**: Açılışta hızlı yerel kontrol ve `aria2c`, `yt-dlp`, `ffmpeg` için manuel **Güncellemeleri denetle** düğmesi (`winget upgrade` / GitHub Releases yedeği).
- **Yenile Düğmesi ve Canlı Durum Göstergesi**: Etkin sekmeyi yeniden yüklemeden tarar ve 5 durumlu göstergede özetler (kırmızı: `ffmpeg` eksik, yanıp sönen camgöbeği: YT-Sniper köprüsü, yanıp sönen yeşil: aktif indirme, sabit yeşil: medya bulundu, gri: boşta).
- **3 Katmanlı Hibrit MP4/WebM İndirici**: Çok bağlantılı yerel `aria2c`'den çok iş parçacıklı tarayıcı `Range` akışına (`transfer.html`) ve standart `chrome.downloads` yedeğine otomatik olarak geçer.
- **HLS Manifest İncelemesi**: DRM olmayan HLS çalma listelerini ayrıştırarak segment sayısını, süreyi, kapsayıcı türünü (`TS` / `fMP4`), varyant sayısını, `LIVE` durumunu ve DRM algılamasını gösterir.
- **Tek Tıkla Yerel `yt-dlp` İndirmeleri**: Canlı ilerleme, hız, kalan süre (ETA), kopya kontrolü ve temiz iptal ile video ve sesi `%USERPROFILE%\Downloads` klasöründe birleştirmek için `yt-dlp` + `ffmpeg`'i yerel olarak çalıştırır.
- **Kalite Ön Ayarları ve Temiz Dosya Adları**: Kalite etiketli dosya adlarına sahip koyu temalı ön ayar seçici (`En iyi`, `1080p`, `720p`, `480p`, `Yalnızca ses` `.m4a`), baştaki okunmamış bildirim sayılarının otomatik kaldırılması (örn. `(2) `, `[3] `) ve Windows `MAX_PATH` güvenli çıktı şablonları.
- **`yt-dlp` Komutunu Kopyala**: Hem Windows `cmd.exe` hem de PowerShell ile uyumlu çalıştırmaya hazır komutlar oluşturur.
- **9 Çalışma Zamanı Dili**: English, Українська, Español, Português (BR), हिन्दी, Bahasa Indonesia, Türkçe, Polski ve Deutsch için `chrome.i18n` çevirileri (`_locales/`) içerir.

<details>
<summary>Arka planda / Teknik ayrıntılar</summary>

### Mimari

```text
Popup UI (index.js)  ──▶  Transfer Window (transfer.html / transfer.js) [Tier 2 Range + FileSystem API]
  ↕  chrome.runtime messages + chrome.storage.{session,local}
Service Worker (background.js) + Stream Filters (stream-filters.js) + MP4 Engine (mp4-downloader.js)
  ↕  chrome.runtime.connectNative("com.streamgrab.host")
Native Messaging Host (native-host/host.bat → Deno native-host/host.js)
  ├─▶ yt-dlp (+ ffmpeg / ffprobe) → %USERPROFILE%\Downloads   [HLS / DASH / Vimeo]
  └─▶ aria2c (-x 8 -s 8 -k 1M)    → %USERPROFILE%\Downloads   [Tier 1 MP4 / WebM]
```

### Teknik Ayrıntılar

- **Uyarlanabilir Akış Filtreleme**: Akış manifestlerine öncelik verirken ve yinelenen CDN belirteçlerini birleştirirken parçalanmış öbekleri (`range=`, `/sep/`, `/parcel/`, `/segment`, `.m4s`, `.ts`, `Content-Range` parçaları ve `< 2 MB` öbekler) yok sayar.
- **3 Katmanlı Hibrit Çok İş Parçacıklı MP4/WebM İndirici**:
  1. **Katman 1 — Yerel Ana Bilgisayar (`aria2c`):** Yakalanan `Referer`, `User-Agent` ve alan adı çerezleri (`chrome.cookies`), `%TEMP%` izolasyonu ve temiz iptal ile doğrudan `%USERPROFILE%\Downloads` klasörüne çok bağlantılı (`-x 8 -s 8 -k 1M`) indirme.
  2. **Katman 2 — Tarayıcı Çok İş Parçacıklı (`Range` + `showSaveFilePicker`):** `Accept-Ranges: bytes` / `206 Partial Content` desteğini sınar ve araç çubuğu açılır penceresinin kapatılması aktarımları kesintiye uğratmasın diye özel bir uzantı aktarım penceresinde (`transfer.html`) parçaları eşzamanlı olarak (yeniden deneme ve geri çekilmeli 6 çalışan) indirir, baytları RAM şişmeden doğrudan diskteki bayt ofsetlerine yazar.
  3. **Katman 3 — Standart Tek İş Parçacıklı (`chrome.downloads`):** Sunucu bayt aralıklarını desteklemiyorsa veya paralel bağlantıları hız sınırlıyorsa (`429` / `403`) otomatik yedekleme yapar veya açılır pencere ayarlarından (`⚙`, `chrome.storage.local` içinde saklanır) manuel olarak seçilebilir.
- **Native Messaging `yt-dlp` Motoru**: Video ve sesi `yt-dlp` + `ffmpeg` aracılığıyla yerel olarak birleştirir, canlı ilerleme/hız/ETA bildirir, indirme öncesi kopya kontrolleri yapar ve `%TEMP%` temizliği ile işlem ağacı iptali gerçekleştirir.
- **Kalite Ön Ayarları ve Çıktı Şablonları**: Kalite etiketli dosya adları, baştaki bildirim rozeti temizleme (`stripLeadingNotificationCount`) ve Windows `MAX_PATH` güvenli çıktı şablonlarına (`%(title).80B [%(id).32B]`) sahip özel koyu temalı açılır menü (`En iyi`, `1080p`, `720p`, `480p`, `Yalnızca ses` `.m4a`).
- **`yt-dlp` Komutunu Kopyala**: Hem `cmd.exe` hem de PowerShell ile uyumlu `--referer`, `-N 8`, `-P "%USERPROFILE%\Downloads"` ve çift tırnaklı bayraklar üretir.
- **Yerelleştirme (`chrome.i18n`)**: `en`, `uk`, `es`, `pt_BR`, `hi`, `id`, `tr`, `pl` ve `de` için `_locales/` çevirileri.

</details>

## Ön Koşullar

- **Windows 10 / 11**
- Chromium tabanlı tarayıcı (**Google Chrome**, **Vivaldi** veya **Microsoft Edge**)
- [**Deno**](https://deno.com/) (`native-host/host.js` dosyasını çalıştırır)
- [**yt-dlp**](https://github.com/yt-dlp/yt-dlp), [**ffmpeg**](https://ffmpeg.org/) (`ffmpeg.exe` & `ffprobe.exe`) ve isteğe bağlı olarak [**aria2c**](https://aria2.github.io/) (Katman 1 çok bağlantılı MP4 indirmeleri için `aria2c.exe`) — sistem `PATH` değişkeninde veya `manifest.json` ile aynı depo kök klasöründe

PowerShell veya Komut İstemi'nde Windows Package Manager (`winget`) ile hızlı kurulum:

```powershell
winget install DenoLand.Deno yt-dlp.yt-dlp Gyan.FFmpeg aria2.aria2
```

*(Güncellenen `PATH`'in etkili olması için ardından terminalinizi ve tarayıcınızı yeniden başlatın.)*

## Kurulum ve Ayarlar

1. **Paketlenmemiş uzantıyı yükleyin:**
   - `chrome://extensions` (veya `vivaldi://extensions` / `edge://extensions`) adresini açın.
   - **Geliştirici modu**'nu etkinleştirin, **Paketlenmemiş öğe yükle**'ye tıklayın ve bu depo klasörünü seçin.
   - Oluşturulan **Uzantı Kimliğini (Extension ID)** kopyalayın.
2. **Native Messaging ana bilgisayarını kaydedin:**
   - `native-host\install.bat` dosyasını çalıştırın (veya kimliği doğrudan iletin):
     ```bat
     native-host\install.bat <EXTENSION_ID>
     ```
   - Bu işlem `native-host\com.streamgrab.host.json` dosyasını yazar ve şu konuma kaydeder:
     `HKCU\Software\Google\Chrome\NativeMessagingHosts\com.streamgrab.host`
   - *Microsoft Edge kullanıcıları:* PowerShell'de aynı manifest yolunu Edge'in anahtarı altına da kaydedin:
     ```powershell
     reg add "HKCU\Software\Microsoft\Edge\NativeMessagingHosts\com.streamgrab.host" /ve /t REG_SZ /d "$PWD\native-host\com.streamgrab.host.json" /f
     ```
3. **Yeniden yükleyin ve kullanın:**
   - `chrome://extensions` sayfasında StreamGrab üzerindeki yenile simgesine tıklayın, video oynatılan bir sayfa açın ve açılır pencerede **İndir**'e tıklayın.

## `yt-dlp`'yi Güncel Tutma

Video platformları akış biçimlerini sık sık değiştirir. İndirmeler aniden başarısız olmaya başlarsa önce `yt-dlp`'yi güncelleyin:

```powershell
# winget ile kurulduysa
winget upgrade yt-dlp.yt-dlp

# Bağımsız yt-dlp.exe ikili dosyası kullanılıyorsa
yt-dlp -U
```

<details>
<summary>Proje Yapısı ve Doğrulama</summary>

### Proje Yapısı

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

### Doğrulama

Tüm JavaScript modüllerinin tür denetimini yapın ve doğrulama paketini Deno ile çalıştırın:

```powershell
deno check --no-lock i18n.js stream-filters.js mp4-downloader.js background.js index.js transfer.js native-host/host.js native-host/host-utils.js tests/verify_streamgrab.mjs tests/verify_mp4_and_i18n.mjs tests/verify_meta_and_errors.mjs tests/verify_native_host.mjs
deno run --allow-read tests/verify_streamgrab.mjs
deno run --allow-read --allow-net tests/verify_mp4_and_i18n.mjs
deno run --allow-read tests/verify_meta_and_errors.mjs
deno run --allow-run --allow-read --allow-write --allow-env --allow-net tests/verify_native_host.mjs
```

</details>
