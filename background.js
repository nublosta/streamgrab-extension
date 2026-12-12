import {
  buildDedupeKey,
  detectManifestKind,
  detectProgressiveExtension,
  evaluateProgressiveMedia,
  isFragmentedMediaUrl,
  isManifestKind,
  isVimeoCdnJsonUrl,
  makeNativeJobKey,
  normalizeQuality,
} from './stream-filters.js';

const RULE_ID = 1;
const streamsKey = (tabId) => `streams:${tabId}`;
const pendingHeaders = new Map(); // requestId -> captured request headers

async function loadStreams(tabId) {
  const key = streamsKey(tabId);
  return (await chrome.storage.session.get(key))[key] ?? [];
}

// Serialize storage writes so concurrent requests don't clobber each other.
let queue = Promise.resolve();

function addStream(tabId, url, headers = {}, pageTitle, kind, extra = {}) {
  if (!url || !kind || tabId == null || tabId < 0) return;
  const dedupeKey = buildDedupeKey(url, kind);
  queue = queue
    .then(async () => {
      let list = await loadStreams(tabId);
      // A Vimeo Player URL supersedes raw vimeocdn playlist.json/master.json manifests.
      if (kind === 'vimeo' && isVimeoCdnJsonUrl(url) && list.some((s) => s.kind === 'vimeo-player')) return;
      if (kind === 'vimeo-player') {
        list = list.filter((s) => !(s.kind === 'vimeo' && isVimeoCdnJsonUrl(s.url)));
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
        if (pageTitle) existing.pageTitle = pageTitle;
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
          detectedAt: Date.now(),
          ...(pageTitle ? { pageTitle } : {}),
        });
      }
      await chrome.storage.session.set({ [streamsKey(tabId)]: list });
      chrome.action.setBadgeText({ tabId, text: String(list.length) });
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

chrome.tabs.onUpdated.addListener((tabId, changeInfo) => {
  if (changeInfo.status === 'loading' && changeInfo.url) {
    chrome.storage.session.remove(streamsKey(tabId));
    chrome.action.setBadgeText({ tabId, text: '' });
  }
});
chrome.tabs.onRemoved.addListener((tabId) => chrome.storage.session.remove(streamsKey(tabId)));

async function applyHeaders(headers) {
  const requestHeaders = Object.entries(headers)
    .filter(([, v]) => !!v)
    .map(([header, value]) => ({
      header,
      operation: chrome.declarativeNetRequest.HeaderOperation.SET,
      value,
    }));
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
              tabIds: [chrome.tabs.TAB_ID_NONE],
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
chrome.downloads.onChanged.addListener((delta) => {
  if (delta.state && delta.state.current !== 'in_progress' && blobByDownload.has(delta.id)) {
    const blobUrl = blobByDownload.get(delta.id);
    blobByDownload.delete(delta.id);
    chrome.runtime.sendMessage({ type: 'revoke', blobUrl }).catch(() => {});
  }
});

const sanitizeFilename = (name) => name.replace(/[\\/:*?"<>|]+/g, '_').slice(0, 120);

const NATIVE_HOST = 'com.streamgrab.host';
const nativeJobKey = (jobKey) => `native-job:${jobKey}`;
const activeNativePorts = new Map(); // jobKey -> { port, settled, cancelled }

const setNativeJob = (jobKey, state) => {
  const job = { ...state, updatedAt: Date.now() };
  chrome.runtime.sendMessage({ type: 'native-job-update', jobKey, job }).catch(() => {});
  return chrome.storage.session.set({ [nativeJobKey(jobKey)]: job });
};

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
      setNativeJob(jobKey, { status: 'error', message: m.message || 'Download failed' });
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
      message: err || 'Native host disconnected unexpectedly.',
    });
  });
  port.postMessage({ url, referer: referer || '', quality: q });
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
            const manifestKind = detectManifestKind(item.url, null, item.fromVideoElement ? undefined : 'sub_frame');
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
      case 'native-download':
        await startNativeDownload(msg);
        return sendResponse({ ok: true });
      case 'native-cancel':
        await cancelNativeDownload(msg);
        return sendResponse({ ok: true });
      case 'apply-headers':
        await applyHeaders(msg.headers);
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
