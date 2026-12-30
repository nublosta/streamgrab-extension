// Classic content script (no import/export). Reports stream manifests and genuine progressive files.
(() => {
  const MANIFEST_RE = /(?:\.(?:m3u8|mpd)|(?:^|\/)(?:master|playlist)\.json)(\?|#|$)/i;
  const PROGRESSIVE_RE = /\.(?:mp4|webm)(\?|#|$)/i;

  const isFragmented = (url) => {
    let u;
    try { u = new URL(url); } catch { return false; }
    const p = u.pathname;
    const host = u.hostname.toLowerCase();
    if (/\.(m4s|ts|m4v|m4a|aac|cmfv|cmfa|mp4s|key|vtt|srt)$/i.test(p)) return true;
    if (/\brange=/i.test(url) || /[?&](?:range|bytestart|byteend|sq|seg|segment|chunk|frag)=/i.test(u.search)) return true;
    if (/\/(?:sep|parcel|segment|segments|chunk|chunks|frag|frags|chop|remux)(?:\/|[-_.\d]|$)/i.test(p)) return true;
    if (/(?:^|\/)(?:init|seg|segment|chunk|frag|part)[-_.]?\d*\.(?:mp4|webm)$/i.test(p)) return true;
    if (/(?:^|\.)vod-adaptive[^.]*\.(?:vimeocdn\.com|akamaized\.net)$/i.test(host)) return true;
    if (/(?:^|\.)skyfire\.vimeocdn\.com$/i.test(host)) return true;
    return false;
  };

  const isVimeoPlayer = (url) => {
    try {
      const u = new URL(url);
      return u.hostname.toLowerCase() === 'player.vimeo.com' && /^\/video\/\d+\/?$/.test(u.pathname);
    } catch { return false; }
  };

  const TIKTOK_VIDEO_RE = /^https:\/\/(?:www\.)?tiktok\.com\/@[^/]+\/video\/\d+(?:\/|[?#]|$)/i;
  const isTikTokVideo = (url) => TIKTOK_VIDEO_RE.test(String(url || ''));

  const META_PAGE_HOST_RE = /(?:^|\.)(?:threads\.(?:com|net)|instagram\.com|facebook\.com|fb\.com)$/i;
  const isMetaPage = (url) => {
    try { return META_PAGE_HOST_RE.test(new URL(url).hostname); } catch { return false; }
  };

  const YT_PAGE_HOST_RE = /(?:^|\.)(?:youtube(?:-nocookie)?\.com|youtu\.be)$/i;
  let lastYtSig = '';
  let ytCountTimer = null;

  function countYouTubeDurationBadges() {
    const root = document.querySelector('ytd-page-manager') || document;
    const nodes = root.querySelectorAll('badge-shape.ytBadgeShapeThumbnailBadge');
    let count = 0;
    for (const el of nodes) {
      if (el.closest('[hidden]') || !el.getClientRects().length) continue;
      const text = (el.querySelector('.ytBadgeShapeText')?.textContent || el.textContent || '').trim();
      if (/^\d{1,3}(?::\d{2}){1,2}$/.test(text)) count++;
    }
    return count;
  }

  function reportYtCount() {
    if (window !== window.top || !YT_PAGE_HOST_RE.test(location.hostname)) return;
    if (!chrome?.runtime?.id || typeof chrome.runtime.sendMessage !== 'function') return;
    const count = countYouTubeDurationBadges();
    const sig = `${location.href}|${count}`;
    if (sig === lastYtSig) return;
    lastYtSig = sig;
    try {
      chrome.runtime.sendMessage({ type: 'yt-badge-sync', url: location.href, count }).catch(() => {});
    } catch (_) { /* ignore invalidated extension context */ }
  }

  function scheduleYtCountReport() {
    if (window !== window.top || !YT_PAGE_HOST_RE.test(location.hostname)) return;
    if (ytCountTimer) clearTimeout(ytCountTimer);
    ytCountTimer = setTimeout(reportYtCount, 300);
  }

  const seen = new Set();
  const seenBlobs = new Map(); // blobUrl -> last signature string
  const pendingObjectUrls = new Map(); // objUrl -> revoke timer id

  function scheduleRevoke(objUrl, delayMs = 45_000) {
    if (!objUrl) return;
    if (pendingObjectUrls.has(objUrl)) clearTimeout(pendingObjectUrls.get(objUrl));
    const id = setTimeout(() => {
      pendingObjectUrls.delete(objUrl);
      try { URL.revokeObjectURL(objUrl); } catch { /* ignore */ }
    }, delayMs);
    pendingObjectUrls.set(objUrl, id);
  }

  function revokeNow(objUrl) {
    if (!objUrl) return;
    if (pendingObjectUrls.has(objUrl)) {
      clearTimeout(pendingObjectUrls.get(objUrl));
      pendingObjectUrls.delete(objUrl);
    }
    try { URL.revokeObjectURL(objUrl); } catch { /* ignore */ }
  }

  window.addEventListener('pagehide', () => {
    for (const [objUrl, id] of pendingObjectUrls) {
      clearTimeout(id);
      try { URL.revokeObjectURL(objUrl); } catch { /* ignore */ }
    }
    pendingObjectUrls.clear();
  });

  function getVideoScore(el) {
    try {
      const style = window.getComputedStyle?.(el);
      if (style && (style.display === 'none' || style.visibility === 'hidden' || Number(style.opacity) === 0)) {
        return { visibleArea: 0, playing: false };
      }
      const r = el.getBoundingClientRect?.();
      if (!r || r.width <= 0 || r.height <= 0) return { visibleArea: 0, playing: false };
      const vh = window.innerHeight || document.documentElement.clientHeight || 0;
      const vw = window.innerWidth || document.documentElement.clientWidth || 0;
      const visH = Math.max(0, Math.min(r.bottom, vh) - Math.max(r.top, 0));
      const visW = Math.max(0, Math.min(r.right, vw) - Math.max(r.left, 0));
      const playing = !el.paused && !el.ended && el.readyState >= 2;
      return { visibleArea: visH * visW, playing };
    } catch {
      return { visibleArea: 0, playing: false };
    }
  }

  function inferExtFromMime(mimeType) {
    const ct = String(mimeType || '').split(';')[0].trim().toLowerCase();
    if (ct === 'video/webm' || ct === 'audio/webm') return 'webm';
    if (ct === 'video/ogg' || ct === 'audio/ogg') return 'ogv';
    if (ct === 'video/quicktime') return 'mov';
    if (ct === 'video/x-matroska') return 'mkv';
    return 'mp4';
  }

  function normalizeBlobFilename(name, mimeType) {
    const ext = inferExtFromMime(mimeType);
    const raw = String(name || 'video')
      .replace(/^(?:(?:\(\d+\+?\)|\[\d+\+?\])\s*)+/, '')
      .replace(/[\\/:*?"<>|\x00-\x1f]+/g, '_')
      .replace(/\s+/g, ' ')
      .trim();
    const stem = raw.replace(/\.(?:mp4|webm|ogv|mov|mkv)$/i, '').replace(/[. ]+$/g, '').slice(0, 80).trim() || 'video';
    return `${stem}.${ext}`;
  }

  function triggerAnchorDownload(objUrl, filename) {
    const a = document.createElement('a');
    a.href = objUrl;
    a.download = filename;
    a.rel = 'noopener';
    a.style.display = 'none';
    (document.body || document.documentElement).appendChild(a);
    a.click();
    a.remove();
  }

  async function downloadBlobInTab(blobUrl, rawFilename) {
    if (typeof blobUrl !== 'string' || !blobUrl.startsWith('blob:')) {
      return { ok: false, reason: 'blob-unavailable', message: 'Invalid blob: URL' };
    }

    let blob;
    try {
      const res = await fetch(blobUrl);
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      blob = await res.blob();
    } catch (err) {
      // MediaSource-backed blob: URLs (MSE players like xgplayer/DASH) cannot be fetched via fetch().
      const videos = Array.from(document.querySelectorAll('video'));
      const stillAttached = videos.some((v) => v.currentSrc === blobUrl || v.getAttribute('src') === blobUrl);
      if (stillAttached) {
        return {
          ok: false,
          reason: 'blob-mse',
          message: 'MSE-backed MediaSource blob: URL cannot be fetched directly.',
        };
      }
      return {
        ok: false,
        reason: 'blob-unavailable',
        message: String(err?.message || err),
      };
    }

    if (!blob || blob.size === 0) {
      return { ok: false, reason: 'blob-unavailable', message: 'Blob is empty' };
    }

    const filename = normalizeBlobFilename(rawFilename, blob.type);
    // Create our own temporary object URL so we can revoke it cleanly without breaking page playback.
    const objUrl = URL.createObjectURL(blob);
    scheduleRevoke(objUrl, 60_000);

    try {
      const bgRes = await chrome.runtime.sendMessage({
        type: 'download-tab-blob',
        blobUrl: objUrl,
        filename,
      });
      if (bgRes?.ok) {
        return { ok: true, filename, size: blob.size, method: 'downloads' };
      }
    } catch {
      // Fall through to same-origin anchor download if chrome.downloads rejects tab-scoped blob URLs.
    }

    try {
      triggerAnchorDownload(objUrl, filename);
      scheduleRevoke(objUrl, 30_000);
      return { ok: true, filename, size: blob.size, method: 'anchor' };
    } catch (err) {
      revokeNow(objUrl);
      return { ok: false, reason: 'blob-unavailable', message: String(err?.message || err) };
    }
  }

  function scanBlobs() {
    // Suppress MSE blob: entries on TikTok video and Meta/Threads pages where dedicated cards are used.
    if (isTikTokVideo(location.href)) return;
    if (isMetaPage(location.href)) return;
    if (YT_PAGE_HOST_RE.test(location.hostname)) return;
    const videos = Array.from(document.querySelectorAll('video'));
    const candidates = [];
    for (const v of videos) {
      const src = v.currentSrc || v.getAttribute('src') || '';
      if (!src.startsWith('blob:')) continue;
      const { visibleArea, playing } = getVideoScore(v);
      const width = Number.isFinite(v.videoWidth) && v.videoWidth > 0 ? v.videoWidth : null;
      const height = Number.isFinite(v.videoHeight) && v.videoHeight > 0 ? v.videoHeight : null;
      const duration = Number.isFinite(v.duration) && v.duration > 0 ? Math.round(v.duration) : null;
      candidates.push({ url: src, width, height, duration, visibleArea, playing });
    }
    if (!candidates.length) return;

    // Pick the preferred (playing and/or most visible) blob video.
    let bestIdx = -1;
    let bestRank = 0;
    candidates.forEach((c, idx) => {
      const rank = (c.playing ? 1e9 : 0) + c.visibleArea;
      if (rank > bestRank) {
        bestRank = rank;
        bestIdx = idx;
      }
    });

    const changed = [];
    const perUrl = new Map();
    candidates.forEach((c, idx) => {
      const preferred = idx === bestIdx && bestRank > 0;
      const prev = perUrl.get(c.url);
      if (!prev || preferred) {
        perUrl.set(c.url, {
          url: c.url,
          width: c.width ?? prev?.width ?? null,
          height: c.height ?? prev?.height ?? null,
          duration: c.duration ?? prev?.duration ?? null,
          blobPreferred: preferred || !!prev?.blobPreferred,
        });
      }
    });

    for (const item of perUrl.values()) {
      const sig = `${item.width}|${item.height}|${item.duration}|${item.blobPreferred}`;
      if (seenBlobs.get(item.url) !== sig) {
        seenBlobs.set(item.url, sig);
        changed.push(item);
      }
    }

    if (changed.length) {
      chrome.runtime.sendMessage({ type: 'blob-found', items: changed, title: document.title }).catch(() => {});
    }
  }

  function scan() {
    const items = [];
    const add = (raw, fromVideoElement) => {
      if (!raw || raw.startsWith('blob:') || raw.startsWith('data:')) return;
      let url;
      try { url = new URL(raw, location.href).toString(); } catch { return; }
      const clean = url.split('#')[0];
      if (isVimeoPlayer(clean)) {
        if (!seen.has(url)) { seen.add(url); items.push({ url, fromVideoElement: false }); }
        return;
      }
      if (isTikTokVideo(clean)) {
        const canonical = clean.split('?')[0].replace(/\/+$/, '');
        if (!seen.has(canonical)) { seen.add(canonical); items.push({ url: canonical, fromVideoElement: false }); }
        return;
      }
      const ok = fromVideoElement
        ? MANIFEST_RE.test(clean) || (PROGRESSIVE_RE.test(clean) && !isFragmented(clean))
        : MANIFEST_RE.test(clean); // resource timing: manifests only, never .mp4/.webm chunks
      if (!ok || seen.has(url)) return;
      seen.add(url);
      items.push({ url, fromVideoElement });
    };

    document.querySelectorAll('video, video source').forEach((el) => {
      add(el.getAttribute('src'), true);
      if (el.tagName === 'VIDEO') add(el.currentSrc, true);
    });
    performance.getEntriesByType('resource').forEach((e) => add(e.name, false));

    // Vimeo player: this frame itself (all_frames) and embedded iframes.
    add(location.href, false);
    document.querySelectorAll('iframe[src], iframe[data-src]').forEach((el) => {
      add(el.getAttribute('src'), false);
      add(el.getAttribute('data-src'), false);
    });

    if (items.length && chrome?.runtime?.id && typeof chrome.runtime.sendMessage === 'function') {
      try {
        chrome.runtime.sendMessage({ type: 'content-found', items, title: document.title }).catch(() => {});
      } catch {
        // Ignore invalidated extension context after reload.
      }
    }
    reportYtCount();
    scanBlobs();
  }

  chrome.runtime.onMessage.addListener((msg, _sender, sendResponse) => {
    if (msg?.type === 'sg-download-blob') {
      downloadBlobInTab(msg.url, msg.filename)
        .then((res) => sendResponse(res))
        .catch((err) => sendResponse({ ok: false, reason: 'blob-unavailable', message: String(err?.message || err) }));
      return true;
    }
    if (msg?.type === 'sg-revoke-blob') {
      revokeNow(msg.blobUrl);
      sendResponse({ ok: true });
    }
    if (msg?.type === 'sg-yt-count') {
      if (window !== window.top) return;
      sendResponse({ ok: true, count: countYouTubeDurationBadges() });
    }
    if (msg?.type === 'sg-rescan') {
      seen.clear();
      seenBlobs.clear();
      scan();
      sendResponse({ ok: true });
    }
  });

  scan();
  new MutationObserver(scan).observe(document.documentElement, {
    childList: true,
    subtree: true,
    attributes: true,
    attributeFilter: ['src', 'data-src'],
  });
  document.addEventListener('loadedmetadata', scanBlobs, true);
  document.addEventListener('play', scanBlobs, true);
  if (window === window.top && YT_PAGE_HOST_RE.test(location.hostname)) {
    window.addEventListener('yt-navigate-finish', scheduleYtCountReport);
    window.addEventListener('yt-page-data-updated', scheduleYtCountReport);
    window.addEventListener('scroll', scheduleYtCountReport, { passive: true });
  }
  setInterval(scan, 4000);
})();
