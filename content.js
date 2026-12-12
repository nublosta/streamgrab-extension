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

  const seen = new Set();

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

    if (items.length) {
      chrome.runtime.sendMessage({ type: 'content-found', items, title: document.title }).catch(() => {});
    }
  }

  scan();
  new MutationObserver(scan).observe(document.documentElement, {
    childList: true,
    subtree: true,
    attributes: true,
    attributeFilter: ['src', 'data-src'],
  });
  setInterval(scan, 4000);
})();
