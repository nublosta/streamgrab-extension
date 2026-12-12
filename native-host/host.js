// StreamGrab native messaging host (Deno).
// stdout carries ONLY length-prefixed JSON frames: never use console.log here.

function fileUrlToPath(url) {
  let p = decodeURIComponent(url.pathname);
  if (/^\/[A-Za-z]:\//.test(p)) p = p.slice(1);
  return p.replace(/\//g, '\\').replace(/\\+$/, '');
}

const projectRoot = fileUrlToPath(new URL('..', import.meta.url));
const localYtDlp = `${projectRoot}\\yt-dlp.exe`;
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

try {
  const msg = await readMessage();
  if (msg === null) Deno.exit(0);
  const { url, referer, quality: rawQuality } = msg ?? {};
  const quality = normalizeQuality(rawQuality);
  const qualityArgs = getQualityArgs(quality);

  if (typeof url !== 'string' || !/^https?:\/\//i.test(url)) {
    writeMessage({ status: 'error', message: 'Invalid stream URL' });
    Deno.exit(0);
  }
  const validReferer = typeof referer === 'string' && /^https?:\/\//i.test(referer) ? referer : null;

  watchDisconnect();

  // Put the project root on PATH so yt-dlp finds ffmpeg.exe / ffprobe.exe there.
  const env = Deno.env.toObject();
  let existingPath = '';
  for (const k of Object.keys(env)) {
    if (k.toLowerCase() === 'path') {
      existingPath = env[k];
      delete env[k];
    }
  }
  env.PATH = `${projectRoot};${existingPath}`;

  const ytDlpPath = (await isNonEmptyFile(localYtDlp)) ? localYtDlp : 'yt-dlp';

  writeMessage({ status: 'started' });

  // Fast local check by Vimeo ID before spawning yt-dlp.
  const vimeoId = extractVimeoId(url);
  if (vimeoId) {
    const existing = await findExistingByVimeoId(downloadsDir, vimeoId, quality);
    if (existing) {
      writeMessage({ status: 'completed', filename: existing, alreadyExists: true });
      Deno.exit(0);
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
  if (cancelled) Deno.exit(0);
  if (probeStatus.code === 0) {
    for (const line of probeOut.split(/\r?\n/)) {
      const existing = await findExistingFromPath(downloadsDir, line, quality);
      if (existing) {
        writeMessage({ status: 'completed', filename: existing, alreadyExists: true });
        Deno.exit(0);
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
    const stripAnsi = (s) => s.replace(/\x1b\[[0-9;]*m/g, '');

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
} catch (err) {
  try {
    writeMessage({ status: 'error', message: String(err?.message || err) });
  } catch { /* stdout closed */ }
}
Deno.exit(0);
