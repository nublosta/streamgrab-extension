// Pure helpers for the StreamGrab native messaging host (zero top-level side effects).

export const SENSITIVE_QUERY_PARAM_RE = /^(?:oh|oe|sig|signature|pathsig|hmac|hash|token|access_token|auth|policy|key|key-pair-id|expires|exp|x-amz-signature|x-amz-security-token|x-amz-credential|x-goog-signature|x-goog-credential|cookie|sid|session|h|_nc_ohc|_nc_ht|_nc_gid|_nc_enc)$/i;

export const CENSOR_MODES = ['off', 'basic', 'max'];

/**
 * Normalize a 3-level privacy redaction mode (`off` | `basic` | `max`),
 * migrating the legacy boolean `censorLogDomains` when present.
 */
export function normalizeCensorMode(value, legacyBool) {
  if (value === 'off' || value === 'basic' || value === 'max') return value;
  if (typeof legacyBool === 'boolean') return legacyBool ? 'basic' : 'off';
  return 'basic';
}

/**
 * Redact a filename while preserving its media extension if present.
 */
export function redactFilename(name) {
  const s = String(name ?? '').trim();
  if (!s) return '[REDACTED_FILE]';
  const m = s.match(/(\.[a-z0-9]{2,5})$/i);
  return m ? `[REDACTED_FILE]${m[1].toLowerCase()}` : '[REDACTED_FILE]';
}

/**
 * Redact sensitive query parameters (signatures, auth tokens, cookies) from a URL
 * while preserving scheme, path, and non-sensitive query parameters.
 * In `basic` mode (or legacy `censorDomains: true`), also replaces non-loopback
 * hostnames with `[DOMAIN]`. In `max` mode, replaces the full URL with `[REDACTED_URL]`.
 */
export function redactUrl(rawUrl, opts = {}) {
  const s = String(rawUrl ?? '');
  if (!s) return '';
  const mode = opts?.censorMode !== undefined
    ? normalizeCensorMode(opts.censorMode, opts?.censorDomains)
    : (opts?.censorDomains ? 'basic' : 'off');
  if (mode === 'off') return s;
  if (mode === 'max') return '[REDACTED_URL]';
  if (!/^https?:\/\//i.test(s)) return redactText(s, { censorMode: mode });
  // Basic mode: redact non-loopback domain, path, and query string so IDs/hashes never leak.
  const hostMatch = s.match(/^(https?:\/\/)([^/?#:]+)(:\d+)?/i);
  if (hostMatch) {
    const [, scheme, host, port = ''] = hostMatch;
    if (!/^(?:localhost|127\.0\.0\.1|\[::1\])$/i.test(host)) {
      return `${scheme}[DOMAIN]${port}/[REDACTED]`;
    }
  }
  const qIdx = s.indexOf('?');
  const hashIdx = s.indexOf('#');
  const pathEnd = qIdx >= 0 ? qIdx : (hashIdx >= 0 ? hashIdx : s.length);
  const base = s.slice(0, pathEnd);
  if (qIdx < 0) return base + (hashIdx >= 0 ? s.slice(hashIdx) : '');
  const hashAfterQ = s.indexOf('#', qIdx);
  const query = hashAfterQ >= 0 ? s.slice(qIdx + 1, hashAfterQ) : s.slice(qIdx + 1);
  const hash = hashAfterQ >= 0 ? s.slice(hashAfterQ) : '';
  if (!query) return `${base}?${hash}`;
  const redacted = query.split('&').map((part) => {
    if (!part) return part;
    const eqIdx = part.indexOf('=');
    const rawKey = eqIdx >= 0 ? part.slice(0, eqIdx) : part;
    let decodedKey = rawKey;
    try { decodedKey = decodeURIComponent(rawKey); } catch { /* keep raw */ }
    if (SENSITIVE_QUERY_PARAM_RE.test(decodedKey)) {
      return `${rawKey}=[REDACTED]`;
    }
    return part;
  }).join('&');
  return `${base}?${redacted}${hash}`;
}

/**
 * Redact sensitive headers (Cookie, Set-Cookie, Authorization) and signed URL query
 * parameters from free-form log text. Supports `off` | `basic` | `max` modes.
 */
export function redactText(text, opts = {}) {
  if (!text) return '';
  const mode = opts?.censorMode !== undefined
    ? normalizeCensorMode(opts.censorMode, opts?.censorDomains)
    : (opts?.censorDomains ? 'basic' : 'off');
  let out = String(text)
    .replace(/((?:--header=?\s*["']?)?\b(?:cookie|set-cookie|authorization)\s*:\s*)([^\r\n"']+)/gi, '$1[REDACTED]');
  if (mode !== 'off') {
    out = out.replace(/https?:\/\/[^\s"'<>]+/gi, (m) => redactUrl(m, { censorMode: mode }));
  }
  if (mode === 'max') {
    out = out
      .replace(/(\bfilename=)("[^"]*"|[^\s]+)/gi, (_m, prefix, rawVal) => {
        const unquoted = rawVal.startsWith('"') && rawVal.endsWith('"') ? rawVal.slice(1, -1) : rawVal;
        return `${prefix}${redactFilename(unquoted)}`;
      })
      .replace(/([A-Za-z]:\\Users\\)[^\\/\s"']+/gi, '$1[USER]')
      .replace(/(\/(?:Users|home)\/)[^/\s"']+/g, '$1[USER]');
  }
  return out;
}

/**
 * Format a single structured, redacted log line for streamgrab.log.
 */
export function formatLogEntry(entry = {}, opts = {}) {
  const ts = entry.ts || new Date().toISOString();
  const source = String(entry.source || 'host').replace(/[\s\r\n]+/g, '-');
  const event = String(entry.event || 'event').replace(/[\s\r\n]+/g, '-');
  const hasExplicitMode = opts?.censorMode !== undefined || entry?.censorMode !== undefined;
  const censorMode = hasExplicitMode
    ? normalizeCensorMode(opts?.censorMode ?? entry?.censorMode, opts?.censorDomains ?? entry?.censorDomains)
    : ((opts?.censorDomains ?? entry?.censorDomains) ? 'basic' : 'off');
  const redactOpts = { censorMode };
  const fields = [];
  const push = (k, v, kind = 'text') => {
    if (v === undefined || v === null || v === '') return;
    let val;
    if (kind === 'url') val = redactUrl(v, redactOpts);
    else if (kind === 'filename') val = censorMode === 'max' ? redactFilename(v) : redactText(String(v), redactOpts).replace(/[\r\n]+/g, ' ').trim();
    else val = redactText(String(v), redactOpts).replace(/[\r\n]+/g, ' ').trim();
    if (!val) return;
    fields.push(`${k}=${val.includes(' ') ? JSON.stringify(val) : val}`);
  };
  push('tier', entry.tier);
  push('status', entry.status);
  push('http', entry.httpStatus);
  push('reason', entry.reason);
  push('contentType', entry.contentType);
  push('contentLength', entry.contentLength);
  push('bytes', entry.bytes);
  push('hasCookies', entry.hasCookies);
  push('cookieCount', entry.cookieCount);
  push('hasReferer', entry.hasReferer);
  push('url', entry.url, 'url');
  push('finalUrl', entry.finalUrl, 'url');
  push('filename', entry.filename, 'filename');
  push('logFile', entry.logFile);
  push('message', entry.message);
  return `${ts} [${source}] ${event}${fields.length ? ' ' + fields.join(' ') : ''}\n`;
}

/**
 * Strip trailing site-name suffixes after an embedded media extension (e.g.
 * `clip.mp4 _ SiteName.mp4`) and collapse duplicate media extensions (`clip.mp4.mp4`).
 */
export function cleanDuplicateMediaName(rawName, fallbackExt = 'mp4') {
  const ext = String(fallbackExt || 'mp4').replace(/^\.+/, '').toLowerCase() || 'mp4';
  const safe = String(rawName || '').replace(/\s+/g, ' ').trim();
  if (!safe) return `video.${ext}`;

  const embeddedRe = /^(.+?\.(?:mp4|mkv|webm|m4a|mov|avi))\s+(?:_|-|\|)\s+[^.]+\.(?:mp4|mkv|webm|m4a|mov|avi)$/i;
  let stem = safe;
  const embeddedMatch = embeddedRe.exec(stem);
  if (embeddedMatch) {
    stem = embeddedMatch[1].trim();
  }

  // Collapse repeated trailing media extensions (e.g. .mp4.mp4, .webm.mp4).
  const dupExtRe = /(\.(?:mp4|mkv|webm|m4a|mov|avi))+$/i;
  if (dupExtRe.test(stem)) {
    const baseWithoutExts = stem.replace(dupExtRe, '').trim().replace(/[. ]+$/, '');
    const matchAll = stem.match(/\.(mp4|mkv|webm|m4a|mov|avi)/gi);
    const keepExt = matchAll?.length ? matchAll[0].slice(1).toLowerCase() : ext;
    return `${baseWithoutExts || 'video'}.${embeddedMatch ? keepExt : ext}`;
  }
  return `${stem.replace(/[. ]+$/, '') || 'video'}.${ext}`;
}

/** Format a Date as a local calendar date stamp (YYYY-MM-DD). */
export function formatLocalDateStamp(date = new Date()) {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

/** Format a Date as local YYYY-MM-DD HH:MM:SS. */
export function formatLocalDateTime(date = new Date()) {
  const hh = String(date.getHours()).padStart(2, '0');
  const mm = String(date.getMinutes()).padStart(2, '0');
  const ss = String(date.getSeconds()).padStart(2, '0');
  return `${formatLocalDateStamp(date)} ${hh}:${mm}:${ss}`;
}

/** Return true when a log file from lastDateStamp should roll over for currentDateStamp. */
export function shouldRotateDaily(lastDateStamp, currentDateStamp) {
  return !!(lastDateStamp && currentDateStamp && lastDateStamp !== currentDateStamp);
}

/** Extract the first YYYY-MM-DD date stamp from a log file header, or null. */
export function extractLogDateStamp(text) {
  if (!text) return null;
  const m = /(?:^|[^\d])(\d{4}-\d{2}-\d{2})(?:[^\d]|$)/.exec(String(text).slice(0, 512));
  return m ? m[1] : null;
}

/** Build a visual divider prefixed by two blank lines to separate runs/sessions. */
export function buildSessionDivider(date = new Date(), label = 'session') {
  const safeLabel = String(label || 'session').replace(/[\s\r\n]+/g, '-');
  return `\n\n==================== ${formatLocalDateTime(date)} [${safeLabel}] ====================\n`;
}

/**
 * Build Windows Explorer / cmd fallback command specs for reveal-log.
 * Uses verbatim quoting for `/select,"<path>"` so paths with spaces never fail silently.
 */
export function buildRevealLogCommands(targetFile, logsDir) {
  const safeDir = String(logsDir || '').replace(/"/g, '');
  const cmds = [];
  if (targetFile) {
    const safeFile = String(targetFile).replace(/"/g, '');
    cmds.push({
      bin: 'explorer.exe',
      args: [`/select,"${safeFile}"`],
      windowsVerbatimArguments: true,
      logPath: safeFile,
    });
  }
  if (safeDir) {
    cmds.push({
      bin: 'cmd.exe',
      args: ['/d', '/s', '/c', `start "" "${safeDir}"`],
      windowsVerbatimArguments: true,
      logPath: safeDir,
    });
  }
  return cmds;
}

/** Return a short printable ASCII preview of the leading bytes of a file. */
export function sniffPrefix(headBytes, maxLen = 32) {
  if (!headBytes || !headBytes.length) return '';
  let out = '';
  const n = Math.min(headBytes.length, maxLen);
  for (let i = 0; i < n; i++) {
    const b = headBytes[i];
    out += b >= 32 && b <= 126 ? String.fromCharCode(b) : '.';
  }
  return out;
}

/**
 * Validate a downloaded MP4/WebM file against expected size and magic bytes.
 * Catches truncated fragments (e.g. 16 KB ftyp stub for a 421 MB video) and HTML/error pages.
 */
export function validateDownloadedMedia({
  actualSize = 0,
  expectedSize = null,
  headBytes = null,
  kind = 'mp4',
  enforceMinSize = true,
} = {}) {
  const size = Number(actualSize) || 0;
  const exp = expectedSize != null && Number(expectedSize) > 0 ? Number(expectedSize) : null;
  const sniff = sniffPrefix(headBytes);
  if (size <= 0) {
    return { ok: false, reason: 'empty-file', expectedSize: exp, actualSize: size, sniff };
  }

  if (headBytes && headBytes.length > 0) {
    const textHead = new TextDecoder('latin1').decode(headBytes.subarray(0, 512)).trimStart().toLowerCase();
    if (
      textHead.startsWith('<!doctype') ||
      textHead.startsWith('<html') ||
      textHead.startsWith('<head') ||
      textHead.startsWith('<body') ||
      textHead.startsWith('<?xml') ||
      textHead.startsWith('mime-version:')
    ) {
      return { ok: false, reason: 'non-media-content', expectedSize: exp, actualSize: size, sniff };
    }
  }

  const ONE_MB = 1024 * 1024;
  const MIN_UNKNOWN_SIZE = 256 * 1024;
  if (exp != null && exp > ONE_MB && size < exp * 0.9) {
    return { ok: false, reason: 'truncated-download', expectedSize: exp, actualSize: size, sniff };
  }
  if (exp != null && exp > 0 && exp <= ONE_MB && size < exp * 0.5) {
    return { ok: false, reason: 'truncated-download', expectedSize: exp, actualSize: size, sniff };
  }
  if (exp == null && enforceMinSize && size < MIN_UNKNOWN_SIZE) {
    return { ok: false, reason: 'truncated-download', expectedSize: null, actualSize: size, sniff };
  }

  if (headBytes && headBytes.length >= 8) {
    const k = String(kind || 'mp4').toLowerCase();
    if (k === 'mp4' || k === 'm4a' || k === 'mov') {
      const hasFtyp =
        headBytes[4] === 0x66 && headBytes[5] === 0x74 && headBytes[6] === 0x79 && headBytes[7] === 0x70;
      if (!hasFtyp) {
        return { ok: false, reason: 'non-media-content', expectedSize: exp, actualSize: size, sniff };
      }
    } else if (k === 'webm' || k === 'mkv') {
      const hasEbml =
        headBytes[0] === 0x1a && headBytes[1] === 0x45 && headBytes[2] === 0xdf && headBytes[3] === 0xa3;
      if (!hasEbml) {
        return { ok: false, reason: 'non-media-content', expectedSize: exp, actualSize: size, sniff };
      }
    }
  }

  return { ok: true, actualSize: size, expectedSize: exp, sniff };
}

export const NOISE_PATTERNS = [
  /if there are any errors,\s*then see the log file/i,
  /see\s+['"]?-l['"]?\s+option in help\/man page/i,
  /^download results:$/i,
  /^gid\|stat\|avg speed\|path\/uri$/i,
  /^status legend:$/i,
  /^\((?:ERR|OK|INPR|RM|ACT)\):/i,
  /^[=\-]{3,}$/,
  /^[0-9a-f]{6}\|(?:ERR|OK|INPR)\|/i,
  /^\[#[0-9a-f]{6}\s/i,
];

/** Split text into trimmed non-empty lines with tool boilerplate and progress noise removed. */
export function stripToolNoise(text) {
  if (!text) return [];
  return String(text)
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter((line) => line.length > 0 && !NOISE_PATTERNS.some((re) => re.test(line)));
}

function cleanDetailPrefix(line) {
  return String(line || '')
    .replace(/^\d{4}-\d{2}-\d{2}\s+\d{2}:\d{2}:\d{2}(?:\.\d+)?\s+\[(?:ERROR|WARN|NOTICE|INFO|DEBUG)\]\s+(?:\[[^\]]+\]\s+)?/i, '')
    .replace(/^\[[^\]]+\]\s*/, '')
    .trim();
}

function findLastMatch(text, re) {
  let last = null;
  for (const m of text.matchAll(re)) last = m;
  return last;
}

/**
 * Summarize an aria2c failure into a structured reason, optional HTTP status, and concise detail.
 * Guarantees the noisy aria2c log-file footer is never included in `detail`.
 */
export function summarizeAria2cError({ stderr = '', stdout = '', log = '', exitCode = 1 } = {}) {
  const combined = [log, stderr, stdout].filter(Boolean).join('\n');

  let reason = null;
  let httpStatus = null;

  const statusMatch = findLastMatch(combined, /\bstatus=(\d{3})\b/gi);
  const httpMatch = findLastMatch(combined, /HTTP\/\d(?:\.\d)?\s+(\d{3})\b/gi);
  const chosenHttp = statusMatch || httpMatch;
  if (chosenHttp) {
    httpStatus = Number(chosenHttp[1]);
    reason = httpStatus === 416 ? 'range' : 'http';
  }

  if (!reason) {
    const codeMatch = findLastMatch(combined, /\berrorCode=(\d+)\b/gi);
    const code = codeMatch ? Number(codeMatch[1]) : Number(exitCode);
    switch (code) {
      case 2:
        reason = 'timeout';
        break;
      case 6:
        reason = 'network';
        break;
      case 19:
        reason = 'dns';
        break;
      case 9:
        reason = 'disk';
        break;
      case 3:
        reason = 'http';
        httpStatus = 404;
        break;
      case 24:
        reason = 'http';
        httpStatus = 401;
        break;
      case 8:
        reason = 'range';
        break;
      default:
        break;
    }
  }

  if (!reason) {
    if (/timed?\s*out/i.test(combined)) reason = 'timeout';
    else if (/connection\s+(?:refused|reset|closed)|network\s+is\s+unreachable|ssl\/tls|handshake/i.test(combined)) reason = 'network';
    else if (/name\s+resolution|could\s+not\s+resolve|getaddrinfo|enotfound/i.test(combined)) reason = 'dns';
    else if (/no\s+space\s+left|disk\s+full|not\s+enough\s+space/i.test(combined)) reason = 'disk';
    else if (/range\s+not\s+satisfiable|does\s+not\s+support\s+resume|\b416\b/i.test(combined)) reason = 'range';
  }

  if (!reason) reason = 'aria2c';

  const errLineRe = /error|exception|failed|status=\d{3}|http\/\d|timed?\s*out|refused|resolve|space/i;
  const sources = [stripToolNoise(stderr), stripToolNoise(log), stripToolNoise(stdout)];
  let detail = '';
  for (const lines of sources) {
    if (!lines.length) continue;
    const hit = [...lines].reverse().find((l) => errLineRe.test(l)) ?? lines[lines.length - 1];
    if (hit) {
      detail = cleanDetailPrefix(hit);
      break;
    }
  }

  // Defensive safety check against the aria2c footer.
  if (NOISE_PATTERNS.some((re) => re.test(detail))) detail = '';
  if (detail.length > 300) detail = `${detail.slice(0, 297)}...`;

  return { reason, httpStatus: httpStatus ?? null, detail };
}

/** Return up to the last `maxChars` characters, advancing to a clean line boundary when truncated. */
export function tailText(text, maxChars = 6000) {
  if (!text) return '';
  const s = String(text);
  if (s.length <= maxChars) return s;
  const slice = s.slice(s.length - maxChars);
  const nl = slice.indexOf('\n');
  return nl >= 0 && nl < slice.length - 1 ? slice.slice(nl + 1) : slice;
}

function normalizeWinPath(p) {
  const raw = String(p || '').replace(/\//g, '\\').replace(/\\+$/, '');
  const parts = raw.split('\\');
  const resolved = [];
  for (let i = 0; i < parts.length; i++) {
    const seg = parts[i];
    if (i === 0 && /^[A-Za-z]:$/.test(seg)) {
      resolved.push(seg.toLowerCase());
      continue;
    }
    if (!seg || seg === '.') continue;
    if (seg === '..') {
      if (resolved.length > 1 || (resolved.length === 1 && !/^[a-z]:$/.test(resolved[0]))) {
        resolved.pop();
      }
      continue;
    }
    resolved.push(seg.toLowerCase());
  }
  return resolved.join('\\');
}

/** Return true iff `child` resolves strictly inside `parent` (case-insensitive Windows path check). */
export function isPathInside(child, parent) {
  if (typeof child !== 'string' || typeof parent !== 'string') return false;
  if (!child.trim() || !parent.trim()) return false;
  const normChild = normalizeWinPath(child);
  const normParent = normalizeWinPath(parent);
  if (!normChild || !normParent) return false;
  return normChild.startsWith(`${normParent}\\`);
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

/** Build ffmpeg arguments for muxing or extracting Meta/Threads media tracks. */
export function buildMetaFfmpegArgs(mode, { video, audio, muxed } = {}, out) {
  if (mode === 'video') {
    return ['-y', '-i', video || muxed, '-an', '-c:v', 'copy', '-movflags', '+faststart', out];
  }
  if (mode === 'audio') {
    return ['-y', '-i', audio || muxed, '-vn', '-c:a', 'copy', out];
  }
  // mode === 'av'
  if (video && audio) {
    return ['-y', '-i', video, '-i', audio, '-map', '0:v:0', '-map', '1:a:0', '-c', 'copy', '-movflags', '+faststart', out];
  }
  return ['-y', '-i', muxed || video, '-c', 'copy', '-movflags', '+faststart', out];
}

// --- SG-5 Dependency Manager: strict hardcoded whitelist ---

export const FFMPEG_WINGET_IDS = Object.freeze(['yt-dlp.FFmpeg', 'Gyan.FFmpeg']);

export const DEP_PACKAGES = Object.freeze({
  'yt-dlp': {
    id: 'yt-dlp.yt-dlp',
    allowedIds: Object.freeze(['yt-dlp.yt-dlp']),
    localName: 'yt-dlp.exe',
    pathName: 'yt-dlp',
    versionArg: '--version',
  },
  'aria2c': {
    id: 'aria2.aria2',
    allowedIds: Object.freeze(['aria2.aria2']),
    localName: 'aria2c.exe',
    pathName: 'aria2c',
    versionArg: '--version',
  },
  'ffmpeg': {
    id: 'yt-dlp.FFmpeg',
    allowedIds: FFMPEG_WINGET_IDS,
    localName: 'ffmpeg.exe',
    pathName: 'ffmpeg',
    versionArg: '-version',
  },
});

export const DEP_GITHUB_REPOS = Object.freeze({
  'aria2c': 'aria2/aria2',
  'yt-dlp': 'yt-dlp/yt-dlp',
  'Gyan.FFmpeg': 'GyanD/codexffmpeg',
});

/**
 * Normalize a version tag (e.g. `release-1.37.0`, `v2026.12.12`, `7.1.1`) into numeric segments.
 */
export function parseVersionSegments(raw) {
  const s = String(raw ?? '').trim().replace(/^(?:release[-_ ]?|v)/i, '');
  const m = s.match(/(\d+(?:\.\d+)+)/);
  if (!m) return null;
  return m[1].split('.').map((n) => Number.parseInt(n, 10));
}

/**
 * Compare two numeric version strings. Returns -1 if a < b, 0 if equal, 1 if a > b, or null if unparseable.
 */
export function compareVersions(a, b) {
  const pa = parseVersionSegments(a);
  const pb = parseVersionSegments(b);
  if (!pa || !pb) return null;
  const len = Math.max(pa.length, pb.length);
  for (let i = 0; i < len; i++) {
    const va = pa[i] ?? 0;
    const vb = pb[i] ?? 0;
    if (va < vb) return -1;
    if (va > vb) return 1;
  }
  return 0;
}

/**
 * Parse available upgrades from `winget upgrade` stdout for a whitelisted package ID.
 * Returns `{ installedVersion, latestVersion }` or null when the package has no listed upgrade.
 */
export function parseWingetUpgradeTable(output, packageId) {
  if (!output || !packageId) return null;
  const idLower = String(packageId).toLowerCase();
  for (const rawLine of String(output).split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line || !line.toLowerCase().includes(idLower)) continue;
    const cols = line.split(/\s{2,}/);
    const idIdx = cols.findIndex((c) => c.toLowerCase() === idLower);
    if (idIdx < 0 || cols.length <= idIdx + 2) continue;
    const installedVersion = cols[idIdx + 1]?.trim() || null;
    const latestVersion = cols[idIdx + 2]?.trim() || null;
    if (!latestVersion || /^(?:unknown|n\/a)$/i.test(latestVersion)) continue;
    return { installedVersion, latestVersion };
  }
  return null;
}

const WINGET_ACCEPT_FLAGS = Object.freeze([
  '--exact',
  '--accept-source-agreements',
  '--accept-package-agreements',
]);

/**
 * Detect which whitelisted ffmpeg WinGet package ID appears in an executable path or `winget list` output.
 * WinGet folder names append `_Microsoft.Winget.Source_...` right after the ID, so `_` is treated as a boundary.
 */
export function detectFfmpegPackageIdFromText(text) {
  const s = String(text || '');
  if (!s) return null;
  if (/(?:^|[^a-z0-9._-])yt-dlp\.ffmpeg(?:[^a-z0-9.-]|$)/i.test(s)) return 'yt-dlp.FFmpeg';
  if (/(?:^|[^a-z0-9._-])gyan\.ffmpeg(?:[^a-z0-9.-]|$)/i.test(s)) return 'Gyan.FFmpeg';
  return null;
}

/**
 * Resolve a dependency install/update command strictly from the hardcoded whitelist.
 * Returns null for any unrecognized dependency name, operation, or package ID (prevents injection).
 */
export function buildDepCommandSpec(dep, op, { ytdlpBin = null, packageId = null } = {}) {
  if (typeof dep !== 'string' || !Object.hasOwn(DEP_PACKAGES, dep)) return null;
  if (op !== 'install' && op !== 'update') return null;

  const cfg = DEP_PACKAGES[dep];
  if (packageId != null && (typeof packageId !== 'string' || !cfg.allowedIds.includes(packageId))) {
    return null;
  }
  const pkgId = packageId ?? cfg.id;

  if (dep === 'yt-dlp' && op === 'update' && ytdlpBin) {
    return {
      bin: ytdlpBin,
      args: ['-U'],
      usesWinget: false,
      wingetFallbackArgs: ['upgrade', '--id', pkgId, ...WINGET_ACCEPT_FLAGS],
    };
  }
  return {
    bin: 'winget',
    args: [op === 'install' ? 'install' : 'upgrade', '--id', pkgId, ...WINGET_ACCEPT_FLAGS],
    usesWinget: true,
    packageId: pkgId,
  };
}

/** Extract a concise human-readable version string from tool --version/-version output. */
export function parseDepVersion(dep, outputText) {
  const text = String(outputText || '').trim();
  if (!text) return null;
  if (dep === 'aria2c') {
    const m = /aria2\s+version\s+([^\s\r\n]+)/i.exec(text);
    return m ? m[1].slice(0, 24) : null;
  }
  if (dep === 'yt-dlp') {
    const m = /^(\d{4}\.\d{2}\.\d{2}(?:\.\d+)?)/m.exec(text);
    if (m) return m[1].slice(0, 24);
    const first = text.split(/\r?\n/)[0]?.trim().split(/\s+/)[0];
    return first ? first.slice(0, 24) : null;
  }
  if (dep === 'ffmpeg') {
    const m = /ffmpeg\s+version\s+([^\s\r\n]+)/i.exec(text);
    if (!m) return null;
    const cleaned = m[1].replace(/-(?:www\.gyan\.dev|essentials_build|full_build).*$/i, '');
    return cleaned.slice(0, 24) || m[1].slice(0, 24);
  }
  return null;
}

const UP_TO_DATE_RE = /(?:already|is)\s+up\s+to\s+date|no\s+applicable\s+update|no\s+available\s+upgrade|installed\s+package\s+already\s+exists|newer\s+version\s+already\s+installed/i;
const WINGET_UP_TO_DATE_CODES = new Set([-1978335189, -1978335135, 2316632107, 2316632161]);

/** Detect when yt-dlp -U or winget reports that the package is already current. */
export function isUpToDateOutput(text, exitCode) {
  if (WINGET_UP_TO_DATE_CODES.has(Number(exitCode))) return true;
  return UP_TO_DATE_RE.test(String(text || ''));
}

// --- SG-1 YT-Sniper cross-project bridge contract ---

export const BRIDGE_VERSION = '1.0.0';
export const BRIDGE_SUPPORTED_MAJOR = 1;

const BRIDGE_YT_HOSTS = new Set([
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

/** Parse a numeric semver string (e.g. "2.3.0") into integer parts, or null if invalid. */
export function parseSemver(value) {
  if (typeof value !== 'string') return null;
  const m = /^v?(\d+(?:\.\d+)*)/.exec(value.trim());
  if (!m) return null;
  return m[1].split('.').map((part) => Number(part));
}

/** Compare two numeric semver strings; returns -1, 0, 1, or null if invalid. */
export function compareSemver(left, right) {
  const a = parseSemver(left);
  const b = parseSemver(right);
  if (!a || !b) return null;
  const width = Math.max(a.length, b.length);
  for (let i = 0; i < width; i++) {
    const x = a[i] ?? 0;
    const y = b[i] ?? 0;
    if (x < y) return -1;
    if (x > y) return 1;
  }
  return 0;
}

/** Validate that a bridge target URL is a clean http(s) YouTube URL safe to pass as a CLI arg. */
export function isSafeBridgeTargetUrl(rawUrl) {
  if (typeof rawUrl !== 'string') return false;
  const s = rawUrl.trim();
  if (!s || s.startsWith('-') || /[\x00-\x1f\x7f\s]/.test(s)) return false;
  let u;
  try {
    u = new URL(s);
  } catch {
    return false;
  }
  if (u.protocol !== 'http:' && u.protocol !== 'https:') return false;
  return BRIDGE_YT_HOSTS.has(u.hostname.toLowerCase());
}

/**
 * Validate a parsed bridge.json manifest against StreamGrab's version and supported protocol.
 * Returns { ok: true, exePath, launchArgs, ... } or { ok: false, code, message, ... }.
 */
export function validateBridgeManifest(
  manifest,
  { streamgrabVersion = null, supportedBridgeMajor = BRIDGE_SUPPORTED_MAJOR } = {},
) {
  if (!manifest || typeof manifest !== 'object' || Array.isArray(manifest)) {
    return { ok: false, code: 'BRIDGE_INVALID', message: 'bridge.json must be a JSON object.' };
  }
  const exePath = typeof manifest.exe_path === 'string' ? manifest.exe_path.trim() : '';
  if (!exePath) {
    return { ok: false, code: 'BRIDGE_INVALID', message: 'bridge.json is missing exe_path.' };
  }
  const rawArgs = manifest.launch_args ?? [];
  if (!Array.isArray(rawArgs) || !rawArgs.every((a) => typeof a === 'string')) {
    return { ok: false, code: 'BRIDGE_INVALID', message: 'bridge.json launch_args must be an array of strings.' };
  }

  const bridgeVersion = typeof manifest.bridge_version === 'string' ? manifest.bridge_version.trim() : '';
  const bvParts = parseSemver(bridgeVersion);
  if (!bvParts) {
    return { ok: false, code: 'BRIDGE_INVALID', message: 'bridge.json is missing a valid bridge_version.' };
  }
  if (bvParts[0] < supportedBridgeMajor) {
    return {
      ok: false,
      code: 'YTSNIPER_OUTDATED',
      bridge_version: bridgeVersion,
      message: `YT-Sniper bridge protocol v${bridgeVersion} is older than supported major v${supportedBridgeMajor}.`,
    };
  }
  if (bvParts[0] > supportedBridgeMajor) {
    return {
      ok: false,
      code: 'BRIDGE_INCOMPATIBLE',
      bridge_version: bridgeVersion,
      message: `YT-Sniper bridge protocol v${bridgeVersion} is incompatible with this StreamGrab version.`,
    };
  }

  const minSg = typeof manifest.min_streamgrab_version === 'string' ? manifest.min_streamgrab_version.trim() : '';
  if (minSg && streamgrabVersion) {
    const cmp = compareSemver(streamgrabVersion, minSg);
    if (cmp === null || cmp < 0) {
      return {
        ok: false,
        code: 'STREAMGRAB_OUTDATED',
        min_version: minSg,
        current_version: streamgrabVersion,
        message: `StreamGrab v${streamgrabVersion} is older than required v${minSg}.`,
      };
    }
  }

  const caps = manifest.capabilities && typeof manifest.capabilities === 'object' ? manifest.capabilities : {};
  if (caps.supports_fetch === false) {
    return {
      ok: false,
      code: 'BRIDGE_INCOMPATIBLE',
      bridge_version: bridgeVersion,
      message: 'YT-Sniper does not advertise --fetch support.',
    };
  }

  return {
    ok: true,
    exePath,
    launchArgs: rawArgs,
    version: typeof manifest.version === 'string' ? manifest.version.trim() : null,
    bridgeVersion,
    minStreamgrabVersion: minSg || null,
    capabilities: caps,
  };
}

/** Build the argv array used to launch YT-Sniper with --fetch <url>. */
export function buildBridgeLaunchArgs(launchArgs, targetUrl) {
  const base = Array.isArray(launchArgs) ? [...launchArgs] : [];
  base.push('--fetch', String(targetUrl));
  return base;
}
