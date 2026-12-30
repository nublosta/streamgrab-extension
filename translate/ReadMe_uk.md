<div align="center">
  <img src="../icon128.png" alt="StreamGrab" width="96">
  <h1>StreamGrab</h1>
  <p>Легке локальне браузерне розширення Manifest V3 і хост Windows Native Messaging для перехоплення HLS, MPEG-DASH, Vimeo, Meta/Threads та прямих MP4/WebM потоків.</p>

  <p>
    <a href="../README.md">English</a> |
    <strong>Українська</strong> |
    <a href="ReadMe_es.md">Español</a> |
    <a href="ReadMe_pt-BR.md">Português (BR)</a> |
    <a href="ReadMe_hi.md">हिन्दी</a> |
    <a href="ReadMe_id.md">Bahasa Indonesia</a> |
    <a href="ReadMe_tr.md">Türkçe</a> |
    <a href="ReadMe_pl.md">Polski</a> |
    <a href="ReadMe_de.md">Deutsch</a>
  </p>

  <p>
    <img src="https://img.shields.io/badge/version-v2.5.1-blue" alt="Версія">
    <img src="https://img.shields.io/badge/platform-Windows%2010%2F11-0078D6" alt="Платформа">
    <img src="https://img.shields.io/badge/manifest-V3-4285F4" alt="Маніфест">
    <img src="https://img.shields.io/badge/native%20host-Deno-000000" alt="Середовище">
  </p>
</div>

<p align="center">
  <img src="../docs/screenshots/uk/choice.png" alt="Підтримувані формати та якість StreamGrab" width="32%">
  <img src="../docs/screenshots/uk/settings.png" alt="Панель налаштувань StreamGrab" width="32%">
  <img src="../docs/screenshots/uk/speed.png" alt="Прогрес і швидкість завантаження StreamGrab" width="32%">
</p>

<details>
<summary>Демо</summary>

<p align="center">
  <em>Короткий огляд: виявлені потоки та пресети якості → живий прогрес і швидкість завантаження → Налаштування (темна тема) → Налаштування (світла тема).</em>
</p>
<p align="center">
  <img src="../docs/screenshots/demo-flow.gif" alt="Демо StreamGrab: формати, прогрес, темна і світла теми" width="380">
</p>

</details>

## Огляд і можливості

- **Виявлення адаптивних потоків і дедуплікація**: Відфільтровує фрагментовані fMP4/TS-чанки, надає пріоритет маніфестам і об'єднує дублікати з різними токенами CDN в одну картку.
- **Інтеграція з містком YT-Sniper**: На підтримуваних сторінках YouTube (`/watch`, `/shorts`, `/playlist`, `/show`, `/@handle`, `/channel`) показує картку **«Завантажити в YT-Sniper»** через `com.streamgrab.host` (`bridge-check` / `bridge-launch`) із локалізованим посиланням **«Завантажити на GitHub»** ([YT-Sniper](https://github.com/nublosta/YT-Sniper)). Кількість елементів у колекціях зчитується з бейджів тривалості мініатюр (`badge-shape.ytBadgeShapeThumbnailBadge`) і дублюється в заголовку попапу та на значку розширення (ліміт `50+` для колекцій, `1` для `/watch` і `/shorts`).
- **Потоки MSE Meta / Threads**: Виявляє сегментовані запити `fbcdn.net` / `cdninstagram.com` (`bytestart`/`byteend` або `video/mp4`/`audio/mp4`), зберігає підписані параметри запиту без змін, групує відео- та аудіодоріжки і об'єднує їх у `%TEMP%` через `ffmpeg` (`Відео + Аудіо`, `Лише відео` або `Лише аудіо`).
- **Чиста фільтрація `BLOB VIDEO`**: Підтримує завантаження `blob:` у вкладці на сайтах на кшталт Telegram Web, приховуючи зайві дублікати MSE `BLOB VIDEO` на сторінках YouTube і Meta/Threads.
- **Завантаження MP4 із cookies і захистом від антибот-блокувань**: Визначає сховище cookies вікон інкогніто/приватних вікон (`chrome.cookies.getAllCookieStores`) та передає `Referer`, `User-Agent`, `Accept-Encoding: identity` і заголовки `Sec-Fetch-*` у `aria2c`, із перевіркою цілісності після завантаження.
- **Постійний журнал і керування ним**: Зберігає щоденно ротований редагований журнал у `%LOCALAPPDATA%\StreamGrab\logs\streamgrab.log` зі зрозумілими помилками `aria2c`, кнопками **Відкрити папку** (`reveal-log`), **Копіювати журнал** та двокроковим **Очистити журнал**.
- **3-рівнева приватність / редагування (`off` | `basic` | `max`)**: Окремий рядок **Приватність** керує приховуванням доменів, шляхів/параметрів, повних URL, імен файлів і шляхів користувача у журналі, буфері обміну та інтерфейсі без впливу на реальні завантаження й імена файлів на диску.
- **Перевірка оновлень залежностей на запит**: Швидка локальна перевірка під час відкриття попапу та ручна кнопка **Перевірити оновлення** (`winget upgrade` / резерв через GitHub Releases) для `aria2c`, `yt-dlp` і `ffmpeg`.
- **Кнопка `оновити` та живий індикатор стану**: Повторне сканування активної вкладки без перезавантаження та 5-становий пріоритетний індикатор (червоний — немає `ffmpeg`, пульсуючий блакитний — місток YT-Sniper, пульсуючий зелений — активне завантаження, суцільний зелений — медіа знайдено, сірий — очікування).
- **Трирівневий гібридний завантажувач MP4/WebM**: Автоматично переходить від багатопотокового `aria2c` до багатопотокового браузерного `Range`-завантаження (`transfer.html`) і стандартного `chrome.downloads`.
- **Аналіз маніфестів HLS**: Розбирає незахищені DRM-плейлисти HLS, показуючи кількість сегментів, тривалість, тип контейнера (`TS` / `fMP4`), кількість варіантів, статус `LIVE` і наявність DRM.
- **Завантаження через локальний `yt-dlp` в один клік**: Запускає `yt-dlp` + `ffmpeg` локально для злиття відео й аудіо в `%USERPROFILE%\Downloads` із живим прогресом, швидкістю, ETA, перевіркою дублікатів і чистим скасуванням.
- **Пресети якості та охайні назви файлів**: Темний селектор пресетів (`Найкраща`, `1080p`, `720p`, `480p`, `Лише аудіо` `.m4a`) із позначенням якості, автоматичним видаленням лічильників непрочитаних на початку назви (напр., `(2) `, `[3] `) і безпечними для Windows `MAX_PATH` шаблонами.
- **Копіювання команди `yt-dlp`**: Генерує готові команди, сумісні як із Windows `cmd.exe`, так і з PowerShell.
- **9 мов інтерфейсу**: Постачається з перекладами `chrome.i18n` (`_locales/`) для English, Українська, Español, Português (BR), हिन्दी, Bahasa Indonesia, Türkçe, Polski та Deutsch.

<details>
<summary>Під капотом / Технічні деталі</summary>

### Архітектура

```text
Popup UI (index.js)  ──▶  Transfer Window (transfer.html / transfer.js) [Tier 2 Range + FileSystem API]
  ↕  chrome.runtime messages + chrome.storage.{session,local}
Service Worker (background.js) + Stream Filters (stream-filters.js) + MP4 Engine (mp4-downloader.js)
  ↕  chrome.runtime.connectNative("com.streamgrab.host")
Native Messaging Host (native-host/host.bat → Deno native-host/host.js)
  ├─▶ yt-dlp (+ ffmpeg / ffprobe) → %USERPROFILE%\Downloads   [HLS / DASH / Vimeo]
  └─▶ aria2c (-x 8 -s 8 -k 1M)    → %USERPROFILE%\Downloads   [Tier 1 MP4 / WebM]
```

### Технічні деталі

- **Фільтрація адаптивних потоків**: Ігнорує фрагментовані чанки (`range=`, `/sep/`, `/parcel/`, `/segment`, `.m4s`, `.ts`, фрагменти `Content-Range` і файли `< 2 MB`), віддаючи пріоритет маніфестам і згортаючи дублікати токенів CDN.
- **Трирівневий багатопотоковий завантажувач MP4/WebM**:
  1. **Рівень 1 — Нативний хост (`aria2c`):** Багатоз'єднувальне (`-x 8 -s 8 -k 1M`) завантаження напряму в `%USERPROFILE%\Downloads` із перехопленими `Referer`, `User-Agent` і cookies домену (`chrome.cookies`), ізоляцією в `%TEMP%` і чистим скасуванням.
  2. **Рівень 2 — Багатопотоковий браузерний (`Range` + `showSaveFilePicker`):** Перевіряє `Accept-Ranges: bytes` / `206 Partial Content` і паралельно завантажує чанки (6 воркерів із повторами та затримкою) в окремому вікні (`transfer.html`), щоб закриття попапу не переривало передачу.
  3. **Рівень 3 — Стандартний однопотоковий (`chrome.downloads`):** Автоматичний резерв, якщо сервер не підтримує діапазони байтів або обмежує паралельні з'єднання (`429` / `403`), або вибір вручну в налаштуваннях (`⚙`, зберігається в `chrome.storage.local`).
- **Нативний рушій `yt-dlp`**: Об'єднує відео й аудіо локально через `yt-dlp` + `ffmpeg`, передає живий прогрес/швидкість/ETA, перевіряє дублікати перед завантаженням і завершує дерево процесів з очищенням `%TEMP%`.
- **Пресети якості та шаблони виводу**: Кастомне темне меню (`Найкраща`, `1080p`, `720p`, `480p`, `Лише аудіо` `.m4a`) із тегом якості, очищенням бейджів сповіщень (`stripLeadingNotificationCount`) і безпечними для `MAX_PATH` шаблонами (`%(title).80B [%(id).32B]`).
- **Копіювання команди `yt-dlp`**: Формує `--referer`, `-N 8`, `-P "%USERPROFILE%\Downloads"` і параметри в подвійних лапках, сумісні з `cmd.exe` і PowerShell.
- **Локалізація (`chrome.i18n`)**: Переклади `_locales/` для `en`, `uk`, `es`, `pt_BR`, `hi`, `id`, `tr`, `pl` і `de`.

</details>

## Вимоги

- **Windows 10 / 11**
- Браузер на базі Chromium (**Google Chrome**, **Vivaldi** або **Microsoft Edge**)
- [**Deno**](https://deno.com/) (запускає `native-host/host.js`)
- [**yt-dlp**](https://github.com/yt-dlp/yt-dlp), [**ffmpeg**](https://ffmpeg.org/) (`ffmpeg.exe` і `ffprobe.exe`) та, за бажанням, [**aria2c**](https://aria2.github.io/) (`aria2c.exe` для рівня 1) — у системному `PATH` або в корені репозиторію поруч із `manifest.json`

Швидке встановлення через Windows Package Manager (`winget`) у PowerShell або командному рядку:

```powershell
winget install DenoLand.Deno yt-dlp.yt-dlp Gyan.FFmpeg aria2.aria2
```

*(Після цього перезапустіть термінал і браузер, щоб оновився `PATH`.)*

## Встановлення та налаштування

1. **Завантажте розпаковане розширення:**
   - Відкрийте `chrome://extensions` (або `vivaldi://extensions` / `edge://extensions`).
   - Увімкніть **Режим розробника**, натисніть **Завантажити розпаковане** і виберіть папку цього репозиторію.
   - Скопіюйте згенерований **Extension ID**.
2. **Зареєструйте хост Native Messaging:**
   - Запустіть `native-host\install.bat` (або передайте ID напряму):
     ```bat
     native-host\install.bat <EXTENSION_ID>
     ```
   - Скрипт створює `native-host\com.streamgrab.host.json` і реєструє його за шляхом:
     `HKCU\Software\Google\Chrome\NativeMessagingHosts\com.streamgrab.host`
   - *Для Microsoft Edge:* додатково зареєструйте той самий шлях маніфесту в PowerShell:
     ```powershell
     reg add "HKCU\Software\Microsoft\Edge\NativeMessagingHosts\com.streamgrab.host" /ve /t REG_SZ /d "$PWD\native-host\com.streamgrab.host.json" /f
     ```
3. **Перезавантажте та користуйтеся:**
   - Натисніть значок перезавантаження StreamGrab у `chrome://extensions`, відкрийте сторінку з відео та натисніть **Завантажити** у попапі.

## Оновлення `yt-dlp`

Відеоплатформи часто змінюють формати потоків. Якщо завантаження раптом починають завершуватися з помилкою, спершу оновіть `yt-dlp`:

```powershell
# Якщо встановлено через winget
winget upgrade yt-dlp.yt-dlp

# Якщо використовується окремий файл yt-dlp.exe
yt-dlp -U
```

<details>
<summary>Структура проєкту та перевірка</summary>

### Структура проєкту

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

### Перевірка

Перевірте типи всіх модулів JavaScript і запустіть набір тестів через Deno:

```powershell
deno check --no-lock i18n.js stream-filters.js mp4-downloader.js background.js index.js transfer.js native-host/host.js native-host/host-utils.js tests/verify_streamgrab.mjs tests/verify_mp4_and_i18n.mjs tests/verify_meta_and_errors.mjs tests/verify_native_host.mjs
deno run --allow-read tests/verify_streamgrab.mjs
deno run --allow-read --allow-net tests/verify_mp4_and_i18n.mjs
deno run --allow-read tests/verify_meta_and_errors.mjs
deno run --allow-run --allow-read --allow-write --allow-env --allow-net tests/verify_native_host.mjs
```

</details>
