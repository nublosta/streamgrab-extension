// Shared helpers: stream classification, fragment filtering, deduplication, popup formatting.
import { t } from './i18n.js';

export const MIN_PROGRESSIVE_BYTES = 2 * 1024 * 1024; // 2 MB

export const isManifestKind = (kind) =>
  kind === 'vimeo-player' || kind === 'hls' || kind === 'dash' || kind === 'vimeo';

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

/** Detect stream manifests (Vimeo player / HLS / DASH / Vimeo JSON). Must run BEFORE isFragmentedMediaUrl. */
export function detectManifestKind(url, contentType, resourceType) {
  if (isVimeoPlayerUrl(url, resourceType)) return 'vimeo-player';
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
    if (resourceType === 'media' && extKind !== null && start === 0 && total >= MIN_PROGRESSIVE_BYTES) {
      return { accept: true, kind, fileSize: total };
    }
    return { accept: false, reason: 'content-range-fragment' };
  }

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

export function getStreamBadge(kind) {
  switch (kind) {
    case 'vimeo-player': return { label: t('badgeVimeoPlayer', undefined, 'Vimeo Player'), className: 'bg-emerald-500/15 text-emerald-300' };
    case 'hls': return { label: t('badgeHlsStream', undefined, 'HLS Stream'), className: 'bg-sky-500/15 text-sky-300' };
    case 'dash': return { label: t('badgeDashManifest', undefined, 'DASH Manifest'), className: 'bg-amber-500/15 text-amber-300' };
    case 'vimeo': return { label: t('badgeVimeoMaster', undefined, 'Vimeo Master'), className: 'bg-emerald-500/15 text-emerald-300' };
    case 'mp4': return { label: 'MP4', className: 'bg-violet-500/15 text-violet-300' };
    case 'webm': return { label: 'WEBM', className: 'bg-violet-500/15 text-violet-300' };
    default: return { label: String(kind || 'stream').toUpperCase(), className: 'bg-violet-500/15 text-violet-300' };
  }
}

const KIND_RANK = { 'vimeo-player': 0, hls: 1, dash: 2, vimeo: 3, mp4: 4, webm: 5 };
const isMasterLike = (url) => {
  try { return /(master|playlist|index)/i.test(new URL(url).pathname); } catch { return false; }
};

/** Manifests first, then progressive files; stable by detection time. */
export function sortStreams(streams) {
  return [...streams].sort((a, b) => {
    const ra = KIND_RANK[a.kind] ?? 5;
    const rb = KIND_RANK[b.kind] ?? 5;
    if (ra !== rb) return ra - rb;
    if (a.kind === 'hls' && b.kind === 'hls') {
      const ma = isMasterLike(a.url);
      const mb = isMasterLike(b.url);
      if (ma !== mb) return ma ? -1 : 1;
    }
    return (a.detectedAt ?? 0) - (b.detectedAt ?? 0);
  });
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
