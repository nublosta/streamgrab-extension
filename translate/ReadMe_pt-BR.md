<div align="center">
  <img src="../icon128.png" alt="StreamGrab" width="96">
  <h1>StreamGrab</h1>
  <p>Uma extensão leve e local Manifest V3 e host Windows Native Messaging para capturar fluxos HLS, MPEG-DASH, Vimeo, Meta/Threads e MP4/WebM diretos.</p>

  <p>
    <a href="../README.md">English</a> |
    <a href="ReadMe_uk.md">Українська</a> |
    <a href="ReadMe_es.md">Español</a> |
    <strong>Português (BR)</strong> |
    <a href="ReadMe_hi.md">हिन्दी</a> |
    <a href="ReadMe_id.md">Bahasa Indonesia</a> |
    <a href="ReadMe_tr.md">Türkçe</a> |
    <a href="ReadMe_pl.md">Polski</a> |
    <a href="ReadMe_de.md">Deutsch</a>
  </p>

  <p>
    <img src="https://img.shields.io/badge/version-v2.5.0-blue" alt="Versão">
    <img src="https://img.shields.io/badge/platform-Windows%2010%2F11-0078D6" alt="Plataforma">
    <img src="https://img.shields.io/badge/manifest-V3-4285F4" alt="Manifesto">
    <img src="https://img.shields.io/badge/native%20host-Deno-000000" alt="Runtime">
  </p>
</div>

<p align="center">
  <img src="../docs/screenshots/pt-BR/choice.png" alt="Formatos suportados e qualidade no StreamGrab" width="32%">
  <img src="../docs/screenshots/pt-BR/settings.png" alt="Painel de configurações do StreamGrab" width="32%">
  <img src="../docs/screenshots/pt-BR/speed.png" alt="Progresso e velocidade de download no StreamGrab" width="32%">
</p>

<details>
<summary>Fluxo</summary>

<p align="center">
  <em>Demonstração rápida: fluxos detectados e predefinições de qualidade → progresso e velocidade em tempo real → Configurações (tema escuro) → Configurações (tema claro).</em>
</p>
<p align="center">
  <img src="../docs/screenshots/demo-flow.gif" alt="Fluxo do StreamGrab: formatos, progresso, temas escuro e claro" width="380">
</p>

</details>

## Visão geral e recursos

- **Detecção adaptativa e deduplicação**: Filtra fragmentos fMP4/TS, prioriza manifestos e agrupa tokens CDN duplicados em um único card.
- **Integração com a ponte YT-Sniper**: Nas rotas compatíveis do YouTube (`/watch`, `/shorts`, `/playlist`, `/show`, `/@handle`, `/channel`), exibe o card **"Baixar no YT-Sniper"** via `com.streamgrab.host` (`bridge-check` / `bridge-launch`) com o link localizado **"Obtenha no GitHub"** ([YT-Sniper](https://github.com/nublosta/YT-Sniper)). A contagem de coleções é lida dos selos de duração (`badge-shape.ytBadgeShapeThumbnailBadge`) e espelhada no cabeçalho do popup e no ícone da barra (limite `50+` em coleções, `1` em `/watch` e `/shorts`).
- **Streams MSE Meta / Threads**: Detecta requisições segmentadas `fbcdn.net` / `cdninstagram.com` (`bytestart`/`byteend` ou `video/mp4`/`audio/mp4`), preserva parâmetros assinados, agrupa faixas de vídeo e áudio e faz mux em `%TEMP%` com `ffmpeg` (`Vídeo + Áudio`, `Somente vídeo` ou `Somente áudio`).
- **Filtragem limpa de `BLOB VIDEO`**: Suporta downloads `blob:` na aba em sites como Telegram Web enquanto suprime duplicatas MSE `BLOB VIDEO` no YouTube e Meta/Threads.
- **Downloads MP4 com cookies e anti-bot**: Resolve armazenamentos de cookies anônimos/privados (`chrome.cookies.getAllCookieStores`) e encaminha `Referer`, `User-Agent`, `Accept-Encoding: identity` e `Sec-Fetch-*` ao `aria2c`, com validação de integridade pós-download.
- **Registros contínuos e controles**: Grava `streamgrab.log` com rotação diária em `%LOCALAPPDATA%\StreamGrab\logs`, erros legíveis do `aria2c`, **Abrir pasta** (`reveal-log`), **Copiar registro** e **Limpar registros** em 2 etapas.
- **Privacidade / Redação em 3 níveis (`off` | `basic` | `max`)**: Linha dedicada **Privacidade** controlando a redação de domínios, caminhos/consultas, URLs completas, nomes de arquivo e caminhos de usuário em logs, área de transferência e UI sem alterar downloads reais.
- **Verificação de atualizações sob demanda**: Checagem local rápida ao abrir o popup e botão manual **Verificar atualizações** (`winget upgrade` / fallback GitHub Releases) para `aria2c`, `yt-dlp` e `ffmpeg`.
- **Botão Atualizar e indicador de status ao vivo**: Reescaneia a aba ativa sem recarregar e exibe um indicador de 5 estados (vermelho sem `ffmpeg`, ciano pulsante ponte YT-Sniper, verde pulsante download ativo, verde fixo mídia encontrada, cinza ocioso).
- **Downloader híbrido MP4/WebM de 3 níveis**: Alterna automaticamente de `aria2c` nativo multiconexão para streaming `Range` multithread no navegador (`transfer.html`) e fallback `chrome.downloads`.
- **Inspeção de manifestos HLS**: Analisa playlists HLS sem DRM para exibir quantidade de segmentos, duração, contêiner (`TS` / `fMP4`), variantes, status `LIVE` e detecção DRM.
- **Downloads nativos `yt-dlp` com um clique**: Executa `yt-dlp` + `ffmpeg` localmente para mesclar vídeo e áudio em `%USERPROFILE%\Downloads` com progresso ao vivo, velocidade, ETA, verificação de duplicatas e cancelamento limpo.
- **Predefinições de qualidade e nomes limpos**: Seletor escuro (`Melhor`, `1080p`, `720p`, `480p`, `Somente áudio` `.m4a`) com nomes marcados por qualidade, remoção automática de contadores iniciais de notificação (ex.: `(2) `, `[3] `) e modelos seguros para `MAX_PATH`.
- **Copiar comando `yt-dlp`**: Gera comandos prontos compatíveis com Windows `cmd.exe` e PowerShell.
- **9 idiomas em execução**: Traduções `chrome.i18n` (`_locales/`) para English, Українська, Español, Português (BR), हिन्दी, Bahasa Indonesia, Türkçe, Polski e Deutsch.

<details>
<summary>Por baixo dos panos / Detalhes técnicos</summary>

### Arquitetura

```text
Popup UI (index.js)  ──▶  Transfer Window (transfer.html / transfer.js) [Tier 2 Range + FileSystem API]
  ↕  chrome.runtime messages + chrome.storage.{session,local}
Service Worker (background.js) + Stream Filters (stream-filters.js) + MP4 Engine (mp4-downloader.js)
  ↕  chrome.runtime.connectNative("com.streamgrab.host")
Native Messaging Host (native-host/host.bat → Deno native-host/host.js)
  ├─▶ yt-dlp (+ ffmpeg / ffprobe) → %USERPROFILE%\Downloads   [HLS / DASH / Vimeo]
  └─▶ aria2c (-x 8 -s 8 -k 1M)    → %USERPROFILE%\Downloads   [Tier 1 MP4 / WebM]
```

### Detalhes técnicos

- **Filtragem adaptativa**: Ignora chunks fragmentados (`range=`, `/sep/`, `/parcel/`, `/segment`, `.m4s`, `.ts`, `Content-Range` e `< 2 MB`), priorizando manifestos e colapsando tokens CDN duplicados.
- **Downloader híbrido MP4/WebM de 3 níveis**:
  1. **Nível 1 — Host nativo (`aria2c`):** Downloads multiconexão (`-x 8 -s 8 -k 1M`) direto para `%USERPROFILE%\Downloads` com `Referer`, `User-Agent` e cookies (`chrome.cookies`), isolamento em `%TEMP%` e cancelamento limpo.
  2. **Nível 2 — Multithread no navegador (`Range` + `showSaveFilePicker`):** Verifica `Accept-Ranges: bytes` / `206 Partial Content` e baixa em paralelo (6 workers com retry) na janela dedicada `transfer.html`.
  3. **Nível 3 — Padrão (`chrome.downloads`):** Fallback automático caso o servidor não suporte ranges ou limite conexões (`429` / `403`), ou selecionável nas configurações (`⚙`, `chrome.storage.local`).
- **Motor nativo `yt-dlp`**: Mescla vídeo e áudio localmente via `yt-dlp` + `ffmpeg`, reporta progresso/velocidade/ETA, checa duplicatas e limpa `%TEMP%` ao cancelar.
- **Predefinições e modelos**: Menu escuro (`Melhor`, `1080p`, `720p`, `480p`, `Somente áudio` `.m4a`), `stripLeadingNotificationCount` e modelos `MAX_PATH` (`%(title).80B [%(id).32B]`).
- **Comando `yt-dlp`**: Gera `--referer`, `-N 8`, `-P "%USERPROFILE%\Downloads"` e aspas duplas compatíveis com `cmd.exe` e PowerShell.
- **Localização (`chrome.i18n`)**: `_locales/` para `en`, `uk`, `es`, `pt_BR`, `hi`, `id`, `tr`, `pl` e `de`.

</details>

## Pré-requisitos

- **Windows 10 / 11**
- Navegador baseado em Chromium (**Google Chrome**, **Vivaldi** ou **Microsoft Edge**)
- [**Deno**](https://deno.com/) (executa `native-host/host.js`)
- [**yt-dlp**](https://github.com/yt-dlp/yt-dlp), [**ffmpeg**](https://ffmpeg.org/) (`ffmpeg.exe` e `ffprobe.exe`) e opcionalmente [**aria2c**](https://aria2.github.io/) (`aria2c.exe`) no `PATH` ou na raiz do repositório ao lado de `manifest.json`

Instalação rápida via `winget`:

```powershell
winget install DenoLand.Deno yt-dlp.yt-dlp Gyan.FFmpeg aria2.aria2
```

*(Reinicie o terminal e o navegador depois para atualizar o `PATH`.)*

## Instalação e configuração

1. **Carregue a extensão sem compactação:**
   - Abra `chrome://extensions` (ou `vivaldi://extensions` / `edge://extensions`).
   - Ative o **Modo do desenvolvedor**, clique em **Carregar sem compactação** e selecione esta pasta.
   - Copie o **ID da extensão** gerado.
2. **Registre o host Native Messaging:**
   - Execute `native-host\install.bat` (ou passe o ID diretamente):
     ```bat
     native-host\install.bat <EXTENSION_ID>
     ```
   - Isso grava `native-host\com.streamgrab.host.json` e o registra em:
     `HKCU\Software\Google\Chrome\NativeMessagingHosts\com.streamgrab.host`
   - *Usuários do Microsoft Edge:* registre também o mesmo caminho no PowerShell:
     ```powershell
     reg add "HKCU\Software\Microsoft\Edge\NativeMessagingHosts\com.streamgrab.host" /ve /t REG_SZ /d "$PWD\native-host\com.streamgrab.host.json" /f
     ```
3. **Recarregue e use:**
   - Recarregue o StreamGrab em `chrome://extensions`, abra uma página com vídeo e clique em **Baixar**.

## Mantendo o `yt-dlp` atualizado

Se os downloads começarem a falhar repentinamente, atualize o `yt-dlp` primeiro:

```powershell
# Se instalado via winget
winget upgrade yt-dlp.yt-dlp

# Se usar o binário yt-dlp.exe independente
yt-dlp -U
```

<details>
<summary>Estrutura do projeto e verificação</summary>

### Estrutura do projeto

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

### Verificação

Verifique tipos e execute a suíte de testes com Deno:

```powershell
deno check --no-lock i18n.js stream-filters.js mp4-downloader.js background.js index.js transfer.js native-host/host.js native-host/host-utils.js tests/verify_streamgrab.mjs tests/verify_mp4_and_i18n.mjs tests/verify_meta_and_errors.mjs tests/verify_native_host.mjs
deno run --allow-read tests/verify_streamgrab.mjs
deno run --allow-read --allow-net tests/verify_mp4_and_i18n.mjs
deno run --allow-read tests/verify_meta_and_errors.mjs
deno run --allow-run --allow-read --allow-write --allow-env --allow-net tests/verify_native_host.mjs
```

</details>
