// Pure helpers for the StreamGrab native messaging host (zero top-level side effects).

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

/** Parse a numeric semver string (e.g. "2.2.0") into integer parts, or null if invalid. */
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
