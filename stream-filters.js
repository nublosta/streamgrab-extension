// Shared helpers: stream classification, fragment filtering, deduplication, popup formatting.
import { t } from './i18n.js';

export const MIN_PROGRESSIVE_BYTES = 2 * 1024 * 1024; // 2 MB

export const isManifestKind = (kind) =>
  kind === 'vimeo-player' || kind === 'tiktok-video' || kind === 'hls' || kind === 'dash' || kind === 'vimeo';

const HLS_TYPES = new Set([
  'application/vnd.apple.mpegurl',
  'application/x-mpegurl',
  'audio/mpegurl',
  'audio/x-mpegurl',
]);

function parseUrl(url) {
  try {
    const u = new URL(url);
    return u.protocol === 'http:' || u.protocol === 'https:' ? u : null;
  } catch {
    return null;
  }
}

const normType = (contentType) => (contentType || '').split(';')[0].trim().toLowerCase();

/**
 * Vimeo player embed page: https://player.vimeo.com/video/<id>[?h=...&app_id=...]
 * Only navigations (main_frame / sub_frame) count when a resourceType is given.
 * /video/<id>/log, /ping, /event, scripts, css etc. never match.
 */
export function isVimeoPlayerUrl(url, resourceType) {
  const u = parseUrl(url);
  if (!u || u.hostname.toLowerCase() !== 'player.vimeo.com') return false;
  if (!/^\/video\/\d+\/?$/.test(u.pathname)) return false;
  if (resourceType && resourceType !== 'main_frame' && resourceType !== 'sub_frame') return false;
  return true;
}

/** Raw Vimeo CDN playlist.json / master.json (yt-dlp can't use these directly). */
export function isVimeoCdnJsonUrl(url) {
  const u = parseUrl(url);
  if (!u) return false;
  const host = u.hostname.toLowerCase();
  return (host === 'vimeocdn.com' || host.endsWith('.vimeocdn.com')) &&
    /(?:^|\/)(?:master|playlist)\.json$/i.test(u.pathname);
}

/**
 * TikTok video page: https://(www.)tiktok.com/@<user>/video/<id>
 * Only main-frame navigations count when a resourceType is given.
 */
export function isTikTokVideoUrl(url, resourceType) {
  const u = parseUrl(url);
  if (!u || u.protocol !== 'https:') return false;
  const host = u.hostname.toLowerCase();
  if (host !== 'tiktok.com' && host !== 'www.tiktok.com') return false;
  if (!/^\/@[^/]+\/video\/\d+\/?$/.test(u.pathname)) return false;
  if (resourceType && resourceType !== 'main_frame') return false;
  return true;
}

/** Detect stream manifests (Vimeo player / TikTok video / HLS / DASH / Vimeo JSON). Must run BEFORE isFragmentedMediaUrl. */
export function detectManifestKind(url, contentType, resourceType) {
  if (isVimeoPlayerUrl(url, resourceType)) return 'vimeo-player';
  if (isTikTokVideoUrl(url, resourceType)) return 'tiktok-video';
  const u = parseUrl(url);
  if (!u) return null;
  const pathname = u.pathname.toLowerCase();
  const ct = normType(contentType);
  if (pathname.endsWith('.m3u8') || HLS_TYPES.has(ct)) return 'hls';
  if (pathname.endsWith('.mpd') || ct === 'application/dash+xml') return 'dash';
  if (/(?:^|\/)(?:master|playlist)\.json$/i.test(pathname) && ct !== 'text/html') return 'vimeo';
  return null;
}

export function detectProgressiveExtension(url) {
  const u = parseUrl(url);
  if (!u) return null;
  const p = u.pathname.toLowerCase();
  if (p.endsWith('.mp4')) return 'mp4';
  if (p.endsWith('.webm')) return 'webm';
  return null;
}

export function detectProgressiveContentType(contentType) {
  const ct = normType(contentType);
  if (ct === 'video/mp4') return 'mp4';
  if (ct === 'video/webm') return 'webm';
  return null;
}

/** True for segmented/chunked media requests (fMP4, DASH, HLS segments, Vimeo CDN chunks). */
export function isFragmentedMediaUrl(url) {
  const u = parseUrl(url);
  if (!u) return false;
  const pathname = u.pathname;
  const host = u.hostname.toLowerCase();
  if (/\.(m4s|ts|m4v|m4a|aac|cmfv|cmfa|mp4s|key|vtt|srt)$/i.test(pathname)) return true;
  if (/\brange=/i.test(url) || /[?&](?:range|bytestart|byteend|sq|seg|segment|chunk|frag)=/i.test(u.search)) return true;
  if (/\/(?:sep|parcel|segment|segments|chunk|chunks|frag|frags|chop|remux)(?:\/|[-_.\d]|$)/i.test(pathname)) return true;
  if (/(?:^|\/)(?:init|seg|segment|chunk|frag|part)[-_.]?\d*\.(?:mp4|webm)$/i.test(pathname)) return true;
  if (/(?:^|\.)vod-adaptive[^.]*\.vimeocdn\.com$/i.test(host)) return true;
  if (/(?:^|\.)vod-adaptive[^.]*\.akamaized\.net$/i.test(host)) return true;
  if (/(?:^|\.)skyfire\.vimeocdn\.com$/i.test(host)) return true;
  return false;
}

/**
 * Decide whether a response is a genuine, complete progressive MP4/WebM file.
 * Returns { accept, kind?, fileSize?, reason? }.
 */
export function evaluateProgressiveMedia({ url, contentType, contentRange, contentLength, statusCode, resourceType }) {
  if (statusCode != null && statusCode >= 400) return { accept: false, reason: 'http-error' };

  const extKind = detectProgressiveExtension(url);
  const ctKind = detectProgressiveContentType(contentType);
  const kind = extKind || ctKind;
  if (!kind) return { accept: false, reason: 'not-media' };

  if (isFragmentedMediaUrl(url)) return { accept: false, reason: 'fragmented-url' };

  if (resourceType && !['media', 'main_frame', 'sub_frame'].includes(resourceType)) {
    return { accept: false, reason: 'non-media-resource-type' };
  }

  let len = contentLength != null && contentLength !== '' ? Number(contentLength) : null;
  if (len !== null && !Number.isFinite(len)) len = null;

  if (contentRange) {
    const m = /^bytes\s+(\d+)-(\d+)\/(\d+|\*)$/i.exec(String(contentRange).trim());
    if (!m || m[3] === '*') return { accept: false, reason: 'content-range-unknown' };
    const start = Number(m[1]);
    const total = Number(m[3]);
    // Allow ctKind as well as extKind so proxy URLs without .mp4/.webm in the path are accepted.
    if (resourceType === 'media' && (extKind !== null || ctKind !== null) && start === 0 && total >= MIN_PROGRESSIVE_BYTES) {
      return { accept: true, kind, fileSize: total };
    }
    return { accept: false, reason: 'content-range-fragment' };
  }

  // Some video proxies send Content-Length: 0 without Content-Range; treat it as unknown size.
  if (len === 0 && !contentRange && ctKind !== null) len = null;

  if (len !== null && len < MIN_PROGRESSIVE_BYTES) return { accept: false, reason: 'under-min-size' };
  return { accept: true, kind, fileSize: len };
}

const VOLATILE_PARAMS = new Set([
  'range', 'bytestart', 'byteend', 'sq', 'seg', 'segment', 'chunk', 'frag',
  't', 'ts', 'timestamp', '_', '_t', 'cb', 'cachebuster', 'rand', 'random', 'r', 'cmcd',
  'sid', 'session', 'session_id', 'req_id', 'request_id', 'play_session_id', 'playback_id',
  'exp', 'expires', 'hmac', 'sig', 'signature', 'policy', 'key-pair-id', 'token', 'auth',
  'rh', 'mw', 'omit', 'base64_init', 'query_string_ranges', 'start', 'end', 'offset',
  'n', 'm', 'd', 'pathsig', 'ak_t', 'ns',
]);

/** Key that stays stable across segment/token/session changes of the same stream. */
export function buildDedupeKey(url, kind) {
  const u = parseUrl(url);
  if (!u) return `${kind || ''}|${String(url).split('#')[0]}`;
  if (kind === 'vimeo-player') return `vimeo-player|player.vimeo.com${u.pathname.replace(/\/+$/, '')}`;
  if (kind === 'tiktok-video') return `tiktok-video|tiktok.com${u.pathname.replace(/\/+$/, '')}`;
  let host = u.hostname.toLowerCase();
  host = host.replace(/^vod-adaptive-[a-z0-9-]+\.vimeocdn\.com$/, 'vod-adaptive.vimeocdn.com');
  const path = u.pathname
    .replace(/\/exp=[^/]+/gi, '')
    .replace(/\/\d{9,12}-0x[0-9a-f]+/gi, '')
    .replace(/\/{2,}/g, '/');
  const kept = [];
  for (const [k, v] of u.searchParams) {
    if (!VOLATILE_PARAMS.has(k.toLowerCase())) kept.push([k, v]);
  }
  kept.sort((a, b) => (a[0] === b[0] ? a[1].localeCompare(b[1]) : a[0].localeCompare(b[0])));
  const query = kept.map(([k, v]) => `${k}=${v}`).join('&');
  return `${kind || ''}|${host}${path}${query ? '?' + query : ''}`;
}

/**
 * Strip leading unread notification counters (e.g. "(2) Title", "(12) Title", "[3] Title", "(99+) Title").
 * Leaves parentheses/numbers inside or at the end of titles untouched.
 */
export function stripLeadingNotificationCount(title) {
  const raw = String(title ?? '').trim();
  if (!raw) return '';
  const stripped = raw.replace(/^(?:(?:\(\d+\+?\)|\[\d+\+?\])\s*)+/, '').trim();
  return stripped || raw;
}

export function getStreamBadge(kind) {
  switch (kind) {
    case 'vimeo-player': return { label: t('badgeVimeoPlayer', undefined, 'Vimeo Player'), className: 'bg-emerald-500/15 text-emerald-300' };
    case 'tiktok-video': return { label: t('badgeTikTokVideo', undefined, 'TikTok Video'), className: 'bg-emerald-500/15 text-emerald-300' };
    case 'hls': return { label: t('badgeHlsStream', undefined, 'HLS Stream'), className: 'bg-sky-500/15 text-sky-300' };
    case 'dash': return { label: t('badgeDashManifest', undefined, 'DASH Manifest'), className: 'bg-amber-500/15 text-amber-300' };
    case 'vimeo': return { label: t('badgeVimeoMaster', undefined, 'Vimeo Master'), className: 'bg-emerald-500/15 text-emerald-300' };
    case 'meta': return { label: t('badgeMetaStream', undefined, 'Meta Video'), className: 'bg-sky-500/15 text-sky-300' };
    case 'mp4': return { label: 'MP4', className: 'bg-violet-500/15 text-violet-300' };
    case 'webm': return { label: 'WEBM', className: 'bg-violet-500/15 text-violet-300' };
    case 'blob': return { label: t('badgeBlobVideo', undefined, 'Blob Video'), className: 'bg-amber-500/15 text-amber-300' };
    default: return { label: String(kind || 'stream').toUpperCase(), className: 'bg-violet-500/15 text-violet-300' };
  }
}

const KIND_RANK = { 'vimeo-player': 0, 'tiktok-video': 0, hls: 1, dash: 2, vimeo: 3, meta: 4, mp4: 5, webm: 6, blob: 7 };
const isMasterLike = (url) => {
  try { return /(master|playlist|index)/i.test(new URL(url).pathname); } catch { return false; }
};

/** Manifests first, then progressive files, then blob videos; visible/playing blob sorts first within blob group. */
export function sortStreams(streams) {
  return [...streams].sort((a, b) => {
    const ra = KIND_RANK[a.kind] ?? 8;
    const rb = KIND_RANK[b.kind] ?? 8;
    if (ra !== rb) return ra - rb;
    if (a.kind === 'hls' && b.kind === 'hls') {
      const ma = isMasterLike(a.url);
      const mb = isMasterLike(b.url);
      if (ma !== mb) return ma ? -1 : 1;
    }
    if (a.kind === 'blob' && b.kind === 'blob' && !!a.blobPreferred !== !!b.blobPreferred) {
      return a.blobPreferred ? -1 : 1;
    }
    return (a.detectedAt ?? 0) - (b.detectedAt ?? 0);
  });
}

/** Infer a safe file extension from a fetched Blob's MIME type. */
export function inferBlobExtension(mimeType) {
  const ct = normType(mimeType);
  if (ct === 'video/webm' || ct === 'audio/webm') return 'webm';
  if (ct === 'video/ogg' || ct === 'audio/ogg') return 'ogv';
  if (ct === 'video/quicktime') return 'mov';
  if (ct === 'video/x-matroska') return 'mkv';
  return 'mp4';
}

/** Format lightweight resolution/duration metadata for a detected blob: video. */
export function formatBlobMeta({ width, height, duration } = {}) {
  const parts = [];
  if (Number.isFinite(width) && width > 0 && Number.isFinite(height) && height > 0) {
    parts.push(`${Math.round(width)}×${Math.round(height)}`);
  }
  if (Number.isFinite(duration) && duration > 0) {
    const s = Math.round(duration);
    const m = Math.floor(s / 60);
    const r = s % 60;
    parts.push(`${m}:${String(r).padStart(2, '0')}`);
  }
  return parts.length ? parts.join(' · ') : null;
}

// --- Meta / Threads / Instagram / Facebook MSE chunk-stream helpers ---

export function isMetaCdnHost(host) {
  const h = String(host || '').toLowerCase();
  return h === 'fbcdn.net' || h.endsWith('.fbcdn.net') ||
    h === 'cdninstagram.com' || h.endsWith('.cdninstagram.com');
}

/** True for Meta web app pages where MSE streams are captured as META VIDEO cards. */
export function isMetaPageUrl(url) {
  const u = parseUrl(url);
  if (!u) return false;
  const h = u.hostname.toLowerCase();
  return h === 'threads.com' || h.endsWith('.threads.com') ||
    h === 'threads.net' || h.endsWith('.threads.net') ||
    h === 'instagram.com' || h.endsWith('.instagram.com') ||
    h === 'facebook.com' || h.endsWith('.facebook.com') ||
    h === 'fb.com' || h.endsWith('.fb.com');
}

/**
 * Drop ONLY bytestart/byteend at the raw query-string level.
 * Never rebuild with URLSearchParams, which re-encodes characters and breaks signed Meta URLs.
 */
export function cleanMetaUrl(url) {
  const noHash = String(url || '').split('#')[0];
  const qIdx = noHash.indexOf('?');
  if (qIdx < 0) return noHash;
  const base = noHash.slice(0, qIdx);
  const query = noHash.slice(qIdx + 1);
  if (!query) return base;
  const kept = query
    .split('&')
    .filter((part) => part.length > 0 && !/^(?:bytestart|byteend)(?:=|$)/i.test(part));
  return kept.length ? `${base}?${kept.join('&')}` : base;
}

/** Safely decode Meta's base64url `efg` query parameter JSON. */
export function parseMetaEfg(url) {
  const u = parseUrl(url);
  if (!u) return null;
  const rawEfg = u.searchParams.get('efg');
  if (!rawEfg) return null;
  try {
    let b64 = rawEfg.replace(/-/g, '+').replace(/_/g, '/');
    while (b64.length % 4) b64 += '=';
    const obj = JSON.parse(atob(b64));
    if (!obj || typeof obj !== 'object') return null;
    const rawId = obj.video_id ?? obj.xpv_asset_id ?? obj.asset_id ?? null;
    return {
      videoId: rawId != null ? String(rawId) : null,
      vencodeTag: typeof obj.vencode_tag === 'string' ? obj.vencode_tag : null,
      raw: obj,
    };
  } catch {
    return null;
  }
}

/**
 * Detect segmented or progressive Meta CDN media requests (fbcdn.net / cdninstagram.com).
 * Must run BEFORE detectManifestKind / evaluateProgressiveMedia.
 */
export function detectMetaMediaTrack({ url, contentType, resourceType }) {
  const u = parseUrl(url);
  if (!u || !isMetaCdnHost(u.hostname)) return null;

  const pathname = u.pathname.toLowerCase();
  if (/\.(m3u8|mpd|js|css|json|jpg|jpeg|png|webp|gif|svg|woff2?)$/i.test(pathname)) return null;
  if (/(?:^|\/)(?:master|playlist)\.json$/i.test(pathname)) return null;

  const ct = normType(contentType);
  if (/^(?:image|text|font)\//.test(ct) || ct === 'application/javascript') return null;

  const hasByteRange = /[?&](?:bytestart|byteend)=/i.test(u.search);
  const isAvCt = ct === 'video/mp4' || ct === 'audio/mp4' || ct === 'video/webm' || ct === 'audio/webm';
  const isMediaExt = /\.(?:mp4|m4a)$/i.test(pathname);
  const validType = !resourceType || ['xmlhttprequest', 'fetch', 'media', 'other'].includes(resourceType);

  if (!isAvCt && !(hasByteRange && (!ct || ct === 'application/octet-stream')) && !(isMediaExt && validType)) {
    return null;
  }

  const efg = parseMetaEfg(url);
  let trackType = 'video';
  if (ct.startsWith('audio/')) {
    trackType = 'audio';
  } else if (efg?.vencodeTag) {
    if (/audio/i.test(efg.vencodeTag)) trackType = 'audio';
    else if (/progressive|muxed/i.test(efg.vencodeTag)) trackType = 'muxed';
    else if (/dash|video|vp9|av1|h264|hevc/i.test(efg.vencodeTag)) trackType = 'video';
  } else if (/\.(?:m4a)$/i.test(pathname) || /(?:^|[_/-])audio(?:[_/-]|$)/i.test(pathname)) {
    trackType = 'audio';
  }

  const cleanUrl = cleanMetaUrl(url);
  const assetKey = `${u.hostname.toLowerCase()}${u.pathname}${efg?.vencodeTag ? `|${efg.vencodeTag}` : ''}`;
  const groupKey = efg?.videoId ? `meta-vid:${efg.videoId}` : null;

  return {
    cleanUrl,
    trackType,
    assetKey,
    groupKey,
    videoId: efg?.videoId ?? null,
    vencodeTag: efg?.vencodeTag ?? null,
  };
}

export function metaReferer(tabUrl) {
  const u = parseUrl(tabUrl);
  if (u) {
    const h = u.hostname.toLowerCase();
    if (
      h === 'threads.com' || h.endsWith('.threads.com') ||
      h === 'threads.net' || h.endsWith('.threads.net') ||
      h === 'instagram.com' || h.endsWith('.instagram.com') ||
      h === 'facebook.com' || h.endsWith('.facebook.com')
    ) {
      return tabUrl;
    }
  }
  return 'https://www.threads.com/';
}

export const makeMetaJobKey = (streamId, mode = 'av') => `meta::${streamId}::${mode}`;

const META_PAIR_WINDOW_MS = 120_000;

/**
 * Merge a detected Meta media track into a tab's stream list.
 * Groups by `efg` videoId when available, otherwise pairs complementary ungrouped video+audio tracks within 120s.
 */
export function mergeMetaTrack(list, track, now = Date.now()) {
  const nextList = list.map((item) => ({
    ...item,
    ...(item.tracks ? { tracks: { ...item.tracks } } : {}),
    ...(item.metaAssetKeys ? { metaAssetKeys: [...item.metaAssetKeys] } : {}),
  }));

  const target = nextList.find((s) => {
    if (s.kind !== 'meta') return false;
    if (track.groupKey && s.metaGroupKey === track.groupKey) return true;
    if (s.metaAssetKeys?.includes(track.assetKey)) return true;
    if (!track.groupKey && !s.metaGroupKey) {
      const sameTab = (s.tabUrl || '') === (track.tabUrl || '');
      const recent = now - (s.updatedAt ?? s.detectedAt ?? 0) <= META_PAIR_WINDOW_MS;
      const missingTrack = !s.tracks?.[track.trackType];
      if (sameTab && recent && missingTrack) return true;
    }
    return false;
  });

  if (target) {
    target.tracks = { ...(target.tracks || {}), [track.trackType]: track.cleanUrl };
    if (!target.metaAssetKeys.includes(track.assetKey)) target.metaAssetKeys.push(track.assetKey);
    target.url = target.tracks.video || target.tracks.muxed || target.tracks.audio;
    target.headers = { ...(target.headers || {}), ...(track.headers || {}) };
    target.updatedAt = now;
    if (track.tabUrl && !target.tabUrl) target.tabUrl = track.tabUrl;
    if (track.pageTitle && !target.pageTitle) target.pageTitle = track.pageTitle;
    return { list: nextList, entry: target };
  }

  const entry = {
    id: crypto.randomUUID(),
    kind: 'meta',
    isManifest: false,
    url: track.cleanUrl,
    dedupeKey: track.groupKey || `meta|${track.assetKey}`,
    metaGroupKey: track.groupKey || null,
    metaAssetKeys: [track.assetKey],
    videoId: track.videoId || null,
    tracks: { [track.trackType]: track.cleanUrl },
    headers: track.headers || {},
    tabUrl: track.tabUrl || '',
    fileSize: null,
    detectedAt: now,
    updatedAt: now,
    ...(track.pageTitle ? { pageTitle: track.pageTitle } : {}),
  };
  nextList.push(entry);
  return { list: nextList, entry };
}

export const getQualityOptions = () => [
  { value: 'best', label: t('qualityBest', undefined, 'Best') },
  { value: '1080p', label: '1080p' },
  { value: '720p', label: '720p' },
  { value: '480p', label: '480p' },
  { value: 'audio', label: t('qualityAudio', undefined, 'Audio only') },
];

export const QUALITY_OPTIONS = [
  { value: 'best', label: 'Best' },
  { value: '1080p', label: '1080p' },
  { value: '720p', label: '720p' },
  { value: '480p', label: '480p' },
  { value: 'audio', label: 'Audio only' },
];

export const normalizeQuality = (q) =>
  q === '1080p' || q === '720p' || q === '480p' || q === 'audio' ? q : 'best';

export const makeNativeJobKey = (url, quality = 'best') => `${url}::${normalizeQuality(quality)}`;

export function getQualityFlags(quality) {
  const q = normalizeQuality(quality);
  if (q === 'best') return [];
  if (q === 'audio') {
    return ['-f', 'ba/b', '-x', '--audio-format', 'm4a', '-o', '%(title).80B [%(id).32B] [audio].%(ext)s'];
  }
  const h = q.slice(0, -1);
  return ['-f', `bv*[height<=${h}]+ba/b[height<=${h}]/b`, '-o', `%(title).80B [%(id).32B] [${q}].%(ext)s`];
}

// The URL is used verbatim: Vimeo CDN URLs are signed (pathsig) for the exact path.
export function buildYtDlpCommand(tabUrl, manifestUrl, quality = 'best') {
  const esc = (s) => String(s).replace(/"/g, '\\"');
  const qArg = (s) => (/[\s%<>\[\]\/]/.test(s) ? `"${esc(s)}"` : esc(s));
  const flags = getQualityFlags(quality).map(qArg);
  const parts = ['yt-dlp', '-N', '8', ...flags, '-P', '"%USERPROFILE%\\Downloads"'];
  if (tabUrl) parts.push('--referer', `"${esc(tabUrl)}"`);
  parts.push(`"${esc(manifestUrl)}"`);
  return parts.join(' ');
}

// --- SG-1 YT-Sniper bridge: YouTube route whitelist & collection badge ---

const YOUTUBE_BRIDGE_HOSTS = new Set([
  'youtube.com',
  'www.youtube.com',
  'm.youtube.com',
  'music.youtube.com',
  'gaming.youtube.com',
  'youtube-nocookie.com',
  'www.youtube-nocookie.com',
  'youtu.be',
  'www.youtu.be',
]);
const YT_ID_TOKEN_RE = /^[\w-]{4,}$/;
const YT_CHANNEL_HANDLE_RE = /^@[\w.-]{1,100}$/;
const YT_CHANNEL_NAME_RE = /^[\w.-]{2,100}$/;
const YT_CHANNEL_TABS = new Set(['featured', 'videos', 'shorts', 'streams']);

/**
 * Classify a URL against the supported YouTube route whitelist for YT-Sniper handoff.
 * Returns null for unsupported routes (home, search, feed, /playlists index, non-YouTube URLs).
 */
export function classifyYouTubeRoute(url) {
  const u = parseUrl(url);
  if (!u) return null;
  const host = u.hostname.toLowerCase();
  if (!YOUTUBE_BRIDGE_HOSTS.has(host)) return null;

  const segments = u.pathname.split('/').filter(Boolean);
  if (host === 'youtu.be' || host === 'www.youtu.be') {
    if (segments.length >= 1 && YT_ID_TOKEN_RE.test(segments[0])) {
      return { kind: 'single', isCollection: false, url: u.toString() };
    }
    return null;
  }

  if (!segments.length) return null;
  const head = segments[0].toLowerCase();

  if (head === 'watch') {
    const v = u.searchParams.get('v')?.trim();
    const list = u.searchParams.get('list')?.trim();
    if (v) return { kind: 'single', isCollection: false, url: u.toString() };
    if (list) return { kind: 'playlist', isCollection: true, url: u.toString() };
    return null;
  }
  if (head === 'playlist') {
    const list = u.searchParams.get('list')?.trim();
    return list ? { kind: 'playlist', isCollection: true, url: u.toString() } : null;
  }
  if (head === 'show') {
    return segments.length >= 2 && YT_ID_TOKEN_RE.test(segments[1])
      ? { kind: 'show', isCollection: true, url: u.toString() }
      : null;
  }
  if (head === 'shorts' || head === 'live' || head === 'embed' || head === 'v' || head === 'clip') {
    return segments.length >= 2 && YT_ID_TOKEN_RE.test(segments[1])
      ? { kind: 'single', isCollection: false, url: u.toString() }
      : null;
  }

  let rest = null;
  if (YT_CHANNEL_HANDLE_RE.test(segments[0])) {
    rest = segments.slice(1);
  } else if ((head === 'channel' || head === 'c' || head === 'user') && segments.length >= 2 && YT_CHANNEL_NAME_RE.test(segments[1])) {
    rest = segments.slice(2);
  }
  if (rest !== null) {
    if (rest.length === 0) return { kind: 'channel', isCollection: true, url: u.toString() };
    if (rest.length === 1 && YT_CHANNEL_TABS.has(rest[0].toLowerCase())) {
      return { kind: 'channel', isCollection: true, url: u.toString() };
    }
  }
  return null;
}

export const isSupportedYouTubeRoute = (url) => classifyYouTubeRoute(url) !== null;

/** True for any YouTube host where MSE blob: entries should be suppressed. */
export function isYouTubePageUrl(url) {
  const u = parseUrl(url);
  return !!u && YOUTUBE_BRIDGE_HOSTS.has(u.hostname.toLowerCase());
}

/** Format thumbnail duration `<badge-shape>` count as a compact badge capped at `50+` (falls back to `1`). */
export function formatYtCollectionBadge(count) {
  const n = Number(count);
  if (!Number.isFinite(n) || n <= 0) return '1';
  if (n > 50) return '50+';
  return String(Math.floor(n));
}
