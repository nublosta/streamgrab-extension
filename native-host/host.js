// StreamGrab native messaging host (Deno).
// stdout carries ONLY length-prefixed JSON frames: never use console.log here.

function fileUrlToPath(url) {
  let p = decodeURIComponent(url.pathname);
  if (/^\/[A-Za-z]:\//.test(p)) p = p.slice(1);
  return p.replace(/\//g, '\\').replace(/\\+$/, '');
}

const projectRoot = fileUrlToPath(new URL('..', import.meta.url));
const downloadsDir = `${Deno.env.get('USERPROFILE') || Deno.env.get('HOME') || projectRoot}\\Downloads`;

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
  return JSON.parse(new TextDecoder().decode(body));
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
    const lines = t.split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
    return lines.reverse().find((l) => /error/i.test(l)) ?? lines[0] ?? null;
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

async function resolveBinary(localName, pathName, env) {
  const local = `${projectRoot}\\${localName}`;
  if (await isNonEmptyFile(local)) return local;
  try {
    const res = await new Deno.Command(pathName, {
      args: ['--version'],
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
  const clean = base.replace(/[\\/:*?"<>|\x00-\x1f]+/g, '_').replace(/\s+/g, ' ').trim();
  const m = /^(.+?)(\.[a-z0-9]{1,8})$/i.exec(clean);
  if (!m) return clean.replace(/[. ]+$/g, '').slice(0, 80) || 'video.mp4';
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
let tempDir = null;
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
      await killActiveChild();
      await cleanupTempDir(tempDir);
      tempDir = null;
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
  return env;
}

const stripAnsi = (s) => s.replace(/\x1b\[[0-9;]*m/g, '');
const cleanHeaderVal = (v) =>
  typeof v === 'string' ? v.replace(/[\r\n]+/g, ' ').trim() : '';

async function handleAria2c(msg, env) {
  const { url, referer, userAgent, cookie, filename } = msg;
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
  try {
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
      '-d', tempDir,
      '-o', safeFilename,
      ...(validReferer ? [`--referer=${validReferer}`] : []),
      ...(validUa ? [`--user-agent=${validUa}`] : []),
      ...(validCookie ? [`--header=Cookie: ${validCookie}`] : []),
      url,
    ];

    const child = new Deno.Command(aria2Bin, {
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
          writeMessage({ status: 'progress', percent: `${pm[1]}%`, speed, eta, tier: 'aria2c' });
        }
        return;
      }
      stdoutLines.push(line);
    };

    const readStdout = async () => {
      const reader = child.stdout.getReader();
      const dec = new TextDecoder();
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
    if (cancelled) {
      await cancelDone;
      return;
    }

    const tempOut = `${tempDir}\\${safeFilename}`;
    if (status.code === 0 && await isNonEmptyFile(tempOut)) {
      await moveFile(tempOut, finalPath);
      writeMessage({ status: 'completed', filename: safeFilename, alreadyExists: false, tier: 'aria2c' });
    } else {
      const stdoutText = stdoutLines.join('\n');
      writeMessage({
        status: 'error',
        code: status.code,
        message: lastErrorLine(stderrText, stdoutText) || `aria2c exited with code ${status.code}`,
        tier: 'aria2c',
      });
    }
  } finally {
    if (cancelled && cancelDone) await cancelDone;
    else await cleanupTempDir(tempDir);
    tempDir = null;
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
  const probeArgs = [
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
      const dec = new TextDecoder();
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
        writeMessage({ status: 'completed', filename: extractFilename(stdoutText), alreadyExists });
      } else {
        writeMessage({ status: 'error', message: lastErrorLine(stderrText, stdoutText) || `yt-dlp exited with code ${status.code}` });
      }
    }
  } finally {
    if (cancelled && cancelDone) await cancelDone;
    else await cleanupTempDir(tempDir);
    tempDir = null;
  }
}

try {
  const msg = await readMessage();
  if (msg === null) Deno.exit(0);

  const env = buildChildEnv();
  const action = msg?.action || 'ytdlp';

  if (action === 'probe') {
    const [aria2cBin, ytdlpBin] = await Promise.all([
      resolveBinary('aria2c.exe', 'aria2c', env),
      resolveBinary('yt-dlp.exe', 'yt-dlp', env),
    ]);
    writeMessage({ status: 'capabilities', aria2c: !!aria2cBin, ytdlp: !!ytdlpBin });
  } else if (action === 'aria2c') {
    await handleAria2c(msg, env);
  } else {
    await handleYtdlp(msg, env);
  }
} catch (err) {
  try {
    writeMessage({ status: 'error', message: String(err?.message || err) });
  } catch { /* stdout closed */ }
}
Deno.exit(0);
