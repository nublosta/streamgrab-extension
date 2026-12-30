// Hybrid MP4/WebM downloader logic: range probing, chunk math, tier cascade decisions, and worker pool.
import { stripLeadingNotificationCount } from './stream-filters.js';

export const MP4_MODES = ['auto', 'browser', 'standard'];

export const normalizeMp4Mode = (mode) =>
  mode === 'browser' || mode === 'standard' ? mode : 'auto';

/**
 * Sanitize and truncate a filename to stay safely under Windows MAX_PATH.
 * @param {string} name
 * @param {string} [ext]
 */
export function sanitizeMp4Filename(name, ext = 'mp4') {
  const cleanExt = String(ext || 'mp4').replace(/[^a-z0-9]/gi, '').toLowerCase() || 'mp4';
  const normalized = stripLeadingNotificationCount(name || 'video');
  let raw = normalized
    .replace(/[\\/:*?"<>|\x00-\x1f]+/g, '_')
    .replace(/\s+/g, ' ')
    .trim();
  const embeddedRe = /^(.+?\.(?:mp4|mkv|webm|m4a|mov|avi))\s+(?:_|-|\|)\s+[^.]+\.(?:mp4|mkv|webm|m4a|mov|avi)$/i;
  const embeddedMatch = embeddedRe.exec(raw);
  if (embeddedMatch) {
    raw = embeddedMatch[1].trim();
  }
  const dupExtRe = /(\.(?:mp4|mkv|webm|m4a|mov|avi))+$/i;
  const withoutExt = dupExtRe.test(raw) ? raw.replace(dupExtRe, '') : raw;
  const stem = withoutExt.replace(/[. ]+$/g, '').slice(0, 80).trim() || 'video';
  return `${stem}.${cleanExt}`;
}

/**
 * Split a known total byte size into contiguous inclusive [start, end] chunks.
 * @param {number} totalBytes
 * @param {object} [opts]
 */
export function calculateChunks(totalBytes, opts = {}) {
  if (!Number.isInteger(totalBytes) || totalBytes <= 0) return [];
  const {
    chunkSize,
    minChunkSize = 512 * 1024,
    maxChunkSize = 4 * 1024 * 1024,
    concurrency = 6,
    targetChunksPerWorker = 4,
  } = opts;

  const target = Math.max(1, concurrency * targetChunksPerWorker);
  const size = chunkSize != null
    ? Math.max(1, Math.floor(chunkSize))
    : Math.min(maxChunkSize, Math.max(minChunkSize, Math.ceil(totalBytes / target)));

  const chunks = [];
  let index = 0;
  for (let start = 0; start < totalBytes; start += size) {
    const end = Math.min(totalBytes - 1, start + size - 1);
    chunks.push({ index: index++, start, end, size: end - start + 1 });
  }
  return chunks;
}

function getHeaderCI(headers, key) {
  if (!headers) return null;
  const target = key.toLowerCase();
  if (typeof headers.get === 'function') return headers.get(key);
  if (Array.isArray(headers)) {
    for (const entry of headers) {
      if (Array.isArray(entry) && String(entry[0]).toLowerCase() === target) return entry[1];
      if (entry && typeof entry === 'object' && String(entry.name).toLowerCase() === target) return entry.value;
    }
    return null;
  }
  for (const [k, v] of Object.entries(headers)) {
    if (k.toLowerCase() === target) return v;
  }
  return null;
}

/**
 * Interpret a Range probe response (GET Range: bytes=0-0 or HEAD).
 * @param {{ status: number, headers: Headers | Record<string, string> | Array, method?: string }} res
 */
export function parseRangeProbe({ status, headers, method = 'GET', finalUrl = '' }) {
  const lenRaw = getHeaderCI(headers, 'content-length');
  const len = lenRaw != null && lenRaw !== '' ? Number(lenRaw) : null;
  const validLen = len != null && Number.isFinite(len) && len > 0 ? len : null;
  const contentType = getHeaderCI(headers, 'content-type') || null;
  const ctLower = String(contentType || '').toLowerCase();
  const isNonMedia =
    ctLower.includes('text/html') ||
    ctLower.includes('application/xhtml') ||
    ctLower.includes('multipart/related') ||
    ctLower.includes('message/rfc822');
  const meta = {
    status,
    finalUrl: finalUrl || null,
    contentType,
    contentLength: validLen,
  };

  if (isNonMedia) {
    return { supportsRanges: false, totalBytes: null, reason: 'non-media-content', ...meta };
  }

  if (status === 206) {
    const cr = getHeaderCI(headers, 'content-range');
    const m = /^bytes\s+\d+-\d+\/(\d+)$/i.exec(String(cr || '').trim());
    if (m) {
      const totalBytes = Number(m[1]);
      if (Number.isFinite(totalBytes) && totalBytes > 0) {
        return { supportsRanges: true, totalBytes, ...meta };
      }
    }
    return { supportsRanges: false, totalBytes: validLen, reason: 'invalid-content-range', ...meta };
  }

  if (status === 200) {
    const ar = String(getHeaderCI(headers, 'accept-ranges') || '').toLowerCase();
    if (method.toUpperCase() === 'HEAD' && ar.includes('bytes') && validLen != null) {
      return { supportsRanges: true, totalBytes: validLen, ...meta };
    }
    return { supportsRanges: false, totalBytes: validLen, reason: 'no-range-support', ...meta };
  }

  if (status === 429 || status === 403) {
    return {
      supportsRanges: false,
      rateLimited: status === 429,
      reason: status === 429 ? 'rate-limited' : 'forbidden',
      ...meta,
    };
  }

  return { supportsRanges: false, reason: 'http-error', ...meta };
}

/**
 * Choose the download tier based on user setting, host capabilities, and server behavior.
 */
export function decideMp4Strategy({
  mode = 'auto',
  nativeAvailable = false,
  aria2cAvailable = false,
  rangeSupported = false,
  filePickerSupported = true,
  userAborted = false,
  chunkErrorStatus = null,
}) {
  if (userAborted) return { tier: 'abort', reason: 'user-cancelled' };
  const m = normalizeMp4Mode(mode);
  if (m === 'standard') return { tier: 'standard', reason: 'user-setting' };
  if (m === 'auto' && nativeAvailable && aria2cAvailable) {
    return { tier: 'aria2c', reason: 'native-aria2c' };
  }
  if (chunkErrorStatus === 429 || chunkErrorStatus === 403) {
    return { tier: 'standard', reason: 'rate-limited' };
  }
  if (filePickerSupported && rangeSupported) {
    return { tier: 'browser-mt', reason: 'browser-multi-thread' };
  }
  return {
    tier: 'standard',
    reason: !filePickerSupported ? 'no-file-picker' : 'no-range-support',
  };
}

/**
 * Probe byte-range support and exact Content-Length with minimal data transfer.
 */
export async function probeRangeSupport(url, { fetchImpl = fetch, signal, referer = '' } = {}) {
  const reqBase = {
    credentials: 'include',
    signal,
    ...(referer ? { referrer: referer } : {}),
  };
  let res = await fetchImpl(url, {
    ...reqBase,
    method: 'GET',
    headers: { Range: 'bytes=0-0' },
  });
  await res.body?.cancel?.().catch(() => {});

  if (res.status === 405 || res.status === 501) {
    res = await fetchImpl(url, {
      ...reqBase,
      method: 'HEAD',
    });
    await res.body?.cancel?.().catch(() => {});
    return parseRangeProbe({ status: res.status, headers: res.headers, method: 'HEAD', finalUrl: res.url || url });
  }

  return parseRangeProbe({ status: res.status, headers: res.headers, method: 'GET', finalUrl: res.url || url });
}

export function formatBytesPerSec(bps) {
  if (!Number.isFinite(bps) || bps <= 0) return '';
  if (bps < 1024) return `${Math.round(bps)} B/s`;
  if (bps < 1048576) return `${(bps / 1024).toFixed(1)} KiB/s`;
  return `${(bps / 1048576).toFixed(2)} MiB/s`;
}

export function formatEtaSeconds(sec) {
  if (!Number.isFinite(sec) || sec <= 0) return '';
  const s = Math.ceil(sec);
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const r = s % 60;
  if (h > 0) return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}:${String(r).padStart(2, '0')}`;
  return `${String(m).padStart(2, '0')}:${String(r).padStart(2, '0')}`;
}

/**
 * Download ranges in parallel and write directly to disk via FileSystemWritableFileStream.
 */
export async function runBrowserMultiThreadDownload({
  url,
  fileHandle,
  totalBytes,
  concurrency = 6,
  maxRetries = 3,
  chunkSize,
  signal,
  fetchImpl = fetch,
  onProgress,
}) {
  const chunks = calculateChunks(totalBytes, { concurrency, chunkSize });
  if (!chunks.length) throw new Error('Invalid total byte length');

  const threads = Math.min(concurrency, chunks.length);
  const writable = await fileHandle.createWritable();
  const innerAc = new AbortController();
  const onOuterAbort = () => innerAc.abort(signal?.reason);
  if (signal) {
    if (signal.aborted) innerAc.abort(signal.reason);
    else signal.addEventListener('abort', onOuterAbort, { once: true });
  }

  let nextIdx = 0;
  let downloadedBytes = 0;
  let lastReportAt = 0;
  const startedAt = Date.now();
  let writeChain = Promise.resolve();

  const emitProgress = (force = false) => {
    if (!onProgress) return;
    const now = Date.now();
    if (!force && now - lastReportAt < 250) return;
    lastReportAt = now;
    const elapsedSec = Math.max(0.1, (now - startedAt) / 1000);
    const speedBytesPerSec = downloadedBytes / elapsedSec;
    const remaining = Math.max(0, totalBytes - downloadedBytes);
    const etaSec = speedBytesPerSec > 0 ? remaining / speedBytesPerSec : null;
    const percent = `${Math.min(100, (downloadedBytes / totalBytes) * 100).toFixed(1)}%`;
    onProgress({ downloadedBytes, totalBytes, percent, speedBytesPerSec, etaSec, threads });
  };

  async function fetchChunkWithRetry(chunk) {
    let lastErr;
    for (let attempt = 0; attempt <= maxRetries; attempt++) {
      if (innerAc.signal.aborted) {
        const err = new Error('Download aborted');
        err.name = 'AbortError';
        throw err;
      }
      try {
        const res = await fetchImpl(url, {
          method: 'GET',
          headers: { Range: `bytes=${chunk.start}-${chunk.end}` },
          credentials: 'include',
          signal: innerAc.signal,
        });
        if (res.status === 429 || res.status === 403) {
          await res.body?.cancel?.().catch(() => {});
          const err = new Error(`HTTP ${res.status}`);
          err.code = 'FALLBACK_STANDARD';
          err.status = res.status;
          throw err;
        }
        if (res.status >= 500) {
          await res.body?.cancel?.().catch(() => {});
          throw new Error(`Transient HTTP ${res.status}`);
        }
        if (res.status !== 206) {
          await res.body?.cancel?.().catch(() => {});
          const err = new Error(`Expected 206, got ${res.status}`);
          err.code = 'FALLBACK_STANDARD';
          err.status = res.status;
          throw err;
        }
        const buf = new Uint8Array(await res.arrayBuffer());
        if (buf.byteLength !== chunk.size) {
          throw new Error(`Chunk ${chunk.index} truncated: ${buf.byteLength}/${chunk.size}`);
        }
        return buf;
      } catch (err) {
        if (err?.name === 'AbortError' || err?.code === 'FALLBACK_STANDARD') throw err;
        lastErr = err;
        if (attempt < maxRetries && !innerAc.signal.aborted) {
          await new Promise((r) => setTimeout(r, 300 * (2 ** attempt)));
        }
      }
    }
    throw lastErr;
  }

  async function worker() {
    while (true) {
      if (innerAc.signal.aborted) return;
      const idx = nextIdx++;
      if (idx >= chunks.length) return;
      const chunk = chunks[idx];
      const data = await fetchChunkWithRetry(chunk);
      writeChain = writeChain.then(() => writable.write({ type: 'write', position: chunk.start, data }));
      await writeChain;
      downloadedBytes += data.byteLength;
      emitProgress(downloadedBytes >= totalBytes);
    }
  }

  try {
    emitProgress(true);
    await Promise.all(Array.from({ length: threads }, () => worker()));
    await writeChain;
    await writable.close();
  } catch (err) {
    innerAc.abort(err);
    await writeChain.catch(() => {});
    await writable.abort?.().catch(() => {});
    throw err;
  } finally {
    signal?.removeEventListener('abort', onOuterAbort);
  }
}
