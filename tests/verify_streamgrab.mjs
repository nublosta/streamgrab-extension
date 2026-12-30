import {
  detectManifestKind,
  evaluateProgressiveMedia,
  isFragmentedMediaUrl,
  buildDedupeKey,
  getStreamBadge,
  sortStreams,
  buildYtDlpCommand,
  formatBlobMeta,
  inferBlobExtension,
  isManifestKind,
  isMetaPageUrl,
  isTikTokVideoUrl,
  isYouTubePageUrl,
  QUALITY_OPTIONS,
  normalizeQuality,
  makeNativeJobKey,
  getQualityFlags,
  classifyYouTubeRoute,
  isSupportedYouTubeRoute,
  formatYtCollectionBadge,
} from '../stream-filters.js';

let fails = 0;
const ok = (c, m) => { if (!c) { fails++; console.log('FAIL:', m); } else console.log('ok  :', m); };
const MB = 1024 * 1024;
const readText = (rel) => Deno.readTextFileSync(new URL(rel, import.meta.url));

// 1. Fragmented segments rejected
const frag = (o) => !evaluateProgressiveMedia({ resourceType: 'xmlhttprequest', statusCode: 200, ...o }).accept;
ok(frag({ url: 'https://vod-adaptive-ak.vimeocdn.com/exp=1/a/parcel/video/abc.mp4?range=0-123', contentType: 'video/mp4', resourceType: 'media' }), 'vimeo parcel range');
ok(frag({ url: 'https://x.vimeocdn.com/a/sep/video/1/abc.mp4', contentType: 'video/mp4', resourceType: 'media' }), '/sep/');
ok(frag({ url: 'https://cdn.com/segment-1.m4s', contentType: 'video/mp4' }), 'm4s');
ok(frag({ url: 'https://cdn.com/seg1.ts', contentType: 'video/mp2t' }), 'ts');
ok(frag({ url: 'https://d1.cloudfront.net/v/video.mp4', contentType: 'video/mp4', contentRange: 'bytes 1000-2000/50000000' }), 'cloudfront xhr range');
ok(frag({ url: 'https://d1.cloudfront.net/v/video.mp4', contentType: 'video/mp4', contentRange: 'bytes 1000-2000/50000000', resourceType: 'media' }), 'cloudfront media range non-zero start');
ok(frag({ url: 'https://cdn.com/a.mp4', contentType: 'video/mp4', contentLength: '500000', resourceType: 'media' }), 'under 2MB');
ok(isFragmentedMediaUrl('https://cdn.com/v/x.mp4?range=1-2'), 'range= in url');

// 2. Genuine progressive MP4 accepted
let r = evaluateProgressiveMedia({ url: 'https://cdn.com/a.mp4', contentType: 'video/mp4', contentLength: String(20 * MB), statusCode: 200, resourceType: 'media' });
ok(r.accept && r.kind === 'mp4' && r.fileSize === 20 * MB, '200 >=2MB mp4');
r = evaluateProgressiveMedia({ url: 'https://cdn.com/a.mp4', contentType: 'video/mp4', contentRange: `bytes 0-999/${20 * MB}`, statusCode: 206, resourceType: 'media' });
ok(r.accept && r.kind === 'mp4', '206 byte-0 media');
r = evaluateProgressiveMedia({ url: 'https://proxy.example/api/video?id=abc', contentType: 'video/mp4', contentRange: `bytes 0-1048575/${20 * MB}`, statusCode: 206, resourceType: 'media' });
ok(r.accept && r.kind === 'mp4' && r.fileSize === 20 * MB, 'proxy 206 byte-0 media without .mp4 ext');
r = evaluateProgressiveMedia({ url: 'https://proxy.example/stream?id=xyz', contentType: 'video/webm', contentRange: `bytes 0-512/${5 * MB}`, statusCode: 206, resourceType: 'media' });
ok(r.accept && r.kind === 'webm' && r.fileSize === 5 * MB, 'proxy 206 byte-0 webm without .webm ext');
r = evaluateProgressiveMedia({ url: 'https://proxy.example/api/video?id=zero', contentType: 'video/mp4', contentLength: '0', statusCode: 200, resourceType: 'media' });
ok(r.accept && r.kind === 'mp4' && r.fileSize === null, 'proxy content-length 0 video/mp4 accepted');
r = evaluateProgressiveMedia({ url: 'https://proxy.example/api/video?id=zero2', contentType: 'video/webm', contentLength: '0', statusCode: 200, resourceType: 'media' });
ok(r.accept && r.kind === 'webm' && r.fileSize === null, 'proxy content-length 0 video/webm accepted');
ok(!isFragmentedMediaUrl('https://proxy.example/api/video/stream?id=123&token=abc'), 'proxy url not flagged fragmented');
ok(!isFragmentedMediaUrl('https://proxy.example/videoplayback?mime=video/mp4&arrange=1'), 'proxy arrange param not flagged fragmented');

// 3. Manifests & Vimeo player detection
const mk = (u, ct, rt) => detectManifestKind(u, ct, rt);
ok(mk('https://a.com/x/index.m3u8?t=1') === 'hls', 'm3u8');
ok(mk('https://a.com/stream', 'application/vnd.apple.mpegurl; charset=utf-8') === 'hls', 'hls ct');
ok(mk('https://a.com/x.mpd') === 'dash', 'mpd');
ok(mk('https://a.com/x', 'application/dash+xml') === 'dash', 'dash ct');
ok(mk('https://skyfire.vimeocdn.com/abc/sep/video/123/master.json?base64_init=1') === 'vimeo', 'vimeo master under /sep/ skyfire');
ok(mk('https://vod-adaptive-ak.vimeocdn.com/exp=1/v2/playlist/av/primary/playlist.json') === 'vimeo', 'vimeo playlist.json adaptive host');
ok(getStreamBadge('hls').label === 'HLS Stream' && getStreamBadge('dash').label === 'DASH Manifest' && getStreamBadge('vimeo').label === 'Vimeo Master', 'badges');

const P = 'https://player.vimeo.com/video/123456789';
ok(mk(P + '?h=abc123&app_id=58479', 'text/html; charset=utf-8', 'sub_frame') === 'vimeo-player', 'player sub_frame');
ok(mk(P, 'text/html', 'main_frame') === 'vimeo-player', 'player main_frame');
ok(mk(P + '/log', 'application/json', 'xmlhttprequest') === null, '/log');
ok(mk(P + '/ping', '', 'ping') === null, '/ping');
ok(mk(P + '/event', '', 'xmlhttprequest') === null, '/event');
ok(mk('https://player.vimeo.com/api/player.js', 'application/javascript', 'script') === null, 'player.js');
ok(mk(P, 'text/css', 'stylesheet') === null, 'css resource type');
ok(mk(P + '.js', 'application/javascript', 'script') === null, 'video js');
ok(getStreamBadge('vimeo-player').label === 'Vimeo Player' && isManifestKind('vimeo-player'), 'badge + manifest kind');

// 4. Dedupe & sorting
const k = (u) => buildDedupeKey(u, 'vimeo');
ok(k('https://vod-adaptive-ak.vimeocdn.com/exp=111/v2/playlist.json?t=1&range=0-5&hmac=a') === k('https://vod-adaptive-aka.vimeocdn.com/exp=222/v2/playlist.json?t=2&hmac=b&exp=9'), 'dedupe collapse');
ok(k('https://cdn.com/a/playlist.json?id=1') !== k('https://cdn.com/a/playlist.json?id=2'), 'distinct id kept');
ok(k('https://cdn.com/a/playlist.json') !== k('https://cdn.com/b/playlist.json'), 'distinct path kept');
ok(buildDedupeKey('https://player.vimeo.com/video/123?h=abc&dnt=1', 'vimeo-player') === buildDedupeKey('https://player.vimeo.com/video/123/?h=abc&autoplay=1', 'vimeo-player'), 'player dedupe');
ok(sortStreams([{ kind: 'mp4', url: 'https://a/x.mp4' }, { kind: 'vimeo', url: 'https://a/playlist.json' }, { kind: 'dash', url: 'https://a/x.mpd' }, { kind: 'hls', url: 'https://a/x.m3u8' }, { kind: 'vimeo-player', url: P }]).map((s) => s.kind).join() === 'vimeo-player,hls,dash,vimeo,mp4', 'player sorts first');

// 5. Quality presets & yt-dlp command formatting
ok(QUALITY_OPTIONS.map((o) => o.value).join() === 'best,1080p,720p,480p,audio', 'quality options');
ok(normalizeQuality('720p') === '720p' && normalizeQuality('bad') === 'best', 'normalizeQuality');
ok(makeNativeJobKey('https://a/x.m3u8', '720p') === 'https://a/x.m3u8::720p' && makeNativeJobKey('https://a/x.m3u8') === 'https://a/x.m3u8::best', 'makeNativeJobKey');
ok(getQualityFlags('best').length === 0, 'best has no -f/-o');
ok(getQualityFlags('1080p').join('|') === '-f|bv*[height<=1080]+ba/b[height<=1080]/b|-o|%(title).80B [%(id).32B] [1080p].%(ext)s', '1080p flags');
ok(getQualityFlags('audio').join('|') === '-f|ba/b|-x|--audio-format|m4a|-o|%(title).80B [%(id).32B] [audio].%(ext)s', 'audio flags');
ok(buildYtDlpCommand('https://t.com/', 'https://a.com/x.m3u8', 'best') === 'yt-dlp -N 8 -P "%USERPROFILE%\\Downloads" --referer "https://t.com/" "https://a.com/x.m3u8"', 'best cmd has no -o');
ok(buildYtDlpCommand('https://t.com/', 'https://a.com/x.m3u8', '720p') === 'yt-dlp -N 8 -f "bv*[height<=720]+ba/b[height<=720]/b" -o "%(title).80B [%(id).32B] [720p].%(ext)s" -P "%USERPROFILE%\\Downloads" --referer "https://t.com/" "https://a.com/x.m3u8"', '720p cmd');
ok(buildYtDlpCommand('', 'https://a.com/x.m3u8', 'audio') === 'yt-dlp -N 8 -f "ba/b" -x --audio-format m4a -o "%(title).80B [%(id).32B] [audio].%(ext)s" -P "%USERPROFILE%\\Downloads" "https://a.com/x.m3u8"', 'audio cmd');
ok(buildYtDlpCommand('https://course.example.com/lesson/1', P + '?h=abc123') === `yt-dlp -N 8 -P "%USERPROFILE%\\Downloads" --referer "https://course.example.com/lesson/1" "${P}?h=abc123"`, 'player yt-dlp cmd');
ok(buildYtDlpCommand('https://vimeo.com/1', 'https://vod-adaptive-ak.vimeocdn.com/a/playlist.json?pathsig=x') === 'yt-dlp -N 8 -P "%USERPROFILE%\\Downloads" --referer "https://vimeo.com/1" "https://vod-adaptive-ak.vimeocdn.com/a/playlist.json?pathsig=x"', 'no m3u8 rewrite');

// 6. Content script & UI CSS checks
const cs = readText('../content.js');
ok(!/^\s*(import|export)\s/m.test(cs), 'content.js has no import/export');
ok(/iframe\[src\], iframe\[data-src\]/.test(cs) && /player\.vimeo\.com/.test(cs) && /location\.href/.test(cs), 'content.js scans iframes + location');
ok(/sg-download-blob/.test(cs) && /URL\.revokeObjectURL/.test(cs) && /blob-mse/.test(cs), 'content.js handles blob download, revoke, and MSE detection');

// 7. Blob video helpers, badge, and sorting (SG-4)
ok(getStreamBadge('blob').label === 'Blob Video', 'blob badge label');
ok(inferBlobExtension('video/webm; codecs=vp9') === 'webm', 'inferBlobExtension webm');
ok(inferBlobExtension('video/mp4') === 'mp4', 'inferBlobExtension mp4');
ok(inferBlobExtension('video/ogg') === 'ogv', 'inferBlobExtension ogv');
ok(inferBlobExtension('application/octet-stream') === 'mp4', 'inferBlobExtension fallback mp4');
ok(formatBlobMeta({ width: 480, height: 480, duration: 75 }) === '480×480 · 1:15', 'formatBlobMeta res + duration');
ok(formatBlobMeta({ duration: 9 }) === '0:09', 'formatBlobMeta duration only');
ok(formatBlobMeta({}) === null, 'formatBlobMeta empty returns null');
ok(buildDedupeKey('blob:https://web.telegram.org/abc-123', 'blob') === 'blob|blob:https://web.telegram.org/abc-123', 'blob dedupeKey');
const blobSorted = sortStreams([
  { id: 'b1', kind: 'blob', blobPreferred: false, detectedAt: 1 },
  { id: 'm1', kind: 'mp4', detectedAt: 2 },
  { id: 'b2', kind: 'blob', blobPreferred: true, detectedAt: 3 },
]).map((s) => s.id).join(',');
ok(blobSorted === 'm1,b2,b1', 'sortStreams puts network streams first and preferred blob first');

// 8. TikTok video route detection, dedupe, badge, and blob suppression
const TT = 'https://www.tiktok.com/@creator/video/7123456789012345678';
ok(isTikTokVideoUrl(TT, 'main_frame'), 'tiktok www video main_frame');
ok(isTikTokVideoUrl('https://tiktok.com/@creator/video/123?is_from_webapp=1'), 'tiktok apex video w/ query');
ok(!isTikTokVideoUrl(TT, 'xmlhttprequest') && !isTikTokVideoUrl(TT, 'sub_frame'), 'tiktok rejects non-main_frame');
ok(!isTikTokVideoUrl('https://www.tiktok.com/@creator') && !isTikTokVideoUrl('https://www.tiktok.com/foryou'), 'tiktok rejects non-video routes');
ok(!isTikTokVideoUrl('http://www.tiktok.com/@creator/video/123'), 'tiktok rejects http');
ok(detectManifestKind(TT, 'text/html', 'main_frame') === 'tiktok-video', 'detectManifestKind tiktok-video');
ok(isManifestKind('tiktok-video'), 'tiktok-video isManifestKind');
ok(getStreamBadge('tiktok-video').label === 'TikTok Video', 'tiktok-video badge label');
ok(buildDedupeKey(TT + '?a=1', 'tiktok-video') === buildDedupeKey('https://tiktok.com/@creator/video/7123456789012345678/?b=2', 'tiktok-video'), 'tiktok dedupe collapses query/host/slash');
ok(sortStreams([{ id: 'b', kind: 'blob' }, { id: 'm', kind: 'mp4' }, { id: 't', kind: 'tiktok-video' }]).map((s) => s.id).join(',') === 't,m,b', 'tiktok sorts ahead of mp4/blob');
ok(/if \(isTikTokVideo\(location\.href\)\) return;/.test(cs), 'content.js skips scanBlobs on TikTok video pages');

// 9. SG-1 YouTube route whitelist, .ytCoreImageHost badge, and content.js handler
ok(classifyYouTubeRoute('https://www.youtube.com/watch?v=dQw4w9WgXcQ')?.kind === 'single', 'yt watch single');
ok(classifyYouTubeRoute('https://youtu.be/dQw4w9WgXcQ')?.kind === 'single', 'youtu.be single');
ok(classifyYouTubeRoute('https://www.youtube.com/shorts/abcDEF12')?.kind === 'single', 'yt shorts single');
ok(classifyYouTubeRoute('https://www.youtube.com/live/abcDEF12')?.kind === 'single', 'yt live single');
ok(classifyYouTubeRoute('https://www.youtube.com/embed/abcDEF12')?.kind === 'single', 'yt embed single');
ok(classifyYouTubeRoute('https://www.youtube.com/clip/Ugkx12345')?.kind === 'single', 'yt clip single');
ok(classifyYouTubeRoute('https://www.youtube.com/playlist?list=PL123456')?.isCollection === true, 'yt playlist collection');
ok(classifyYouTubeRoute('https://www.youtube.com/show/VL123456')?.kind === 'show', 'yt show collection');
ok(classifyYouTubeRoute('https://www.youtube.com/@mkbhd')?.kind === 'channel', 'yt @handle collection');
ok(classifyYouTubeRoute('https://www.youtube.com/@mkbhd/videos')?.kind === 'channel', 'yt @handle/videos');
ok(classifyYouTubeRoute('https://www.youtube.com/@mkbhd/shorts')?.kind === 'channel', 'yt @handle/shorts');
ok(classifyYouTubeRoute('https://www.youtube.com/@mkbhd/streams')?.kind === 'channel', 'yt @handle/streams');
ok(!isSupportedYouTubeRoute('https://www.youtube.com/'), 'yt home rejected');
ok(!isSupportedYouTubeRoute('https://www.youtube.com/results?search_query=test'), 'yt search rejected');
ok(!isSupportedYouTubeRoute('https://www.youtube.com/feed/subscriptions'), 'yt feed rejected');
ok(!isSupportedYouTubeRoute('https://www.youtube.com/@mkbhd/playlists'), 'yt @handle/playlists rejected');
ok(!isSupportedYouTubeRoute('https://vimeo.com/12345'), 'non-youtube rejected');
ok(formatYtCollectionBadge(0) === '1', 'badge 0 -> 1 fallback');
ok(formatYtCollectionBadge(12) === '12', 'badge 12 -> 12');
ok(formatYtCollectionBadge(49) === '49', 'badge 49 -> 49');
ok(formatYtCollectionBadge(50) === '50', 'badge 50 -> 50');
ok(formatYtCollectionBadge(51) === '50+', 'badge 51 -> 50+');
ok(formatYtCollectionBadge(120) === '50+', 'badge 120 -> 50+');
ok(/sg-yt-count/.test(cs) && /badge-shape\.ytBadgeShapeThumbnailBadge/.test(cs) && /\.ytBadgeShapeText/.test(cs), 'content.js counts thumbnail duration badge-shape elements');
ok(!cs.includes('ytCoreImageHost') && !readText('../background.js').includes('ytCoreImageHost') && !readText('../index.js').includes('ytCoreImageHost'), 'no ytCoreImageHost references remain');
ok(/yt-badge-sync/.test(cs), 'content.js reports yt-badge-sync');

// 10. Meta/Threads page blob suppression (Telegram Web unaffected)
ok(isMetaPageUrl('https://www.threads.com/@user/post/1'), 'threads.com is Meta page');
ok(isMetaPageUrl('https://threads.net/@user'), 'threads.net is Meta page');
ok(isMetaPageUrl('https://www.instagram.com/reel/abc/'), 'instagram.com is Meta page');
ok(isMetaPageUrl('https://www.facebook.com/watch/'), 'facebook.com is Meta page');
ok(!isMetaPageUrl('https://web.telegram.org/k/'), 'telegram web is not Meta page');
ok(!isMetaPageUrl('https://example.com/'), 'example.com is not Meta page');
ok(/isMetaPage\(location\.href\)/.test(cs), 'content.js skips scanBlobs on Meta pages');
ok(isYouTubePageUrl('https://www.youtube.com/watch?v=dQw4w9WgXcQ'), 'youtube watch is YouTube page');
ok(isYouTubePageUrl('https://www.youtube.com/playlist?list=PL123'), 'youtube playlist is YouTube page');
ok(isYouTubePageUrl('https://youtu.be/dQw4w9WgXcQ'), 'youtu.be is YouTube page');
ok(!isYouTubePageUrl('https://web.telegram.org/k/'), 'telegram web is not YouTube page');
ok(/if \(YT_PAGE_HOST_RE\.test\(location\.hostname\)\) return;/.test(cs), 'content.js skips scanBlobs on YouTube pages');
ok(!readText('../index.js').includes('sg-yts-badge'), 'sg-yts-badge removed from YT-Sniper button');

const css = readText('../assets/index-FPc2ogcP.css');
const tail = readText('../index.js').split('function sgQualitySelect')[1];
const classes = new Set();
for (const m of tail.matchAll(/className:`([^`]*)`/g)) for (const c of m[1].replace(/\$\{[^}]*\}/g, ' ').split(/\s+/)) if (c) classes.add(c);
for (const b of ['bg-sky-500/15', 'text-sky-300', 'bg-amber-500/15', 'text-amber-300', 'bg-emerald-500/15', 'text-emerald-300', 'bg-violet-500/15', 'text-violet-300', 'sg-settings-bar', 'sg-badge-dim', 'sg-yts-card', 'sg-yts-btn', 'sg-yts-badge', 'sg-yts-link-row', 'sg-yts-link', 'sg-yts-ok']) classes.add(b);
for (const c of classes) {
  if (c.includes('$')) continue;
  const esc = c.replace(/([\/\.\:\[\]\(\)%])/g, '\\$1');
  ok(css.includes('.' + esc), 'css has ' + c);
}
ok(css.includes('.sg-dd-btn{') && css.includes('.sg-dd-menu{') && css.includes('.sg-dd-opt{'), 'css custom dropdown');
ok(css.includes('.sg-err-wrap{overflow-wrap:anywhere;word-break:break-word;max-width:100%}'), 'css sg-err-wrap');
ok(tail.includes('!busy&&sgEl(`button`'), 'Copy yt-dlp cmd hidden when busy');
ok(!tail.includes('sgEl(`select`') && tail.includes('sgQualitySelect'), 'uses custom dropdown instead of native select');

// 11. Light / Auto / Dark theme support checks
const idxHtml = readText('../index.html');
const trHtml = readText('../transfer.html');
const idxJs = readText('../index.js');
const trJs = readText('../transfer.js');
ok(!idxHtml.includes('class="dark"') && !trHtml.includes('class="dark"'), 'html files do not hardcode dark class');
ok(idxJs.includes('initThemeSync') && idxJs.includes('sg-theme-seg') && idxJs.includes('sg-theme-btn'), 'popup wires initThemeSync and 3-way theme selector');
ok(trJs.includes('initThemeSync'), 'transfer window wires initThemeSync');
for (const tok of ['--bg:', '--surface:', '--text:', '--muted:', '--border:', '--accent:']) {
  ok(css.includes(tok), `css defines semantic token ${tok}`);
}
ok(css.includes(':root[data-theme="light"]') && css.includes('@media (prefers-color-scheme:light)'), 'css supports explicit light and auto prefers-color-scheme');
ok(css.includes('.sg-theme-seg{') && css.includes('.sg-theme-btn[aria-pressed="true"]') && css.includes('.sg-theme-btn:focus-visible'), 'css styles segmented theme control and focus-visible');

// 12. File-backed logging & log button wiring checks
const bgJs = readText('../background.js');
ok(idxJs.includes("type:`reveal-log`") && idxJs.includes('btnShowLog') && idxJs.includes('btnCopyLog') && idxJs.includes('onClick:copyLog'), 'popup wires Show log and Copy log buttons');
ok(trHtml.includes('id="showLogBtn"') && trHtml.includes('id="copyLogBtn"') && trJs.includes("type: 'reveal-log'") && trJs.includes('clipboard.writeText'), 'transfer window wires Show log and Copy log buttons');
ok(bgJs.includes("action: 'log-event'") && bgJs.includes("event: 'range-probe'") && bgJs.includes("event: 'fallback-standard'"), 'background logs range probe and fallback events');
ok(idxJs.includes('sgLogsPanel') && idxJs.includes('logsHeading') && idxJs.includes("type:`read-log`"), 'Settings panel exposes permanent Show log and Copy log buttons');
ok(bgJs.includes("case 'read-log':") && bgJs.includes('flushLogBuffer') && bgJs.includes("event: 'session-start'"), 'background supports read-log and buffered always-on session logging');
ok(bgJs.includes('needsLogReflush') && bgJs.includes("source: 'download'") && bgJs.includes("tier: 'blob'") && bgJs.includes("tier: 'chrome.downloads'"), 'background logs all download paths with reflush safety');
ok(idxJs.includes('setErr(') && idxJs.includes('setLogErr(') && trJs.includes("if (!res?.ok)"), 'UI surfaces reveal-log errors instead of failing silently');
ok(bgJs.includes('onLateFallback') && bgJs.includes('runLateFallback') && bgJs.includes('lateFallbackStarted'), 'background wires late aria2c integrity fallback without hanging');
ok(idxJs.includes('censorMode') && idxJs.includes('censorLogDomains') && idxJs.includes('logsPrivacyLabel') && bgJs.includes('censorMode') && bgJs.includes('censorLogDomains'), 'Settings and background wire 3-level censorMode with legacy censorLogDomains migration');
ok(idxJs.includes('kids.length?g.jsx(type,{...props,children:kids.length===1?kids[0]:kids}):g.jsx(type,{...props})'), 'sgEl omits children when empty (prevents React #137 on input)');
ok(!/sgEl\(`input`,\{[^}]*\},/.test(idxJs), 'no sgEl(input, ...) call passes children');
ok(trJs.includes('sanitizeMp4Filename') && trJs.includes('excludeAcceptAllOption: true') && trJs.includes('multipart/related'), 'transfer.js enforces media extension and rejects html/mhtml');
ok(bgJs.includes("if (probe.reason === 'non-media-content')") && bgJs.includes('probeRangeSupport(url, { referer })') && idxJs.includes('referer:refUrl'), 'background blocks HTML fallback to chrome.downloads and forwards referer');
const hostJs = readText('../native-host/host.js');
ok(hostJs.includes('Accept-Encoding: identity') && hostJs.includes('Sec-Fetch-Dest: video') && hostJs.includes('Sec-Fetch-Mode: no-cors') && hostJs.includes('getSecFetchSite'), 'aria2c sends video Sec-Fetch and identity Accept-Encoding headers');
ok(bgJs.includes('getCookieHeaderInfo') && bgJs.includes('hasCookies:') && bgJs.includes('cookieCount') && bgJs.includes('hasReferer:'), 'background collects parent-domain cookies and logs redacted flags');
ok(cs.includes("msg?.type === 'sg-rescan'") && bgJs.includes("case 'rescan-tab':") && idxJs.includes('refreshBtn') && idxJs.includes("type:`rescan-tab`"), 'Refresh button triggers live tab rescan');
ok(idxJs.includes('function sgDisplayUrl(') && idxJs.includes('sgDisplayUrl(s.url,censorMode)') && idxJs.includes('sgDisplayUrl(tab?.url,censorMode)') && idxJs.includes('sgDisplayTitle('), 'popup masks card and header URLs/titles live according to censorMode');
ok(bgJs.includes('resolveCookieStoreId') && bgJs.includes('getAllCookieStores') && bgJs.includes('storeOpt') && idxJs.includes('tabId:tab?.id??null'), 'cookie collection resolves incognito storeId for originating tabId');
ok(idxJs.includes('function y({s,title,tabUrl,tabId,mp4Mode,censorMode})') && !idxJs.includes('meta-download`,tabId:tab?.id') && !idxJs.includes('mp4-download`,tabId:tab?.id'), 'card component receives tabId prop without undefined tab ref');
ok(cs.includes("if (items.length && chrome?.runtime?.id && typeof chrome.runtime.sendMessage === 'function')"), 'content.js guards content-found sendMessage against invalidated context');
ok(trJs.includes('picker-error') && trJs.includes('transfer-exception') && trJs.includes("addEventListener('beforeunload'"), 'transfer.js logs/surfaces picker errors and cancels on unload');
ok(bgJs.includes('chrome.windows?.onRemoved') && bgJs.includes("'mt-windows'"), 'background.js clears stuck browser-mt job state when transfer window closes');

// Validate every named import in transfer.js actually exists in its target module
for (const imp of trJs.matchAll(/import\s*\{([^}]+)\}\s*from\s*['"](\.[^'"]+)['"]/g)) {
  const targetPath = '../' + imp[2].replace(/^\.\//, '');
  const modSrc = readText(targetPath);
  const exportsList = new Set();
  for (const em of modSrc.matchAll(/export\s+(?:async\s+)?(?:function|const|let|var|class)\s+([A-Za-z0-9_$]+)/g)) {
    exportsList.add(em[1]);
  }
  for (const em of modSrc.matchAll(/export\s*\{([^}]+)\}/g)) {
    for (const part of em[1].split(',')) {
      const tok = part.trim();
      if (!tok) continue;
      const asMatch = /as\s+([A-Za-z0-9_$]+)/.exec(tok);
      exportsList.add(asMatch ? asMatch[1] : tok);
    }
  }
  for (const spec of imp[1].split(',')) {
    const clean = spec.trim();
    if (!clean) continue;
    const orig = clean.split(/\s+as\s+/)[0].trim();
    ok(exportsList.has(orig), `transfer.js import ${orig} exists in ${imp[2]}`);
  }
}

console.log(fails ? `${fails} FAILURES` : 'ALL PASSED');
Deno.exit(fails ? 1 : 0);
