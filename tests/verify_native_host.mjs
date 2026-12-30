function fileUrlToPath(url) {
  let p = decodeURIComponent(url.pathname);
  if (/^\/[A-Za-z]:\//.test(p)) p = p.slice(1);
  return p.replace(/\//g, '\\').replace(/\\+$/, '');
}

const extDir = fileUrlToPath(new URL('..', import.meta.url));
const nativeHostDir = `${extDir}\\native-host`;
const localFfmpeg = `${extDir}\\ffmpeg.exe`;
const localFfprobe = `${extDir}\\ffprobe.exe`;
let ffmpegBin = 'ffmpeg';
let ffprobeBin = 'ffprobe';
try {
  if ((await Deno.stat(localFfmpeg)).isFile) ffmpegBin = localFfmpeg;
} catch { /* fallback to ffmpeg on PATH */ }
try {
  if ((await Deno.stat(localFfprobe)).isFile) ffprobeBin = localFfprobe;
} catch { /* fallback to ffprobe on PATH */ }

const tmpRoot = await Deno.makeTempDir({ prefix: 'sg_test_' });
const tmpProfile = `${tmpRoot}\\profile`;
const tmpLocalAppData = `${tmpRoot}\\localappdata`;
const tmpTemp = `${tmpRoot}\\temp`;
await Deno.mkdir(`${tmpProfile}\\Downloads`, { recursive: true });
await Deno.mkdir(tmpLocalAppData, { recursive: true });
await Deno.mkdir(tmpTemp, { recursive: true });

const tinyMp4Path = `${tmpRoot}\\tiny.mp4`;
const ff = await new Deno.Command(ffmpegBin, {
  args: ['-y', '-f', 'lavfi', '-i', 'color=c=black:s=64x64:d=0.5', '-f', 'lavfi', '-i', 'anullsrc=r=44100:cl=mono', '-t', '0.5', '-c:v', 'libx264', '-c:a', 'aac', tinyMp4Path],
  stdin: 'null', stdout: 'null', stderr: 'null',
}).output();
if (ff.code !== 0) throw new Error('ffmpeg failed to generate tiny.mp4');
const tinyMp4 = await Deno.readFile(tinyMp4Path);

const metaVidPath = `${tmpRoot}\\meta_v.mp4`;
const metaAudPath = `${tmpRoot}\\meta_a.m4a`;
const ffv = await new Deno.Command(ffmpegBin, {
  args: ['-y', '-f', 'lavfi', '-i', 'color=c=black:s=64x64:d=0.5', '-t', '0.5', '-an', '-c:v', 'libx264', metaVidPath],
  stdin: 'null', stdout: 'null', stderr: 'null',
}).output();
if (ffv.code !== 0) throw new Error('ffmpeg failed to generate meta_v.mp4');
const ffa = await new Deno.Command(ffmpegBin, {
  args: ['-y', '-f', 'lavfi', '-i', 'anullsrc=r=44100:cl=mono', '-t', '0.5', '-vn', '-c:a', 'aac', metaAudPath],
  stdin: 'null', stdout: 'null', stderr: 'null',
}).output();
if (ffa.code !== 0) throw new Error('ffmpeg failed to generate meta_a.m4a');
const metaVid = await Deno.readFile(metaVidPath);
const metaAud = await Deno.readFile(metaAudPath);

function frame(obj) {
  const p = new TextEncoder().encode(JSON.stringify(obj));
  const f = new Uint8Array(4 + p.length);
  new DataView(f.buffer).setUint32(0, p.length, true);
  f.set(p, 4);
  return f;
}

async function runHost(msg, { cancelAfterFirstProgress = false } = {}) {
  const child = new Deno.Command('cmd.exe', {
    args: ['/c', `${nativeHostDir}\\host.bat`],
    env: { ...Deno.env.toObject(), USERPROFILE: tmpProfile, LOCALAPPDATA: tmpLocalAppData, TEMP: tmpTemp, TMP: tmpTemp },
    stdin: 'piped', stdout: 'piped', stderr: 'piped',
  }).spawn();
  const w = child.stdin.getWriter();
  await w.write(frame(msg));

  const reader = child.stdout.getReader();
  let buf = new Uint8Array(0);
  const frames = [];
  let stdinClosed = false;
  let cancelAt = null;
  const closeStdin = async () => { if (!stdinClosed) { stdinClosed = true; await w.close().catch(() => {}); } };

  const append = (a, b) => { const c = new Uint8Array(a.length + b.length); c.set(a); c.set(b, a.length); return c; };
  while (true) {
    const { value, done } = await reader.read();
    if (done) break;
    buf = append(buf, value);
    while (buf.length >= 4) {
      const len = new DataView(buf.buffer, buf.byteOffset, 4).getUint32(0, true);
      if (buf.length < 4 + len) break;
      const obj = JSON.parse(new TextDecoder().decode(buf.subarray(4, 4 + len)));
      buf = buf.subarray(4 + len);
      frames.push(obj);
      if (cancelAfterFirstProgress && obj.status === 'progress') {
        cancelAt = Date.now();
        await closeStdin();
      }
      if (obj.status === 'completed' || obj.status === 'error') {
        await closeStdin();
      }
    }
  }
  await closeStdin();
  const status = await child.status;
  return { frames, code: status.code, trailing: buf.length, cancelMs: cancelAt ? Date.now() - cancelAt : null };
}

const listDir = async (d) => {
  const out = [];
  for await (const e of Deno.readDir(d)) out.push(e.name);
  return out;
};

const totalBytes = 2 * 1024 * 1024;
const chunk = new Uint8Array(128 * 1024);
const ac = new AbortController();
const srv = Deno.serve({ hostname: '127.0.0.1', port: 0, signal: ac.signal, onListen() {} }, (req) => {
  const path = new URL(req.url).pathname;
  if (path === '/tiny.mp4' || decodeURIComponent(path) === '/Привіт_світ.mp4') {
    return new Response(tinyMp4, { headers: { 'content-type': 'video/mp4', 'content-length': String(tinyMp4.length) } });
  }
  if (path === '/forbidden.mp4') {
    return new Response('forbidden', { status: 403 });
  }
  if (path === '/meta/v/AQvid.mp4') {
    return new Response(metaVid, { headers: { 'content-type': 'video/mp4', 'content-length': String(metaVid.length) } });
  }
  if (path === '/meta/a/AQaud.mp4') {
    return new Response(metaAud, { headers: { 'content-type': 'audio/mp4', 'content-length': String(metaAud.length) } });
  }
  if (path === '/aria2.mp4') {
    const authOk = req.headers.get('referer') === 'https://ref.example/page' &&
      req.headers.get('user-agent') === 'StreamGrabTestUA' &&
      req.headers.get('cookie') === 'sid=xyz';
    if (!authOk) return new Response('missing headers', { status: 403 });
    const rHdr = req.headers.get('range');
    const m = /^bytes=(\d+)-(\d+)?$/.exec(rHdr || '');
    if (m) {
      const s = Number(m[1]);
      const e = m[2] != null ? Math.min(tinyMp4.length - 1, Number(m[2])) : tinyMp4.length - 1;
      return new Response(tinyMp4.subarray(s, e + 1), {
        status: 206,
        headers: {
          'accept-ranges': 'bytes',
          'content-range': `bytes ${s}-${e}/${tinyMp4.length}`,
          'content-length': String(e - s + 1),
        },
      });
    }
    return new Response(tinyMp4, {
      status: 200,
      headers: { 'accept-ranges': 'bytes', 'content-length': String(tinyMp4.length) },
    });
  }
  const slow = path === '/slow.mp4';
  const delay = slow ? 1200 : 80;
  const stream = new ReadableStream({
    async start(c) {
      try {
        for (let sent = 0; sent < totalBytes; sent += chunk.length) {
          c.enqueue(chunk);
          await new Promise((r) => setTimeout(r, delay));
        }
        c.close();
      } catch {}
    },
  });
  return new Response(stream, { headers: { 'content-type': 'video/mp4', 'content-length': String(totalBytes) } });
});

try {
  const url = `http://127.0.0.1:${srv.addr.port}/sample_video.mp4`;
  const tinyUrl = `http://127.0.0.1:${srv.addr.port}/tiny.mp4`;
  const slowUrl = `http://127.0.0.1:${srv.addr.port}/slow.mp4`;
  const longSlug = 'very_long_vod_manifest_name_with_lots_of_characters_'.repeat(3);
  const longQuery = 'token=' + 'a'.repeat(340);
  const longUrl = `http://127.0.0.1:${srv.addr.port}/${longSlug}.mp4?${longQuery}`;

  const r720 = await runHost({ url, referer: '', quality: '720p' });
  const r720Dup = await runHost({ url, referer: '', quality: '720p' });
  const rBest = await runHost({ url, referer: '', quality: 'best' });
  const rLong = await runHost({ url: longUrl, referer: '', quality: 'best' });
  const rLongDup = await runHost({ url: longUrl, referer: '', quality: 'best' });
  const rAud = await runHost({ url: tinyUrl, referer: '', quality: 'audio' });
  const rAudDup = await runHost({ url: tinyUrl, referer: '', quality: 'audio' });

  const cyrUrl = `http://127.0.0.1:${srv.addr.port}/${encodeURIComponent('Привіт_світ')}.mp4`;
  const rCyr = await runHost({ url: cyrUrl, referer: '', quality: 'best' });
  const rCyrDup = await runHost({ url: cyrUrl, referer: '', quality: 'best' });

  await Deno.writeFile(`${tmpProfile}\\Downloads\\My Lesson [1150964434].mp4`, new Uint8Array([1, 2]));
  await Deno.writeFile(`${tmpProfile}\\Downloads\\My Lesson [1150964434] [480p].mp4`, new Uint8Array([1, 2]));
  await Deno.writeFile(`${tmpProfile}\\Downloads\\My Lesson [1150964434] [audio].m4a`, new Uint8Array([1, 2]));
  const vUrl = 'https://player.vimeo.com/video/1150964434?h=abc';
  const rvBest = await runHost({ url: vUrl, referer: '', quality: 'best' });
  const rv480 = await runHost({ url: vUrl, referer: '', quality: '480p' });
  const rvAud = await runHost({ url: vUrl, referer: '', quality: 'audio' });

  const rc = await runHost({ url: slowUrl, referer: '', quality: '1080p' }, { cancelAfterFirstProgress: true });

  // Probe capabilities + aria2c Tier 1 download + duplicate check + aria2c cancel
  const rProbe = await runHost({ action: 'probe' });
  const ariaUrl = `http://127.0.0.1:${srv.addr.port}/aria2.mp4`;
  const rAria = await runHost({
    action: 'aria2c',
    url: ariaUrl,
    referer: 'https://ref.example/page',
    userAgent: 'StreamGrabTestUA',
    cookie: 'sid=xyz',
    filename: 'aria_clip:test.mp4',
    expectedSize: tinyMp4.length,
  });
  const rAriaTrunc = await runHost({
    action: 'aria2c',
    url: ariaUrl,
    referer: 'https://ref.example/page',
    userAgent: 'StreamGrabTestUA',
    cookie: 'sid=xyz',
    filename: 'bogus_421mb.mp4',
    expectedSize: 421 * 1024 * 1024,
  });
  const rAriaDup = await runHost({
    action: 'aria2c',
    url: ariaUrl,
    referer: 'https://ref.example/page',
    userAgent: 'StreamGrabTestUA',
    cookie: 'sid=xyz',
    filename: 'aria_clip:test.mp4',
  });
  const rAriaCancel = await runHost({
    action: 'aria2c',
    url: slowUrl,
    referer: '',
    filename: 'slow_aria.mp4',
  }, { cancelAfterFirstProgress: true });

  // Readable aria2c 403 error + persistent log file + reveal-log rejection
  const r403 = await runHost({
    action: 'aria2c',
    url: `http://127.0.0.1:${srv.addr.port}/forbidden.mp4`,
    referer: '',
    filename: 'denied.mp4',
  });
  const rRevealBad1 = await runHost({ action: 'reveal-log', path: `${tmpLocalAppData}\\StreamGrab\\logs\\..\\..\\win.ini` });
  const rRevealBad2 = await runHost({ action: 'reveal-log', path: `${tmpLocalAppData}\\StreamGrab\\logs\\missing.log` });
  const rLogEvent = await runHost({
    action: 'log-event',
    source: 'bg',
    event: 'range-probe',
    tier: 'Range',
    httpStatus: 206,
    contentType: 'video/mp4',
    contentLength: 2048000,
    bytes: 2048000,
    url: 'https://cdn.example.invalid/v.mp4?token=SUPERSECRET&id=9',
    finalUrl: 'https://edge.example.invalid/v.mp4?sig=ANOTHERSECRET&id=9',
  });
  const rLogDivider = await runHost({
    action: 'log-event',
    source: 'sw',
    event: 'session-start',
    newSession: true,
    message: 'next-run',
  });
  const rReadLog = await runHost({ action: 'read-log' });

  // Meta separate video+audio muxing, duplicate check, and video-only
  const metaVUrl = `http://127.0.0.1:${srv.addr.port}/meta/v/AQvid.mp4`;
  const metaAUrl = `http://127.0.0.1:${srv.addr.port}/meta/a/AQaud.mp4`;
  const rMetaAv = await runHost({
    action: 'meta',
    videoUrl: metaVUrl,
    audioUrl: metaAUrl,
    referer: 'https://www.threads.com/@user/post/1',
    userAgent: 'StreamGrabTestUA',
    filename: 'threads_clip.mp4',
    mode: 'av',
  });
  const rMetaAvDup = await runHost({
    action: 'meta',
    videoUrl: metaVUrl,
    audioUrl: metaAUrl,
    referer: 'https://www.threads.com/@user/post/1',
    filename: 'threads_clip.mp4',
    mode: 'av',
  });
  const rMetaV = await runHost({
    action: 'meta',
    videoUrl: metaVUrl,
    audioUrl: metaAUrl,
    referer: 'https://www.threads.com/@user/post/1',
    filename: 'threads_clip.mp4',
    mode: 'video',
  });

  // SG-5 Dependency Manager check + whitelist injection rejection
  const rDepsCheck = await runHost({ action: 'deps-check' });
  const rDepsReject = await runHost({ action: 'deps-manage', dep: 'aria2c & calc.exe', op: 'install' });
  const rDepsReject2 = await runHost({ action: 'deps-manage', dep: 'yt-dlp', op: 'shell' });

  // SG-1 YT-Sniper bridge error states + detached UTF-8 launch
  const rBridgeMissing = await runHost({ action: 'bridge-check' });
  const rBridgeBadUrl = await runHost({ action: 'bridge-launch', url: 'https://evil.example/watch?v=1' });
  const bridgeDir = `${tmpLocalAppData}\\YT-Sniper`;
  const bridgePath = `${bridgeDir}\\bridge.json`;
  await Deno.mkdir(bridgeDir, { recursive: true });

  await Deno.writeTextFile(bridgePath, '{invalid json');
  const rBridgeInvalid = await runHost({ action: 'bridge-check' });

  await Deno.writeTextFile(bridgePath, JSON.stringify({
    exe_path: Deno.execPath(),
    launch_args: [],
    version: '2.8.0',
    bridge_version: '1.0.0',
    min_streamgrab_version: '9.9.9',
    capabilities: { supports_fetch: true, supports_ipc: true },
  }));
  const rBridgeOutdated = await runHost({ action: 'bridge-check' });

  await Deno.writeTextFile(bridgePath, JSON.stringify({
    exe_path: `${tmpRoot}\\missing_ytsniper.exe`,
    launch_args: [],
    version: '2.8.0',
    bridge_version: '1.0.0',
    min_streamgrab_version: '2.3.0',
    capabilities: { supports_fetch: true, supports_ipc: true },
  }));
  const rBridgeExeMissing = await runHost({ action: 'bridge-check' });

  const stubScript = `${tmpRoot}\\bridge_stub.js`;
  const markerFile = `${tmpRoot}\\bridge_received.json`;
  const doneFile = `${tmpRoot}\\bridge_done.json`;
  await Deno.writeTextFile(stubScript, `
const out = Deno.args[1] === '--fetch' ? Deno.args[2] : Deno.args[0];
await Deno.writeTextFile(${JSON.stringify(markerFile)}, JSON.stringify({ args: Deno.args, out, startedAt: Date.now() }));
await new Promise((r) => setTimeout(r, 3000));
await Deno.writeTextFile(${JSON.stringify(doneFile)}, JSON.stringify({ finishedAt: Date.now() }));
`);
  await Deno.writeTextFile(bridgePath, JSON.stringify({
    exe_path: Deno.execPath(),
    launch_args: ['run', '--allow-write', stubScript],
    version: '2.8.0',
    bridge_version: '1.0.0',
    min_streamgrab_version: '2.3.0',
    capabilities: { supports_fetch: true, supports_ipc: true },
  }));
  const rBridgeRecovered = await runHost({ action: 'bridge-check' });
  const bridgeUrl = 'https://www.youtube.com/watch?v=dQw4w9WgXcQ&title=%D0%9F%D1%80%D0%B8%D0%B2%D1%96%D1%82';
  const tLaunch0 = Date.now();
  const rBridgeLaunch = await runHost({ action: 'bridge-launch', url: bridgeUrl });
  const hostExitedAt = Date.now();
  const launchElapsedMs = hostExitedAt - tLaunch0;
  let stubAlreadyFinished = false;
  try {
    await Deno.stat(doneFile);
    stubAlreadyFinished = true;
  } catch { /* expected: detached child is still running */ }
  let markerData = null;
  for (let i = 0; i < 40; i++) {
    try {
      markerData = JSON.parse(await Deno.readTextFile(markerFile));
      break;
    } catch {
      await new Promise((r) => setTimeout(r, 50));
    }
  }

  const dlAfter = await listDir(`${tmpProfile}\\Downloads`);
  const tempAfter = await listDir(tmpTemp);

  const ok720 = r720.code === 0 && r720.frames.at(-1)?.status === 'completed' &&
    r720.frames.at(-1)?.filename === 'sample_video [sample_video] [720p].mp4' && r720.frames.at(-1)?.alreadyExists === false;
  const ok720Dup = r720Dup.code === 0 && !r720Dup.frames.some((f) => f.status === 'progress') &&
    r720Dup.frames.at(-1)?.alreadyExists === true && r720Dup.frames.at(-1)?.filename === 'sample_video [sample_video] [720p].mp4';
  const okBest = rBest.code === 0 && rBest.frames.at(-1)?.alreadyExists === false &&
    rBest.frames.at(-1)?.filename === 'sample_video [sample_video].mp4';
  const longFn = rLong.frames.at(-1)?.filename ?? '';
  const okLong = rLong.code === 0 && rLong.frames.at(-1)?.status === 'completed' &&
    rLong.frames.at(-1)?.alreadyExists === false && longFn.length > 0 && longFn.length < 130 &&
    `${tmpProfile}\\Downloads\\${longFn}`.length < 260 &&
    rLongDup.code === 0 && !rLongDup.frames.some((f) => f.status === 'progress') &&
    rLongDup.frames.at(-1)?.alreadyExists === true && rLongDup.frames.at(-1)?.filename === longFn;
  const okAud = rAud.code === 0 && rAud.frames.at(-1)?.status === 'completed' &&
    rAud.frames.at(-1)?.filename === 'tiny [tiny] [audio].m4a' && rAud.frames.at(-1)?.alreadyExists === false;
  const okAudDup = rAudDup.code === 0 && !rAudDup.frames.some((f) => f.status === 'progress') &&
    rAudDup.frames.at(-1)?.alreadyExists === true && rAudDup.frames.at(-1)?.filename === 'tiny [tiny] [audio].m4a';
  const cyrFn = rCyr.frames.at(-1)?.filename ?? '';
  const okCyr = rCyr.code === 0 && rCyr.frames.at(-1)?.status === 'completed' &&
    cyrFn.includes('Привіт_світ') && !cyrFn.includes('\uFFFD') &&
    rCyrDup.code === 0 && rCyrDup.frames.at(-1)?.alreadyExists === true &&
    rCyrDup.frames.at(-1)?.filename === cyrFn;
  const okV = rvBest.frames.at(-1)?.filename === 'My Lesson [1150964434].mp4' &&
    rv480.frames.at(-1)?.filename === 'My Lesson [1150964434] [480p].mp4' &&
    rvAud.frames.at(-1)?.filename === 'My Lesson [1150964434] [audio].m4a';
  const okc = rc.code === 0 && rc.cancelMs != null && rc.cancelMs < 4000 &&
    !rc.frames.some((f) => f.status === 'completed') &&
    dlAfter.every((n) => !n.startsWith('slow') && !n.includes('.part') && !n.includes('.ytdl')) &&
    tempAfter.filter((n) => n.startsWith('streamgrab-')).length === 0;
  const okProbe = rProbe.code === 0 && rProbe.frames[0]?.status === 'capabilities' &&
    rProbe.frames[0]?.aria2c === true && rProbe.frames[0]?.ytdlp === true && rProbe.frames[0]?.ffmpeg === true;
  const okAria = rAria.code === 0 && rAria.frames[0]?.status === 'started' &&
    rAria.frames.at(-1)?.status === 'completed' && rAria.frames.at(-1)?.alreadyExists === false &&
    rAria.frames.at(-1)?.filename === 'aria_clip_test.mp4' &&
    dlAfter.includes('aria_clip_test.mp4');
  const fTrunc = rAriaTrunc.frames.at(-1);
  const okAriaTrunc = rAriaTrunc.code === 0 && fTrunc?.status === 'error' &&
    fTrunc?.code === 'INTEGRITY_FAILED' && fTrunc?.reason === 'truncated-download' &&
    fTrunc?.fallback === true && !dlAfter.includes('bogus_421mb.mp4');
  const okAriaDup = rAriaDup.code === 0 && !rAriaDup.frames.some((f) => f.status === 'progress') &&
    rAriaDup.frames.at(-1)?.status === 'completed' && rAriaDup.frames.at(-1)?.alreadyExists === true;
  const okAriaCancel = rAriaCancel.code === 0 && rAriaCancel.cancelMs != null && rAriaCancel.cancelMs < 4000 &&
    !rAriaCancel.frames.some((f) => f.status === 'completed') && !dlAfter.includes('slow_aria.mp4');

  const f403 = r403.frames.at(-1);
  let logExists = false;
  try { logExists = !!(f403?.logPath && (await Deno.stat(f403.logPath)).isFile); } catch { /* ignore */ }
  const ok403 = r403.code === 0 && f403?.status === 'error' && f403?.reason === 'http' &&
    f403?.httpStatus === 403 && !/see the log file/i.test(f403?.message || '') &&
    logExists && typeof f403?.logTail === 'string' && f403.logTail.length > 0;
  const okRevealReject = rRevealBad1.frames.at(-1)?.status === 'error' &&
    rRevealBad2.frames.at(-1)?.status === 'ok' &&
    typeof rRevealBad2.frames.at(-1)?.logPath === 'string' &&
    rRevealBad2.frames.at(-1).logPath.includes('StreamGrab\\logs');
  let sessionLogText = '';
  const logEvFrame = rLogEvent.frames.at(-1);
  try { sessionLogText = logEvFrame?.logPath ? await Deno.readTextFile(logEvFrame.logPath) : ''; } catch { /* ignore */ }
  const okLogEvent = rLogEvent.code === 0 && logEvFrame?.status === 'ok' &&
    rLogDivider.code === 0 && rReadLog.code === 0 &&
    sessionLogText.includes('tier=Range') && sessionLogText.includes('http=206') &&
    sessionLogText.includes('contentType=video/mp4') && sessionLogText.includes('contentLength=2048000') &&
    sessionLogText.includes('\n\n====================') && sessionLogText.includes('session-start') &&
    (rReadLog.frames.at(-1)?.logTail || '').includes('next-run') &&
    !sessionLogText.includes('SUPERSECRET') && !sessionLogText.includes('ANOTHERSECRET') &&
    sessionLogText.includes('[REDACTED]');

  const probeMeta = await new Deno.Command(ffprobeBin, {
    args: ['-v', 'error', '-show_entries', 'stream=codec_type', '-of', 'csv=p=0', `${tmpProfile}\\Downloads\\threads_clip.mp4`],
    stdin: 'null', stdout: 'piped', stderr: 'null',
  }).output();
  const metaStreams = new TextDecoder().decode(probeMeta.stdout);
  const okMetaAv = rMetaAv.code === 0 && rMetaAv.frames.at(-1)?.status === 'completed' &&
    rMetaAv.frames.at(-1)?.alreadyExists === false && rMetaAv.frames.at(-1)?.filename === 'threads_clip.mp4' &&
    metaStreams.includes('video') && metaStreams.includes('audio');
  const okMetaAvDup = rMetaAvDup.code === 0 && rMetaAvDup.frames.at(-1)?.status === 'completed' &&
    rMetaAvDup.frames.at(-1)?.alreadyExists === true;
  const okMetaV = rMetaV.code === 0 && rMetaV.frames.at(-1)?.status === 'completed' &&
    rMetaV.frames.at(-1)?.filename === 'threads_clip [video].mp4' && dlAfter.includes('threads_clip [video].mp4');

  const dFrame = rDepsCheck.frames[0];
  const okDepsCheck = rDepsCheck.code === 0 && dFrame?.status === 'deps' &&
    dFrame?.deps?.aria2c?.installed === true && !!dFrame?.deps?.aria2c?.version &&
    dFrame?.deps?.['yt-dlp']?.installed === true && !!dFrame?.deps?.['yt-dlp']?.version &&
    dFrame?.deps?.ffmpeg?.installed === true && !!dFrame?.deps?.ffmpeg?.version &&
    'package_id' in dFrame.deps.ffmpeg &&
    (dFrame.deps.ffmpeg.package_id === null || ['yt-dlp.FFmpeg', 'Gyan.FFmpeg'].includes(dFrame.deps.ffmpeg.package_id));
  const okDepsReject = rDepsReject.frames.at(-1)?.status === 'error' && rDepsReject.frames.at(-1)?.reason === 'invalid-dep' &&
    rDepsReject2.frames.at(-1)?.status === 'error' && rDepsReject2.frames.at(-1)?.reason === 'invalid-dep';

  const okBridgeErrors =
    rBridgeMissing.frames.at(-1)?.code === 'BRIDGE_MISSING' &&
    typeof rBridgeMissing.frames.at(-1)?.checked_at === 'number' &&
    rBridgeBadUrl.frames.at(-1)?.code === 'INVALID_URL' &&
    rBridgeInvalid.frames.at(-1)?.code === 'BRIDGE_INVALID' &&
    rBridgeOutdated.frames.at(-1)?.code === 'STREAMGRAB_OUTDATED' &&
    rBridgeExeMissing.frames.at(-1)?.code === 'EXE_NOT_FOUND';
  const okBridgeRecovery =
    rBridgeRecovered.code === 0 &&
    rBridgeRecovered.frames.at(-1)?.ok === true &&
    rBridgeRecovered.frames.at(-1)?.status === 'bridge' &&
    typeof rBridgeRecovered.frames.at(-1)?.checked_at === 'number' &&
    rBridgeRecovered.frames.at(-1)?.version === '2.8.0';
  const okBridgeLaunch =
    rBridgeLaunch.code === 0 &&
    rBridgeLaunch.frames.at(-1)?.ok === true &&
    rBridgeLaunch.frames.at(-1)?.status === 'launched' &&
    !stubAlreadyFinished &&
    markerData?.args?.includes('--fetch') &&
    markerData?.args?.includes(bridgeUrl);

  const allOk = ok720 && ok720Dup && okBest && okLong && okAud && okAudDup && okCyr && okV && okc &&
    okProbe && okAria && okAriaTrunc && okAriaDup && okAriaCancel && ok403 && okRevealReject && okLogEvent && okMetaAv && okMetaAvDup && okMetaV &&
    okDepsCheck && okDepsReject && okBridgeErrors && okBridgeRecovery && okBridgeLaunch;
  console.log(allOk ? 'QUALITY HOST OK' : 'QUALITY HOST FAIL', {
    ok720, ok720Dup, okBest, okLong, okAud, okAudDup, okCyr, okV, okc,
    okProbe, okAria, okAriaTrunc, okAriaDup, okAriaCancel, ok403, okRevealReject, okLogEvent, okMetaAv, okMetaAvDup, okMetaV,
    okDepsCheck, okDepsReject, okBridgeErrors, okBridgeRecovery, okBridgeLaunch, launchElapsedMs,
  });
  if (!allOk) Deno.exit(1);
} finally {
  ac.abort();
  await Deno.remove(tmpRoot, { recursive: true }).catch(() => {});
}
