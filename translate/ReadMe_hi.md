<div align="center">
  <img src="../icon128.png" alt="StreamGrab" width="96">
  <h1>StreamGrab</h1>
  <p>HLS, MPEG-DASH, Vimeo, Meta/Threads और सीधे MP4/WebM स्ट्रीम कैप्चर करने के लिए एक हल्का, लोकल-फ़र्स्ट Manifest V3 ब्राउज़र एक्सटेंशन और Windows Native Messaging होस्ट।</p>

  <p>
    <a href="../README.md">English</a> |
    <a href="ReadMe_uk.md">Українська</a> |
    <a href="ReadMe_es.md">Español</a> |
    <a href="ReadMe_pt-BR.md">Português (BR)</a> |
    <strong>हिन्दी</strong> |
    <a href="ReadMe_id.md">Bahasa Indonesia</a> |
    <a href="ReadMe_tr.md">Türkçe</a> |
    <a href="ReadMe_pl.md">Polski</a> |
    <a href="ReadMe_de.md">Deutsch</a>
  </p>

  <p>
    <img src="https://img.shields.io/badge/version-v2.5.1-blue" alt="संस्करण">
    <img src="https://img.shields.io/badge/platform-Windows%2010%2F11-0078D6" alt="प्लेटफ़ॉर्म">
    <img src="https://img.shields.io/badge/manifest-V3-4285F4" alt="मैनिफ़ेस्ट">
    <img src="https://img.shields.io/badge/native%20host-Deno-000000" alt="रनटाइम">
  </p>
</div>

<p align="center">
  <img src="../docs/screenshots/hi/choice.png" alt="StreamGrab समर्थित फ़ॉर्मैट और गुणवत्ता" width="32%">
  <img src="../docs/screenshots/hi/settings.png" alt="StreamGrab सेटिंग्स पैनल" width="32%">
  <img src="../docs/screenshots/hi/speed.png" alt="StreamGrab डाउनलोड प्रगति और गति" width="32%">
</p>

<details>
<summary>फ़्लो</summary>

<p align="center">
  <em>संक्षिप्त झलक: पहचानी गई स्ट्रीम और गुणवत्ता प्रीसेट → लाइव डाउनलोड प्रगति और गति → सेटिंग्स (डार्क थीम) → सेटिंग्स (लाइट थीम)।</em>
</p>
<p align="center">
  <img src="../docs/screenshots/demo-flow.gif" alt="StreamGrab फ़्लो: फ़ॉर्मैट, प्रगति, डार्क और लाइट सेटिंग्स" width="380">
</p>

</details>

## अवलोकन और विशेषताएँ

- **एडैप्टिव स्ट्रीम पहचान और डिडुप्लीकेशन**: खंडित fMP4/TS चंक्स को फ़िल्टर करता है, मैनिफ़ेस्ट को प्राथमिकता देता है और डुप्लीकेट CDN टोकन को एक कार्ड में जोड़ता है।
- **YT-Sniper ब्रिज एकीकरण**: समर्थित YouTube रूट्स (`/watch`, `/shorts`, `/playlist`, `/show`, `/@handle`, `/channel`) पर `com.streamgrab.host` (`bridge-check` / `bridge-launch`) द्वारा समर्थित **"YT-Sniper में डाउनलोड करें"** कार्ड और **"GitHub पर प्राप्त करें"** लिंक ([YT-Sniper](https://github.com/nublosta/YT-Sniper)) दिखाता है। कलेक्शन काउंट थंबनेल अवधि बैज (`badge-shape.ytBadgeShapeThumbnailBadge`) से पढ़े जाते हैं और पॉपअप हेडर व टूलबार आइकन बैज पर दिखाई देते हैं (कलेक्शन पर `50+` सीमा, `/watch` और `/shorts` पर `1`)।
- **Meta / Threads MSE स्ट्रीम**: खंडित `fbcdn.net` / `cdninstagram.com` मीडिया अनुरोध (`bytestart`/`byteend` या `video/mp4`/`audio/mp4`) पकड़ता है, हस्ताक्षरित क्वेरी टोकन सुरक्षित रखता है, वीडियो और ऑडियो ट्रैक जोड़ता है और `%TEMP%` में `ffmpeg` से मक्स करता है (`वीडियो + ऑडियो`, `केवल वीडियो`, या `केवल ऑडियो`)।
- **स्वच्छ `BLOB VIDEO` फ़िल्टरिंग**: Telegram Web जैसी साइटों पर इन-टैब `blob:` डाउनलोड सपोर्ट करता है और YouTube व Meta/Threads पर अनावश्यक MSE `BLOB VIDEO` डुप्लीकेट हटाता है।
- **कुकी-प्रमाणीकृत और एंटी-बॉट MP4 डाउनलोड**: गुप्त/निजी कुकी स्टोर (`chrome.cookies.getAllCookieStores`) की पहचान कर `Referer`, `User-Agent`, `Accept-Encoding: identity` और `Sec-Fetch-*` हेडर `aria2c` को भेजता है, और डाउनलोड के बाद अखंडता जाँच करता है।
- **हमेशा चालू लॉग और नियंत्रण**: `%LOCALAPPDATA%\StreamGrab\logs\streamgrab.log` में दैनिक रोटेशन के साथ पठनीय `aria2c` त्रुटियाँ, **फ़ोल्डर खोलें** (`reveal-log`), **लॉग कॉपी करें**, और 2-चरणीय **लॉग साफ़ करें** बटन।
- **3-स्तरीय गोपनीयता / रेडैक्शन (`off` | `basic` | `max`)**: अलग **गोपनीयता** पंक्ति लॉग, क्लिपबोर्ड और पॉपअप UI में डोमेन, पथ/क्वेरी, पूर्ण URL, फ़ाइल नाम और उपयोगकर्ता पथ छिपाती है—वास्तविक डाउनलोड और सहेजी गई फ़ाइलों को प्रभावित किए बिना।
- **माँग पर निर्भरता अपडेट जाँच**: पॉपअप खुलने पर तेज़ स्थानीय जाँच और `aria2c`, `yt-dlp`, `ffmpeg` के लिए मैनुअल **अपडेट जाँचें** बटन (`winget upgrade` / GitHub Releases फ़ॉलबैक)।
- **हेडर रीफ़्रेश और लाइव स्थिति संकेतक**: पेज रीलोड किए बिना सक्रिय टैब दोबारा स्कैन करें और 5-स्थितीय संकेतक देखें (लाल: `ffmpeg` अनुपस्थित, चमकता सियान: YT-Sniper ब्रिज, चमकता हरा: सक्रिय डाउनलोड, स्थिर हरा: मीडिया मिला, स्लेटी: निष्क्रिय)।
- **3-स्तरीय हाइब्रिड MP4/WebM डाउनलोडर**: स्वचालित रूप से मल्टी-कनेक्शन नेटिव `aria2c`, मल्टी-थ्रेडेड ब्राउज़र `Range` स्ट्रीमिंग (`transfer.html`) और मानक `chrome.downloads` के बीच स्विच करता है।
- **HLS मैनिफ़ेस्ट निरीक्षण**: गैर-DRM HLS प्लेलिस्ट पार्स करके सेगमेंट गिनती, अवधि, कंटेनर (`TS` / `fMP4`), वैरिएंट, `LIVE` स्थिति और DRM पहचान दिखाता है।
- **एक-क्लिक नेटिव `yt-dlp` डाउनलोड**: वीडियो और ऑडियो को `%USERPROFILE%\Downloads` में मर्ज करने के लिए स्थानीय `yt-dlp` + `ffmpeg` चलाता है (लाइव प्रगति, गति, ETA, डुप्लीकेट जाँच और स्वच्छ रद्दीकरण)।
- **गुणवत्ता प्रीसेट और स्वच्छ फ़ाइल नाम**: डार्क प्रीसेट चयनकर्ता (`सर्वोत्तम`, `1080p`, `720p`, `480p`, `केवल ऑडियो` `.m4a`), शुरुआती नोटिफ़िकेशन काउंट (जैसे `(2) `, `[3] `) हटाना और Windows `MAX_PATH`-सुरक्षित टेम्पलेट।
- **`yt-dlp` कमांड कॉपी करें**: Windows `cmd.exe` और PowerShell दोनों के अनुकूल तैयार कमांड जनरेट करता है।
- **9 रनटाइम भाषाएँ**: English, Українська, Español, Português (BR), हिन्दी, Bahasa Indonesia, Türkçe, Polski और Deutsch के लिए `chrome.i18n` अनुवाद (`_locales/`)।

<details>
<summary>तकनीकी विवरण / आर्किटेक्चर</summary>

### आर्किटेक्चर

```text
Popup UI (index.js)  ──▶  Transfer Window (transfer.html / transfer.js) [Tier 2 Range + FileSystem API]
  ↕  chrome.runtime messages + chrome.storage.{session,local}
Service Worker (background.js) + Stream Filters (stream-filters.js) + MP4 Engine (mp4-downloader.js)
  ↕  chrome.runtime.connectNative("com.streamgrab.host")
Native Messaging Host (native-host/host.bat → Deno native-host/host.js)
  ├─▶ yt-dlp (+ ffmpeg / ffprobe) → %USERPROFILE%\Downloads   [HLS / DASH / Vimeo]
  └─▶ aria2c (-x 8 -s 8 -k 1M)    → %USERPROFILE%\Downloads   [Tier 1 MP4 / WebM]
```

### तकनीकी बिंदु

- **एडैप्टिव स्ट्रीम फ़िल्टरिंग**: खंडित चंक्स (`range=`, `/sep/`, `/parcel/`, `/segment`, `.m4s`, `.ts`, `Content-Range`, `< 2 MB`) को अनदेखा करता है।
- **3-स्तरीय हाइब्रिड MP4/WebM डाउनलोडर**:
  1. **स्तर 1 — नेटिव होस्ट (`aria2c`):** `%USERPROFILE%\Downloads` में `-x 8 -s 8 -k 1M` डाउनलोड (`Referer`, `User-Agent`, `chrome.cookies`, `%TEMP%` अलगाव)।
  2. **स्तर 2 — ब्राउज़र मल्टी-थ्रेड (`Range` + `showSaveFilePicker`):** `transfer.html` में 6 वर्कर्स के साथ समानांतर डाउनलोड ताकि पॉपअप बंद करने पर भी डाउनलोड न रुके।
  3. **स्तर 3 — मानक एकल-थ्रेड (`chrome.downloads`):** रेंज असफल होने या `429`/`403` पर स्वचालित फ़ॉलबैक।
- **नेटिव `yt-dlp` इंजन**: `yt-dlp` + `ffmpeg` के साथ स्थानीय मर्जिंग, लाइव प्रगति/ETA, डुप्लीकेट जाँच और `%TEMP%` सफ़ाई।
- **प्रीसेट और टेम्पलेट**: `stripLeadingNotificationCount` और `MAX_PATH`-सुरक्षित टेम्पलेट (`%(title).80B [%(id).32B]`)।
- **स्थानीयकरण (`chrome.i18n`)**: `en`, `uk`, `es`, `pt_BR`, `hi`, `id`, `tr`, `pl`, और `de`।

</details>

## पूर्वपेक्षाएँ

- **Windows 10 / 11**
- Chromium-आधारित ब्राउज़र (**Google Chrome**, **Vivaldi**, या **Microsoft Edge**)
- [**Deno**](https://deno.com/) (`native-host/host.js` चलाता है)
- [**yt-dlp**](https://github.com/yt-dlp/yt-dlp), [**ffmpeg**](https://ffmpeg.org/) (`ffmpeg.exe` व `ffprobe.exe`), और वैकल्पिक रूप से [**aria2c**](https://aria2.github.io/) (`aria2c.exe`) — `PATH` में या `manifest.json` के पास।

`winget` से त्वरित इंस्टॉल:

```powershell
winget install DenoLand.Deno yt-dlp.yt-dlp Gyan.FFmpeg aria2.aria2
```

*(अपडेटेड `PATH` लागू करने के लिए टर्मिनल और ब्राउज़र पुनः आरंभ करें।)*

## इंस्टॉलेशन और सेटअप

1. **अनपैक्ड एक्सटेंशन लोड करें:**
   - `chrome://extensions` (या `vivaldi://extensions` / `edge://extensions`) खोलें।
   - **Developer mode** सक्षम करें, **Load unpacked** पर क्लिक करें और इस फ़ोल्डर को चुनें।
   - उत्पन्न **Extension ID** कॉपी करें।
2. **Native Messaging होस्ट पंजीकृत करें:**
   - `native-host\install.bat` चलाएँ:
     ```bat
     native-host\install.bat <EXTENSION_ID>
     ```
   - यह `native-host\com.streamgrab.host.json` बनाता है और इसे यहाँ पंजीकृत करता है:
     `HKCU\Software\Google\Chrome\NativeMessagingHosts\com.streamgrab.host`
   - *Microsoft Edge उपयोगकर्ता:* PowerShell में वही पथ यहाँ भी पंजीकृत करें:
     ```powershell
     reg add "HKCU\Software\Microsoft\Edge\NativeMessagingHosts\com.streamgrab.host" /ve /t REG_SZ /d "$PWD\native-host\com.streamgrab.host.json" /f
     ```
3. **रीलोड और उपयोग करें:**
   - `chrome://extensions` में StreamGrab रीलोड करें, वीडियो पेज खोलें और पॉपअप में **Download** दबाएँ।

## `yt-dlp` को अपडेट रखना

यदि डाउनलोड अचानक विफल हों, तो पहले `yt-dlp` अपडेट करें:

```powershell
# यदि winget से इंस्टॉल किया गया हो
winget upgrade yt-dlp.yt-dlp

# यदि स्टैंडअलोन yt-dlp.exe उपयोग कर रहे हों
yt-dlp -U
```

<details>
<summary>प्रोजेक्ट संरचना और सत्यापन</summary>

### प्रोजेक्ट संरचना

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

### सत्यापन

Deno के साथ टाइप-जाँच और सत्यापन सूट चलाएँ:

```powershell
deno check --no-lock i18n.js stream-filters.js mp4-downloader.js background.js index.js transfer.js native-host/host.js native-host/host-utils.js tests/verify_streamgrab.mjs tests/verify_mp4_and_i18n.mjs tests/verify_meta_and_errors.mjs tests/verify_native_host.mjs
deno run --allow-read tests/verify_streamgrab.mjs
deno run --allow-read --allow-net tests/verify_mp4_and_i18n.mjs
deno run --allow-read tests/verify_meta_and_errors.mjs
deno run --allow-run --allow-read --allow-write --allow-env --allow-net tests/verify_native_host.mjs
```

</details>
