import {
  BRIDGE_VERSION,
  buildBridgeLaunchArgs,
  buildDepCommandSpec,
  buildMetaFfmpegArgs,
  buildRevealLogCommands,
  buildSessionDivider,
  cleanDuplicateMediaName,
  compareSemver,
  DEP_PACKAGES,
  detectFfmpegPackageIdFromText,
  extractLogDateStamp,
  FFMPEG_WINGET_IDS,
  formatLocalDateStamp,
  formatLogEntry,
  isPathInside,
  isSafeBridgeTargetUrl,
  isUpToDateOutput,
  parseDepVersion,
  redactText,
  redactUrl,
  shouldRotateDaily,
  stripLeadingNotificationCount as stripHostBadge,
  stripToolNoise,
  summarizeAria2cError,
  tailText,
  validateBridgeManifest,
  validateDownloadedMedia,
} from '../native-host/host-utils.js';
import {
  cleanMetaUrl,
  detectMetaMediaTrack,
  getStreamBadge,
  isMetaCdnHost,
  makeMetaJobKey,
  mergeMetaTrack,
  metaReferer,
  parseMetaEfg,
  sortStreams,
  stripLeadingNotificationCount,
} from '../stream-filters.js';

let fails = 0;
const ok = (c, m) => {
  if (!c) { fails++; console.log('FAIL:', m); }
  else console.log('ok  :', m);
};

// 1. stripToolNoise
const noisy = `
01/01 12:00:00 [ERROR] CUID#7 - Download aborted. URI=https://example.com/v.mp4
Exception: [AbstractCommand.cc:351] errorCode=22 The response status is not successful. status=403
[#a1b2c3 0B/10MiB(0%) CN:1 DL:0B]
Download Results:
gid   |stat|avg speed  |path/URI
======+====+===========+=======================================================
gid|stat|avg speed|path/URI
a1b2c3|ERR |       0B/s|C:/tmp/v.mp4
Status Legend:
(ERR):error occurred.
If there are any errors, then see the log file. See '-l' option in help/man page for details.
`.trim();
const cleaned = stripToolNoise(noisy);
ok(cleaned.some((l) => l.includes('status=403')), 'stripToolNoise keeps status=403');
ok(!cleaned.some((l) => /see the log file/i.test(l)), 'stripToolNoise drops footer');
ok(!cleaned.some((l) => /download results/i.test(l)), 'stripToolNoise drops Download Results');
ok(!cleaned.some((l) => /status legend/i.test(l)), 'stripToolNoise drops Status Legend');
ok(!cleaned.some((l) => /^\[#/.test(l)), 'stripToolNoise drops progress readout');

// 2. summarizeAria2cError
const e403 = summarizeAria2cError({ stderr: noisy, stdout: '', log: '', exitCode: 22 });
ok(e403.reason === 'http' && e403.httpStatus === 403 && !/see the log file/i.test(e403.detail), 'summary HTTP 403');

const e404 = summarizeAria2cError({ log: 'HTTP/1.1 404 Not Found\nIf there are any errors, then see the log file.', exitCode: 3 });
ok(e404.reason === 'http' && e404.httpStatus === 404, 'summary HTTP 404');

const e416 = summarizeAria2cError({ log: 'The response status is not successful. status=416', exitCode: 22 });
ok(e416.reason === 'range' && e416.httpStatus === 416, 'summary HTTP 416 range');

ok(summarizeAria2cError({ log: 'errorCode=2 Timeout', exitCode: 2 }).reason === 'timeout', 'summary timeout');
ok(summarizeAria2cError({ log: 'errorCode=6 Network problem', exitCode: 6 }).reason === 'network', 'summary network');
ok(summarizeAria2cError({ log: 'errorCode=19 Name resolution failed', exitCode: 19 }).reason === 'dns', 'summary dns');
ok(summarizeAria2cError({ log: 'errorCode=9 Not enough disk space', exitCode: 9 }).reason === 'disk', 'summary disk');

// 3. tailText
const big = Array.from({ length: 200 }, (_, i) => `line-${String(i).padStart(3, '0')}-payload`).join('\n');
const tailed = tailText(big, 120);
ok(tailed.length <= 120 && tailed.startsWith('line-') && tailed.endsWith('line-199-payload'), 'tailText trims on line boundary');
ok(tailText('short', 120) === 'short', 'tailText keeps short text');

// 4. isPathInside
const baseDir = 'C:\\Users\\Demo\\AppData\\Local\\StreamGrab\\logs';
ok(isPathInside(`${baseDir}\\aria2c-2026.log`, baseDir), 'isPathInside allows child log');
ok(isPathInside(`${baseDir}/sub/aria2c.log`, baseDir), 'isPathInside normalizes slashes');
ok(!isPathInside(`${baseDir}\\..\\..\\Windows\\win.ini`, baseDir), 'isPathInside rejects traversal');
ok(!isPathInside(`${baseDir}2\\evil.log`, baseDir), 'isPathInside rejects sibling prefix');
ok(!isPathInside(baseDir, baseDir), 'isPathInside rejects exact equal dir');

// 5. buildMetaFfmpegArgs
const avSep = buildMetaFfmpegArgs('av', { video: 'v.mp4', audio: 'a.m4a' }, 'out.mp4');
ok(avSep.includes('-map') && avSep.includes('0:v:0') && avSep.includes('1:a:0') && avSep.at(-1) === 'out.mp4', 'ffmpeg av separate mux');
const avMux = buildMetaFfmpegArgs('av', { muxed: 'm.mp4' }, 'out.mp4');
ok(avMux.includes('m.mp4') && avMux.includes('+faststart'), 'ffmpeg av muxed');
const vOnly = buildMetaFfmpegArgs('video', { video: 'v.mp4' }, 'out.mp4');
ok(vOnly.includes('-an') && vOnly.includes('copy'), 'ffmpeg video only');
const aOnly = buildMetaFfmpegArgs('audio', { audio: 'a.m4a' }, 'out.m4a');
ok(aOnly.includes('-vn') && aOnly.includes('copy'), 'ffmpeg audio only');

// 6. Meta CDN host & signed URL cleaning
ok(isMetaCdnHost('video.fiev22-1.fna.fbcdn.net'), 'fbcdn host');
ok(isMetaCdnHost('scontent.cdninstagram.com'), 'cdninstagram host');
ok(!isMetaCdnHost('example.com'), 'non-meta host rejected');

const encodeEfg = (obj) => btoa(JSON.stringify(obj)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
const efgVid = encodeEfg({ video_id: 987654321, vencode_tag: 'dash_vp9-basic-gen2_720p' });
const efgAud = encodeEfg({ video_id: 987654321, vencode_tag: 'dash_ln_heaac_vbr3_audio' });
const signedRaw = `https://video.fiev22-1.fna.fbcdn.net/o1/v/t2/f2/m69/AQvid.mp4?_nc_ohc=Ab%2Fc%3D&efg=${efgVid}&bytestart=0&byteend=65535&oh=00_AYd&oe=6999AABB&_nc_enc=1`;
const cleanedMeta = cleanMetaUrl(signedRaw);
ok(!/bytestart|byteend/i.test(cleanedMeta), 'cleanMetaUrl removes bytestart/byteend');
ok(cleanedMeta.includes('_nc_ohc=Ab%2Fc%3D'), 'cleanMetaUrl preserves raw encoding without URLSearchParams');
ok(cleanedMeta.includes('oh=00_AYd') && cleanedMeta.includes('oe=6999AABB') && cleanedMeta.includes('_nc_enc=1'), 'cleanMetaUrl preserves signed params');
ok(parseMetaEfg(signedRaw)?.videoId === '987654321', 'parseMetaEfg decodes videoId');

// 7. detectMetaMediaTrack
const tv = detectMetaMediaTrack({ url: signedRaw, contentType: 'video/mp4', resourceType: 'xmlhttprequest' });
ok(tv && tv.trackType === 'video' && tv.groupKey === 'meta-vid:987654321', 'detectMetaMediaTrack video');

const audUrl = `https://scontent.cdninstagram.com/o1/v/t2/f2/m78/AQaud.mp4?efg=${efgAud}&bytestart=0&byteend=4095&oh=AA&oe=BB`;
const ta = detectMetaMediaTrack({ url: audUrl, contentType: 'audio/mp4', resourceType: 'xmlhttprequest' });
ok(ta && ta.trackType === 'audio' && ta.groupKey === 'meta-vid:987654321', 'detectMetaMediaTrack audio');

ok(detectMetaMediaTrack({ url: 'https://scontent.cdninstagram.com/v/t51/photo.jpg', contentType: 'image/jpeg', resourceType: 'image' }) === null, 'rejects image');
ok(detectMetaMediaTrack({ url: 'https://video.fbcdn.net/v/stream.m3u8', contentType: 'application/vnd.apple.mpegurl', resourceType: 'xmlhttprequest' }) === null, 'rejects m3u8');
ok(detectMetaMediaTrack({ url: 'https://example.com/v.mp4?bytestart=0&byteend=100', contentType: 'video/mp4', resourceType: 'xmlhttprequest' }) === null, 'rejects non-meta host');

// 8. mergeMetaTrack (grouped by video_id + dedupe + ungrouped pair window)
const t0 = 1_700_000_000_000;
let mRes = mergeMetaTrack([], { ...tv, headers: { Referer: 'https://www.threads.com/@u/post/1' }, tabUrl: 'https://www.threads.com/@u/post/1' }, t0);
ok(mRes.list.length === 1 && mRes.list[0].tracks.video === tv.cleanUrl, 'merge adds first video track');

mRes = mergeMetaTrack(mRes.list, { ...ta, headers: {}, tabUrl: 'https://www.threads.com/@u/post/1' }, t0 + 500);
ok(mRes.list.length === 1 && !!mRes.list[0].tracks.video && !!mRes.list[0].tracks.audio, 'merge groups matching video+audio by video_id');

const tvNext = { ...tv, cleanUrl: tv.cleanUrl + '&fresh=1' };
mRes = mergeMetaTrack(mRes.list, { ...tvNext, headers: {}, tabUrl: 'https://www.threads.com/@u/post/1' }, t0 + 1000);
ok(mRes.list.length === 1 && mRes.list[0].tracks.video.endsWith('&fresh=1'), 'merge dedupes range chunk keeping freshest URL');

// Ungrouped pairing within 120s
const ugV = detectMetaMediaTrack({ url: 'https://video.fbcdn.net/v/chunkV.mp4?bytestart=0&byteend=10', contentType: 'video/mp4', resourceType: 'xmlhttprequest' });
const ugA = detectMetaMediaTrack({ url: 'https://video.fbcdn.net/v/chunkA.mp4?bytestart=0&byteend=10', contentType: 'audio/mp4', resourceType: 'xmlhttprequest' });
let uRes = mergeMetaTrack([], { ...ugV, tabUrl: 'https://www.threads.com/' }, t0);
uRes = mergeMetaTrack(uRes.list, { ...ugA, tabUrl: 'https://www.threads.com/' }, t0 + 30_000);
ok(uRes.list.length === 1 && !!uRes.list[0].tracks.video && !!uRes.list[0].tracks.audio, 'merge pairs ungrouped tracks within 120s');
uRes = mergeMetaTrack(uRes.list, { ...ugA, assetKey: 'video.fbcdn.net/v/chunkA2.mp4', tabUrl: 'https://www.threads.com/' }, t0 + 200_000);
ok(uRes.list.length === 2, 'merge does not pair tracks outside 120s window');

// 9. metaReferer, badge, jobKey, sortStreams
ok(metaReferer('https://www.threads.com/@user/post/123') === 'https://www.threads.com/@user/post/123', 'metaReferer keeps threads url');
ok(metaReferer('https://www.instagram.com/reel/abc/') === 'https://www.instagram.com/reel/abc/', 'metaReferer keeps instagram url');
ok(metaReferer('https://other.example/page') === 'https://www.threads.com/', 'metaReferer falls back to threads.com');
ok(getStreamBadge('meta').label === 'Meta Video', 'meta badge label');
ok(makeMetaJobKey('abc', 'av') === 'meta::abc::av', 'makeMetaJobKey');

const sortedKinds = sortStreams([
  { kind: 'webm', url: 'https://a/x.webm' },
  { kind: 'mp4', url: 'https://a/x.mp4' },
  { kind: 'meta', url: 'https://video.fbcdn.net/v/x.mp4' },
  { kind: 'vimeo', url: 'https://a/playlist.json' },
  { kind: 'dash', url: 'https://a/x.mpd' },
  { kind: 'hls', url: 'https://a/x.m3u8' },
  { kind: 'vimeo-player', url: 'https://player.vimeo.com/video/1' },
]).map((s) => s.kind).join(',');
ok(sortedKinds === 'vimeo-player,hls,dash,vimeo,meta,mp4,webm', 'sortStreams orders meta between vimeo and mp4');

// 10. Leading notification counter stripping (shared + host-utils)
for (const [label, fn] of [['stream-filters', stripLeadingNotificationCount], ['host-utils', stripHostBadge]]) {
  ok(fn('(2) Title') === 'Title', `${label} strips (2) Title`);
  ok(fn('(12) Title') === 'Title', `${label} strips (12) Title`);
  ok(fn('(2) Зібрав кілька фрагментів') === 'Зібрав кілька фрагментів', `${label} strips unicode title badge`);
  ok(fn('[3] Title') === 'Title', `${label} strips [3] Title`);
  ok(fn('(99+) Title') === 'Title', `${label} strips (99+) Title`);
  ok(fn('(1) [2] Title') === 'Title', `${label} strips stacked leading badges`);
  ok(fn('(Demo) Title') === '(Demo) Title', `${label} keeps (Demo)`);
  ok(fn('Part (2)') === 'Part (2)', `${label} keeps trailing Part (2)`);
  ok(fn('My (2) Video') === 'My (2) Video', `${label} keeps inner (2)`);
  ok(fn('(2)') === '(2)', `${label} preserves badge-only string`);
}

// 11. SG-5 Dependency Manager whitelist & version parsing
ok(FFMPEG_WINGET_IDS.join(',') === 'yt-dlp.FFmpeg,Gyan.FFmpeg', 'ffmpeg winget whitelist');
ok(DEP_PACKAGES['yt-dlp'].id === 'yt-dlp.yt-dlp' && DEP_PACKAGES.aria2c.id === 'aria2.aria2' && DEP_PACKAGES.ffmpeg.id === 'yt-dlp.FFmpeg', 'pinned package IDs');
ok(detectFfmpegPackageIdFromText('C:\\Users\\Demo\\AppData\\Local\\Microsoft\\WinGet\\Packages\\yt-dlp.FFmpeg_Microsoft.Winget.Source_8wekyb3d8bbwe\\ffmpeg.exe') === 'yt-dlp.FFmpeg', 'detect yt-dlp.FFmpeg from path');
ok(detectFfmpegPackageIdFromText('C:\\Users\\Demo\\AppData\\Local\\Microsoft\\WinGet\\Packages\\Gyan.FFmpeg_Microsoft.Winget.Source_8wekyb3d8bbwe\\bin\\ffmpeg.exe') === 'Gyan.FFmpeg', 'detect Gyan.FFmpeg from path');
ok(detectFfmpegPackageIdFromText('FFmpeg (yt-dlp build) yt-dlp.FFmpeg 1.0 winget') === 'yt-dlp.FFmpeg', 'detect yt-dlp.FFmpeg from winget list');
ok(detectFfmpegPackageIdFromText('C:\\tools\\ffmpeg.exe') === null, 'detect null for non-winget ffmpeg path');

ok(parseDepVersion('aria2c', 'aria2 version 1.37.0\nCopyright...') === '1.37.0', 'parseDepVersion aria2c');
ok(parseDepVersion('yt-dlp', '2025.03.31\r\n') === '2025.03.31', 'parseDepVersion yt-dlp');
ok(parseDepVersion('ffmpeg', 'ffmpeg version 7.1-essentials_build-www.gyan.dev Copyright') === '7.1', 'parseDepVersion ffmpeg');

const ytUpd = buildDepCommandSpec('yt-dlp', 'update', { ytdlpBin: 'C:\\tools\\yt-dlp.exe' });
ok(ytUpd && ytUpd.bin === 'C:\\tools\\yt-dlp.exe' && ytUpd.args.join(' ') === '-U' && !ytUpd.usesWinget, 'yt-dlp update uses -U');
const ytInst = buildDepCommandSpec('yt-dlp', 'install');
ok(ytInst && ytInst.bin === 'winget' && ytInst.args.includes('yt-dlp.yt-dlp') && ytInst.args[0] === 'install', 'yt-dlp install uses winget');
const ariaInst = buildDepCommandSpec('aria2c', 'install');
ok(ariaInst && ariaInst.bin === 'winget' && ariaInst.args.includes('aria2.aria2') && ariaInst.args[0] === 'install', 'aria2c install uses winget');
const ariaUpd = buildDepCommandSpec('aria2c', 'update');
ok(ariaUpd && ariaUpd.bin === 'winget' && ariaUpd.args.includes('aria2.aria2') && ariaUpd.args[0] === 'upgrade', 'aria2c update uses winget upgrade');
const ffInst = buildDepCommandSpec('ffmpeg', 'install');
ok(ffInst && ffInst.bin === 'winget' && ffInst.args.includes('yt-dlp.FFmpeg') && ffInst.args.includes('--exact') && ffInst.args[0] === 'install', 'ffmpeg install defaults to yt-dlp.FFmpeg');
const ffUpdGyan = buildDepCommandSpec('ffmpeg', 'update', { packageId: 'Gyan.FFmpeg' });
ok(ffUpdGyan && ffUpdGyan.bin === 'winget' && ffUpdGyan.args.includes('Gyan.FFmpeg') && ffUpdGyan.args.includes('--exact') && ffUpdGyan.args[0] === 'upgrade', 'ffmpeg update uses detected Gyan.FFmpeg');
const ffUpdYt = buildDepCommandSpec('ffmpeg', 'update', { packageId: 'yt-dlp.FFmpeg' });
ok(ffUpdYt && ffUpdYt.bin === 'winget' && ffUpdYt.args.includes('yt-dlp.FFmpeg') && ffUpdYt.args.includes('--exact') && ffUpdYt.args[0] === 'upgrade', 'ffmpeg update uses detected yt-dlp.FFmpeg');

// Whitelist injection rejection
ok(buildDepCommandSpec('aria2c && calc', 'install') === null, 'rejects shell metachar dep');
ok(buildDepCommandSpec('yt-dlp', 'exec') === null, 'rejects unknown op');
ok(buildDepCommandSpec('cmd.exe', 'install') === null, 'rejects arbitrary binary');
ok(buildDepCommandSpec('__proto__', 'install') === null, 'rejects prototype key');
ok(buildDepCommandSpec('ffmpeg', 'install --override') === null, 'rejects injected flag in op');
ok(buildDepCommandSpec('ffmpeg', 'update', { packageId: 'Evil.Pkg' }) === null, 'rejects non-whitelisted ffmpeg packageId');
ok(buildDepCommandSpec('ffmpeg', 'update', { packageId: 'Gyan.FFmpeg && calc' }) === null, 'rejects injected ffmpeg packageId');
ok(buildDepCommandSpec('', '') === null, 'rejects empty dep/op');

ok(isUpToDateOutput('yt-dlp is up to date (stable@2025.03.31)', 0) === true, 'upToDate yt-dlp');
ok(isUpToDateOutput('No applicable update found.', -1978335189) === true, 'upToDate winget');
ok(isUpToDateOutput('Download failed', 1) === false, 'not upToDate on generic error');

// 12. SG-1 YT-Sniper bridge contract validation
ok(compareSemver('2.3.0', '2.3.0') === 0, 'compareSemver equal');
ok(compareSemver('2.1.9', '2.3.0') === -1, 'compareSemver less');
ok(compareSemver('2.10.0', '2.3.0') === 1, 'compareSemver greater');
ok(isSafeBridgeTargetUrl('https://www.youtube.com/watch?v=dQw4w9WgXcQ'), 'safe yt watch URL');
ok(isSafeBridgeTargetUrl('https://youtu.be/dQw4w9WgXcQ'), 'safe youtu.be URL');
ok(!isSafeBridgeTargetUrl('--exec=calc.exe'), 'rejects CLI flag injection');
ok(!isSafeBridgeTargetUrl('https://www.youtube.com/watch?v=abc\r\n--bad'), 'rejects CRLF');
ok(!isSafeBridgeTargetUrl('https://evil.example/watch?v=abc'), 'rejects non-YouTube host');

const validManifest = {
  exe_path: 'C:\\YT-Sniper\\YT-Sniper.exe',
  launch_args: [],
  version: '2.8.0',
  bridge_version: BRIDGE_VERSION,
  min_streamgrab_version: '2.3.0',
  capabilities: { supports_fetch: true, supports_ipc: true },
};
ok(validateBridgeManifest(validManifest, { streamgrabVersion: '2.3.0' }).ok === true, 'valid bridge manifest');
ok(validateBridgeManifest({}, { streamgrabVersion: '2.3.0' }).code === 'BRIDGE_INVALID', 'missing exe_path -> BRIDGE_INVALID');
ok(validateBridgeManifest(validManifest, { streamgrabVersion: '2.1.0' }).code === 'STREAMGRAB_OUTDATED', 'old StreamGrab -> STREAMGRAB_OUTDATED');
ok(validateBridgeManifest({ ...validManifest, bridge_version: '2.0.0' }, { streamgrabVersion: '2.3.0' }).code === 'BRIDGE_INCOMPATIBLE', 'future major -> BRIDGE_INCOMPATIBLE');
ok(validateBridgeManifest({ ...validManifest, bridge_version: '0.9.0' }, { streamgrabVersion: '2.3.0' }).code === 'YTSNIPER_OUTDATED', 'old major -> YTSNIPER_OUTDATED');
ok(JSON.stringify(buildBridgeLaunchArgs(['main.py'], 'https://youtu.be/abc')) === JSON.stringify(['main.py', '--fetch', 'https://youtu.be/abc']), 'buildBridgeLaunchArgs');

// 7. Log redaction & structured session log formatting
const dirtyUrl = 'https://cdn.example.com/v.mp4?id=42&oh=SECRET_OH&oe=SECRET_OE&token=MYTOK&pathsig=SIG123&itag=18';
const cleanUrl = redactUrl(dirtyUrl);
ok(cleanUrl.includes('id=42') && cleanUrl.includes('itag=18') && !cleanUrl.includes('SECRET_OH') && !cleanUrl.includes('SECRET_OE') && !cleanUrl.includes('MYTOK') && !cleanUrl.includes('SIG123') && cleanUrl.includes('[REDACTED]'), 'redactUrl redacts signed tokens and keeps non-sensitive params');
const dirtyText = 'Cookie: sessionid=abc123; sid=xyz\nAuthorization: Bearer SECRET_BEARER\nGET ' + dirtyUrl;
const cleanText = redactText(dirtyText);
ok(!cleanText.includes('abc123') && !cleanText.includes('SECRET_BEARER') && !cleanText.includes('MYTOK') && cleanText.includes('Cookie: [REDACTED]') && cleanText.includes('Authorization: [REDACTED]'), 'redactText strips cookie, authorization, and URL tokens');
const entryLine = formatLogEntry({
  ts: '2026-12-30T18:00:00.000Z',
  source: 'bg',
  event: 'range-probe',
  tier: 'Range',
  httpStatus: 206,
  contentType: 'video/mp4',
  contentLength: 1048576,
  bytes: 1048576,
  url: dirtyUrl,
  finalUrl: dirtyUrl,
});
ok(entryLine.includes('tier=Range') && entryLine.includes('http=206') && entryLine.includes('contentType=video/mp4') && entryLine.includes('contentLength=1048576') && entryLine.includes('bytes=1048576') && !entryLine.includes('SECRET_OH') && entryLine.endsWith('\n'), 'formatLogEntry writes redacted structured line');

// 8. Daily rotation & iteration divider helpers
const d1 = new Date(2026, 11, 29, 23, 59, 0);
const d2 = new Date(2026, 11, 30, 0, 5, 12);
ok(formatLocalDateStamp(d1) === '2026-12-29' && formatLocalDateStamp(d2) === '2026-12-30', 'formatLocalDateStamp formats local YYYY-MM-DD');
ok(shouldRotateDaily('2026-12-29', '2026-12-30') === true && shouldRotateDaily('2026-12-30', '2026-12-30') === false && shouldRotateDaily(null, '2026-12-30') === false, 'shouldRotateDaily detects calendar day change');
ok(extractLogDateStamp('2026-12-28T10:00:00.000Z [sw] session-start') === '2026-12-28' && extractLogDateStamp('no date') === null, 'extractLogDateStamp parses leading date');
const div = buildSessionDivider(d2, 'sw');
ok(div.startsWith('\n\n====') && div.includes('2026-12-30 00:05:12 [sw]') && div.endsWith('\n'), 'buildSessionDivider includes two blank lines and visual divider');

// 9. reveal-log command construction & media integrity validation
const revCmds = buildRevealLogCommands('C:\\Users\\Demo User\\logs\\streamgrab.log', 'C:\\Users\\Demo User\\logs');
ok(
  revCmds.length === 2 &&
  revCmds[0].bin === 'explorer.exe' &&
  revCmds[0].windowsVerbatimArguments === true &&
  revCmds[0].args[0] === '/select,"C:\\Users\\Demo User\\logs\\streamgrab.log"' &&
  revCmds[1].bin === 'cmd.exe' &&
  revCmds[1].args.includes('start "" "C:\\Users\\Demo User\\logs"'),
  'buildRevealLogCommands quotes path verbatim after /select, with cmd start fallback',
);

const ftypHead = new Uint8Array([0x00, 0x00, 0x00, 0x18, 0x66, 0x74, 0x79, 0x70, 0x69, 0x73, 0x6f, 0x6d]);
const ebmlHead = new Uint8Array([0x1a, 0x45, 0xdf, 0xa3, 0x9f, 0x42, 0x86, 0x81]);
const htmlHead = new TextEncoder().encode('<!DOCTYPE html><html><body>Login</body></html>');
const mimeHead = new TextEncoder().encode('MIME-Version: 1.0\r\nContent-Type: text/html');
const mb = 1024 * 1024;
ok(validateDownloadedMedia({ actualSize: 16 * 1024, expectedSize: 421 * mb, headBytes: ftypHead, kind: 'mp4' }).reason === 'truncated-download', 'rejects 16 KB ftyp stub for 421 MB MP4');
ok(validateDownloadedMedia({ actualSize: 16 * 1024, expectedSize: null, headBytes: ftypHead, kind: 'mp4' }).reason === 'truncated-download', 'rejects <256 KB MP4 when expectedSize unknown');
ok(validateDownloadedMedia({ actualSize: 500 * 1024, expectedSize: 500 * 1024, headBytes: htmlHead, kind: 'mp4' }).reason === 'non-media-content', 'rejects HTML <!DOCTYPE>');
ok(validateDownloadedMedia({ actualSize: 500 * 1024, expectedSize: 500 * 1024, headBytes: mimeHead, kind: 'mp4' }).reason === 'non-media-content', 'rejects MIME-Version header');
ok(validateDownloadedMedia({ actualSize: 400 * mb, expectedSize: 421 * mb, headBytes: ftypHead, kind: 'mp4' }).ok === true, 'accepts complete MP4 with valid ftyp');
ok(validateDownloadedMedia({ actualSize: 300 * 1024, expectedSize: 300 * 1024, headBytes: ebmlHead, kind: 'webm' }).ok === true, 'accepts valid WebM EBML header');
ok(validateDownloadedMedia({ actualSize: 0, expectedSize: 1000, headBytes: new Uint8Array(0), kind: 'mp4' }).reason === 'empty-file', 'rejects empty file');

// 10. Domain censoring toggle & duplicate media filename cleanup
const censoredUrl = redactUrl('https://secret-forum.example/video.mp4?token=ABC&id=7', { censorDomains: true });
ok(censoredUrl === 'https://[DOMAIN]/video.mp4?token=[REDACTED]&id=7', 'redactUrl censors non-loopback domain when enabled');
ok(redactUrl('http://127.0.0.1:8080/a.mp4?id=1', { censorDomains: true }) === 'http://127.0.0.1:8080/a.mp4?id=1', 'redactUrl keeps loopback host');
const uncensoredUrl = redactUrl('https://secret-forum.example/video.mp4?token=ABC&id=7', { censorDomains: false });
ok(uncensoredUrl === 'https://secret-forum.example/video.mp4?token=[REDACTED]&id=7', 'redactUrl keeps domain when disabled while still redacting token');
ok(cleanDuplicateMediaName('d6a7089fc4aecd95ad03efd058da14b7.mp4 _ SiteName.mp4', 'mp4') === 'd6a7089fc4aecd95ad03efd058da14b7.mp4', 'cleanDuplicateMediaName strips trailing _ SiteName.mp4');
ok(cleanDuplicateMediaName('clip.mp4 - My Forum.mp4', 'mp4') === 'clip.mp4', 'cleanDuplicateMediaName strips trailing - My Forum.mp4');
ok(cleanDuplicateMediaName('clip.mp4 | Site.mp4', 'mp4') === 'clip.mp4', 'cleanDuplicateMediaName strips trailing | Site.mp4');
ok(cleanDuplicateMediaName('clip.mp4.mp4', 'mp4') === 'clip.mp4', 'cleanDuplicateMediaName collapses .mp4.mp4');

console.log(fails ? `${fails} FAILURES` : 'ALL META & ERRORS PASSED');
Deno.exit(fails ? 1 : 0);
