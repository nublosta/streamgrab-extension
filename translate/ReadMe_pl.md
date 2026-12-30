<div align="center">
  <img src="../icon128.png" alt="StreamGrab" width="96">
  <h1>StreamGrab</h1>
  <p>Lekkie, lokalne rozszerzenie przeglądarki Manifest V3 oraz host Windows Native Messaging do przechwytywania strumieni HLS, MPEG-DASH, Vimeo, Meta/Threads i bezpośrednich plików MP4/WebM.</p>

  <p>
    <a href="../README.md">English</a> |
    <a href="ReadMe_uk.md">Українська</a> |
    <a href="ReadMe_es.md">Español</a> |
    <a href="ReadMe_pt-BR.md">Português (BR)</a> |
    <a href="ReadMe_hi.md">हिन्दी</a> |
    <a href="ReadMe_id.md">Bahasa Indonesia</a> |
    <a href="ReadMe_tr.md">Türkçe</a> |
    <strong>Polski</strong> |
    <a href="ReadMe_de.md">Deutsch</a>
  </p>

  <p>
    <img src="https://img.shields.io/badge/version-v2.5.0-blue" alt="Wersja">
    <img src="https://img.shields.io/badge/platform-Windows%2010%2F11-0078D6" alt="Platforma">
    <img src="https://img.shields.io/badge/manifest-V3-4285F4" alt="Manifest">
    <img src="https://img.shields.io/badge/native%20host-Deno-000000" alt="Środowisko">
  </p>
</div>

<p align="center">
  <img src="../docs/screenshots/pl/choice.png" alt="Obsługiwane formaty i presety jakości w StreamGrab" width="32%">
  <img src="../docs/screenshots/pl/settings.png" alt="Panel ustawień StreamGrab" width="32%">
  <img src="../docs/screenshots/pl/speed.png" alt="Postęp i prędkość pobierania w StreamGrab" width="32%">
</p>

<details>
<summary>Przebieg</summary>

<p align="center">
  <em>Krótki podgląd: wykryte strumienie i presety jakości → postęp i prędkość pobierania na żywo → Ustawienia (ciemny motyw) → Ustawienia (jasny motyw).</em>
</p>
<p align="center">
  <img src="../docs/screenshots/demo-flow.gif" alt="Przebieg StreamGrab: formaty, postęp, ciemny i jasny motyw" width="380">
</p>

</details>

## Przegląd i funkcje

- **Wykrywanie strumieni adaptacyjnych i deduplikacja**: Odfiltrowuje pofragmentowane chunki fMP4/TS, nadając priorytet manifestom i łącząc duplikaty tokenów CDN w jedną kartę.
- **Integracja z mostkiem YT-Sniper**: Na obsługiwanych stronach YouTube (`/watch`, `/shorts`, `/playlist`, `/show`, `/@handle`, `/channel`) wyświetla kartę **„Pobierz w YT-Sniper”** obsługiwaną przez `com.streamgrab.host` (`bridge-check` / `bridge-launch`) ze zlokalizowanym linkiem **„Pobierz z GitHub”** ([YT-Sniper](https://github.com/nublosta/YT-Sniper)). Liczba elementów w kolekcjach jest odczytywana z odznak czasu trwania miniatur (`badge-shape.ytBadgeShapeThumbnailBadge`) i wyświetlana w nagłówku okna oraz na ikonie paska narzędzi (limit `50+` dla kolekcji, `1` dla `/watch` i `/shorts`).
- **Strumienie MSE Meta / Threads**: Wykrywa segmentowane żądania `fbcdn.net` / `cdninstagram.com` (`bytestart`/`byteend` lub `video/mp4`/`audio/mp4`), zachowuje podpisane parametry zapytania bez zmian, grupuje ścieżki wideo i audio oraz łączy je w `%TEMP%` za pomocą `ffmpeg` (`Wideo + Audio`, `Tylko wideo` lub `Tylko audio`).
- **Czyste filtrowanie `BLOB VIDEO`**: Obsługuje pobieranie `blob:` w karcie na stronach takich jak Telegram Web, ukrywając zbędne duplikaty MSE `BLOB VIDEO` na stronach YouTube oraz Meta/Threads.
- **Pobieranie MP4 z plikami cookie i obsługą antybotów**: Rozpoznaje magazyny cookie kart incognito/prywatnych (`chrome.cookies.getAllCookieStores`) i przekazuje nagłówki `Referer`, `User-Agent`, `Accept-Encoding: identity` oraz `Sec-Fetch-*` do `aria2c` wraz z walidacją integralności po pobraniu.
- **Stały dziennik i sterowanie**: Zapisuje rotowany dziennie plik `%LOCALAPPDATA%\StreamGrab\logs\streamgrab.log` z czytelnymi błędami `aria2c`, przyciskami **Otwórz folder** (`reveal-log`), **Kopiuj dziennik** oraz dwustopniowym **Wyczyść dziennik**.
- **3-poziomowa prywatność / maskowanie (`off` | `basic` | `max`)**: Osobny wiersz **Prywatność** kontroluje maskowanie domen, ścieżek/parametrów, pełnych URL-i, nazw plików i ścieżek użytkownika w dzienniku, schowku i interfejsie bez wpływu na rzeczywiste pobieranie.
- **Sprawdzanie aktualizacji zależności na żądanie**: Szybka lokalna kontrola przy otwarciu okna oraz ręczny przycisk **Sprawdź aktualizacje** (`winget upgrade` / rezerwa GitHub Releases) dla `aria2c`, `yt-dlp` i `ffmpeg`.
- **Przycisk Odśwież i wskaźnik stanu na żywo**: Ponownie skanuje aktywną kartę bez przeładowania i pokazuje 5-stanowy wskaźnik (czerwony: brak `ffmpeg`, pulsujący cyjan: most YT-Sniper, pulsujący zielony: aktywne pobieranie, stały zielony: wykryto media, szary: bezczynny).
- **3-poziomowy hybrydowy downloader MP4/WebM**: Automatycznie przełącza się z wielopołączeniowego natywnego `aria2c` na wielowątkowe pobieranie `Range` w przeglądarce (`transfer.html`) oraz standardowy mechanizm `chrome.downloads`.
- **Inspekcja manifestów HLS**: Analizuje niezabezpieczone playlisty HLS (bez DRM), pokazując liczbę segmentów, czas trwania, typ kontenera (`TS` / `fMP4`), liczbę wariantów, status `LIVE` i wykrycie DRM.
- **Pobieranie przez lokalny `yt-dlp` jednym kliknięciem**: Uruchamia lokalnie `yt-dlp` + `ffmpeg`, aby scalić wideo i audio w `%USERPROFILE%\Downloads` z podglądem postępu, prędkości, ETA, sprawdzaniem duplikatów i czystym anulowaniem.
- **Presety jakości i czyste nazwy plików**: Ciemny selektor presetów (`Najlepsza`, `1080p`, `720p`, `480p`, `Tylko audio` `.m4a`) z tagami jakości w nazwach plików, automatycznym usuwaniem początkowych liczników nieprzeczytanych powiadomień (np. `(2) `, `[3] `) i szablonami wyjściowymi bezpiecznymi dla Windows `MAX_PATH`.
- **Kopiowanie polecenia `yt-dlp`**: Generuje gotowe polecenia zgodne zarówno z Windows `cmd.exe`, jak i PowerShell.
- **9 języków interfejsu**: Zawiera tłumaczenia `chrome.i18n` (`_locales/`) dla English, Українська, Español, Português (BR), हिन्दी, Bahasa Indonesia, Türkçe, Polski i Deutsch.

<details>
<summary>Pod maską / Szczegóły techniczne</summary>

### Architektura

```text
Popup UI (index.js)  ──▶  Transfer Window (transfer.html / transfer.js) [Tier 2 Range + FileSystem API]
  ↕  chrome.runtime messages + chrome.storage.{session,local}
Service Worker (background.js) + Stream Filters (stream-filters.js) + MP4 Engine (mp4-downloader.js)
  ↕  chrome.runtime.connectNative("com.streamgrab.host")
Native Messaging Host (native-host/host.bat → Deno native-host/host.js)
  ├─▶ yt-dlp (+ ffmpeg / ffprobe) → %USERPROFILE%\Downloads   [HLS / DASH / Vimeo]
  └─▶ aria2c (-x 8 -s 8 -k 1M)    → %USERPROFILE%\Downloads   [Tier 1 MP4 / WebM]
```

### Szczegóły techniczne

- **Adaptacyjne filtrowanie strumieni**: Ignoruje pofragmentowane chunki (`range=`, `/sep/`, `/parcel/`, `/segment`, `.m4s`, `.ts`, fragmenty `Content-Range` oraz chunki `< 2 MB`), nadając priorytet manifestom i łącząc duplikaty tokenów CDN.
- **3-poziomowy hybrydowy wielowątkowy downloader MP4/WebM**:
  1. **Poziom 1 — Host natywny (`aria2c`):** Wielopołączeniowe (`-x 8 -s 8 -k 1M`) pobieranie bezpośrednio do `%USERPROFILE%\Downloads` z przechwyconym `Referer`, `User-Agent` i plikami cookie domeny (`chrome.cookies`), izolacją `%TEMP%` oraz czystym anulowaniem.
  2. **Poziom 2 — Wielowątkowość w przeglądarce (`Range` + `showSaveFilePicker`):** Sprawdza `Accept-Ranges: bytes` / `206 Partial Content` i pobiera fragmenty równolegle (6 workerów z ponawianiem i backoffem) w dedykowanym oknie transferu (`transfer.html`), dzięki czemu zamknięcie popupu nie przerywa pobierania, a bajty są zapisywane bezpośrednio na dysk na odpowiednich offsetach bez obciążania RAM-u.
  3. **Poziom 3 — Standardowy jednowątkowy (`chrome.downloads`):** Automatyczny tryb awaryjny, gdy serwer nie obsługuje zakresów bajtów lub ogranicza połączenia równoległe (`429` / `403`); można go też wybrać ręcznie w ustawieniach popupu (`⚙`, zapisywanych w `chrome.storage.local`).
- **Silnik Native Messaging `yt-dlp`**: Łączy wideo i audio lokalnie za pomocą `yt-dlp` + `ffmpeg`, raportuje postęp/prędkość/ETA na żywo, sprawdza duplikaty przed pobraniem i zamyka całe drzewo procesów wraz z czyszczeniem `%TEMP%` po anulowaniu.
- **Presety jakości i szablony wyjściowe**: Ciemne rozwijane menu (`Najlepsza`, `1080p`, `720p`, `480p`, `Tylko audio` `.m4a`) z tagami jakości w nazwach plików, usuwaniem początkowych liczników powiadomień (`stripLeadingNotificationCount`) oraz szablonami bezpiecznymi dla Windows `MAX_PATH` (`%(title).80B [%(id).32B]`).
- **Kopiowanie polecenia `yt-dlp`**: Generuje flagi `--referer`, `-N 8`, `-P "%USERPROFILE%\Downloads"` w podwójnych cudzysłowach zgodnych z `cmd.exe` i PowerShell.
- **Lokalizacja (`chrome.i18n`)**: Tłumaczenia `_locales/` dla `en`, `uk`, `es`, `pt_BR`, `hi`, `id`, `tr`, `pl` i `de`.

</details>

## Wymagania wstępne

- **Windows 10 / 11**
- Przeglądarka oparta na Chromium (**Google Chrome**, **Vivaldi** lub **Microsoft Edge**)
- [**Deno**](https://deno.com/) (uruchamia `native-host/host.js`)
- [**yt-dlp**](https://github.com/yt-dlp/yt-dlp), [**ffmpeg**](https://ffmpeg.org/) (`ffmpeg.exe` & `ffprobe.exe`) oraz opcjonalnie [**aria2c**](https://aria2.github.io/) (`aria2c.exe` do wielopołączeniowego pobierania MP4 poziomu 1) — w zmiennej systemowej `PATH` lub w katalogu głównym repozytorium obok `manifest.json`

Szybka instalacja przez Windows Package Manager (`winget`) w PowerShell lub Wierszu poleceń:

```powershell
winget install DenoLand.Deno yt-dlp.yt-dlp Gyan.FFmpeg aria2.aria2
```

*(Następnie uruchom ponownie terminal i przeglądarkę, aby zaktualizowana zmienna `PATH` zaczęła działać.)*

## Instalacja i konfiguracja

1. **Załaduj rozpakowane rozszerzenie:**
   - Otwórz `chrome://extensions` (lub `vivaldi://extensions` / `edge://extensions`).
   - Włącz **Tryb dewelopera**, kliknij **Załaduj rozpakowane** i wybierz folder tego repozytorium.
   - Skopiuj wygenerowany **Identyfikator rozszerzenia (Extension ID)**.
2. **Zarejestruj host Native Messaging:**
   - Uruchom `native-host\install.bat` (lub przekaż ID bezpośrednio):
     ```bat
     native-host\install.bat <EXTENSION_ID>
     ```
   - Skrypt zapisuje `native-host\com.streamgrab.host.json` i rejestruje go w kluczu:
     `HKCU\Software\Google\Chrome\NativeMessagingHosts\com.streamgrab.host`
   - *Użytkownicy Microsoft Edge:* zarejestruj również tę samą ścieżkę manifestu pod kluczem Edge w PowerShell:
     ```powershell
     reg add "HKCU\Software\Microsoft\Edge\NativeMessagingHosts\com.streamgrab.host" /ve /t REG_SZ /d "$PWD\native-host\com.streamgrab.host.json" /f
     ```
3. **Przeładuj i używaj:**
   - Kliknij ikonę odświeżania przy StreamGrab w `chrome://extensions`, otwórz stronę z wideo i kliknij **Pobierz** w oknie popup.

## Aktualizacja `yt-dlp`

Platformy wideo często zmieniają formaty strumieni. Jeśli pobieranie nagle przestaje działać, najpierw zaktualizuj `yt-dlp`:

```powershell
# Jeśli zainstalowano przez winget
winget upgrade yt-dlp.yt-dlp

# Jeśli używasz samodzielnego pliku yt-dlp.exe
yt-dlp -U
```

<details>
<summary>Struktura projektu i weryfikacja</summary>

### Struktura projektu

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

### Weryfikacja

Sprawdź typy wszystkich modułów JavaScript i uruchom zestaw testów w Deno:

```powershell
deno check --no-lock i18n.js stream-filters.js mp4-downloader.js background.js index.js transfer.js native-host/host.js native-host/host-utils.js tests/verify_streamgrab.mjs tests/verify_mp4_and_i18n.mjs tests/verify_meta_and_errors.mjs tests/verify_native_host.mjs
deno run --allow-read tests/verify_streamgrab.mjs
deno run --allow-read --allow-net tests/verify_mp4_and_i18n.mjs
deno run --allow-read tests/verify_meta_and_errors.mjs
deno run --allow-run --allow-read --allow-write --allow-env --allow-net tests/verify_native_host.mjs
```

</details>
