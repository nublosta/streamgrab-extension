import {
  calculateChunks,
  decideMp4Strategy,
  normalizeMp4Mode,
  parseRangeProbe,
  probeRangeSupport,
  runBrowserMultiThreadDownload,
  sanitizeMp4Filename,
} from '../mp4-downloader.js';
import {
  THEME_MODES,
  normalizeThemeMode,
  resolveStoredThemeMode,
  resolveEffectiveTheme,
  applyThemeToDocument,
} from '../theme.js';

let fails = 0;
const ok = (c, m) => { if (!c) { fails++; console.log('FAIL:', m); } else console.log('ok  :', m); };
const readText = (rel) => Deno.readTextFileSync(new URL(rel, import.meta.url));
const readJson = (rel) => JSON.parse(readText(rel));

// 1. Localization verification
const EXPECTED_LOCALES = ['en', 'uk', 'es', 'pt_BR', 'hi', 'id', 'tr', 'pl', 'de'];
let ruExists = false;
try {
  await Deno.stat(new URL('../_locales/ru', import.meta.url));
  ruExists = true;
} catch { /* expected absent */ }
ok(!ruExists, '_locales/ru must not exist');

const enMsgs = readJson('../_locales/en/messages.json');
const enKeys = Object.keys(enMsgs).sort();
ok(enKeys.length >= 40, 'en locale has expected keys');
for (const tk of [
  'themeLabel',
  'themeLight',
  'themeAuto',
  'themeDark',
  'bridgeHeading',
  'bridgeConnected',
  'bridgeDisconnected',
  'bridgeChecking',
  'bridgeCheckAgain',
  'bridgeLastChecked',
  'errNativeTimeout',
  'logsHeading',
  'logsCensorDomains',
  'refreshBtn',
  'refreshTooltip',
]) {
  ok(enKeys.includes(tk), `en locale has ${tk}`);
}

const extractPlaceholders = (msg) => [...new Set([...String(msg).matchAll(/\$([A-Z0-9_]+)\$/g)].map((m) => m[1].toLowerCase()))].sort();

for (const lang of EXPECTED_LOCALES) {
  const obj = readJson(`../_locales/${lang}/messages.json`);
  const keys = Object.keys(obj).sort();
  ok(JSON.stringify(keys) === JSON.stringify(enKeys), `${lang} key set matches en`);
  let allNonEmpty = true;
  let phMatch = true;
  for (const k of enKeys) {
    const entry = obj[k];
    if (!entry || typeof entry.message !== 'string' || !entry.message.trim()) allNonEmpty = false;
    const expectedPh = extractPlaceholders(enMsgs[k].message);
    const actualPh = extractPlaceholders(entry?.message);
    if (JSON.stringify(expectedPh) !== JSON.stringify(actualPh)) phMatch = false;
    for (const p of actualPh) {
      if (!entry?.placeholders?.[p]?.content) phMatch = false;
    }
  }
  ok(allNonEmpty, `${lang} has no empty strings`);
  ok(phMatch, `${lang} placeholders match en`);
}

// manifest.json localization & permissions
const manifest = readJson('../manifest.json');
ok(manifest.default_locale === 'en', 'manifest default_locale is en');
ok(manifest.name === '__MSG_extName__' && manifest.description === '__MSG_extDescription__', 'manifest uses __MSG_*__');
ok(manifest.permissions.includes('cookies') && manifest.permissions.includes('nativeMessaging'), 'manifest has cookies + nativeMessaging');

// .gitignore audit
const gi = readText('../.gitignore');
for (const item of ['ffmpeg.exe', 'ffprobe.exe', 'yt-dlp.exe', 'aria2c.exe', 'deno.exe', '*.zip', '*.crx']) {
  ok(gi.split(/\r?\n/).some((l) => l.trim() === item), `.gitignore ignores ${item}`);
}

// 2. Chunk math, filename sanitization, probe parsing, strategy cascade
ok(calculateChunks(0).length === 0 && calculateChunks(-5).length === 0, 'invalid totalBytes returns []');
const smallChunks = calculateChunks(1000, { chunkSize: 300 });
ok(
  smallChunks.length === 4 &&
  smallChunks[0].start === 0 && smallChunks[0].end === 299 &&
  smallChunks[3].start === 900 && smallChunks[3].end === 999 &&
  smallChunks.reduce((a, c) => a + c.size, 0) === 1000,
  'chunk offsets cover 0..999 with zero gaps',
);

const bigChunks = calculateChunks(25 * 1024 * 1024, { concurrency: 6 });
ok(
  bigChunks.length > 6 &&
  bigChunks.every((c, i) => i === 0 || c.start === bigChunks[i - 1].end + 1) &&
  bigChunks.reduce((a, c) => a + c.size, 0) === 25 * 1024 * 1024,
  'large file chunk boundaries contiguous',
);

ok(sanitizeMp4Filename('A:B/C*?"<>|  video.. ', 'mp4') === 'A_B_C_ video.mp4', 'sanitizeMp4Filename strips illegal chars');
ok(sanitizeMp4Filename('(2) Title.mp4', 'mp4') === 'Title.mp4', 'sanitizeMp4Filename strips (2) prefix');
ok(sanitizeMp4Filename('(12) Part (2)', 'mp4') === 'Part (2).mp4', 'sanitizeMp4Filename strips leading count only');
ok(sanitizeMp4Filename('(Demo) Clip', 'mp4') === '(Demo) Clip.mp4', 'sanitizeMp4Filename keeps (Demo)');
ok(sanitizeMp4Filename('d6a7089fc4aecd95ad03efd058da14b7.mp4 _ SiteName.mp4', 'mp4') === 'd6a7089fc4aecd95ad03efd058da14b7.mp4', 'sanitizeMp4Filename strips trailing site suffix');
ok(sanitizeMp4Filename('clip.mp4.mp4', 'mp4') === 'clip.mp4', 'sanitizeMp4Filename collapses duplicate .mp4');
ok(sanitizeMp4Filename('x'.repeat(200) + '.mp4', 'mp4').length <= 84, 'sanitizeMp4Filename caps stem length');

ok(parseRangeProbe({ status: 206, headers: { 'Content-Range': 'bytes 0-0/1234567' } }).totalBytes === 1234567, 'probe 206');
ok(!parseRangeProbe({ status: 200, headers: { 'Content-Length': '5000000' }, method: 'GET' }).supportsRanges, 'probe 200 GET -> no range');
ok(parseRangeProbe({ status: 200, headers: { 'Accept-Ranges': 'bytes', 'Content-Length': '5000000' }, method: 'HEAD' }).supportsRanges, 'probe 200 HEAD w/ Accept-Ranges');
ok(parseRangeProbe({ status: 429, headers: {} }).rateLimited === true, 'probe 429 rate-limited');
ok(parseRangeProbe({ status: 206, headers: { 'Content-Type': 'text/html; charset=utf-8', 'Content-Range': 'bytes 0-0/10000' } }).reason === 'non-media-content', 'probe rejects text/html');
ok(parseRangeProbe({ status: 200, method: 'HEAD', headers: { 'Content-Type': 'multipart/related', 'Accept-Ranges': 'bytes', 'Content-Length': '10000' } }).reason === 'non-media-content', 'probe rejects multipart/related');

ok(normalizeMp4Mode('invalid') === 'auto' && normalizeMp4Mode('browser') === 'browser', 'normalizeMp4Mode');
ok(decideMp4Strategy({ mode: 'auto', nativeAvailable: true, aria2cAvailable: true, rangeSupported: true }).tier === 'aria2c', 'Tier 1 aria2c chosen');
ok(decideMp4Strategy({ mode: 'auto', nativeAvailable: true, aria2cAvailable: false, rangeSupported: true, filePickerSupported: true }).tier === 'browser-mt', 'Tier 2 browser-mt when aria2c absent');
ok(decideMp4Strategy({ mode: 'browser', nativeAvailable: true, aria2cAvailable: true, rangeSupported: true, filePickerSupported: true }).tier === 'browser-mt', 'Browser mode skips aria2c');
ok(decideMp4Strategy({ mode: 'auto', nativeAvailable: false, aria2cAvailable: false, rangeSupported: false, filePickerSupported: true }).tier === 'standard', 'Tier 3 when no range');
ok(decideMp4Strategy({ mode: 'browser', rangeSupported: true, filePickerSupported: true, chunkErrorStatus: 429 }).tier === 'standard', 'Tier 3 on 429');
ok(decideMp4Strategy({ mode: 'browser', rangeSupported: true, filePickerSupported: true, userAborted: true }).tier === 'abort', 'Abort on user cancel');

// 3. End-to-end probeRangeSupport & runBrowserMultiThreadDownload with local HTTP Range server
const payload = new Uint8Array(150000);
for (let i = 0; i < payload.length; i++) payload[i] = (i * 31 + 7) & 0xff;
let transientLeft = 1;
let force429 = false;
const ac = new AbortController();
const srv = Deno.serve({ hostname: '127.0.0.1', port: 0, signal: ac.signal, onListen() {} }, (req) => {
  const path = new URL(req.url).pathname;
  if (path === '/norange.mp4') {
    return new Response(payload, { status: 200, headers: { 'content-length': String(payload.length) } });
  }
  if (force429) return new Response('slow down', { status: 429 });
  const rHdr = req.headers.get('range');
  if (rHdr && rHdr !== 'bytes=0-0' && transientLeft > 0) {
    transientLeft--;
    return new Response('err', { status: 503 });
  }
  const m = /^bytes=(\d+)-(\d+)$/.exec(rHdr || '');
  if (!m) return new Response(payload, { status: 200, headers: { 'content-length': String(payload.length) } });
  const s = Number(m[1]);
  const e = Math.min(payload.length - 1, Number(m[2]));
  return new Response(payload.subarray(s, e + 1), {
    status: 206,
    headers: {
      'content-range': `bytes ${s}-${e}/${payload.length}`,
      'content-length': String(e - s + 1),
    },
  });
});

function createMockFileHandle() {
  const out = new Uint8Array(payload.length);
  let closed = false;
  let aborted = false;
  return {
    name: 'mock.mp4',
    out,
    get closed() { return closed; },
    get aborted() { return aborted; },
    async createWritable() {
      return {
        async write({ position, data }) { out.set(data, position); },
        async close() { closed = true; },
        async abort() { aborted = true; },
      };
    },
  };
}

try {
  const base = `http://127.0.0.1:${srv.addr.port}`;
  const prOk = await probeRangeSupport(`${base}/video.mp4`);
  ok(prOk.supportsRanges && prOk.totalBytes === payload.length, 'probeRangeSupport live 206');
  const prNo = await probeRangeSupport(`${base}/norange.mp4`);
  ok(!prNo.supportsRanges && prNo.reason === 'no-range-support', 'probeRangeSupport live 200');

  const fh = createMockFileHandle();
  let progCount = 0;
  await runBrowserMultiThreadDownload({
    url: `${base}/video.mp4`,
    fileHandle: fh,
    totalBytes: payload.length,
    concurrency: 4,
    chunkSize: 32768,
    onProgress: () => { progCount++; },
  });
  ok(fh.closed && !fh.aborted && progCount >= 1, 'browser worker pool closed & emitted progress');
  ok(fh.out.every((b, i) => b === payload[i]), 'browser worker pool wrote exact bytes out of order');

  force429 = true;
  const fh429 = createMockFileHandle();
  let caught429 = null;
  try {
    await runBrowserMultiThreadDownload({
      url: `${base}/video.mp4`,
      fileHandle: fh429,
      totalBytes: payload.length,
      concurrency: 4,
      chunkSize: 32768,
    });
  } catch (e) {
    caught429 = e;
  }
  ok(caught429?.code === 'FALLBACK_STANDARD' && caught429?.status === 429 && fh429.aborted, '429 triggers FALLBACK_STANDARD & aborts writable');
} finally {
  ac.abort();
}

// 4. Theme mode normalization, legacy fallback, resolution, and DOM application
ok(THEME_MODES.join(',') === 'light,auto,dark', 'THEME_MODES order light,auto,dark');
ok(normalizeThemeMode('light') === 'light' && normalizeThemeMode('DARK') === 'dark' && normalizeThemeMode('invalid') === 'auto' && normalizeThemeMode(undefined) === 'auto', 'normalizeThemeMode');
ok(resolveStoredThemeMode({}) === 'auto', 'resolveStoredThemeMode defaults to auto');
ok(resolveStoredThemeMode({ themeMode: 'light' }) === 'light', 'resolveStoredThemeMode prefers themeMode');
ok(resolveStoredThemeMode({ theme: 'dark' }) === 'dark', 'resolveStoredThemeMode falls back to legacy theme');
ok(resolveStoredThemeMode({ settings: { themeMode: 'light' } }) === 'light', 'resolveStoredThemeMode falls back to settings.themeMode');
ok(resolveStoredThemeMode({ settings: { theme: 'dark' } }) === 'dark', 'resolveStoredThemeMode falls back to settings.theme');
ok(resolveStoredThemeMode({ themeMode: 'dark', theme: 'light' }) === 'dark', 'resolveStoredThemeMode prioritizes themeMode over legacy theme');
ok(resolveEffectiveTheme('light', true) === 'light' && resolveEffectiveTheme('light', false) === 'light', 'explicit light ignores OS');
ok(resolveEffectiveTheme('dark', true) === 'dark' && resolveEffectiveTheme('dark', false) === 'dark', 'explicit dark ignores OS');
ok(resolveEffectiveTheme('auto', true) === 'dark' && resolveEffectiveTheme('auto', false) === 'light', 'auto follows OS preference');
{
  const cls = new Set(['dark']);
  const mockDoc = {
    documentElement: {
      dataset: {},
      style: {},
      classList: {
        toggle(name, on) { if (on) cls.add(name); else cls.delete(name); },
      },
    },
  };
  applyThemeToDocument('light', mockDoc);
  ok(mockDoc.documentElement.dataset.theme === 'light' && cls.has('light') && !cls.has('dark') && mockDoc.documentElement.style.colorScheme === 'light', 'applyThemeToDocument light');
  applyThemeToDocument('dark', mockDoc);
  ok(mockDoc.documentElement.dataset.theme === 'dark' && cls.has('dark') && !cls.has('light') && mockDoc.documentElement.style.colorScheme === 'dark', 'applyThemeToDocument dark');
}

console.log(fails ? `${fails} FAILURES` : 'MP4 & I18N OK');
Deno.exit(fails ? 1 : 0);
