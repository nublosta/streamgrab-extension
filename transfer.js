import { applyHtmlI18n, t } from './i18n.js';
import { initThemeSync } from './theme.js';
import { formatBytes as fmtBytes } from './chunks/m3u8-De5WsbHI.js';
import {
  formatBytesPerSec,
  formatEtaSeconds,
  runBrowserMultiThreadDownload,
} from './mp4-downloader.js';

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
const hintText = el('hintText');
const tierBadge = el('tierBadge');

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

async function reportJob(state) {
  await chrome.runtime.sendMessage({ type: 'mt-job-update', jobKey, state }).catch(() => {});
}

async function triggerStandardFallback() {
  if (!job) return;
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

  if (typeof window.showSaveFilePicker !== 'function') {
    await triggerStandardFallback();
    return;
  }

  const ext = (job.kind || 'mp4').toLowerCase() === 'webm' ? 'webm' : 'mp4';
  const mime = ext === 'webm' ? 'video/webm' : 'video/mp4';

  let fileHandle;
  try {
    fileHandle = await window.showSaveFilePicker({
      suggestedName: job.filename,
      types: [{ description: ext.toUpperCase(), accept: { [mime]: [`.${ext}`] } }],
    });
  } catch (err) {
    if (err?.name === 'AbortError') {
      await reportJob({ status: 'cancelled' });
      window.close();
      return;
    }
    await triggerStandardFallback();
    return;
  }

  show(hintText, false);
  show(errText, false);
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

    show(cancelBtn, false);
    show(startBtn, false);
    show(progressWrap, false);
    doneText.textContent = `${t('statusSavedFile', undefined, 'Saved to disk')} · ${fileHandle.name}`;
    show(doneText, true);
    show(closeBtn, true);
    await reportJob({ status: 'completed', tier: 'browser-mt', filename: fileHandle.name });
  } catch (err) {
    show(cancelBtn, false);
    if (err?.name === 'AbortError') {
      show(progressWrap, false);
      doneText.className = 'mono mt-2.5 text-[11px] text-zinc-400';
      doneText.textContent = t('statusCancelled', undefined, 'Cancelled');
      show(doneText, true);
      show(closeBtn, true);
      await reportJob({ status: 'cancelled' });
      return;
    }
    if (err?.code === 'FALLBACK_STANDARD') {
      show(progressWrap, false);
      await triggerStandardFallback();
      return;
    }
    const msg = String(err?.message || err || t('errDownloadFailed', undefined, 'Download failed'));
    errText.textContent = `⚠ ${msg}`;
    show(errText, true);
    show(fallbackBtn, true);
    startBtn.disabled = false;
    await reportJob({ status: 'error', message: msg });
  } finally {
    activeAc = null;
  }
});
