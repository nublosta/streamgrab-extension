// StreamGrab native messaging host (Deno).
// stdout carries ONLY length-prefixed JSON frames: never use console.log here.
import { spawn } from 'node:child_process';
import {
  buildBridgeLaunchArgs,
  buildDepCommandSpec,
  buildMetaFfmpegArgs,
  buildRevealLogCommands,
  buildSessionDivider,
  cleanDuplicateMediaName,
  compareVersions,
  DEP_GITHUB_REPOS,
  DEP_PACKAGES,
  detectFfmpegPackageIdFromText,
  extractLogDateStamp,
  FFMPEG_WINGET_IDS,
  formatLocalDateStamp,
  formatLogEntry,
  isPathInside,
  isSafeBridgeTargetUrl,
  isUpToDateOutput,
  parseDepVersion,
  parseWingetUpgradeTable,
  redactText,
  shouldRotateDaily,
  stripLeadingNotificationCount,
  stripToolNoise,
  summarizeAria2cError,
  tailText,
  validateBridgeManifest,
  validateDownloadedMedia,
} from './host-utils.js';

function fileUrlToPath(url) {
  let p = decodeURIComponent(url.pathname);
  if (/^\/[A-Za-z]:\//.test(p)) p = p.slice(1);
  return p.replace(/\//g, '\\').replace(/\\+$/, '');
}

const projectRoot = fileUrlToPath(new URL('..', import.meta.url));
const downloadsDir = `${Deno.env.get('USERPROFILE') || Deno.env.get('HOME') || projectRoot}\\Downloads`;
const logsDir = `${Deno.env.get('LOCALAPPDATA') || Deno.env.get('TEMP') || projectRoot}\\StreamGrab\\logs`;
const sessionLogPath = `${logsDir}\\streamgrab.log`;
const sessionLogRotatePath = `${logsDir}\\streamgrab.1.log`;
const SESSION_LOG_MAX_BYTES = 1024 * 1024;
let logWriteQueue = Promise.resolve();

function appendSessionLog(entry, opts = {}) {
  logWriteQueue = logWriteQueue.then(async () => {
    try {
      await Deno.mkdir(logsDir, { recursive: true });
      const now = opts.now instanceof Date ? opts.now : new Date();
      const today = formatLocalDateStamp(now);
      let fileExists = false;
      try {
        const st = await Deno.stat(sessionLogPath);
        fileExists = true;
        let existingDate = null;
        if (st.mtime instanceof Date && !Number.isNaN(st.mtime.getTime())) {
          existingDate = formatLocalDateStamp(st.mtime);
        } else {
          existingDate = extractLogDateStamp(await Deno.readTextFile(sessionLogPath).catch(() => ''));
        }
        if (shouldRotateDaily(existingDate, today)) {
          const archived = `${logsDir}\\streamgrab-${existingDate}.log`;
          await removeFileSafe(archived);
          await Deno.rename(sessionLogPath, archived).catch(async () => {
            await removeFileSafe(sessionLogPath);
          });
          await pruneLogs(20);
          fileExists = false;
        } else if (st.size >= SESSION_LOG_MAX_BYTES) {
          await removeFileSafe(sessionLogRotatePath);
          await Deno.rename(sessionLogPath, sessionLogRotatePath).catch(() => {});
          fileExists = false;
        }
      } catch { /* file does not exist yet */ }

      const needsDivider = !!(opts.newSession || entry?.event === 'session-start') && fileExists;
      const prefix = needsDivider ? buildSessionDivider(now, entry?.source || 'session') : '';
      const censorMode = opts.censorMode !== undefined
        ? (opts.censorMode === 'off' || opts.censorMode === 'basic' || opts.censorMode === 'max' ? opts.censorMode : 'basic')
        : (opts.censorDomains !== undefined ? (opts.censorDomains ? 'basic' : 'off') : 'basic');
      const line = formatLogEntry({ ...entry, ts: entry?.ts || now.toISOString() }, { censorMode });
      await Deno.writeTextFile(sessionLogPath, `${prefix}${line}`, { append: true });
    } catch { /* logging must never break downloads */ }
  });
  return logWriteQueue;
}

async function removeFileSafe(path) {
  if (path) await Deno.remove(path).catch(() => {});
}

async function pruneLogs(maxKeep = 20) {
  try {
    const names = [];
    for await (const entry of Deno.readDir(logsDir)) {
      if (entry.isFile && entry.name.endsWith('.log')) names.push(entry.name);
    }
    names.sort().reverse();
    for (const name of names.slice(maxKeep)) {
      await removeFileSafe(`${logsDir}\\${name}`);
    }
  } catch { /* logsDir may not exist yet */ }
}

async function createLogPath(prefix) {
  await Deno.mkdir(logsDir, { recursive: true });
  await pruneLogs(20);
  const ts = new Date().toISOString().replace(/[:.]/g, '-');
  const rand = Math.floor(Math.random() * 0xffff).toString(16).padStart(4, '0');
  return `${logsDir}\\${prefix}-${ts}-${rand}.log`;
}

async function readLogTail(path, opts = {}) {
  try {
    const text = await Deno.readTextFile(path);
    const censorMode = opts.censorMode !== undefined
      ? (opts.censorMode === 'off' || opts.censorMode === 'basic' || opts.censorMode === 'max' ? opts.censorMode : 'basic')
      : (opts.censorDomains !== undefined ? (opts.censorDomains ? 'basic' : 'off') : 'basic');
    return redactText(tailText(text, 6000), { censorMode });
  } catch {
    return '';
  }
}

async function readExact(n) {
  const buf = new Uint8Array(n);
  let got = 0;
  while (got < n) {
    const r = await Deno.stdin.read(buf.subarray(got));
    if (r === null) {
      if (got === 0) return null;
      throw new Error('Unexpected EOF on stdin');
    }
    got += r;
  }
  return buf;
}

async function readMessage() {
  const hdr = await readExact(4);
  if (!hdr) return null;
  const len = new DataView(hdr.buffer).getUint32(0, true);
  if (len <= 0 || len > 1024 * 1024) throw new Error(`Invalid message length: ${len}`);
  const body = await readExact(len);
  if (!body) throw new Error('Unexpected EOF on stdin');
  return JSON.parse(new TextDecoder('utf-8').decode(body));
}

function writeMessage(obj) {
  const payload = new TextEncoder().encode(JSON.stringify(obj));
  const frame = new Uint8Array(4 + payload.byteLength);
  new DataView(frame.buffer).setUint32(0, payload.byteLength, true);
  frame.set(payload, 4);
  let written = 0;
  while (written < frame.byteLength) written += Deno.stdout.writeSync(frame.subarray(written));
}

function extractFilename(text) {
  const patterns = [
    /\[ExtractAudio\] Destination:\s*(.+)/g,
    /\[Merger\] Merging formats into "([^"]+)"/g,
    /\[download\] (.+?) has already been downloaded/g,
    /\[download\] Destination:\s*(.+)/g,
  ];
  for (const re of patterns) {
    const all = [...text.matchAll(re)];
    if (all.length) return all[all.length - 1][1].trim().split(/[\\/]/).pop();
  }
  return null;
}

function lastErrorLine(stderrText, stdoutText) {
  const pick = (t) => {
    const lines = stripToolNoise(t);
    return [...lines].reverse().find((l) => /error|exception|failed/i.test(l)) ?? lines[lines.length - 1] ?? null;
  };
  return pick(stderrText) ?? pick(stdoutText);
}

function extractVimeoId(url) {
  try {
    const u = new URL(url);
    const host = u.hostname.toLowerCase();
    if (host === 'player.vimeo.com') return /^\/video\/(\d+)/.exec(u.pathname)?.[1] ?? null;
    if (host === 'vimeo.com' || host.endsWith('.vimeo.com')) {
      return /^\/(?:channels\/[^/]+\/|groups\/[^/]+\/videos\/|video\/)?(\d+)/.exec(u.pathname)?.[1] ?? null;
    }
  } catch { /* ignore */ }
  return null;
}

async function isNonEmptyFile(path) {
  try {
    const st = await Deno.stat(path);
    return st.isFile && st.size > 0;
  } catch {
    return false;
  }
}

async function resolveBinary(localName, pathName, env, versionArg = '--version') {
  const local = `${projectRoot}\\${localName}`;
  if (await isNonEmptyFile(local)) return local;
  try {
    const res = await new Deno.Command(pathName, {
      args: [versionArg],
      env,
      clearEnv: true,
      stdin: 'null',
      stdout: 'null',
      stderr: 'null',
    }).output();
    if (res.success) return pathName;
  } catch {
    // Binary not found on PATH.
  }
  return null;
}

const normalizeQuality = (q) =>
  q === '1080p' || q === '720p' || q === '480p' || q === 'audio' ? q : 'best';

function getQualityArgs(quality) {
  const q = normalizeQuality(quality);
  if (q === 'best') return ['-o', '%(title).80B [%(id).32B].%(ext)s'];
  if (q === 'audio') {
    return ['-f', 'ba/b', '-x', '--audio-format', 'm4a', '-o', '%(title).80B [%(id).32B] [audio].%(ext)s'];
  }
  const h = q.slice(0, -1);
  return ['-f', `bv*[height<=${h}]+ba/b[height<=${h}]/b`, '-o', `%(title).80B [%(id).32B] [${q}].%(ext)s`];
}

function sanitizeAriaFilename(name) {
  const base = String(name || 'video.mp4').split(/[\\/]/).pop() || 'video.mp4';
  const normalized = stripLeadingNotificationCount(base);
  const clean = normalized.replace(/[\\/:*?"<>|\x00-\x1f]+/g, '_').replace(/\s+/g, ' ').trim();
  const deduped = cleanDuplicateMediaName(clean, 'mp4');
  const m = /^(.+?)(\.[a-z0-9]{1,8})$/i.exec(deduped);
  if (!m) return deduped.replace(/[. ]+$/g, '').slice(0, 80) || 'video.mp4';
  const stem = m[1].replace(/[. ]+$/g, '').slice(0, 80).trim() || 'video';
  return `${stem}${m[2]}`;
}

async function moveFile(src, dst) {
  await Deno.mkdir(downloadsDir, { recursive: true });
  try {
    await Deno.rename(src, dst);
  } catch {
    await Deno.copyFile(src, dst);
    await Deno.remove(src).catch(() => {});
  }
}

async function findExistingByVimeoId(dir, videoId, quality) {
  const q = normalizeQuality(quality);
  const re = q === 'best'
    ? new RegExp(`\\[${videoId}\\]\\.(mp4|mkv|webm|m4a)$`, 'i')
    : new RegExp(`\\[${videoId}\\]\\s*\\[${q}\\]\\.(mp4|mkv|webm|m4a)$`, 'i');
  try {
    for await (const entry of Deno.readDir(dir)) {
      if (entry.isFile && re.test(entry.name) && await isNonEmptyFile(`${dir}\\${entry.name}`)) {
        return entry.name;
      }
    }
  } catch { /* downloadsDir may not exist yet */ }
  return null;
}

async function findExistingFromPath(dir, candidate, quality) {
  const clean = candidate.trim().replace(/^"|"$/g, '');
  if (!clean || /^(?:NA|None)$/i.test(clean)) return null;
  const full = /^(?:[A-Za-z]:[\\/]|\\\\)/.test(clean) ? clean : `${dir}\\${clean}`;
  const candidates = [full];
  if (/\.(mp4|mkv|webm|m4a)$/i.test(full)) {
    const stem = full.replace(/\.(mp4|mkv|webm|m4a)$/i, '');
    if (normalizeQuality(quality) === 'audio') {
      candidates.push(`${stem}.m4a`);
    } else {
      candidates.push(`${stem}.mp4`, `${stem}.mkv`, `${stem}.webm`, `${stem}.m4a`);
    }
  }
  for (const p of new Set(candidates)) {
    if (await isNonEmptyFile(p)) return p.split(/[\\/]/).pop();
  }
  return null;
}

async function cleanupTempDir(dir) {
  if (!dir) return;
  for (let i = 0; i < 6; i++) {
    try {
      await Deno.remove(dir, { recursive: true });
      return;
    } catch (err) {
      if (err instanceof Deno.errors.NotFound) return;
      await new Promise((r) => setTimeout(r, 150));
    }
  }
}

let activeChild = null;
let activeFetchAc = null;
let tempDir = null;
let activeLogPath = null;
let cancelled = false;
let cancelDone = null;

async function killActiveChild() {
  const proc = activeChild;
  if (!proc) return;
  if (Deno.build.os === 'windows') {
    try {
      const taskkill = `${Deno.env.get('SystemRoot') || 'C:\\Windows'}\\System32\\taskkill.exe`;
      const tk = await new Deno.Command(taskkill, {
        args: ['/F', '/T', '/PID', String(proc.pid)],
        stdin: 'null',
        stdout: 'null',
        stderr: 'null',
      }).output();
      if (!tk.success) {
        await new Deno.Command('pwsh', {
          args: ['-NoProfile', '-Command', `[System.Diagnostics.Process]::GetProcessById(${proc.pid}).Kill([bool]1)`],
          stdin: 'null',
          stdout: 'null',
          stderr: 'null',
        }).output().catch(() => {});
      }
    } catch { /* process may have already exited */ }
  }
  try { proc.kill(); } catch { /* already dead */ }
}

function watchDisconnect() {
  (async () => {
    const buf = new Uint8Array(64);
    try {
      while (true) {
        const n = await Deno.stdin.read(buf);
        if (n === null) break;
      }
    } catch { /* stdin closed / errored */ }
    cancelled = true;
    cancelDone = (async () => {
      try { activeFetchAc?.abort(); } catch { /* ignore */ }
      await killActiveChild();
      await cleanupTempDir(tempDir);
      tempDir = null;
      await removeFileSafe(activeLogPath);
      activeLogPath = null;
    })();
    await cancelDone;
    Deno.exit(0);
  })();
}

function buildChildEnv() {
  // Put the project root on PATH so yt-dlp/aria2c/ffmpeg are found there first.
  const env = Deno.env.toObject();
  let existingPath = '';
  for (const k of Object.keys(env)) {
    if (k.toLowerCase() === 'path') {
      existingPath = env[k];
      delete env[k];
    }
  }
  env.PATH = `${projectRoot};${existingPath}`;
  // Force UTF-8 for Python-based child tools (e.g. non-frozen yt-dlp).
  env.PYTHONUTF8 = '1';
  env.PYTHONIOENCODING = 'utf-8';
  return env;
}

const stripAnsi = (s) => s.replace(/\x1b\[[0-9;]*m/g, '');
const cleanHeaderVal = (v) =>
  typeof v === 'string' ? v.replace(/[\r\n]+/g, ' ').trim() : '';

function getSecFetchSite(targetUrl, refererUrl) {
  if (!refererUrl) return 'none';
  try {
    const t = new URL(targetUrl);
    const r = new URL(refererUrl);
    if (t.origin === r.origin) return 'same-origin';
    const tail = (h) => h.toLowerCase().split('.').slice(-2).join('.');
    return tail(t.hostname) === tail(r.hostname) ? 'same-site' : 'cross-site';
  } catch {
    return 'none';
  }
}

async function runAria2cTrack({ bin, url, dir, outName, referer, userAgent, cookie, logPath, env, onPercent }) {
  const secFetchSite = getSecFetchSite(url, referer);
  const args = [
    '-x', '8',
    '-s', '8',
    '-k', '1M',
    '--file-allocation=none',
    '--allow-overwrite=true',
    '--auto-file-renaming=false',
    '--enable-color=false',
    '--show-console-readout=true',
    '--summary-interval=1',
    '--download-result=hide',
    '--console-log-level=notice',
    ...(logPath ? [`--log=${logPath}`, '--log-level=notice'] : []),
    '-d', dir,
    '-o', outName,
    ...(referer ? [`--referer=${referer}`] : []),
    ...(userAgent ? [`--user-agent=${userAgent}`] : []),
    '--header=Accept: */*',
    '--header=Accept-Encoding: identity',
    '--header=Sec-Fetch-Dest: video',
    '--header=Sec-Fetch-Mode: no-cors',
    `--header=Sec-Fetch-Site: ${secFetchSite}`,
    ...(cookie ? [`--header=Cookie: ${cookie}`] : []),
    url,
  ];

  const child = new Deno.Command(bin, {
    args,
    cwd: projectRoot,
    env,
    clearEnv: true,
    stdin: 'null',
    stdout: 'piped',
    stderr: 'piped',
  }).spawn();
  activeChild = child;

  const stdoutLines = [];
  let lastProgAt = 0;

  const handleLine = (rawLine) => {
    if (cancelled) return;
    const line = stripAnsi(rawLine).trim();
    if (!line) return;
    const pm = /\((\d+(?:\.\d+)?)%\)(?:.*?\bDL:([^\s\]]+))?(?:.*?\bETA:([^\s\]]+))?/i.exec(line);
    if (pm) {
      const now = Date.now();
      if (now - lastProgAt >= 300) {
        lastProgAt = now;
        const speed = pm[2] ? (/\/s$/i.test(pm[2]) ? pm[2] : `${pm[2]}/s`) : '';
        const eta = pm[3] || '';
        onPercent?.({ pct: Number(pm[1]), speed, eta });
      }
      return;
    }
    stdoutLines.push(line);
  };

  const readStdout = async () => {
    const reader = child.stdout.getReader();
    const dec = new TextDecoder('utf-8');
    let buf = '';
    while (true) {
      const { value, done } = await reader.read();
      if (done) break;
      buf += dec.decode(value, { stream: true });
      const parts = buf.split(/[\r\n]+/);
      buf = parts.pop() ?? '';
      for (const part of parts) handleLine(part);
    }
    buf += dec.decode();
    if (buf) handleLine(buf);
  };

  const [, stderrText, status] = await Promise.all([
    readStdout(),
    new Response(child.stderr).text(),
    child.status,
  ]);
  activeChild = null;
  const outPath = `${dir}\\${outName}`;
  return {
    ok: status.code === 0 && await isNonEmptyFile(outPath),
    code: status.code,
    stderrText,
    stdoutText: stdoutLines.join('\n'),
    outPath,
  };
}

async function readFileHead(path, maxBytes = 512) {
  let file;
  try {
    file = await Deno.open(path, { read: true });
    const buf = new Uint8Array(maxBytes);
    const n = await file.read(buf);
    return n && n > 0 ? buf.subarray(0, n) : new Uint8Array(0);
  } catch {
    return new Uint8Array(0);
  } finally {
    try { file?.close(); } catch { /* ignore */ }
  }
}

async function handleAria2c(msg, env) {
  const { url, referer, userAgent, cookie, filename, expectedSize: rawExpectedSize, kind: rawKind } = msg;
  const expectedSize = rawExpectedSize != null && Number(rawExpectedSize) > 0 ? Number(rawExpectedSize) : null;
  const kind = typeof rawKind === 'string' && rawKind.trim() ? rawKind.trim().toLowerCase() : (filename?.toLowerCase().endsWith('.webm') ? 'webm' : 'mp4');
  if (typeof url !== 'string' || !/^https?:\/\//i.test(url)) {
    writeMessage({ status: 'error', message: 'Invalid stream URL', tier: 'aria2c' });
    return;
  }

  const aria2Bin = await resolveBinary('aria2c.exe', 'aria2c', env);
  if (!aria2Bin) {
    writeMessage({ status: 'error', code: 'ARIA2C_NOT_FOUND', message: 'aria2c not found', tier: 'aria2c' });
    return;
  }

  const validReferer = typeof referer === 'string' && /^https?:\/\//i.test(referer) ? cleanHeaderVal(referer) : null;
  const validUa = cleanHeaderVal(userAgent);
  const validCookie = cleanHeaderVal(cookie);
  const safeFilename = sanitizeAriaFilename(filename);
  const finalPath = `${downloadsDir}\\${safeFilename}`;

  watchDisconnect();
  writeMessage({ status: 'started', tier: 'aria2c' });

  if ((await isNonEmptyFile(finalPath)) && !(await isNonEmptyFile(`${finalPath}.aria2`))) {
    writeMessage({ status: 'completed', filename: safeFilename, alreadyExists: true, tier: 'aria2c' });
    return;
  }

  tempDir = await Deno.makeTempDir({ prefix: 'streamgrab-aria2-' });
  const logPath = await createLogPath('aria2c');
  activeLogPath = logPath;
  try {
    const res = await runAria2cTrack({
      bin: aria2Bin,
      url,
      dir: tempDir,
      outName: safeFilename,
      referer: validReferer,
      userAgent: validUa,
      cookie: validCookie,
      logPath,
      env,
      onPercent: ({ pct, speed, eta }) => {
        writeMessage({ status: 'progress', percent: `${pct}%`, speed, eta, tier: 'aria2c' });
      },
    });
    if (cancelled) {
      await cancelDone;
      return;
    }

    if (res.ok) {
      let actualSize = 0;
      try { actualSize = (await Deno.stat(res.outPath)).size; } catch { /* ignore */ }
      const headBytes = await readFileHead(res.outPath, 512);
      const check = validateDownloadedMedia({ actualSize, expectedSize, headBytes, kind });
      if (!check.ok) {
        await removeFileSafe(res.outPath);
        const detailMsg = check.reason === 'truncated-download'
          ? `Downloaded file too small (${actualSize} bytes vs expected ${expectedSize ?? 'unknown'})`
          : `Downloaded file is not valid ${kind.toUpperCase()} media (sniff=${check.sniff || 'empty'})`;
        await appendSessionLog({
          source: 'aria2c',
          event: 'error',
          tier: 'aria2c',
          httpStatus: res.httpStatus ?? null,
          reason: check.reason,
          bytes: actualSize,
          contentLength: expectedSize,
          url,
          filename: safeFilename,
          message: detailMsg,
          logFile: logPath,
        }, { censorMode: msg?.censorMode, censorDomains: msg?.censorDomains });
        activeLogPath = null;
        writeMessage({
          status: 'error',
          tier: 'aria2c',
          code: 'INTEGRITY_FAILED',
          reason: check.reason,
          fallback: true,
          expectedSize,
          actualSize,
          sniff: check.sniff,
          httpStatus: res.httpStatus ?? null,
          message: detailMsg,
          logPath,
          logTail: redactText(tailText(`${detailMsg}\nsniff=${check.sniff}`, 6000), { censorMode: msg?.censorMode, censorDomains: msg?.censorDomains }),
        });
        return;
      }
      await moveFile(res.outPath, finalPath);
      await removeFileSafe(logPath);
      activeLogPath = null;
      await appendSessionLog({ source: 'aria2c', event: 'completed', tier: 'aria2c', bytes: actualSize, contentLength: expectedSize, url, filename: safeFilename }, { censorMode: msg?.censorMode, censorDomains: msg?.censorDomains });
      writeMessage({ status: 'completed', filename: safeFilename, alreadyExists: false, tier: 'aria2c', bytes: actualSize, logPath: sessionLogPath });
    } else {
      let fullLog = '';
      try { fullLog = await Deno.readTextFile(logPath); } catch { /* ignore */ }
      const { reason, httpStatus, detail } = summarizeAria2cError({
        stderr: res.stderrText,
        stdout: res.stdoutText,
        log: fullLog,
        exitCode: res.code,
      });
      const rOpts = { censorMode: msg?.censorMode, censorDomains: msg?.censorDomains };
      const safeDetail = redactText(detail || `aria2c exited with code ${res.code}`, rOpts);
      const logTail = redactText(tailText(fullLog || res.stderrText || res.stdoutText, 6000), rOpts);
      activeLogPath = null;
      await appendSessionLog({ source: 'aria2c', event: 'error', tier: 'aria2c', url, httpStatus, reason, message: safeDetail, logFile: logPath }, rOpts);
      writeMessage({
        status: 'error',
        tier: 'aria2c',
        code: res.code,
        reason,
        httpStatus,
        message: safeDetail,
        logPath,
        logTail,
      });
    }
  } finally {
    if (cancelled && cancelDone) await cancelDone;
    else await cleanupTempDir(tempDir);
    tempDir = null;
  }
}

async function fetchTrackFallback({ url, outPath, referer, userAgent, cookie, onPercent }) {
  const ac = new AbortController();
  activeFetchAc = ac;
  try {
    const headers = {};
    if (referer) headers.Referer = referer;
    if (userAgent) headers['User-Agent'] = userAgent;
    if (cookie) headers.Cookie = cookie;
    const res = await fetch(url, { headers, signal: ac.signal });
    if (!res.ok) {
      return { ok: false, code: 1, httpStatus: res.status, stderrText: `HTTP/${res.status} ${res.statusText}`, stdoutText: '', outPath };
    }
    const total = Number(res.headers.get('content-length')) || 0;
    const file = await Deno.open(outPath, { write: true, create: true, truncate: true });
    let got = 0;
    let lastProgAt = 0;
    try {
      const reader = res.body?.getReader();
      if (!reader) return { ok: false, code: 1, stderrText: 'Empty response body', stdoutText: '', outPath };
      while (true) {
        const { value, done } = await reader.read();
        if (done) break;
        if (value) {
          let written = 0;
          while (written < value.byteLength) written += await file.write(value.subarray(written));
          got += value.byteLength;
          if (total > 0) {
            const now = Date.now();
            if (now - lastProgAt >= 300) {
              lastProgAt = now;
              onPercent?.({ pct: Math.min(100, Math.round((got / total) * 100)), speed: '', eta: '' });
            }
          }
        }
      }
    } finally {
      file.close();
    }
    return { ok: await isNonEmptyFile(outPath), code: 0, stderrText: '', stdoutText: '', outPath };
  } catch (err) {
    return { ok: false, code: 1, stderrText: String(err?.message || err), stdoutText: '', outPath };
  } finally {
    if (activeFetchAc === ac) activeFetchAc = null;
  }
}

async function handleMeta(msg, env) {
  const rawMode = msg?.mode;
  const mode = rawMode === 'video' || rawMode === 'audio' ? rawMode : 'av';
  const validUrlOrEmpty = (u) => (typeof u === 'string' && /^https?:\/\//i.test(u) ? u : '');
  const videoUrl = validUrlOrEmpty(msg?.videoUrl);
  const audioUrl = validUrlOrEmpty(msg?.audioUrl);
  const muxedUrl = validUrlOrEmpty(msg?.muxedUrl);

  const hasReq =
    mode === 'video' ? !!(videoUrl || muxedUrl)
    : mode === 'audio' ? !!(audioUrl || muxedUrl)
    : !!(muxedUrl || videoUrl || audioUrl);
  if (!hasReq) {
    writeMessage({ status: 'error', tier: 'meta', message: 'No valid media track URL provided' });
    return;
  }

  const baseName = sanitizeAriaFilename(msg?.filename || 'meta-video.mp4');
  const stem = baseName.replace(/\.[a-z0-9]{1,8}$/i, '').trim() || 'meta-video';
  const outFilename =
    mode === 'video' ? `${stem} [video].mp4`
    : mode === 'audio' ? `${stem} [audio].m4a`
    : `${stem}.mp4`;
  const finalPath = `${downloadsDir}\\${outFilename}`;

  const validReferer = typeof msg?.referer === 'string' && /^https?:\/\//i.test(msg.referer) ? cleanHeaderVal(msg.referer) : null;
  const validUa = cleanHeaderVal(msg?.userAgent);
  const validCookie = cleanHeaderVal(msg?.cookie);

  watchDisconnect();
  writeMessage({ status: 'started', tier: 'meta' });

  if (await isNonEmptyFile(finalPath)) {
    writeMessage({ status: 'completed', filename: outFilename, alreadyExists: true, tier: 'meta' });
    return;
  }

  const [aria2Bin, ffmpegBin] = await Promise.all([
    resolveBinary('aria2c.exe', 'aria2c', env),
    resolveBinary('ffmpeg.exe', 'ffmpeg', env, '-version'),
  ]);

  const needsSeparateMux = mode === 'av' && !!videoUrl && !!audioUrl;
  if (needsSeparateMux && !ffmpegBin) {
    writeMessage({
      status: 'error',
      tier: 'meta',
      reason: 'ffmpeg-missing',
      message: 'ffmpeg not found',
    });
    return;
  }

  tempDir = await Deno.makeTempDir({ prefix: 'streamgrab-meta-' });
  const logPath = await createLogPath('meta');
  activeLogPath = logPath;

  const downloadTrack = async (url, outName, weightStart, weightSpan) => {
    const onPercent = ({ pct, speed, eta }) => {
      const scaled = Math.min(100, Math.max(0, Math.round(weightStart + (pct / 100) * weightSpan)));
      writeMessage({ status: 'progress', percent: `${scaled}%`, speed, eta, tier: aria2Bin ? 'aria2c' : 'meta' });
    };
    if (aria2Bin) {
      return await runAria2cTrack({
        bin: aria2Bin,
        url,
        dir: tempDir,
        outName,
        referer: validReferer,
        userAgent: validUa,
        cookie: validCookie,
        logPath,
        env,
        onPercent,
      });
    }
    return await fetchTrackFallback({
      url,
      outPath: `${tempDir}\\${outName}`,
      referer: validReferer,
      userAgent: validUa,
      cookie: validCookie,
      onPercent,
    });
  };

  const failTrack = async (res) => {
    let fullLog = '';
    try { fullLog = await Deno.readTextFile(logPath); } catch { /* ignore */ }
    const summary = summarizeAria2cError({
      stderr: res.stderrText,
      stdout: res.stdoutText,
      log: fullLog,
      exitCode: res.code,
    });
    const httpStatus = res.httpStatus ?? summary.httpStatus;
    const reason = httpStatus === 416 ? 'range' : (httpStatus ? 'http' : summary.reason);
    const rOpts = { censorMode: msg?.censorMode, censorDomains: msg?.censorDomains };
    const safeDetail = redactText(summary.detail || `Download failed with code ${res.code}`, rOpts);
    const logTail = redactText(tailText(fullLog || res.stderrText || res.stdoutText, 6000), rOpts);
    activeLogPath = null;
    await appendSessionLog({ source: 'meta', event: 'error', tier: 'meta', url, httpStatus, reason, message: safeDetail, logFile: logPath }, rOpts);
    writeMessage({
      status: 'error',
      tier: 'meta',
      code: res.code,
      reason,
      httpStatus,
      message: safeDetail,
      logPath,
      logTail,
    });
  };

  try {
    let videoPath = null;
    let audioPath = null;
    let muxedPath = null;

    if (needsSeparateMux) {
      const vr = await downloadTrack(videoUrl, 'track_video.mp4', 0, 80);
      if (cancelled) { await cancelDone; return; }
      if (!vr.ok) { await failTrack(vr); return; }
      videoPath = vr.outPath;

      const ar = await downloadTrack(audioUrl, 'track_audio.m4a', 80, 20);
      if (cancelled) { await cancelDone; return; }
      if (!ar.ok) { await failTrack(ar); return; }
      audioPath = ar.outPath;
    } else if (mode === 'video') {
      const src = videoUrl || muxedUrl;
      const vr = await downloadTrack(src, 'track_video.mp4', 0, 100);
      if (cancelled) { await cancelDone; return; }
      if (!vr.ok) { await failTrack(vr); return; }
      if (videoUrl) videoPath = vr.outPath;
      else muxedPath = vr.outPath;
    } else if (mode === 'audio') {
      const src = audioUrl || muxedUrl;
      const ar = await downloadTrack(src, 'track_audio.m4a', 0, 100);
      if (cancelled) { await cancelDone; return; }
      if (!ar.ok) { await failTrack(ar); return; }
      if (audioUrl) audioPath = ar.outPath;
      else muxedPath = ar.outPath;
    } else {
      const src = muxedUrl || videoUrl || audioUrl;
      const mr = await downloadTrack(src, 'track_muxed.mp4', 0, 100);
      if (cancelled) { await cancelDone; return; }
      if (!mr.ok) { await failTrack(mr); return; }
      if (muxedUrl) muxedPath = mr.outPath;
      else if (videoUrl) videoPath = mr.outPath;
      else audioPath = mr.outPath;
    }

    const tempOut = `${tempDir}\\output_${outFilename}`;
    const shouldFfmpeg = !!ffmpegBin && (needsSeparateMux || (mode === 'video' && !!muxedPath) || (mode === 'audio' && !!muxedPath));
    let finalTempPath = tempOut;

    if (shouldFfmpeg) {
      writeMessage({ status: 'merging', tier: 'meta' });
      const ffArgs = buildMetaFfmpegArgs(mode, { video: videoPath, audio: audioPath, muxed: muxedPath }, tempOut);
      const ffChild = new Deno.Command(ffmpegBin, {
        args: ffArgs,
        cwd: projectRoot,
        env,
        clearEnv: true,
        stdin: 'null',
        stdout: 'null',
        stderr: 'piped',
      }).spawn();
      activeChild = ffChild;
      const [ffErr, ffStatus] = await Promise.all([
        new Response(ffChild.stderr).text(),
        ffChild.status,
      ]);
      activeChild = null;
      if (cancelled) { await cancelDone; return; }
      if (ffStatus.code !== 0 || !(await isNonEmptyFile(tempOut))) {
        await Deno.writeTextFile(logPath, `\n[ffmpeg]\n${ffErr}\n`, { append: true }).catch(() => {});
        activeLogPath = null;
        writeMessage({
          status: 'error',
          tier: 'meta',
          reason: 'mux-failed',
          message: lastErrorLine(ffErr, '') || `ffmpeg exited with code ${ffStatus.code}`,
          logPath,
          logTail: await readLogTail(logPath),
        });
        return;
      }
    } else {
      finalTempPath = videoPath || muxedPath || audioPath;
    }

    await moveFile(finalTempPath, finalPath);
    await removeFileSafe(logPath);
    activeLogPath = null;
    writeMessage({ status: 'completed', filename: outFilename, alreadyExists: false, tier: 'meta' });
  } finally {
    if (cancelled && cancelDone) await cancelDone;
    else await cleanupTempDir(tempDir);
    tempDir = null;
  }
}

async function spawnDetachedVerbatim(cmd) {
  return new Promise((resolve) => {
    let settled = false;
    const finish = (res) => {
      if (settled) return;
      settled = true;
      resolve(res);
    };
    try {
      const child = spawn(cmd.bin, cmd.args, {
        detached: true,
        stdio: 'ignore',
        windowsHide: false,
        windowsVerbatimArguments: !!cmd.windowsVerbatimArguments,
      });
      child.once('error', (err) => finish({ ok: false, error: String(err?.message || err) }));
      child.once('spawn', () => {
        try { child.unref(); } catch { /* ignore */ }
        finish({ ok: true });
      });
      setTimeout(() => finish({ ok: true }), 250);
    } catch (err) {
      finish({ ok: false, error: String(err?.message || err) });
    }
  });
}

async function handleRevealLog(msg) {
  const requested = typeof msg?.path === 'string' && msg.path.trim() ? msg.path.trim() : '';
  if (requested && (!/\.log$/i.test(requested) || !isPathInside(requested, logsDir))) {
    writeMessage({ status: 'error', message: 'Invalid log path' });
    return;
  }
  try {
    await Deno.mkdir(logsDir, { recursive: true });
    let target = '';
    if (requested && await isNonEmptyFile(requested)) {
      target = requested;
    } else if (await isNonEmptyFile(sessionLogPath)) {
      target = sessionLogPath;
    }
    const cmds = buildRevealLogCommands(target, logsDir);
    let lastErr = 'No reveal command available';
    for (const cmd of cmds) {
      const res = await spawnDetachedVerbatim(cmd);
      if (res.ok) {
        writeMessage({ status: 'ok', logPath: cmd.logPath });
        return;
      }
      lastErr = res.error || lastErr;
    }
    await appendSessionLog({ source: 'host', event: 'reveal-log-error', message: lastErr });
    writeMessage({ status: 'error', message: lastErr });
  } catch (err) {
    const errMsg = String(err?.message || err);
    await appendSessionLog({ source: 'host', event: 'reveal-log-error', message: errMsg });
    writeMessage({ status: 'error', message: errMsg });
  }
}

async function handleClearLogs() {
  try {
    await Deno.mkdir(logsDir, { recursive: true });
    let deleted = 0;
    for await (const entry of Deno.readDir(logsDir)) {
      if (!entry.isFile) continue;
      if (!/\.(log|txt)(\.\d+)?$/i.test(entry.name)) continue;
      const fullPath = `${logsDir}\\${entry.name}`;
      if (!isPathInside(fullPath, logsDir)) continue;
      try {
        await Deno.remove(fullPath);
        deleted++;
      } catch {
        // Skip files locked by another active process.
      }
    }
    writeMessage({ status: 'ok', deleted });
  } catch (err) {
    writeMessage({ status: 'error', message: String(err?.message || err) });
  }
}

async function handleYtdlp(msg, env) {
  const { url, referer, quality: rawQuality } = msg;
  const quality = normalizeQuality(rawQuality);
  const qualityArgs = getQualityArgs(quality);

  if (typeof url !== 'string' || !/^https?:\/\//i.test(url)) {
    writeMessage({ status: 'error', message: 'Invalid stream URL' });
    return;
  }
  const validReferer = typeof referer === 'string' && /^https?:\/\//i.test(referer) ? referer : null;

  watchDisconnect();

  const localYtDlp = `${projectRoot}\\yt-dlp.exe`;
  const ytDlpPath = (await isNonEmptyFile(localYtDlp)) ? localYtDlp : 'yt-dlp';

  writeMessage({ status: 'started' });

  // Fast local check by Vimeo ID before spawning yt-dlp.
  const vimeoId = extractVimeoId(url);
  if (vimeoId) {
    const existing = await findExistingByVimeoId(downloadsDir, vimeoId, quality);
    if (existing) {
      writeMessage({ status: 'completed', filename: existing, alreadyExists: true });
      return;
    }
  }

  // Metadata probe so yt-dlp tells us the final target path before downloading any segments.
  // --encoding utf-8 is required because PyInstaller-frozen yt-dlp.exe ignores PYTHONIOENCODING.
  const probeArgs = [
    '--encoding', 'utf-8',
    '--skip-download',
    '--no-warnings',
    '--print', 'after_move:filepath',
    '--print', 'filename',
    ...qualityArgs,
    '-P', downloadsDir,
    ...(validReferer ? ['--referer', validReferer] : []),
    url,
  ];
  const probeChild = new Deno.Command(ytDlpPath, {
    args: probeArgs,
    cwd: projectRoot,
    env,
    clearEnv: true,
    stdin: 'null',
    stdout: 'piped',
    stderr: 'piped',
  }).spawn();
  activeChild = probeChild;
  const [probeOut, , probeStatus] = await Promise.all([
    new Response(probeChild.stdout).text(),
    new Response(probeChild.stderr).text(),
    probeChild.status,
  ]);
  activeChild = null;
  if (cancelled) {
    await cancelDone;
    return;
  }
  if (probeStatus.code === 0) {
    for (const line of probeOut.split(/\r?\n/)) {
      const existing = await findExistingFromPath(downloadsDir, line, quality);
      if (existing) {
        writeMessage({ status: 'completed', filename: existing, alreadyExists: true });
        return;
      }
    }
  }

  tempDir = await Deno.makeTempDir({ prefix: 'streamgrab-' });
  try {
    const args = [
      '--encoding', 'utf-8',
      '-N', '8',
      '--newline',
      '--progress-template', 'download:STREAMGRAB_PROG|%(progress._percent_str)s|%(progress._eta_str)s|%(progress._speed_str)s',
      '--progress-template', 'postprocess:STREAMGRAB_MERGE',
      ...qualityArgs,
      '-P', downloadsDir,
      '-P', `temp:${tempDir}`,
      ...(validReferer ? ['--referer', validReferer] : []),
      url,
    ];

    const child = new Deno.Command(ytDlpPath, {
      args,
      cwd: projectRoot,
      env,
      clearEnv: true,
      stdin: 'null',
      stdout: 'piped',
      stderr: 'piped',
    }).spawn();
    activeChild = child;

    const stdoutLines = [];
    let alreadyExists = false;
    let lastProgAt = 0;
    let sentMerging = false;

    const handleStdoutLine = (rawLine) => {
      if (cancelled) return;
      const line = stripAnsi(rawLine).trim();
      if (!line) return;
      if (line.startsWith('STREAMGRAB_PROG|')) {
        const [, rawPct = '', rawEta = '', rawSpeed = ''] = line.split('|');
        const now = Date.now();
        if (now - lastProgAt >= 300) {
          lastProgAt = now;
          writeMessage({ status: 'progress', percent: rawPct.trim(), eta: rawEta.trim(), speed: rawSpeed.trim() });
        }
        return;
      }
      if (line.startsWith('STREAMGRAB_MERGE')) {
        if (!sentMerging) {
          sentMerging = true;
          writeMessage({ status: 'merging' });
        }
        return;
      }
      stdoutLines.push(line);
      if (!sentMerging && /^\[Merger\]\s+Merging formats/i.test(line)) {
        sentMerging = true;
        writeMessage({ status: 'merging' });
      }
      if (/has already been downloaded/i.test(line)) alreadyExists = true;
    };

    const readStdout = async () => {
      const reader = child.stdout.getReader();
      const dec = new TextDecoder('utf-8');
      let buf = '';
      while (true) {
        const { value, done } = await reader.read();
        if (done) break;
        buf += dec.decode(value, { stream: true });
        const parts = buf.split(/\r?\n/);
        buf = parts.pop() ?? '';
        for (const part of parts) handleStdoutLine(part);
      }
      buf += dec.decode();
      if (buf) handleStdoutLine(buf);
    };

    const [, stderrText, status] = await Promise.all([
      readStdout(),
      new Response(child.stderr).text(),
      child.status,
    ]);
    activeChild = null;
    if (cancelled) {
      await cancelDone;
    } else {
      const stdoutText = stdoutLines.join('\n');
      if (status.code === 0) {
        const fname = extractFilename(stdoutText);
        await appendSessionLog({ source: 'ytdlp', event: 'completed', tier: 'ytdlp', url, filename: fname, status: alreadyExists ? 'exists' : 'ok' }, { censorMode: msg?.censorMode, censorDomains: msg?.censorDomains });
        writeMessage({ status: 'completed', filename: fname, alreadyExists, logPath: sessionLogPath });
      } else {
        const rOpts = { censorMode: msg?.censorMode, censorDomains: msg?.censorDomains };
        const errMsg = redactText(lastErrorLine(stderrText, stdoutText) || `yt-dlp exited with code ${status.code}`, rOpts);
        const jobLogPath = await createLogPath('ytdlp');
        const redactedBody = redactText([stderrText, stdoutText].filter(Boolean).join('\n'), rOpts);
        await Deno.writeTextFile(jobLogPath, `${formatLogEntry({ source: 'ytdlp', event: 'error', tier: 'ytdlp', url, message: errMsg }, rOpts)}\n${redactedBody}\n`).catch(() => {});
        const logTail = redactText(tailText(redactedBody || errMsg, 6000), rOpts);
        await appendSessionLog({ source: 'ytdlp', event: 'error', tier: 'ytdlp', url, message: errMsg, logFile: jobLogPath }, rOpts);
        writeMessage({ status: 'error', message: errMsg, logPath: jobLogPath, logTail });
      }
    }
  } finally {
    if (cancelled && cancelDone) await cancelDone;
    else await cleanupTempDir(tempDir);
    tempDir = null;
  }
}

async function detectFfmpegPackageId(binPath, env, wingetOk) {
  // Fast path: inspect resolved executable path(s) for WinGet package folder names.
  const candidates = [];
  if (binPath && (binPath.includes('\\') || binPath.includes('/'))) {
    candidates.push(binPath);
  } else {
    try {
      const whereRes = await new Deno.Command('where.exe', {
        args: ['ffmpeg'],
        env,
        clearEnv: true,
        stdin: 'null',
        stdout: 'piped',
        stderr: 'null',
      }).output();
      if (whereRes.success) {
        const lines = new TextDecoder('utf-8').decode(whereRes.stdout).split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
        candidates.push(...lines);
      }
    } catch { /* ignore */ }
  }

  for (const p of candidates) {
    const direct = detectFfmpegPackageIdFromText(p);
    if (direct) return direct;
    try {
      const real = await Deno.realPath(p);
      const fromReal = detectFfmpegPackageIdFromText(real);
      if (fromReal) return fromReal;
    } catch { /* ignore */ }
  }

  // Fallback: query WinGet strictly with whitelisted exact package IDs.
  if (wingetOk) {
    const checks = await Promise.all(FFMPEG_WINGET_IDS.map(async (id) => {
      try {
        const res = await new Deno.Command('winget', {
          args: ['list', '--id', id, '--exact', '--accept-source-agreements'],
          env,
          clearEnv: true,
          stdin: 'null',
          stdout: 'piped',
          stderr: 'null',
        }).output();
        if (!res.success) return null;
        const out = new TextDecoder('utf-8').decode(res.stdout);
        return detectFfmpegPackageIdFromText(out) === id ? id : null;
      } catch {
        return null;
      }
    }));
    return checks.find(Boolean) ?? null;
  }

  return null;
}

async function probeDep(dep, env, wingetOk = false) {
  const cfg = DEP_PACKAGES[dep];
  if (!cfg) return { installed: false, version: null, source: null, package_id: null };
  const local = `${projectRoot}\\${cfg.localName}`;
  const hasLocal = await isNonEmptyFile(local);
  const bin = hasLocal ? local : cfg.pathName;
  const source = hasLocal ? 'local' : 'path';
  try {
    const res = await new Deno.Command(bin, {
      args: [cfg.versionArg],
      env,
      clearEnv: true,
      stdin: 'null',
      stdout: 'piped',
      stderr: 'piped',
    }).output();
    if (!res.success) return { installed: false, version: null, source: null, package_id: null };
    const dec = new TextDecoder('utf-8');
    const out = `${dec.decode(res.stdout)}\n${dec.decode(res.stderr)}`;
    const package_id = dep === 'ffmpeg'
      ? await detectFfmpegPackageId(bin, env, wingetOk)
      : cfg.id;
    return { installed: true, version: parseDepVersion(dep, out), source, package_id };
  } catch {
    return { installed: false, version: null, source: null, package_id: null };
  }
}

async function isWingetAvailable(env) {
  try {
    const res = await new Deno.Command('winget', {
      args: ['--version'],
      env,
      clearEnv: true,
      stdin: 'null',
      stdout: 'null',
      stderr: 'null',
    }).output();
    return !!res.success;
  } catch {
    return false;
  }
}

async function fetchLatestGithubTag(repo, timeoutMs = 5000) {
  const ac = new AbortController();
  const timer = setTimeout(() => ac.abort(), timeoutMs);
  try {
    const res = await fetch(`https://api.github.com/repos/${repo}/releases/latest`, {
      signal: ac.signal,
      headers: {
        'Accept': 'application/vnd.github+json',
        'User-Agent': 'StreamGrab',
      },
    });
    if (res.status === 403 || res.status === 429) {
      return { tag: null, error: 'rate-limited' };
    }
    if (!res.ok) {
      return { tag: null, error: `http-${res.status}` };
    }
    const json = await res.json();
    const rawTag = typeof json?.tag_name === 'string' ? json.tag_name.trim() : '';
    const cleaned = rawTag.replace(/^(?:release[-_ ]?|v)/i, '');
    return { tag: cleaned || null, error: null };
  } catch (err) {
    if (err?.name === 'NotCapable') {
      return { tag: null, error: 'net-denied' };
    }
    return { tag: null, error: err?.name === 'AbortError' ? 'timeout' : 'offline' };
  } finally {
    clearTimeout(timer);
  }
}

async function queryWingetUpgradeTable(env, timeoutMs = 8000) {
  try {
    const child = new Deno.Command('winget', {
      args: ['upgrade', '--accept-source-agreements', '--disable-interactivity'],
      env,
      clearEnv: true,
      stdin: 'null',
      stdout: 'piped',
      stderr: 'piped',
    }).spawn();
    const timer = setTimeout(() => { try { child.kill(); } catch { /* ignore */ } }, timeoutMs);
    const [stdoutBytes, stderrBytes] = await Promise.all([
      new Response(child.stdout).arrayBuffer(),
      new Response(child.stderr).arrayBuffer(),
      child.status,
    ]);
    clearTimeout(timer);
    const dec = new TextDecoder('utf-8');
    return `${dec.decode(stdoutBytes)}\n${dec.decode(stderrBytes)}`;
  } catch {
    return '';
  }
}

async function handleDepsCheckUpdates(env) {
  const winget = await isWingetAvailable(env);
  const [aria2c, ytdlp, ffmpeg, wingetOut] = await Promise.all([
    probeDep('aria2c', env, winget),
    probeDep('yt-dlp', env, winget),
    probeDep('ffmpeg', env, winget),
    winget ? queryWingetUpgradeTable(env) : Promise.resolve(''),
  ]);
  const probed = { aria2c, 'yt-dlp': ytdlp, ffmpeg };
  const updates = {};

  await Promise.all(['aria2c', 'yt-dlp', 'ffmpeg'].map(async (dep) => {
    const info = probed[dep];
    if (!info?.installed) {
      updates[dep] = { installedVersion: null, latestVersion: null, updateAvailable: false };
      return;
    }
    const pkgId = info.package_id || DEP_PACKAGES[dep].id;
    const wg = wingetOut ? parseWingetUpgradeTable(wingetOut, pkgId) : null;
    if (wg?.latestVersion) {
      const cmp = compareVersions(info.version, wg.latestVersion);
      updates[dep] = {
        installedVersion: info.version,
        latestVersion: wg.latestVersion,
        updateAvailable: cmp !== null ? cmp < 0 : wg.latestVersion !== info.version,
      };
      return;
    }
    const repo = dep === 'ffmpeg' ? DEP_GITHUB_REPOS[pkgId] : DEP_GITHUB_REPOS[dep];
    if (!repo) {
      updates[dep] = {
        installedVersion: info.version,
        latestVersion: info.version,
        updateAvailable: false,
      };
      return;
    }
    const gh = await fetchLatestGithubTag(repo);
    if (gh.error || !gh.tag) {
      updates[dep] = {
        installedVersion: info.version,
        latestVersion: null,
        updateAvailable: false,
        error: gh.error || 'unavailable',
      };
      return;
    }
    const cmp = compareVersions(info.version, gh.tag);
    if (cmp === null) {
      // Nightly / non-semver local version (e.g. N-129398-g...): don't fail the update check.
      updates[dep] = {
        installedVersion: info.version,
        latestVersion: null,
        updateAvailable: false,
      };
      return;
    }
    updates[dep] = {
      installedVersion: info.version,
      latestVersion: gh.tag,
      updateAvailable: cmp < 0,
    };
  }));

  writeMessage({ status: 'deps-updates', updates });
}

async function handleDepsCheck(env) {
  const winget = await isWingetAvailable(env);
  const [aria2c, ytdlp, ffmpeg] = await Promise.all([
    probeDep('aria2c', env, winget),
    probeDep('yt-dlp', env, winget),
    probeDep('ffmpeg', env, winget),
  ]);
  writeMessage({
    status: 'deps',
    winget,
    deps: { aria2c, 'yt-dlp': ytdlp, ffmpeg },
  });
}

async function runDepCommand(bin, args, env) {
  const child = new Deno.Command(bin, {
    args,
    cwd: projectRoot,
    env,
    clearEnv: true,
    stdin: 'null',
    stdout: 'piped',
    stderr: 'piped',
  }).spawn();
  activeChild = child;
  const dec = new TextDecoder('utf-8');
  const [stdoutBytes, stderrBytes, status] = await Promise.all([
    new Response(child.stdout).arrayBuffer(),
    new Response(child.stderr).arrayBuffer(),
    child.status,
  ]);
  activeChild = null;
  return {
    code: status.code,
    stdoutText: dec.decode(stdoutBytes),
    stderrText: dec.decode(stderrBytes),
  };
}

async function handleDepsManage(msg, env) {
  const dep = msg?.dep;
  const op = msg?.op;
  const wingetOk = await isWingetAvailable(env);
  const ytdlpBin = dep === 'yt-dlp' && op === 'update'
    ? await resolveBinary('yt-dlp.exe', 'yt-dlp', env)
    : null;
  // Detect installed ffmpeg WinGet package inside the host instead of trusting extension input.
  let detectedFfmpegId = null;
  if (dep === 'ffmpeg' && op === 'update') {
    const ffmpegBin = await resolveBinary('ffmpeg.exe', 'ffmpeg', env, '-version');
    if (ffmpegBin) {
      detectedFfmpegId = await detectFfmpegPackageId(ffmpegBin, env, wingetOk);
    }
  }

  // Strictly validate against the hardcoded whitelist; never accept arbitrary commands or args.
  const spec = buildDepCommandSpec(dep, op, { ytdlpBin, packageId: detectedFfmpegId });
  if (!spec) {
    writeMessage({
      status: 'error',
      dep: String(dep || ''),
      op: String(op || ''),
      reason: 'invalid-dep',
      message: 'Unsupported dependency or operation.',
    });
    return;
  }

  watchDisconnect();
  writeMessage({ status: 'started', dep, op });

  if (spec.usesWinget && !wingetOk) {
    writeMessage({
      status: 'error',
      dep,
      op,
      reason: 'winget-missing',
      message: 'winget is not available on this system.',
    });
    return;
  }

  let res;
  try {
    res = await runDepCommand(spec.bin, spec.args, env);
  } catch (err) {
    activeChild = null;
    if (cancelled) { await cancelDone; return; }
    writeMessage({ status: 'error', dep, op, message: String(err?.message || err).slice(0, 240) });
    return;
  }
  if (cancelled) { await cancelDone; return; }

  const firstCombined = `${stripAnsi(res.stdoutText)}\n${stripAnsi(res.stderrText)}`;
  if (
    dep === 'yt-dlp' &&
    op === 'update' &&
    !spec.usesWinget &&
    res.code !== 0 &&
    spec.wingetFallbackArgs &&
    /pip|winget|package manager|cannot self-update|unable to self-update/i.test(firstCombined) &&
    await isWingetAvailable(env)
  ) {
    try {
      res = await runDepCommand('winget', spec.wingetFallbackArgs, env);
    } catch (err) {
      activeChild = null;
      if (cancelled) { await cancelDone; return; }
      writeMessage({ status: 'error', dep, op, message: String(err?.message || err).slice(0, 240) });
      return;
    }
    if (cancelled) { await cancelDone; return; }
  }

  const cleanOut = stripAnsi(res.stdoutText);
  const cleanErr = stripAnsi(res.stderrText);
  const upToDate = isUpToDateOutput(`${cleanOut}\n${cleanErr}`, res.code);
  if (res.code === 0 || upToDate) {
    const info = await probeDep(dep, env, wingetOk);
    writeMessage({
      status: 'completed',
      dep,
      op,
      upToDate,
      installed: info.installed,
      version: info.version,
      package_id: info.package_id,
    });
  } else {
    const rawLine = lastErrorLine(cleanErr, cleanOut) || `${spec.bin} exited with code ${res.code}`;
    writeMessage({
      status: 'error',
      dep,
      op,
      code: res.code,
      message: rawLine.length > 240 ? `${rawLine.slice(0, 237)}...` : rawLine,
    });
  }
}

function getBridgeManifestPath() {
  const localAppData = Deno.env.get('LOCALAPPDATA');
  if (localAppData) return `${localAppData.replace(/[\\/]+$/, '')}\\YT-Sniper\\bridge.json`;
  const home = Deno.env.get('USERPROFILE') || Deno.env.get('HOME') || projectRoot;
  return `${home.replace(/[\\/]+$/, '')}\\.yt_sniper\\bridge.json`;
}

async function readStreamGrabVersion() {
  try {
    const raw = await Deno.readTextFile(`${projectRoot}\\manifest.json`);
    const parsed = JSON.parse(raw);
    return typeof parsed?.version === 'string' ? parsed.version.trim() : null;
  } catch {
    return null;
  }
}

async function resolveDetachedExecutable(exePath, launchArgs) {
  if (launchArgs.length > 0 && /\\python\.exe$/i.test(exePath)) {
    const pythonw = exePath.replace(/python\.exe$/i, 'pythonw.exe');
    if (await isNonEmptyFile(pythonw)) return pythonw;
  }
  return exePath;
}

async function readAndValidateBridge() {
  const manifestPath = getBridgeManifestPath();
  let rawText;
  try {
    rawText = await Deno.readTextFile(manifestPath);
  } catch (err) {
    if (err instanceof Deno.errors.NotFound) {
      return {
        ok: false,
        code: 'BRIDGE_MISSING',
        manifest_path: manifestPath,
        message: 'YT-Sniper bridge.json was not found. Open YT-Sniper once to register the bridge.',
      };
    }
    return {
      ok: false,
      code: 'BRIDGE_INVALID',
      manifest_path: manifestPath,
      message: `Could not read bridge.json: ${String(err?.message || err)}`,
    };
  }

  let parsed;
  try {
    parsed = JSON.parse(rawText);
  } catch (err) {
    return {
      ok: false,
      code: 'BRIDGE_INVALID',
      manifest_path: manifestPath,
      message: `Invalid bridge.json: ${String(err?.message || err)}`,
    };
  }

  const sgVersion = await readStreamGrabVersion();
  const validated = validateBridgeManifest(parsed, { streamgrabVersion: sgVersion });
  if (!validated.ok) {
    return { ...validated, manifest_path: manifestPath };
  }

  if (!(await isNonEmptyFile(validated.exePath))) {
    return {
      ok: false,
      code: 'EXE_NOT_FOUND',
      manifest_path: manifestPath,
      exe_path: validated.exePath,
      message: `YT-Sniper executable not found at ${validated.exePath}`,
    };
  }

  return { ...validated, manifest_path: manifestPath, streamgrab_version: sgVersion };
}

async function handleBridgeCheck() {
  const checkedAt = Date.now();
  const res = await readAndValidateBridge();
  if (!res.ok) {
    writeMessage({ status: 'error', checked_at: checkedAt, ...res });
    return;
  }
  writeMessage({
    ok: true,
    status: 'bridge',
    checked_at: checkedAt,
    manifest_path: res.manifest_path,
    exe_path: res.exePath,
    version: res.version,
    bridge_version: res.bridgeVersion,
    min_streamgrab_version: res.minStreamgrabVersion,
    capabilities: res.capabilities,
  });
}

async function handleBridgeLaunch(msg, env) {
  const targetUrl = typeof msg?.url === 'string' ? msg.url.trim() : '';
  if (!isSafeBridgeTargetUrl(targetUrl)) {
    writeMessage({
      ok: false,
      status: 'error',
      code: 'INVALID_URL',
      message: 'Unsupported or invalid YouTube URL for YT-Sniper handoff.',
    });
    return;
  }

  const bridge = await readAndValidateBridge();
  if (!bridge.ok) {
    writeMessage({ status: 'error', ...bridge });
    return;
  }

  const launchBin = await resolveDetachedExecutable(bridge.exePath, bridge.launchArgs);
  const args = buildBridgeLaunchArgs(bridge.launchArgs, targetUrl);
  const cwdMatch = /^(.*)[\\/][^\\/]+$/.exec(bridge.exePath);
  const cwd = cwdMatch ? cwdMatch[1] : projectRoot;

  try {
    const child = spawn(launchBin, args, {
      cwd,
      env,
      detached: true,
      stdio: 'ignore',
      windowsHide: false,
    });
    await new Promise((resolve, reject) => {
      child.once('spawn', resolve);
      child.once('error', reject);
    });
    child.unref();
    writeMessage({
      ok: true,
      status: 'launched',
      pid: child.pid ?? null,
      bridge_version: bridge.bridgeVersion,
      ytsniper_version: bridge.version,
    });
  } catch (err) {
    writeMessage({
      ok: false,
      status: 'error',
      code: 'LAUNCH_FAILED',
      message: `Failed to launch YT-Sniper: ${String(err?.message || err)}`,
    });
  }
}

try {
  const msg = await readMessage();
  if (msg === null) Deno.exit(0);

  const env = buildChildEnv();
  const action = msg?.action || 'ytdlp';

  if (action === 'probe') {
    const [aria2cBin, ytdlpBin, ffmpegBin] = await Promise.all([
      resolveBinary('aria2c.exe', 'aria2c', env),
      resolveBinary('yt-dlp.exe', 'yt-dlp', env),
      resolveBinary('ffmpeg.exe', 'ffmpeg', env, '-version'),
    ]);
    writeMessage({ status: 'capabilities', aria2c: !!aria2cBin, ytdlp: !!ytdlpBin, ffmpeg: !!ffmpegBin });
  } else if (action === 'bridge-check') {
    await handleBridgeCheck();
  } else if (action === 'bridge-launch') {
    await handleBridgeLaunch(msg, env);
  } else if (action === 'aria2c') {
    await handleAria2c(msg, env);
  } else if (action === 'meta') {
    await handleMeta(msg, env);
  } else if (action === 'reveal-log') {
    await handleRevealLog(msg);
  } else if (action === 'read-log') {
    const requested = typeof msg?.path === 'string' && msg.path.trim() ? msg.path.trim() : '';
    const target = requested && /\.log$/i.test(requested) && isPathInside(requested, logsDir)
      ? requested
      : sessionLogPath;
    const censorMode = msg?.censorMode !== undefined
      ? (msg.censorMode === 'off' || msg.censorMode === 'basic' || msg.censorMode === 'max' ? msg.censorMode : 'basic')
      : (msg?.censorDomains !== undefined ? (msg.censorDomains ? 'basic' : 'off') : 'basic');
    const logTail = await readLogTail(target, { censorMode });
    writeMessage({ status: 'ok', logPath: target, logTail });
  } else if (action === 'clear-logs') {
    await handleClearLogs();
  } else if (action === 'log-event') {
    const censorMode = msg?.censorMode !== undefined
      ? (msg.censorMode === 'off' || msg.censorMode === 'basic' || msg.censorMode === 'max' ? msg.censorMode : 'basic')
      : (msg?.censorDomains !== undefined ? (msg.censorDomains ? 'basic' : 'off') : 'basic');
    await appendSessionLog({
      source: msg?.source || 'ext',
      event: msg?.event || 'event',
      tier: msg?.tier,
      status: msg?.status,
      httpStatus: msg?.httpStatus,
      reason: msg?.reason,
      contentType: msg?.contentType,
      contentLength: msg?.contentLength,
      bytes: msg?.bytes,
      hasCookies: msg?.hasCookies,
      cookieCount: msg?.cookieCount,
      hasReferer: msg?.hasReferer,
      url: msg?.url,
      finalUrl: msg?.finalUrl,
      filename: msg?.filename,
      message: msg?.message,
    }, { newSession: !!msg?.newSession, censorMode });
    writeMessage({ status: 'ok', logPath: sessionLogPath });
  } else if (action === 'deps-check') {
    await handleDepsCheck(env);
  } else if (action === 'deps-check-updates') {
    await handleDepsCheckUpdates(env);
  } else if (action === 'deps-manage') {
    await handleDepsManage(msg, env);
  } else {
    await handleYtdlp(msg, env);
  }
} catch (err) {
  try {
    writeMessage({ status: 'error', message: String(err?.message || err) });
  } catch { /* stdout closed */ }
}
Deno.exit(0);
