import { applyHtmlI18n, t } from './i18n.js';
import { initThemeSync } from './theme.js';
import {
  formatBytesPerSec,
  formatEtaSeconds,
  runBrowserMultiThreadDownload,
  sanitizeMp4Filename,
} from './mp4-downloader.js';

function fmtBytes(bytes) {
  const n = Number(bytes);
  if (!Number.isFinite(n) || n <= 0) return '';
  if (n < 1024) return `${Math.round(n)} B`;
  if (n < 1048576) return `${(n / 1024).toFixed(1)} KiB`;
  if (n < 1073741824) return `${(n / 1048576).toFixed(2)} MiB`;
  return `${(n / 1073741824).toFixed(2)} GiB`;
}

applyHtmlI18n();
initThemeSync();

const params = new URLSearchParams(location.search);
const jobKey = params.get('job') || '';
const mtKey = `mt-job:${jobKey}`;

const el = (id) => document.getElementById(id);
const startBtn = el('startBtn');
const cancelBtn = el('cancelBtn');
const fallbackBtn = el('fallbackBtn');
const closeBtn = el('closeBtn');
const progressWrap = el('progressWrap');
const progressBar = el('progressBar');
const statusText = el('statusText');
const speedText = el('speedText');
const doneText = el('doneText');
const errText = el('errText');
const errLogBtns = el('errLogBtns');
const showLogBtn = el('showLogBtn');
const copyLogBtn = el('copyLogBtn');
const hintText = el('hintText');
const tierBadge = el('tierBadge');
const statusDot = el('statusDot');

const setStatusDot = (state, titleText) => {
  if (!statusDot) return;
  statusDot.className = `sg-status-dot sg-status-${state}`;
  if (titleText) {
    statusDot.setAttribute('data-tooltip', titleText);
    statusDot.setAttribute('aria-label', titleText);
  }
};
setStatusDot('idle', t('statusDotIdle', undefined, 'Idle — no streams detected'));

const show = (node, visible) => node.classList.toggle('hidden', !visible);

function formatEtaLocalized(eta) {
  if (!eta) return '';
  const parts = String(eta).split(':').map(Number);
  if ((parts.length === 2 || parts.length === 3) && parts.every(Number.isFinite)) {
    const sec = parts.length === 2 ? parts[0] * 60 + parts[1] : parts[0] * 3600 + parts[1] * 60 + parts[2];
    if (sec <= 0) return '';
    if (sec < 60) return t('statusEtaSeconds', [String(sec)], `~${sec}s left`);
    if (sec < 3600) {
      const m = Math.floor(sec / 60);
      const s = sec % 60;
      return s
        ? t('statusEtaMinutesSeconds', [String(m), String(s)], `~${m}m ${s}s left`)
        : t('statusEtaMinutes', [String(m)], `~${m}m left`);
    }
    const h = Math.floor(sec / 3600);
    const m = Math.floor((sec % 3600) / 60);
    return m
      ? t('statusEtaHoursMinutes', [String(h), String(m)], `~${h}h ${m}m left`)
      : t('statusEtaHours', [String(h)], `~${h}h left`);
  }
  return t('statusEtaRaw', [eta], `~${eta} left`);
}

let job = null;
let activeAc = null;
let lastErrDetail = '';
let transferSettled = false;

const showErr = (msg, { showFallback = false } = {}) => {
  lastErrDetail = msg;
  errText.textContent = `⚠ ${msg}`;
  show(errText, true);
  show(errLogBtns, true);
  setStatusDot('critical', msg);
  if (showFallback) show(fallbackBtn, true);
};

window.addEventListener('beforeunload', () => {
  if (transferSettled || !job) return;
  transferSettled = true;
  if (activeAc) {
    try { activeAc.abort(); } catch { /* ignore */ }
  }
  sendLogEvent({ source: 'transfer', event: 'cancelled', tier: 'Range', reason: 'window-closed', url: job.url, filename: job.filename });
  reportJob({ status: 'cancelled' });
});

const sendLogEvent = (entry) => chrome.runtime.sendMessage({ type: 'log-event', entry }).catch(() => {});

showLogBtn.addEventListener('click', async () => {
  try {
    const res = await chrome.runtime.sendMessage({ type: 'reveal-log', path: '' });
    if (!res?.ok) {
      const msg = res?.error || t('errNativeDisconnected', undefined, 'Native host disconnected unexpectedly.');
      errText.textContent = `⚠ ${lastErrDetail ? `${lastErrDetail}\n${msg}` : msg}`;
      show(errText, true);
    }
  } catch (e) {
    errText.textContent = `⚠ ${String(e?.message || e)}`;
    show(errText, true);
  }
});

copyLogBtn.addEventListener('click', async () => {
  if (!lastErrDetail) return;
  try {
    await navigator.clipboard.writeText(lastErrDetail);
    copyLogBtn.textContent = t('btnCopiedLog', undefined, 'Copied log ✓');
    setTimeout(() => {
      copyLogBtn.textContent = t('btnCopyLog', undefined, 'Copy log');
    }, 1500);
  } catch { /* clipboard unavailable */ }
});

async function reportJob(state) {
  await chrome.runtime.sendMessage({ type: 'mt-job-update', jobKey, state }).catch(() => {});
}

async function triggerStandardFallback() {
  if (!job) return;
  transferSettled = true;
  show(startBtn, false);
  show(cancelBtn, false);
  show(fallbackBtn, false);
  await chrome.runtime.sendMessage({
    type: 'mp4-fallback-standard',
    jobKey,
    url: job.url,
    filename: job.filename,
    headers: job.headers,
  }).catch(() => {});
  doneText.textContent = t('statusFallbackStandard', undefined, 'Started standard browser download');
  show(doneText, true);
  show(closeBtn, true);
}

const stored = await chrome.storage.session.get(mtKey);
job = stored[mtKey] ?? null;

if (!job) {
  show(startBtn, false);
  show(hintText, false);
  errText.textContent = t('transferMissingJob', undefined, 'Transfer job not found or expired.');
  show(errText, true);
  show(closeBtn, true);
} else {
  el('fileName').textContent = job.filename;
  el('fileSize').textContent = job.totalBytes ? fmtBytes(job.totalBytes) : '';
  tierBadge.textContent = t('statusTierBrowserMt', ['6'], 'Browser ×6');
  setStatusDot('detected', t('statusDotDetected', undefined, 'Streams detected on page'));
}

chrome.runtime.onMessage.addListener((m) => {
  if (m?.type === 'mt-cancel' && m.jobKey === jobKey && activeAc) {
    activeAc.abort();
  }
});

cancelBtn.addEventListener('click', () => {
  if (activeAc) activeAc.abort();
});

closeBtn.addEventListener('click', () => window.close());
fallbackBtn.addEventListener('click', () => triggerStandardFallback());

startBtn.addEventListener('click', async () => {
  if (!job) return;
  try {
    if (typeof window.showSaveFilePicker !== 'function') {
      const msg = 'showSaveFilePicker is unavailable in this browser window.';
      showErr(msg, { showFallback: true });
      sendLogEvent({ source: 'transfer', event: 'error', tier: 'Range', reason: 'no-file-picker', url: job.url, filename: job.filename, message: msg });
      await reportJob({ status: 'error', reason: 'no-file-picker', message: msg });
      return;
    }

    const ext = (job.kind || 'mp4').toLowerCase() === 'webm' ? 'webm' : 'mp4';
    const mime = ext === 'webm' ? 'video/webm' : 'video/mp4';
    const suggestedName = sanitizeMp4Filename(job.filename || `video.${ext}`, ext);

    const jobCt = String(job.contentType || '').toLowerCase();
    if (jobCt.includes('text/html') || jobCt.includes('multipart/related') || jobCt.includes('message/rfc822')) {
      const msg = `Server returned non-media content (${job.contentType})`;
      transferSettled = true;
      showErr(msg);
      sendLogEvent({ source: 'transfer', event: 'error', tier: 'Range', reason: 'non-media-content', contentType: job.contentType, url: job.url, filename: suggestedName, message: msg });
      await reportJob({ status: 'error', reason: 'non-media-content', message: msg });
      return;
    }

    let fileHandle;
    try {
      fileHandle = await window.showSaveFilePicker({
        suggestedName,
        excludeAcceptAllOption: true,
        types: [{ description: `${ext.toUpperCase()} Video`, accept: { [mime]: [`.${ext}`] } }],
      });
    } catch (err) {
      if (err?.name === 'AbortError') {
        transferSettled = true;
        sendLogEvent({ source: 'transfer', event: 'cancelled', tier: 'Range', reason: 'user-cancelled', url: job.url, filename: suggestedName });
        await reportJob({ status: 'cancelled' });
        window.close();
        return;
      }
      const msg = `Save picker error (${err?.name || 'Error'}): ${String(err?.message || err)}`;
      showErr(msg, { showFallback: true });
      sendLogEvent({ source: 'transfer', event: 'error', tier: 'Range', reason: 'picker-error', url: job.url, filename: suggestedName, message: msg });
      await reportJob({ status: 'error', reason: 'picker-error', message: msg });
      return;
    }

    show(hintText, false);
    show(errText, false);
    show(errLogBtns, false);
    lastErrDetail = '';
    startBtn.disabled = true;
    show(cancelBtn, true);
    show(progressWrap, true);
    statusText.textContent = t('statusStarting', undefined, 'Starting…');

    const currentTab = await chrome.tabs.getCurrent().catch(() => null);
    await chrome.runtime.sendMessage({
      type: 'apply-headers',
      headers: job.headers || {},
      tabId: currentTab?.id,
    }).catch(() => {});

    activeAc = new AbortController();
    setStatusDot('downloading', t('statusDotActiveDownload', undefined, 'Download or merge in progress'));
    await reportJob({ status: 'progress', tier: 'browser-mt', threads: 6, percent: '0%' });

    try {
      await runBrowserMultiThreadDownload({
        url: job.url,
        fileHandle,
        totalBytes: job.totalBytes,
        concurrency: 6,
        signal: activeAc.signal,
        onProgress: ({ percent, speedBytesPerSec, etaSec, threads }) => {
          const pctInt = Math.min(100, Math.max(0, Math.round(parseFloat(percent))));
          const speed = formatBytesPerSec(speedBytesPerSec);
          const eta = formatEtaSeconds(etaSec);
          const etaMsg = formatEtaLocalized(eta);
          statusText.textContent = etaMsg
            ? t('statusDownloadingEta', [String(pctInt), etaMsg], `Downloading ${pctInt}% · ${etaMsg}`)
            : t('statusDownloadingPct', [String(pctInt)], `Downloading ${pctInt}%`);
          speedText.textContent = speed;
          progressBar.style.width = `${pctInt}%`;
          reportJob({ status: 'progress', tier: 'browser-mt', threads, percent, speed, eta });
        },
      });

      transferSettled = true;
      show(cancelBtn, false);
      show(startBtn, false);
      show(progressWrap, false);
      doneText.textContent = `${t('statusSavedFile', undefined, 'Saved to disk')} · ${fileHandle.name}`;
      show(doneText, true);
      show(closeBtn, true);
      setStatusDot('detected', `${t('statusSavedFile', undefined, 'Saved to disk')} · ${fileHandle.name}`);
      sendLogEvent({ source: 'transfer', event: 'completed', tier: 'Range', bytes: job.totalBytes ?? null, url: job.url, filename: fileHandle.name });
      await reportJob({ status: 'completed', tier: 'browser-mt', filename: fileHandle.name });
    } catch (err) {
      show(cancelBtn, false);
      if (err?.name === 'AbortError') {
        transferSettled = true;
        show(progressWrap, false);
        doneText.className = 'mono mt-2.5 text-[11px] text-zinc-400';
        doneText.textContent = t('statusCancelled', undefined, 'Cancelled');
        show(doneText, true);
        show(closeBtn, true);
        setStatusDot('idle', t('statusCancelled', undefined, 'Cancelled'));
        await reportJob({ status: 'cancelled' });
        return;
      }
      if (err?.code === 'FALLBACK_STANDARD') {
        show(progressWrap, false);
        await triggerStandardFallback();
        return;
      }
      transferSettled = true;
      const msg = String(err?.message || err || t('errDownloadFailed', undefined, 'Download failed'));
      showErr(msg, { showFallback: true });
      startBtn.disabled = false;
      sendLogEvent({ source: 'transfer', event: 'error', tier: 'Range', httpStatus: err?.status ?? null, bytes: job.totalBytes ?? null, url: job.url, filename: job.filename, message: msg });
      await reportJob({ status: 'error', message: msg });
    } finally {
      activeAc = null;
    }
  } catch (outerErr) {
    transferSettled = true;
    const msg = `Unexpected transfer error (${outerErr?.name || 'Error'}): ${String(outerErr?.message || outerErr)}`;
    showErr(msg, { showFallback: true });
    startBtn.disabled = false;
    sendLogEvent({ source: 'transfer', event: 'error', tier: 'Range', reason: 'transfer-exception', url: job.url, filename: job.filename, message: msg });
    await reportJob({ status: 'error', reason: 'transfer-exception', message: msg });
  }
});
