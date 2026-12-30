import {
  buildDedupeKey,
  classifyYouTubeRoute,
  detectManifestKind,
  detectMetaMediaTrack,
  detectProgressiveExtension,
  evaluateProgressiveMedia,
  formatYtCollectionBadge,
  isFragmentedMediaUrl,
  isManifestKind,
  isMetaPageUrl,
  isTikTokVideoUrl,
  isVimeoCdnJsonUrl,
  isYouTubePageUrl,
  makeMetaJobKey,
  makeNativeJobKey,
  mergeMetaTrack,
  metaReferer,
  normalizeQuality,
  stripLeadingNotificationCount,
} from './stream-filters.js';
import { t } from './i18n.js';
import {
  decideMp4Strategy,
  normalizeMp4Mode,
  probeRangeSupport,
  sanitizeMp4Filename,
} from './mp4-downloader.js';

const RULE_ID = 1;
const streamsKey = (tabId) => `streams:${tabId}`;
const pendingHeaders = new Map(); // requestId -> captured request headers

async function loadStreams(tabId) {
  const key = streamsKey(tabId);
  return (await chrome.storage.session.get(key))[key] ?? [];
}

// Serialize storage writes so concurrent requests don't clobber each other.
let queue = Promise.resolve();

function addStream(tabId, rawUrl, headers = {}, pageTitle, kind, extra = {}) {
  if (!rawUrl || !kind || tabId == null || tabId < 0) return;
  const url = kind === 'tiktok-video' ? rawUrl.split(/[?#]/)[0].replace(/\/+$/, '') : rawUrl;
  const dedupeKey = buildDedupeKey(url, kind);
  queue = queue
    .then(async () => {
      let list = await loadStreams(tabId);
      // A Vimeo Player URL supersedes raw vimeocdn playlist.json/master.json manifests.
      if (kind === 'vimeo' && isVimeoCdnJsonUrl(url) && list.some((s) => s.kind === 'vimeo-player')) return;
      if (kind === 'vimeo-player') {
        list = list.filter((s) => !(s.kind === 'vimeo' && isVimeoCdnJsonUrl(s.url)));
      }
      // On TikTok video pages, suppress MSE blob: entries and keep only the current video card.
      if (kind === 'blob' && (list.some((s) => s.kind === 'tiktok-video' || s.kind === 'meta') || isMetaPageUrl(extra.tabUrl) || isYouTubePageUrl(extra.tabUrl))) return;
      if (kind === 'tiktok-video') {
        list = list.filter((s) => s.kind !== 'blob' && (s.kind !== 'tiktok-video' || s.dedupeKey === dedupeKey));
      }
      const existing = list.find((s) => s.dedupeKey === dedupeKey || s.url === url);
      if (existing) {
        existing.headers = { ...existing.headers, ...headers };
        if (existing.kind === 'vimeo-player') {
          // prefer the URL carrying ?h= / app_id= (needed for unlisted/private videos)
          const hasParam = (u) => /[?&](?:h|app_id)=/i.test(u);
          if (!hasParam(existing.url) || hasParam(url)) existing.url = url;
        } else {
          existing.url = url; // keep the freshest signed URL
        }
        existing.dedupeKey = dedupeKey;
        if (extra.fileSize != null) existing.fileSize = extra.fileSize;
        if (extra.frameId != null) existing.frameId = extra.frameId;
        if (extra.width != null) existing.width = extra.width;
        if (extra.height != null) existing.height = extra.height;
        if (extra.duration != null) existing.duration = extra.duration;
        if (extra.blobPreferred != null) existing.blobPreferred = extra.blobPreferred;
        if (pageTitle) existing.pageTitle = stripLeadingNotificationCount(pageTitle);
        if (extra.tabUrl && !existing.tabUrl) existing.tabUrl = extra.tabUrl;
      } else {
        list.push({
          id: crypto.randomUUID(),
          url,
          dedupeKey,
          kind,
          isManifest: isManifestKind(kind),
          tabId,
          tabUrl: extra.tabUrl,
          headers,
          fileSize: extra.fileSize ?? null,
          ...(extra.frameId != null ? { frameId: extra.frameId } : {}),
          ...(extra.width != null ? { width: extra.width } : {}),
          ...(extra.height != null ? { height: extra.height } : {}),
          ...(extra.duration != null ? { duration: extra.duration } : {}),
          ...(extra.blobPreferred != null ? { blobPreferred: extra.blobPreferred } : {}),
          detectedAt: Date.now(),
          ...(pageTitle ? { pageTitle: stripLeadingNotificationCount(pageTitle) } : {}),
        });
      }
      await chrome.storage.session.set({ [streamsKey(tabId)]: list });
      chrome.action.setBadgeText({ tabId, text: String(list.length) });
      chrome.action.setBadgeBackgroundColor({ tabId, color: '#10b981' });
    })
    .catch(console.error);
}

function addMetaTrack(tabId, track, headers = {}) {
  if (!track?.cleanUrl || tabId == null || tabId < 0) return;
  queue = queue
    .then(async () => {
      let tabUrl = headers.Referer || '';
      if (!tabUrl) {
        try {
          const tb = await chrome.tabs.get(tabId);
          tabUrl = tb?.url || '';
        } catch { /* ignore */ }
      }
      const list = await loadStreams(tabId);
      const cleaned = list.filter((s) => s.kind !== 'blob');
      const { list: nextList } = mergeMetaTrack(cleaned, { ...track, headers, tabUrl });
      await chrome.storage.session.set({ [streamsKey(tabId)]: nextList });
      chrome.action.setBadgeText({ tabId, text: String(nextList.length) });
      chrome.action.setBadgeBackgroundColor({ tabId, color: '#10b981' });
    })
    .catch(console.error);
}

chrome.storage.session.setAccessLevel?.({ accessLevel: 'TRUSTED_AND_UNTRUSTED_CONTEXTS' }).catch(() => {});

const filter = { urls: ['<all_urls>'] };

chrome.webRequest.onSendHeaders.addListener(
  (details) => {
    if (details.tabId < 0) return;
    const headers = {};
    for (const { name, value } of details.requestHeaders ?? []) {
      const n = name.toLowerCase();
      if (!value) continue;
      if (n === 'referer') headers.Referer = value;
      else if (n === 'origin') headers.Origin = value;
      else if (n === 'user-agent') headers['User-Agent'] = value;
    }
    if (!headers.Referer && details.initiator) headers.Referer = details.initiator + '/';
    pendingHeaders.set(details.requestId, headers);
  },
  filter,
  ['requestHeaders', 'extraHeaders'],
);

const getHeader = (details, name) =>
  (details.responseHeaders ?? []).find((h) => h.name.toLowerCase() === name)?.value;

chrome.webRequest.onHeadersReceived.addListener(
  (details) => {
    if (details.tabId < 0 || details.statusCode >= 400) return;
    const headers =
      pendingHeaders.get(details.requestId) ?? (details.initiator ? { Referer: details.initiator + '/' } : {});
    const contentType = getHeader(details, 'content-type');
    const contentRange = getHeader(details, 'content-range');
    const contentLength = getHeader(details, 'content-length');

    // Meta MSE chunk streams must run BEFORE detectManifestKind / evaluateProgressiveMedia
    // because they carry bytestart/byteend params and arrive via fetch/XMLHttpRequest.
    const metaTrack = detectMetaMediaTrack({ url: details.url, contentType, resourceType: details.type });
    if (metaTrack) {
      addMetaTrack(details.tabId, metaTrack, headers);
      return;
    }

    // Manifests first: Vimeo manifests live on adaptive hosts / under /sep/.
    const manifestKind = detectManifestKind(details.url, contentType, details.type);
    if (manifestKind) {
      addStream(details.tabId, details.url, headers, undefined, manifestKind, { tabUrl: headers.Referer });
      return;
    }

    const res = evaluateProgressiveMedia({
      url: details.url,
      contentType,
      contentRange,
      contentLength,
      statusCode: details.statusCode,
      resourceType: details.type,
    });
    if (res.accept) {
      addStream(details.tabId, details.url, headers, undefined, res.kind, {
        fileSize: res.fileSize,
        tabUrl: headers.Referer,
      });
    }
  },
  filter,
  ['responseHeaders'],
);

chrome.webRequest.onCompleted.addListener((details) => {
  const headers = pendingHeaders.get(details.requestId);
  pendingHeaders.delete(details.requestId);
  // Cached manifest responses may skip onHeadersReceived content-type checks.
  if (details.fromCache && details.tabId >= 0 && details.statusCode < 400) {
    const manifestKind = detectManifestKind(details.url, null, details.type);
    if (manifestKind) {
      addStream(details.tabId, details.url, headers ?? {}, undefined, manifestKind, { tabUrl: headers?.Referer });
    }
  }
}, filter);

chrome.webRequest.onErrorOccurred.addListener((details) => {
  pendingHeaders.delete(details.requestId);
}, filter);

async function syncYouTubeBadge(tabId, url, knownCount = null) {
  if (typeof tabId !== 'number' || tabId < 0) return;
  const ytRoute = classifyYouTubeRoute(url);
  if (ytRoute) {
    let text = '1';
    if (ytRoute.isCollection) {
      let count = knownCount;
      if (count == null) {
        try {
          const res = await chrome.tabs.sendMessage(tabId, { type: 'sg-yt-count' }, { frameId: 0 });
          if (res?.ok) count = Number(res.count);
        } catch {
          count = null;
        }
        if (count == null) {
          try {
            const injected = await chrome.scripting?.executeScript?.({
              target: { tabId },
              func: () => {
                const root = document.querySelector('ytd-page-manager') || document;
                const nodes = root.querySelectorAll('badge-shape.ytBadgeShapeThumbnailBadge');
                let n = 0;
                for (const el of nodes) {
                  if (el.closest('[hidden]') || !el.getClientRects().length) continue;
                  const txt = (el.querySelector('.ytBadgeShapeText')?.textContent || el.textContent || '').trim();
                  if (/^\d{1,3}(?::\d{2}){1,2}$/.test(txt)) n++;
                }
                return n;
              },
            });
            count = typeof injected?.[0]?.result === 'number' ? injected[0].result : 0;
          } catch {
            count = 0;
          }
        }
      }
      text = formatYtCollectionBadge(count);
    }
    chrome.action.setBadgeText({ tabId, text });
    chrome.action.setBadgeBackgroundColor({ tabId, color: '#10b981' });
    return;
  }
  const list = await loadStreams(tabId);
  chrome.action.setBadgeText({ tabId, text: list.length ? String(list.length) : '' });
  if (list.length) chrome.action.setBadgeBackgroundColor({ tabId, color: '#10b981' });
}

chrome.tabs.onUpdated.addListener((tabId, changeInfo, tab) => {
  if (changeInfo.status === 'loading' && changeInfo.url) {
    chrome.storage.session.remove(streamsKey(tabId));
    chrome.action.setBadgeText({ tabId, text: '' });
  }
  if (changeInfo.url || changeInfo.status === 'complete') {
    syncYouTubeBadge(tabId, changeInfo.url || tab?.url || '').catch(() => {});
  }
});
chrome.tabs.onActivated.addListener(async ({ tabId }) => {
  try {
    const tb = await chrome.tabs.get(tabId);
    await syncYouTubeBadge(tabId, tb?.url || '');
  } catch { /* ignore */ }
});
chrome.tabs.onRemoved.addListener((tabId) => chrome.storage.session.remove(streamsKey(tabId)));

async function applyHeaders(headers = {}, tabId) {
  const requestHeaders = Object.entries(headers)
    .filter(([, v]) => !!v)
    .map(([header, value]) => ({
      header,
      operation: chrome.declarativeNetRequest.HeaderOperation.SET,
      value,
    }));
  const tabIds = [chrome.tabs.TAB_ID_NONE];
  if (typeof tabId === 'number' && tabId >= 0) tabIds.push(tabId);
  await chrome.declarativeNetRequest.updateSessionRules({
    removeRuleIds: [RULE_ID],
    addRules: requestHeaders.length
      ? [
          {
            id: RULE_ID,
            priority: 1,
            action: {
              type: chrome.declarativeNetRequest.RuleActionType.MODIFY_HEADERS,
              requestHeaders,
            },
            condition: {
              tabIds,
              resourceTypes: [
                chrome.declarativeNetRequest.ResourceType.XMLHTTPREQUEST,
                chrome.declarativeNetRequest.ResourceType.OTHER,
              ],
            },
          },
        ]
      : [],
  });
}

async function ensureOffscreen() {
  if (await chrome.offscreen.hasDocument?.()) return;
  await chrome.offscreen.createDocument({
    url: 'offscreen.html',
    reasons: [chrome.offscreen.Reason.BLOBS],
    justification: 'Fetch HLS segments and assemble them into a single video file',
  });
}

const blobByDownload = new Map();
const tabBlobByDownload = new Map(); // downloadId -> { tabId, frameId, blobUrl }
chrome.downloads.onChanged.addListener((delta) => {
  if (delta.state && delta.state.current !== 'in_progress') {
    if (blobByDownload.has(delta.id)) {
      const blobUrl = blobByDownload.get(delta.id);
      blobByDownload.delete(delta.id);
      chrome.runtime.sendMessage({ type: 'revoke', blobUrl }).catch(() => {});
    }
    if (tabBlobByDownload.has(delta.id)) {
      const info = tabBlobByDownload.get(delta.id);
      tabBlobByDownload.delete(delta.id);
      const opts = typeof info.frameId === 'number' ? { frameId: info.frameId } : undefined;
      chrome.tabs.sendMessage(info.tabId, { type: 'sg-revoke-blob', blobUrl: info.blobUrl }, opts).catch(() => {});
    }
  }
});

const sanitizeFilename = (name) =>
  stripLeadingNotificationCount(name).replace(/[\\/:*?"<>|]+/g, '_').slice(0, 120);

const NATIVE_HOST = 'com.streamgrab.host';
const nativeJobKey = (jobKey) => `native-job:${jobKey}`;
const activeNativePorts = new Map(); // jobKey -> { port, settled, cancelled }

const setNativeJob = (jobKey, state) => {
  const job = { ...state, updatedAt: Date.now() };
  chrome.runtime.sendMessage({ type: 'native-job-update', jobKey, job }).catch(() => {});
  return chrome.storage.session.set({ [nativeJobKey(jobKey)]: job });
};

async function probeNativeCapabilities() {
  return new Promise((resolve) => {
    let port;
    let settled = false;
    const finish = (caps) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      try { port?.disconnect(); } catch {}
      resolve(caps);
    };
    const timer = setTimeout(() => {
      finish({ nativeAvailable: false, aria2cAvailable: false, ytdlpAvailable: false, ffmpegAvailable: null });
    }, 8000);
    try {
      port = chrome.runtime.connectNative(NATIVE_HOST);
    } catch {
      finish({ nativeAvailable: false, aria2cAvailable: false, ytdlpAvailable: false, ffmpegAvailable: null });
      return;
    }
    port.onMessage.addListener((m) => {
      if (m?.status === 'capabilities') {
        finish({
          nativeAvailable: true,
          aria2cAvailable: !!m.aria2c,
          ytdlpAvailable: !!m.ytdlp,
          ffmpegAvailable: typeof m.ffmpeg === 'boolean' ? m.ffmpeg : null,
        });
      } else {
        finish({ nativeAvailable: true, aria2cAvailable: false, ytdlpAvailable: false, ffmpegAvailable: null });
      }
    });
    port.onDisconnect.addListener(() => {
      finish({ nativeAvailable: false, aria2cAvailable: false, ytdlpAvailable: false, ffmpegAvailable: null });
    });
    try {
      port.postMessage({ action: 'probe' });
    } catch {
      finish({ nativeAvailable: false, aria2cAvailable: false, ytdlpAvailable: false, ffmpegAvailable: null });
    }
  });
}

async function resolveCookieStoreId(tabId) {
  if (typeof tabId !== 'number' || tabId < 0) return null;
  try {
    const stores = await chrome.cookies.getAllCookieStores();
    const match = stores.find((st) => Array.isArray(st?.tabIds) && st.tabIds.includes(tabId));
    return match?.id || null;
  } catch {
    return null;
  }
}

async function getCookieHeaderInfo(url, referer = '', tabId = null) {
  const byName = new Map();
  const addAll = (list) => {
    if (!Array.isArray(list)) return;
    for (const c of list) {
      if (!c?.name || byName.has(c.name)) continue;
      byName.set(c.name, `${c.name}=${c.value ?? ''}`);
    }
  };
  const storeId = await resolveCookieStoreId(tabId);
  const storeOpt = storeId ? { storeId } : {};
  try {
    addAll(await chrome.cookies.getAll({ url, ...storeOpt }));
  } catch { /* ignore */ }
  if (referer && /^https?:\/\//i.test(referer)) {
    try {
      addAll(await chrome.cookies.getAll({ url: referer, ...storeOpt }));
    } catch { /* ignore */ }
  }
  try {
    const host = new URL(url).hostname;
    const parts = host.split('.');
    if (parts.length >= 2) {
      const parent = parts.slice(-2).join('.');
      addAll(await chrome.cookies.getAll({ domain: parent, ...storeOpt }));
    }
  } catch { /* ignore */ }
  const pairs = [...byName.values()];
  return { header: pairs.join('; '), count: pairs.length, storeId };
}

async function getCookieHeader(url, referer = '', tabId = null) {
  return (await getCookieHeaderInfo(url, referer, tabId)).header;
}

async function startStandardDirectDownload({ url, filename, headers }) {
  await applyHeaders(headers || {});
  await chrome.downloads.download({
    url,
    filename: sanitizeFilename(filename),
    saveAs: true,
  });
}

async function startNativeDownload({ url, referer, quality }) {
  const q = normalizeQuality(quality);
  const jobKey = makeNativeJobKey(url, q);
  const prev = activeNativePorts.get(jobKey);
  if (prev) {
    prev.cancelled = true;
    prev.settled = true;
    activeNativePorts.delete(jobKey);
    try { prev.port.disconnect(); } catch {}
  }
  await setNativeJob(jobKey, { status: 'starting' });
  let port;
  try {
    port = chrome.runtime.connectNative(NATIVE_HOST);
  } catch (e) {
    await setNativeJob(jobKey, { status: 'error', notInstalled: true, message: String(e?.message || e) });
    return;
  }
  const entry = { port, settled: false, cancelled: false };
  activeNativePorts.set(jobKey, entry);

  port.onMessage.addListener((m) => {
    if (entry.cancelled || entry.settled) return;
    if (m?.status === 'started') {
      setNativeJob(jobKey, { status: 'progress' });
    } else if (m?.status === 'progress') {
      setNativeJob(jobKey, {
        status: 'progress',
        percent: m.percent || null,
        eta: m.eta || null,
        speed: m.speed || null,
      });
    } else if (m?.status === 'merging') {
      setNativeJob(jobKey, { status: 'merging', percent: '100%' });
    } else if (m?.status === 'completed') {
      entry.settled = true;
      if (activeNativePorts.get(jobKey) === entry) activeNativePorts.delete(jobKey);
      setNativeJob(jobKey, {
        status: 'completed',
        filename: m.filename || null,
        alreadyExists: !!m.alreadyExists,
      });
      port.disconnect();
    } else if (m?.status === 'error') {
      entry.settled = true;
      if (activeNativePorts.get(jobKey) === entry) activeNativePorts.delete(jobKey);
      setNativeJob(jobKey, {
        status: 'error',
        message: m.message || t('errDownloadFailed', undefined, 'Download failed'),
      });
      port.disconnect();
    }
  });
  port.onDisconnect.addListener(() => {
    const err = chrome.runtime.lastError?.message || '';
    if (activeNativePorts.get(jobKey) === entry) activeNativePorts.delete(jobKey);
    if (entry.cancelled || entry.settled) return;
    const notInstalled = /not found|forbidden|not installed/i.test(err);
    setNativeJob(jobKey, {
      status: 'error',
      notInstalled,
      message: err || t('errNativeDisconnected', undefined, 'Native host disconnected unexpectedly.'),
    });
  });
  port.postMessage({ action: 'ytdlp', url, referer: referer || '', quality: q, censorMode, censorDomains: censorLogDomains });
}

function launchNativeAria2c({ jobKey, url, headers, filename, kind, expectedSize, cookie, cookieCount = 0, onFallback, onLateFallback }) {
  const referer = headers?.Referer || headers?.referer || '';
  const userAgent = headers?.['User-Agent'] || headers?.['user-agent'] || navigator.userAgent || '';
  return new Promise((resolve) => {
    let port;
    try {
      port = chrome.runtime.connectNative(NATIVE_HOST);
    } catch {
      onFallback();
      resolve();
      return;
    }
    const entry = { port, settled: false, cancelled: false };
    activeNativePorts.set(jobKey, entry);
    let started = false;

    port.onMessage.addListener((m) => {
      if (entry.cancelled || entry.settled) return;
      if (m?.status === 'started') {
        started = true;
        logExtensionEvent({
          source: 'download',
          event: 'started',
          tier: 'aria2c',
          hasCookies: !!cookie,
          cookieCount,
          hasReferer: !!referer,
          url,
          filename,
        });
        setNativeJob(jobKey, { status: 'progress', tier: 'aria2c' });
        resolve();
      } else if (m?.status === 'progress') {
        started = true;
        setNativeJob(jobKey, {
          status: 'progress',
          tier: 'aria2c',
          percent: m.percent || null,
          eta: m.eta || null,
          speed: m.speed || null,
        });
      } else if (m?.status === 'completed') {
        entry.settled = true;
        if (activeNativePorts.get(jobKey) === entry) activeNativePorts.delete(jobKey);
        logExtensionEvent({
          source: 'download',
          event: 'completed',
          tier: 'aria2c',
          status: m.alreadyExists ? 'exists' : 'ok',
          url,
          filename: m.filename || filename,
        });
        setNativeJob(jobKey, {
          status: 'completed',
          tier: 'aria2c',
          filename: m.filename || filename,
          alreadyExists: !!m.alreadyExists,
        });
        port.disconnect();
        resolve();
      } else if (m?.status === 'error') {
        entry.settled = true;
        if (activeNativePorts.get(jobKey) === entry) activeNativePorts.delete(jobKey);
        port.disconnect();
        if ((!started && m.code === 'ARIA2C_NOT_FOUND') || m.fallback === true) {
          logExtensionEvent({
            source: 'download',
            event: 'fallback',
            tier: 'aria2c',
            reason: m.reason || 'aria2c-not-found',
            httpStatus: m.httpStatus ?? null,
            bytes: m.actualSize ?? null,
            contentLength: m.expectedSize ?? expectedSize ?? null,
            url,
            filename,
            message: m.message || null,
          });
          if (started && typeof onLateFallback === 'function') {
            Promise.resolve(onLateFallback(m)).catch(() => {});
          } else {
            onFallback();
          }
          resolve();
          return;
        }
        logExtensionEvent({
          source: 'download',
          event: 'error',
          tier: 'aria2c',
          httpStatus: m.httpStatus ?? null,
          reason: m.reason || null,
          url,
          filename,
          message: m.message || 'aria2c download failed',
        });
        setNativeJob(jobKey, {
          status: 'error',
          tier: 'aria2c',
          reason: m.reason || null,
          httpStatus: m.httpStatus ?? null,
          logPath: m.logPath || null,
          logTail: m.logTail || null,
          message: m.message || t('errDownloadFailed', undefined, 'Download failed'),
        });
        resolve();
      }
    });

    port.onDisconnect.addListener(() => {
      const err = chrome.runtime.lastError?.message || '';
      if (activeNativePorts.get(jobKey) === entry) activeNativePorts.delete(jobKey);
      if (entry.cancelled || entry.settled) {
        resolve();
        return;
      }
      if (!started) {
        onFallback();
        resolve();
        return;
      }
      setNativeJob(jobKey, {
        status: 'error',
        tier: 'aria2c',
        message: err || t('errNativeDisconnected', undefined, 'Native host disconnected unexpectedly.'),
      });
      resolve();
    });

    port.postMessage({
      action: 'aria2c',
      censorMode,
      censorDomains: censorLogDomains,
      url,
      referer,
      userAgent,
      cookie,
      filename,
      kind: kind || 'mp4',
      expectedSize: expectedSize ?? null,
    });
  });
}

async function runTier2OrTier3({ jobKey, url, headers, safeName, kind }) {
  await setNativeJob(jobKey, { status: 'probing' });
  await applyHeaders(headers || {});
  const referer = headers?.Referer || headers?.referer || '';
  let probe = { supportsRanges: false, totalBytes: null, status: null, finalUrl: url, contentType: null, contentLength: null };
  try {
    probe = await probeRangeSupport(url, { referer });
  } catch (err) {
    probe = { supportsRanges: false, totalBytes: null, status: null, finalUrl: url, contentType: null, contentLength: null, reason: String(err?.message || err) };
  }

  const decision = decideMp4Strategy({
    mode: 'browser',
    rangeSupported: !!(probe.supportsRanges && probe.totalBytes > 0),
    filePickerSupported: true,
  });

  logExtensionEvent({
    source: 'bg',
    event: 'range-probe',
    tier: probe.reason === 'non-media-content' ? 'Range' : (decision.tier === 'browser-mt' ? 'Range' : 'chrome.downloads'),
    httpStatus: probe.status ?? null,
    reason: probe.reason || null,
    contentType: probe.contentType || null,
    contentLength: probe.contentLength ?? null,
    bytes: probe.totalBytes ?? null,
    hasReferer: !!referer,
    url,
    finalUrl: probe.finalUrl || url,
    filename: safeName,
  });

  if (probe.reason === 'non-media-content') {
    const msg = `Server returned non-media content (${probe.contentType || 'unknown'}${probe.status ? `, HTTP ${probe.status}` : ''})`;
    logExtensionEvent({
      source: 'download',
      event: 'error',
      tier: 'Range',
      httpStatus: probe.status ?? null,
      reason: 'non-media-content',
      contentType: probe.contentType || null,
      contentLength: probe.contentLength ?? null,
      url,
      finalUrl: probe.finalUrl || url,
      filename: safeName,
      message: msg,
    });
    await setNativeJob(jobKey, {
      status: 'error',
      tier: 'Range',
      reason: 'non-media-content',
      httpStatus: probe.status ?? null,
      message: msg,
    });
    return;
  }

  if (decision.tier === 'browser-mt') {
    await chrome.storage.session.set({
      [`mt-job:${jobKey}`]: {
        jobKey,
        url,
        headers: headers || {},
        filename: safeName,
        kind: kind || 'mp4',
        contentType: probe.contentType || null,
        totalBytes: probe.totalBytes,
      },
    });
    await setNativeJob(jobKey, { status: 'starting', tier: 'browser-mt' });
    const win = await chrome.windows.create({
      url: chrome.runtime.getURL(`transfer.html?job=${encodeURIComponent(jobKey)}`),
      type: 'popup',
      width: 460,
      height: 270,
    });
    if (win?.id != null) {
      const store = await chrome.storage.session.get('mt-windows');
      const map = { ...(store['mt-windows'] || {}), [String(win.id)]: jobKey };
      await chrome.storage.session.set({ 'mt-windows': map });
    }
    return;
  }

  logExtensionEvent({
    source: 'bg',
    event: 'fallback-standard',
    tier: 'chrome.downloads',
    httpStatus: probe.status ?? null,
    reason: probe.reason || 'no-range-support',
    contentType: probe.contentType || null,
    contentLength: probe.contentLength ?? null,
    bytes: probe.totalBytes ?? null,
    url,
    finalUrl: probe.finalUrl || url,
    filename: safeName,
  });
  await startStandardDirectDownload({ url, filename: safeName, headers });
  await setNativeJob(jobKey, {
    status: 'completed',
    tier: 'standard',
    fallback: true,
    filename: safeName,
  });
}

async function startMp4Cascade({ tabId = null, url, headers: rawHeaders, referer: rawReferer, filename, kind, expectedSize, mode: overrideMode }) {
  const jobKey = makeNativeJobKey(url, 'mp4');
  const safeName = sanitizeMp4Filename(filename, kind || 'mp4');
  const headers = { ...(rawHeaders || {}) };
  if (!headers.Referer && !headers.referer && rawReferer) headers.Referer = rawReferer;
  const prev = activeNativePorts.get(jobKey);
  if (prev) {
    prev.cancelled = true;
    prev.settled = true;
    activeNativePorts.delete(jobKey);
    try { prev.port.disconnect(); } catch {}
  }

  const stored = await chrome.storage.local.get('mp4DownloadMode');
  const mode = normalizeMp4Mode(overrideMode ?? stored.mp4DownloadMode);

  if (mode === 'standard') {
    const referer = headers?.Referer || headers?.referer || '';
    await applyHeaders(headers || {});
    let probe = null;
    try {
      probe = await probeRangeSupport(url, { referer });
    } catch { /* ignore probe failure in manual mode */ }
    if (probe?.reason === 'non-media-content') {
      const msg = `Server returned non-media content (${probe.contentType || 'unknown'}${probe.status ? `, HTTP ${probe.status}` : ''})`;
      logExtensionEvent({
        source: 'download',
        event: 'error',
        tier: 'chrome.downloads',
        httpStatus: probe.status ?? null,
        reason: 'non-media-content',
        contentType: probe.contentType || null,
        hasReferer: !!referer,
        url,
        filename: safeName,
        message: msg,
      });
      await setNativeJob(jobKey, { status: 'error', tier: 'standard', reason: 'non-media-content', httpStatus: probe.status ?? null, message: msg });
      return;
    }
    logExtensionEvent({ source: 'download', event: 'started', tier: 'chrome.downloads', hasReferer: !!referer, url, filename: safeName });
    await startStandardDirectDownload({ url, filename: safeName, headers });
    logExtensionEvent({ source: 'download', event: 'completed', tier: 'chrome.downloads', status: 'ok', url, filename: safeName });
    await setNativeJob(jobKey, { status: 'completed', tier: 'standard', filename: safeName });
    return;
  }

  if (mode === 'auto') {
    await setNativeJob(jobKey, { status: 'probing' });
    const caps = await probeNativeCapabilities();
    if (caps.nativeAvailable && caps.aria2cAvailable) {
      await setNativeJob(jobKey, { status: 'starting', tier: 'aria2c' });
      const cookieInfo = await getCookieHeaderInfo(url, headers?.Referer || headers?.referer || '', tabId);
      let fellBack = false;
      let lateFallbackStarted = false;
      const runLateFallback = async (errMsg) => {
        if (lateFallbackStarted) return;
        lateFallbackStarted = true;
        try {
          await setNativeJob(jobKey, { status: 'probing', tier: 'browser-mt' });
          await runTier2OrTier3({ jobKey, url, headers, safeName, kind });
        } catch (err) {
          const msg = String(err?.message || err || errMsg?.message || t('errDownloadFailed', undefined, 'Download failed'));
          logExtensionEvent({ source: 'download', event: 'error', tier: 'Range', reason: 'fallback-failed', url, filename: safeName, message: msg });
          await setNativeJob(jobKey, {
            status: 'error',
            tier: 'aria2c',
            reason: errMsg?.reason || null,
            httpStatus: errMsg?.httpStatus ?? null,
            logPath: errMsg?.logPath || null,
            logTail: errMsg?.logTail || null,
            message: msg,
          });
        }
      };
      await launchNativeAria2c({
        jobKey,
        url,
        headers,
        filename: safeName,
        kind: kind || 'mp4',
        expectedSize: expectedSize ?? null,
        cookie: cookieInfo.header,
        cookieCount: cookieInfo.count,
        onFallback: () => { fellBack = true; },
        onLateFallback: runLateFallback,
      });
      if (!fellBack) return;
    }
  }

  await runTier2OrTier3({ jobKey, url, headers, safeName, kind });
}

async function runNativeJob({ jobKey, payload, tier }) {
  const prev = activeNativePorts.get(jobKey);
  if (prev) {
    prev.cancelled = true;
    prev.settled = true;
    activeNativePorts.delete(jobKey);
    try { prev.port.disconnect(); } catch {}
  }
  await setNativeJob(jobKey, { status: 'starting', tier });
  let port;
  try {
    port = chrome.runtime.connectNative(NATIVE_HOST);
  } catch (e) {
    await setNativeJob(jobKey, { status: 'error', tier, notInstalled: true, message: String(e?.message || e) });
    return;
  }
  const entry = { port, settled: false, cancelled: false };
  activeNativePorts.set(jobKey, entry);

  port.onMessage.addListener((m) => {
    if (entry.cancelled || entry.settled) return;
    const activeTier = m.tier || tier;
    const targetUrl = payload?.url || payload?.videoUrl || payload?.muxedUrl || '';
    if (m?.status === 'started') {
      logExtensionEvent({ source: 'download', event: 'started', tier: activeTier, url: targetUrl, filename: payload?.filename || null });
      setNativeJob(jobKey, { status: 'progress', tier: activeTier });
    } else if (m?.status === 'progress') {
      setNativeJob(jobKey, {
        status: 'progress',
        tier: activeTier,
        percent: m.percent || null,
        eta: m.eta || null,
        speed: m.speed || null,
      });
    } else if (m?.status === 'merging') {
      setNativeJob(jobKey, { status: 'merging', tier: activeTier, percent: '100%' });
    } else if (m?.status === 'completed') {
      entry.settled = true;
      if (activeNativePorts.get(jobKey) === entry) activeNativePorts.delete(jobKey);
      logExtensionEvent({
        source: 'download',
        event: 'completed',
        tier: activeTier,
        status: m.alreadyExists ? 'exists' : 'ok',
        url: targetUrl,
        filename: m.filename || payload?.filename || null,
      });
      setNativeJob(jobKey, {
        status: 'completed',
        tier: activeTier,
        filename: m.filename || null,
        alreadyExists: !!m.alreadyExists,
      });
      port.disconnect();
    } else if (m?.status === 'error') {
      entry.settled = true;
      if (activeNativePorts.get(jobKey) === entry) activeNativePorts.delete(jobKey);
      logExtensionEvent({
        source: 'download',
        event: 'error',
        tier: activeTier,
        httpStatus: m.httpStatus ?? null,
        reason: m.reason || null,
        url: targetUrl,
        filename: payload?.filename || null,
        message: m.message || 'Download failed',
      });
      setNativeJob(jobKey, {
        status: 'error',
        tier: activeTier,
        reason: m.reason || null,
        httpStatus: m.httpStatus ?? null,
        logPath: m.logPath || null,
        logTail: m.logTail || null,
        message: m.message || t('errDownloadFailed', undefined, 'Download failed'),
      });
      port.disconnect();
    }
  });
  port.onDisconnect.addListener(() => {
    const err = chrome.runtime.lastError?.message || '';
    if (activeNativePorts.get(jobKey) === entry) activeNativePorts.delete(jobKey);
    if (entry.cancelled || entry.settled) return;
    const notInstalled = /not found|forbidden|not installed/i.test(err);
    logExtensionEvent({
      source: 'download',
      event: 'error',
      tier,
      reason: notInstalled ? 'native-not-installed' : 'native-disconnected',
      url: payload?.url || payload?.videoUrl || payload?.muxedUrl || '',
      message: err || 'Native host disconnected unexpectedly.',
    });
    setNativeJob(jobKey, {
      status: 'error',
      tier,
      notInstalled,
      message: err || t('errNativeDisconnected', undefined, 'Native host disconnected unexpectedly.'),
    });
  });
  port.postMessage(payload);
}

async function startMetaDownload({ tabId = null, streamId, tracks, mode, filename, headers, tabUrl }) {
  const m = mode === 'video' || mode === 'audio' ? mode : 'av';
  const jobKey = makeMetaJobKey(streamId, m);
  const referer = metaReferer(tabUrl || headers?.Referer || '');
  const userAgent = headers?.['User-Agent'] || navigator.userAgent || '';
  const sampleUrl = tracks?.video || tracks?.muxed || tracks?.audio || '';
  const cookie = sampleUrl ? await getCookieHeader(sampleUrl, referer, tabId) : '';
  await runNativeJob({
    jobKey,
    tier: 'meta',
    payload: {
      action: 'meta',
    censorMode,
    censorDomains: censorLogDomains,
      videoUrl: tracks?.video || '',
      audioUrl: tracks?.audio || '',
      muxedUrl: tracks?.muxed || '',
      referer,
      userAgent,
      cookie,
      filename: filename || 'meta-video.mp4',
      mode: m,
    },
  });
}

const LOG_BUFFER_KEY = 'log-buffer';
const LOG_BUFFER_MAX = 100;
const CENSOR_DOMAINS_KEY = 'censorLogDomains';
const CENSOR_MODE_KEY = 'censorMode';
const normalizeCensorMode = (val, legacyBool) => {
  if (val === 'off' || val === 'basic' || val === 'max') return val;
  if (typeof legacyBool === 'boolean') return legacyBool ? 'basic' : 'off';
  return 'basic';
};
let censorMode = 'basic';
let censorLogDomains = true;
const setCensorState = (mode) => {
  censorMode = mode;
  censorLogDomains = mode !== 'off';
};
let logBuffer = [];
let sessionDividerPending = true;
let flushingLogBuffer = false;

const censorModeReady = chrome.storage.local.get([CENSOR_MODE_KEY, CENSOR_DOMAINS_KEY]).then((res) => {
  setCensorState(normalizeCensorMode(res?.[CENSOR_MODE_KEY], res?.[CENSOR_DOMAINS_KEY]));
}).catch(() => {});
chrome.storage.onChanged?.addListener?.((changes, area) => {
  if (area !== 'local') return;
  if (changes?.[CENSOR_MODE_KEY]) {
    setCensorState(normalizeCensorMode(changes[CENSOR_MODE_KEY].newValue, changes?.[CENSOR_DOMAINS_KEY]?.newValue));
  } else if (changes?.[CENSOR_DOMAINS_KEY] && typeof changes[CENSOR_DOMAINS_KEY].newValue === 'boolean') {
    setCensorState(changes[CENSOR_DOMAINS_KEY].newValue ? 'basic' : 'off');
  }
});

function formatBufferedLogFallback(modeOverride) {
  const mode = modeOverride ? normalizeCensorMode(modeOverride) : censorMode;
  const redactBufferedUrl = (rawUrl) => {
    const s = String(rawUrl ?? '');
    if (!s) return '';
    if (mode === 'off') return s;
    if (mode === 'max') return '[REDACTED_URL]';
    const m = s.match(/^(https?:\/\/)([^/?#:]+)(:\d+)?/i);
    if (m && !/^(?:localhost|127\.0\.0\.1|\[::1\])$/i.test(m[2])) {
      return `${m[1]}[DOMAIN]${m[3] || ''}/[REDACTED]`;
    }
    return s;
  };
  const redactBufferedName = (name) => {
    const s = String(name ?? '').trim();
    if (!s || mode !== 'max') return s;
    const ext = s.match(/(\.[a-z0-9]{2,5})$/i);
    return ext ? `[REDACTED_FILE]${ext[1].toLowerCase()}` : '[REDACTED_FILE]';
  };
  return logBuffer.map((e) => {
    const bits = [e.ts, `[${e.source || 'ext'}]`, e.event || 'event'];
    if (e.tier) bits.push(`tier=${e.tier}`);
    if (e.httpStatus != null) bits.push(`http=${e.httpStatus}`);
    if (e.reason) bits.push(`reason=${e.reason}`);
    if (e.url) bits.push(`url=${redactBufferedUrl(e.url)}`);
    if (e.filename) bits.push(`filename=${redactBufferedName(e.filename)}`);
    if (e.message) bits.push(`message=${JSON.stringify(String(e.message))}`);
    return bits.join(' ');
  }).join('\n');
}

function bufferLogEntry(entry) {
  const stamped = { ts: new Date().toISOString(), ...(entry || {}) };
  logBuffer.push(stamped);
  if (logBuffer.length > LOG_BUFFER_MAX) {
    logBuffer = logBuffer.slice(-LOG_BUFFER_MAX);
  }
  chrome.storage.session.set({ [LOG_BUFFER_KEY]: logBuffer }).catch(() => {});
  return stamped;
}

async function sendSingleLogEvent(entry, newSession) {
  await censorModeReady;
  return new Promise((resolve) => {
    let port;
    let done = false;
    const finish = (ok, logPath = null) => {
      if (done) return;
      done = true;
      clearTimeout(timer);
      try { port?.disconnect(); } catch {}
      resolve({ ok, logPath });
    };
    const timer = setTimeout(() => finish(false), 2000);
    try {
      port = chrome.runtime.connectNative(NATIVE_HOST);
    } catch {
      finish(false);
      return;
    }
    port.onMessage.addListener((m) => {
      if (m?.logPath) {
        chrome.storage.session.set({ 'last-log-path': m.logPath }).catch(() => {});
      }
      finish(m?.status === 'ok', m?.logPath || null);
    });
    port.onDisconnect.addListener(() => finish(false));
    try {
      port.postMessage({ action: 'log-event', ...entry, censorMode, censorDomains: censorLogDomains, ...(newSession ? { newSession: true } : {}) });
    } catch {
      finish(false);
    }
  });
}

let needsLogReflush = false;

async function flushLogBuffer() {
  if (flushingLogBuffer) {
    needsLogReflush = true;
    return;
  }
  if (!logBuffer.length) return;
  flushingLogBuffer = true;
  try {
    do {
      needsLogReflush = false;
      while (logBuffer.length) {
        const next = logBuffer[0];
        const useDivider = sessionDividerPending;
        const res = await sendSingleLogEvent(next, useDivider);
        if (!res.ok) break;
        sessionDividerPending = false;
        logBuffer.shift();
      }
      chrome.storage.session.set({ [LOG_BUFFER_KEY]: logBuffer }).catch(() => {});
    } while (needsLogReflush && logBuffer.length);
  } finally {
    flushingLogBuffer = false;
  }
}

function logExtensionEvent(entry) {
  bufferLogEntry(entry);
  flushLogBuffer().catch(() => {});
}

async function readLog(path, overrideMode) {
  await censorModeReady;
  const activeMode = overrideMode ? normalizeCensorMode(overrideMode) : censorMode;
  await flushLogBuffer().catch(() => {});
  return new Promise((resolve) => {
    let port;
    let settled = false;
    const finish = (res) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      try { port?.disconnect(); } catch {}
      resolve(res);
    };
    const timer = setTimeout(() => finish({ ok: false, logTail: formatBufferedLogFallback(activeMode), error: 'Timeout' }), 2500);
    try {
      port = chrome.runtime.connectNative(NATIVE_HOST);
    } catch (e) {
      finish({ ok: false, logTail: formatBufferedLogFallback(activeMode), error: String(e?.message || e) });
      return;
    }
    port.onMessage.addListener((m) => {
      const tail = m?.logTail || formatBufferedLogFallback(activeMode);
      finish({ ok: m?.status === 'ok', logPath: m?.logPath || null, logTail: tail, error: m?.message });
    });
    port.onDisconnect.addListener(() => {
      finish({ ok: false, logTail: formatBufferedLogFallback(activeMode), error: chrome.runtime.lastError?.message || 'Disconnected' });
    });
    try {
      const payload = { action: 'read-log', censorMode: activeMode, censorDomains: activeMode !== 'off' };
      if (typeof path === 'string' && path.trim()) payload.path = path.trim();
      port.postMessage(payload);
    } catch (e) {
      finish({ ok: false, logTail: formatBufferedLogFallback(), error: String(e?.message || e) });
    }
  });
}

// Always-on session start marker buffered until native host is reachable.
chrome.storage.session.get(LOG_BUFFER_KEY).then((res) => {
  if (Array.isArray(res?.[LOG_BUFFER_KEY]) && res[LOG_BUFFER_KEY].length) {
    logBuffer = [...res[LOG_BUFFER_KEY], ...logBuffer].slice(-LOG_BUFFER_MAX);
  }
  logExtensionEvent({ source: 'sw', event: 'session-start', message: `StreamGrab v${chrome.runtime.getManifest?.().version || ''}`.trim() });
}).catch(() => {});

async function revealLog(path) {
  return new Promise((resolve) => {
    let port;
    let settled = false;
    const finish = (res) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      try { port?.disconnect(); } catch {}
      resolve(res);
    };
    const timer = setTimeout(() => finish({ ok: false, error: 'Timeout' }), 2500);
    try {
      port = chrome.runtime.connectNative(NATIVE_HOST);
    } catch (e) {
      finish({ ok: false, error: String(e?.message || e) });
      return;
    }
    port.onMessage.addListener((m) => {
      finish({ ok: m?.status === 'ok', logPath: m?.logPath || null, error: m?.message });
    });
    port.onDisconnect.addListener(() => {
      finish({ ok: false, error: chrome.runtime.lastError?.message || 'Disconnected' });
    });
    try {
      const payload = { action: 'reveal-log' };
      if (typeof path === 'string' && path.trim()) payload.path = path.trim();
      port.postMessage(payload);
    } catch (e) {
      finish({ ok: false, error: String(e?.message || e) });
    }
  });
}

async function clearLogs() {
  return new Promise((resolve) => {
    let port;
    let settled = false;
    const finish = (res) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      try { port?.disconnect(); } catch {}
      resolve(res);
    };
    const timer = setTimeout(() => finish({ ok: false, error: 'Timeout' }), 3000);
    try {
      port = chrome.runtime.connectNative(NATIVE_HOST);
    } catch (e) {
      finish({ ok: false, error: String(e?.message || e) });
      return;
    }
    port.onMessage.addListener((m) => {
      finish({ ok: m?.status === 'ok', deleted: Number(m?.deleted) || 0, error: m?.message });
    });
    port.onDisconnect.addListener(() => {
      finish({ ok: false, error: chrome.runtime.lastError?.message || 'Disconnected' });
    });
    try {
      port.postMessage({ action: 'clear-logs' });
    } catch (e) {
      finish({ ok: false, error: String(e?.message || e) });
    }
  });
}

async function startBlobDownload({ tabId, frameId, url, filename, jobKey }) {
  const key = jobKey || makeNativeJobKey(url, 'blob');
  if (typeof tabId !== 'number' || tabId < 0 || typeof url !== 'string' || !url.startsWith('blob:')) {
    await setNativeJob(key, { status: 'error', tier: 'blob', reason: 'blob-unavailable', message: 'Invalid blob: video target' });
    return;
  }
  await setNativeJob(key, { status: 'starting', tier: 'blob' });
  logExtensionEvent({ source: 'download', event: 'started', tier: 'blob', url, filename });
  try {
    const opts = typeof frameId === 'number' ? { frameId } : undefined;
    const res = await chrome.tabs.sendMessage(tabId, { type: 'sg-download-blob', url, filename }, opts);
    if (res?.ok) {
      logExtensionEvent({ source: 'download', event: 'completed', tier: 'blob', status: 'ok', url, filename: res.filename || filename });
      await setNativeJob(key, {
        status: 'completed',
        tier: 'blob',
        filename: res.filename || filename,
      });
    } else {
      await setNativeJob(key, {
        status: 'error',
        tier: 'blob',
        reason: res?.reason || 'blob-unavailable',
        message: res?.message || t('errBlobUnavailable', undefined, 'Could not read this blob: video from the tab.'),
      });
    }
  } catch (err) {
    await setNativeJob(key, {
      status: 'error',
      tier: 'blob',
      reason: 'blob-unavailable',
      message: String(err?.message || err),
    });
  }
}

const depJobKey = (dep) => `dep-job:${dep}`;
const setDepJob = (dep, state) => {
  const job = { ...state, updatedAt: Date.now() };
  chrome.runtime.sendMessage({ type: 'dep-job-update', dep, job }).catch(() => {});
  return chrome.storage.session.set({ [depJobKey(dep)]: job });
};

const BRIDGE_STATUS_KEY = 'bridge-status';
let inFlightBridgeCheck = null;

async function persistBridgeStatus(status) {
  await chrome.storage.session.set({ [BRIDGE_STATUS_KEY]: status }).catch(() => {});
  chrome.runtime.sendMessage({ type: 'bridge-status-update', status }).catch(() => {});
  return status;
}

async function runBridgeCheck() {
  if (inFlightBridgeCheck) return inFlightBridgeCheck;
  inFlightBridgeCheck = (async () => {
    await persistBridgeStatus({ checking: true, ok: null, checkedAt: Date.now() });
    const raw = await callNativeBridge({ action: 'bridge-check' });
    const checkedAt = Number(raw?.checked_at) || Date.now();
    const result = { ...raw, checking: false, checkedAt };
    await persistBridgeStatus(result);
    logExtensionEvent({
      source: 'bridge',
      event: 'bridge-check',
      status: result.ok ? 'connected' : 'disconnected',
      reason: result.code || null,
      message: result.ok ? (result.version ? `v${result.version}` : 'ok') : result.message,
    });
    return result;
  })();
  try {
    return await inFlightBridgeCheck;
  } finally {
    inFlightBridgeCheck = null;
  }
}

async function callNativeBridge(payload, timeoutMs = 5000) {
  return new Promise((resolve) => {
    let port;
    let settled = false;
    const finish = (res) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      try { port?.disconnect(); } catch {}
      resolve(res);
    };
    const timer = setTimeout(() => {
      finish({
        ok: false,
        code: 'TIMEOUT',
        checked_at: Date.now(),
        message: t('errNativeTimeout', undefined, 'Native host timed out while checking the bridge.'),
      });
    }, timeoutMs);
    try {
      port = chrome.runtime.connectNative(NATIVE_HOST);
    } catch (e) {
      finish({
        ok: false,
        code: 'NATIVE_NOT_INSTALLED',
        notInstalled: true,
        checked_at: Date.now(),
        message: String(e?.message || e),
      });
      return;
    }
    port.onMessage.addListener((m) => {
      const checkedAt = Number(m?.checked_at) || Date.now();
      if (m?.ok === true) {
        finish({ ...m, ok: true, checked_at: checkedAt });
      } else {
        finish({
          ...m,
          ok: false,
          checked_at: checkedAt,
          code: m?.code || 'LAUNCH_FAILED',
          message: m?.message || 'Bridge error',
        });
      }
    });
    port.onDisconnect.addListener(() => {
      const err = chrome.runtime.lastError?.message || '';
      const notInstalled = /not found|forbidden|not installed/i.test(err);
      finish({
        ok: false,
        code: notInstalled ? 'NATIVE_NOT_INSTALLED' : 'NATIVE_DISCONNECTED',
        notInstalled,
        checked_at: Date.now(),
        message: err || t('errNativeDisconnected', undefined, 'Native host disconnected unexpectedly.'),
      });
    });
    try {
      port.postMessage(payload);
    } catch (e) {
      finish({
        ok: false,
        code: 'NATIVE_DISCONNECTED',
        checked_at: Date.now(),
        message: String(e?.message || e),
      });
    }
  });
}

async function checkNativeDeps() {
  return new Promise((resolve) => {
    let port;
    let settled = false;
    const finish = (res) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      try { port?.disconnect(); } catch {}
      resolve(res);
    };
    const timer = setTimeout(() => finish({ ok: false, error: 'Timeout' }), 20000);
    try {
      port = chrome.runtime.connectNative(NATIVE_HOST);
    } catch (e) {
      finish({ ok: false, notInstalled: true, error: String(e?.message || e) });
      return;
    }
    port.onMessage.addListener((m) => {
      if (m?.status === 'deps') {
        finish({ ok: true, winget: !!m.winget, deps: m.deps });
      } else {
        finish({ ok: false, error: m?.message || 'Unexpected host response' });
      }
    });
    port.onDisconnect.addListener(() => {
      const err = chrome.runtime.lastError?.message || '';
      const notInstalled = /not found|forbidden|not installed/i.test(err);
      finish({ ok: false, notInstalled, error: err || 'Disconnected' });
    });
    try {
      port.postMessage({ action: 'deps-check' });
    } catch (e) {
      finish({ ok: false, error: String(e?.message || e) });
    }
  });
}

async function checkNativeDepsUpdates() {
  return new Promise((resolve) => {
    let port;
    let settled = false;
    const finish = (res) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      try { port?.disconnect(); } catch {}
      resolve(res);
    };
    const timer = setTimeout(() => finish({ ok: false, error: 'Timeout' }), 20000);
    try {
      port = chrome.runtime.connectNative(NATIVE_HOST);
    } catch (e) {
      finish({ ok: false, notInstalled: true, error: String(e?.message || e) });
      return;
    }
    port.onMessage.addListener((m) => {
      if (m?.status === 'deps-updates') {
        finish({ ok: true, updates: m.updates || {} });
      } else {
        finish({ ok: false, error: m?.message || 'Unexpected host response' });
      }
    });
    port.onDisconnect.addListener(() => {
      const err = chrome.runtime.lastError?.message || '';
      const notInstalled = /not found|forbidden|not installed/i.test(err);
      finish({ ok: false, notInstalled, error: err || 'Disconnected' });
    });
    try {
      port.postMessage({ action: 'deps-check-updates' });
    } catch (e) {
      finish({ ok: false, error: String(e?.message || e) });
    }
  });
}

async function manageNativeDep({ dep, op }) {
  if (typeof dep !== 'string' || (op !== 'install' && op !== 'update')) return;
  const jobKey = `dep::${dep}`;
  if (activeNativePorts.has(jobKey)) return;
  await setDepJob(dep, { status: 'running', op });
  let port;
  try {
    port = chrome.runtime.connectNative(NATIVE_HOST);
  } catch (e) {
    await setDepJob(dep, { status: 'error', op, notInstalled: true, message: String(e?.message || e) });
    return;
  }
  const entry = { port, settled: false, cancelled: false };
  activeNativePorts.set(jobKey, entry);

  port.onMessage.addListener((m) => {
    if (entry.cancelled || entry.settled) return;
    if (m?.status === 'started') {
      setDepJob(dep, { status: 'running', op });
    } else if (m?.status === 'completed') {
      entry.settled = true;
      if (activeNativePorts.get(jobKey) === entry) activeNativePorts.delete(jobKey);
      setDepJob(dep, {
        status: 'completed',
        op,
        upToDate: !!m.upToDate,
        installed: !!m.installed,
        version: m.version || null,
        package_id: m.package_id || null,
      });
      port.disconnect();
    } else if (m?.status === 'error') {
      entry.settled = true;
      if (activeNativePorts.get(jobKey) === entry) activeNativePorts.delete(jobKey);
      setDepJob(dep, {
        status: 'error',
        op,
        reason: m.reason || null,
        message: m.message || t('errDownloadFailed', undefined, 'Download failed'),
      });
      port.disconnect();
    }
  });
  port.onDisconnect.addListener(() => {
    const err = chrome.runtime.lastError?.message || '';
    if (activeNativePorts.get(jobKey) === entry) activeNativePorts.delete(jobKey);
    if (entry.cancelled || entry.settled) return;
    const notInstalled = /not found|forbidden|not installed/i.test(err);
    setDepJob(dep, {
      status: 'error',
      op,
      notInstalled,
      message: err || t('errNativeDisconnected', undefined, 'Native host disconnected unexpectedly.'),
    });
  });
  port.postMessage({ action: 'deps-manage', dep, op });
}

async function cancelNativeDownload({ url, quality, jobKey: rawKey }) {
  const jobKey = rawKey || makeNativeJobKey(url, quality);
  const entry = activeNativePorts.get(jobKey);
  if (entry) {
    entry.cancelled = true;
    entry.settled = true;
    activeNativePorts.delete(jobKey);
    try { entry.port.disconnect(); } catch {}
  }
  chrome.runtime.sendMessage({ type: 'mt-cancel', jobKey }).catch(() => {});
  await setNativeJob(jobKey, { status: 'cancelled' });
}

chrome.runtime.onMessage.addListener((msg, sender, sendResponse) => {
  (async () => {
    switch (msg.type) {
      case 'content-found': {
        if (sender.tab?.id != null) {
          const tabUrl = sender.tab.url ?? sender.url; // top-level page, even when reported from an iframe
          const hdrs = tabUrl ? { Referer: tabUrl } : {};
          const items = msg.items ?? (msg.urls ?? []).map((url) => ({ url, fromVideoElement: false }));
          for (const item of items) {
            const rt = isTikTokVideoUrl(item.url) ? 'main_frame' : (item.fromVideoElement ? undefined : 'sub_frame');
            const manifestKind = detectManifestKind(item.url, null, rt);
            if (manifestKind) {
              addStream(sender.tab.id, item.url, hdrs, msg.title, manifestKind, { tabUrl });
            } else if (item.fromVideoElement) {
              const progKind = detectProgressiveExtension(item.url);
              if (progKind && !isFragmentedMediaUrl(item.url)) {
                addStream(sender.tab.id, item.url, hdrs, msg.title, progKind, { tabUrl });
              }
            }
          }
        }
        return sendResponse({ ok: true });
      }
      case 'blob-found': {
        if (sender.tab?.id != null && Array.isArray(msg.items)) {
          const tabUrl = sender.tab.url ?? sender.url;
          if (isTikTokVideoUrl(tabUrl) || isMetaPageUrl(tabUrl) || isYouTubePageUrl(tabUrl)) return sendResponse({ ok: true });
          for (const item of msg.items) {
            if (typeof item?.url !== 'string' || !item.url.startsWith('blob:')) continue;
            addStream(sender.tab.id, item.url, {}, msg.title, 'blob', {
              tabUrl,
              frameId: sender.frameId,
              width: item.width ?? null,
              height: item.height ?? null,
              duration: item.duration ?? null,
              blobPreferred: !!item.blobPreferred,
            });
          }
        }
        return sendResponse({ ok: true });
      }
      case 'blob-download':
        await startBlobDownload(msg);
        return sendResponse({ ok: true });
      case 'download-tab-blob': {
        // Attempt chrome.downloads directly on the tab's temporary object URL;
        // if Chromium rejects cross-partition blob: URLs, content.js falls back to <a download>.
        if (typeof msg.blobUrl !== 'string' || !msg.blobUrl.startsWith('blob:')) {
          return sendResponse({ ok: false, error: 'Invalid blob URL' });
        }
        try {
          const id = await chrome.downloads.download({
            url: msg.blobUrl,
            filename: sanitizeFilename(msg.filename || 'video.mp4'),
            saveAs: false,
          });
          if (sender.tab?.id != null) {
            tabBlobByDownload.set(id, { tabId: sender.tab.id, frameId: sender.frameId, blobUrl: msg.blobUrl });
          }
          return sendResponse({ ok: true, downloadId: id });
        } catch (err) {
          return sendResponse({ ok: false, error: String(err?.message || err) });
        }
      }
      case 'probe-native':
        return sendResponse(await probeNativeCapabilities());
      case 'ytsniper-bridge-check':
        return sendResponse(await runBridgeCheck());
      case 'ytsniper-bridge-status': {
        const stored = await chrome.storage.session.get(BRIDGE_STATUS_KEY);
        return sendResponse(stored[BRIDGE_STATUS_KEY] ?? null);
      }
      case 'ytsniper-launch': {
        const launchRes = await callNativeBridge({ action: 'bridge-launch', url: msg.url });
        logExtensionEvent({
          source: 'bridge',
          event: 'bridge-launch',
          status: launchRes?.ok ? 'ok' : 'error',
          reason: launchRes?.code || null,
          url: msg.url,
          message: launchRes?.ok ? 'launched' : launchRes?.message,
        });
        if (!launchRes?.ok && ['NATIVE_NOT_INSTALLED', 'NATIVE_DISCONNECTED', 'TIMEOUT', 'BRIDGE_MISSING', 'BRIDGE_INVALID', 'EXE_NOT_FOUND', 'STREAMGRAB_OUTDATED', 'YTSNIPER_OUTDATED', 'BRIDGE_INCOMPATIBLE'].includes(launchRes?.code)) {
          await persistBridgeStatus({ ...launchRes, checking: false, checkedAt: Number(launchRes?.checked_at) || Date.now() });
        }
        return sendResponse(launchRes);
      }
      case 'yt-badge-sync':
        await syncYouTubeBadge(msg.tabId ?? sender.tab?.id, msg.url ?? sender.tab?.url ?? '', msg.count ?? null);
        return sendResponse({ ok: true });
      case 'deps-check':
        return sendResponse(await checkNativeDeps());
      case 'deps-check-updates':
        return sendResponse(await checkNativeDepsUpdates());
      case 'deps-manage':
        await manageNativeDep(msg);
        return sendResponse({ ok: true });
      case 'native-download':
        await startNativeDownload(msg);
        return sendResponse({ ok: true });
      case 'meta-download':
        await startMetaDownload(msg);
        return sendResponse({ ok: true });
      case 'reveal-log':
        return sendResponse(await revealLog(msg.path));
      case 'rescan-tab': {
        const targetTabId = msg.tabId ?? sender.tab?.id;
        if (typeof targetTabId !== 'number' || targetTabId < 0) {
          return sendResponse({ ok: false, streams: [] });
        }
        try {
          await chrome.tabs.sendMessage(targetTabId, { type: 'sg-rescan' });
        } catch { /* content script may be unavailable on restricted pages */ }
        await new Promise((r) => setTimeout(r, 150));
        const res = await chrome.storage.session.get(`streams:${targetTabId}`);
        return sendResponse({ ok: true, streams: res[`streams:${targetTabId}`] ?? [] });
      }
      case 'read-log':
        return sendResponse(await readLog(msg.path, msg.censorMode));
      case 'clear-logs':
        return sendResponse(await clearLogs());
      case 'log-event':
        logExtensionEvent(msg.entry || {});
        return sendResponse({ ok: true });
      case 'native-cancel':
      case 'mp4-cancel':
        await cancelNativeDownload(msg);
        return sendResponse({ ok: true });
      case 'mp4-download':
        await startMp4Cascade(msg);
        return sendResponse({ ok: true });
      case 'mt-job-update':
        await setNativeJob(msg.jobKey, msg.state);
        if (msg.state?.status === 'completed' || msg.state?.status === 'error' || msg.state?.status === 'cancelled') {
          logExtensionEvent({
            source: 'transfer',
            event: msg.state.status,
            tier: msg.state.tier || 'Range',
            filename: msg.state.filename || null,
            message: msg.state.message || null,
          });
        }
        return sendResponse({ ok: true });
      case 'mp4-fallback-standard':
        logExtensionEvent({ source: 'download', event: 'fallback-standard', tier: 'chrome.downloads', url: msg.url, filename: msg.filename });
        await startStandardDirectDownload({ url: msg.url, filename: msg.filename, headers: msg.headers });
        logExtensionEvent({ source: 'download', event: 'completed', tier: 'chrome.downloads', status: 'ok', url: msg.url, filename: msg.filename });
        await setNativeJob(msg.jobKey, { status: 'completed', tier: 'standard', fallback: true, filename: msg.filename });
        return sendResponse({ ok: true });
      case 'apply-headers':
        await applyHeaders(msg.headers, msg.tabId ?? sender.tab?.id);
        return sendResponse({ ok: true });
      case 'start-hls': {
        await applyHeaders(msg.job.headers);
        await ensureOffscreen();
        const { headers, ...job } = msg.job;
        const status = {
          jobId: job.jobId,
          streamId: job.streamId,
          label: job.label,
          status: 'running',
          done: 0,
          total: 0,
          bytes: 0,
        };
        await chrome.storage.session.set({ [`job:${job.streamId}`]: status });
        chrome.runtime.sendMessage({ type: 'offscreen-hls', job }).catch(() => {});
        return sendResponse({ ok: true });
      }
      case 'job-update':
        await chrome.storage.session.set({ [`job:${msg.job.streamId}`]: msg.job });
        return sendResponse({ ok: true });
      case 'save-blob': {
        const id = await chrome.downloads.download({
          url: msg.blobUrl,
          filename: sanitizeFilename(msg.filename),
          saveAs: true,
        });
        blobByDownload.set(id, msg.blobUrl);
        return sendResponse({ ok: true });
      }
      case 'download-direct':
        await applyHeaders(msg.headers);
        await chrome.downloads.download({
          url: msg.url,
          filename: sanitizeFilename(msg.filename),
          saveAs: true,
        });
        return sendResponse({ ok: true });
    }
  })().catch((e) => sendResponse({ ok: false, error: String(e) }));
  return true;
});

chrome.windows?.onRemoved?.addListener?.(async (windowId) => {
  try {
    const store = await chrome.storage.session.get('mt-windows');
    const map = { ...(store['mt-windows'] || {}) };
    const key = String(windowId);
    const jobKey = map[key];
    if (!jobKey) return;
    delete map[key];
    await chrome.storage.session.set({ 'mt-windows': map });
    const jobStateRes = await chrome.storage.session.get(`native-job:${jobKey}`);
    const st = jobStateRes[`native-job:${jobKey}`]?.status;
    if (st === 'starting' || st === 'probing' || st === 'progress' || st === 'downloading') {
      logExtensionEvent({ source: 'transfer', event: 'cancelled', tier: 'Range', reason: 'window-closed', message: jobKey });
      await setNativeJob(jobKey, { status: 'cancelled', tier: 'browser-mt' });
    }
    await chrome.storage.session.remove(`mt-job:${jobKey}`).catch(() => {});
  } catch { /* ignore */ }
});
