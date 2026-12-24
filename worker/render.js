'use strict';
/* Mediary video worker (1.30.0). Needs Node 18+ and FFmpeg. No packages, no database password and no storage keys:
   only APP_URL (your Mediary address) and RENDER_SECRET.
     PORT set   : web service; POST /run (Authorization: Bearer RENDER_SECRET) makes the waiting videos (Cloud Run)
     ONCE=1     : make the waiting videos, then stop
     otherwise  : keep looking every 15 seconds (any computer or small server) */
const fs = require('fs'), os = require('os'), path = require('path'), http = require('http'), crypto = require('crypto');
const { spawn } = require('child_process');
const { Readable } = require('stream');
const { pipeline } = require('stream/promises');

const SIZES = { '9:16': { 1080: [1080, 1920], 720: [720, 1280] }, '1:1': { 1080: [1080, 1080], 720: [720, 720] }, '4:5': { 1080: [1080, 1350], 720: [720, 900] }, '16:9': { 1080: [1920, 1080], 720: [1280, 720] } };
/* The demuxer is chosen here, from the declared type, so a file cannot pretend to be a playlist and pull in other files. */
const DEMUX = { 'video/mp4': 'mov', 'video/quicktime': 'mov', 'video/webm': 'matroska', 'image/png': 'png_pipe', 'audio/mpeg': 'mp3', 'audio/mp4': 'mov' };
const HARD_MAX = 900;
const num = (v, lo, hi, d) => { const n = typeof v === 'number' ? v : parseFloat(v); return Number.isFinite(n) ? Math.min(hi, Math.max(lo, n)) : d; };
const even = n => Math.max(2, Math.round(n / 2) * 2);
const input = (mime, file) => { if (!DEMUX[mime]) throw new Error('That kind of file cannot be used.'); return ['-protocol_whitelist', 'file', '-f', DEMUX[mime], '-i', file]; };

/* Turn a job's settings into FFmpeg arguments. Only numbers and fixed words from the settings reach the command. */
function buildArgs(spec, files, out, limit) {
  const size = SIZES[spec.ratio] && SIZES[spec.ratio][spec.res]; if (!size) throw new Error('Unknown video size.');
  const [W, H] = size, b = spec.box || {};
  const bw = even(num(b.w, 0.1, 1, 1) * W), bh = even(num(b.h, 0.1, 1, 1) * H), bx = Math.round(num(b.x, 0, 1, 0) * (W - bw > 0 ? W : 0)), by = Math.round(num(b.y, 0, 1, 0) * (H - bh > 0 ? H : 0));
  const x = Math.min(bx, W - bw), y = Math.min(by, H - bh);
  const start = num(spec.start, 0, 36000, 0), end = num(spec.end, 0, 36000, 0);
  const dur = Math.min(end > start ? end - start : limit, limit);
  const args = ['-hide_banner', '-nostdin', '-y', '-v', 'error', '-progress', 'pipe:1', '-ss', String(start), ...input(files.input.mime, files.input.file)];
  const fit = spec.fit === 'contain' ? `scale=${bw}:${bh}:force_original_aspect_ratio=decrease:force_divisible_by=2,pad=${bw}:${bh}:(ow-iw)/2:(oh-ih)/2:black`
    : `scale=${bw}:${bh}:force_original_aspect_ratio=increase,crop=${bw}:${bh}`;
  const chain = [`[0:v]${fit},pad=${W}:${H}:${x}:${y}:black,setsar=1,fps=30[v0]`];
  let n = 1, last = 'v0';
  (Array.isArray(spec.overlays) ? spec.overlays.slice(0, 20) : []).forEach((o, i) => {
    const f = files.byId[o.id]; if (!f || f.mime !== 'image/png') throw new Error('An overlay picture is missing.');
    args.push(...input(f.mime, f.file));
    const from = num(o.from, 0, 36000, 0), to = num(o.to, 0, 36000, 0), when = to > from ? `:enable='between(t,${from},${to})'` : (from ? `:enable='gte(t,${from})'` : '');
    chain.push(`[${n}:v]scale=${W}:${H}[o${i}]`, `[${last}][o${i}]overlay=0:0${when}[v${i + 1}]`); last = 'v' + (i + 1); n++;
  });
  const volume = num(spec.volume, 0, 2, 1);
  let audio = '0:a:0?';
  if (spec.audio) {
    const f = files.byId[spec.audio]; if (!f) throw new Error('The audio file is missing.');
    args.push('-stream_loop', '-1', ...input(f.mime, f.file)); audio = n + ':a:0';
  }
  args.push('-filter_complex', chain.join(';'), '-map', `[${last}]`);
  if (volume === 0) args.push('-an'); else args.push('-map', audio, '-af', 'volume=' + volume, '-c:a', 'aac', '-b:a', '128k');
  // with replacement audio, stop when the picture stops (the music repeats)
  if (spec.audio && volume !== 0) args.push('-shortest');
  args.push('-c:v', 'libx264', '-preset', 'veryfast', '-crf', '23', '-pix_fmt', 'yuv420p', '-movflags', '+faststart', '-t', String(dur), '-fs', '400M', out);
  return args;
}

function run(cmd, args, { timeout = 25 * 60000, onLine } = {}) {
  return new Promise((resolve, reject) => {
    const p = spawn(cmd, args, { stdio: ['ignore', 'pipe', 'pipe'] }); let out = '', err = '', rest = '';
    const t = setTimeout(() => p.kill('SIGKILL'), timeout);
    p.stdout.on('data', d => { if (!onLine) { out += d; return; } rest += d; const lines = rest.split('\n'); rest = lines.pop(); lines.forEach(onLine); });
    p.stderr.on('data', d => { err = (err + d).slice(-2000); });
    p.on('error', e => { clearTimeout(t); reject(e); });
    p.on('close', code => { clearTimeout(t); code === 0 ? resolve(out) : reject(new Error(err.trim() || 'FFmpeg stopped unexpectedly')); });
  });
}
async function duration(mime, file) {
  const out = await run('ffprobe', ['-v', 'error', '-protocol_whitelist', 'file', '-f', DEMUX[mime], '-show_entries', 'format=duration', '-of', 'csv=p=0', file], { timeout: 60000 });
  const n = parseFloat(out); return Number.isFinite(n) ? n : null;
}
const tooLong = max => new Error(`This plan allows videos up to ${max} seconds. Trim the video and try again.`);

function makeWorker(deps) {
  const D = Object.assign({ fetch: (...a) => fetch(...a), env: process.env, log: m => console.log(new Date().toISOString(), m) }, deps || {});
  const app = () => String(D.env.APP_URL || '').replace(/\/+$/, '');
  async function api(body) {
    const r = await D.fetch(app() + '/api/render', { method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + D.env.RENDER_SECRET }, body: JSON.stringify(body) });
    const j = await r.json().catch(() => ({})); if (!r.ok) throw new Error(j.message || 'Mediary answered ' + r.status); return j;
  }
  async function download(url, file) {
    const r = await D.fetch(url); if (!r.ok) throw new Error('A file could not be downloaded.');
    let n = 0; const src = Readable.fromWeb(r.body); src.on('data', c => { n += c.length; if (n > 220 * 1048576) src.destroy(new Error('A file is too large.')); });
    await pipeline(src, fs.createWriteStream(file));
  }
  async function make(job) {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'render-'));
    try {
      const files = { input: { mime: job.input.mime, file: path.join(dir, 'in') }, byId: {} };
      await download(job.input.url, files.input.file);
      let i = 0; for (const [id, f] of Object.entries(job.files || {})) { const file = path.join(dir, 'f' + i++); await download(f.url, file); files.byId[id] = { mime: f.mime, file }; }
      const max = job.max_seconds == null ? HARD_MAX : Math.min(job.max_seconds, HARD_MAX);
      if (!(max > 0)) throw new Error('Video is not included in this plan.');
      const start = num(job.spec.start, 0, 36000, 0), end = num(job.spec.end, 0, 36000, 0), has = await duration(files.input.mime, files.input.file);
      const stop = end > start ? (has ? Math.min(end, has) : end) : has;
      if (stop != null && stop - start > max + 0.5) throw tooLong(max);
      if (stop != null && stop <= start) throw new Error('The trim starts after the video ends.');
      const out = path.join(dir, 'out.mp4'), want = stop != null ? stop - start : null; let sent = 0;
      await run('ffmpeg', buildArgs(job.spec, files, out, max + 1), { onLine: line => {
        const m = /^out_time_us=(\d+)/.exec(line); if (!m || !want || Date.now() - sent < 5000) return;
        sent = Date.now(); api({ op: 'progress', job: job.job, lease: job.lease, percent: +m[1] / 1e4 / want }).catch(() => { });
      } });
      // a recording without a stated length is measured after it is made
      const made = await duration('video/mp4', out); if (!made) throw new Error('No picture was found in that video.');
      if (made > max + 0.5) throw tooLong(max);
      const r = await D.fetch(job.output, { method: 'PUT', headers: { 'Content-Type': 'video/mp4', 'Content-Length': String(fs.statSync(out).size) }, body: fs.createReadStream(out), duplex: 'half' });
      if (!r.ok) throw new Error('The finished video could not be saved.');
      await api({ op: 'done', job: job.job, lease: job.lease });
    } finally { fs.rmSync(dir, { recursive: true, force: true }); }
  }
  /* Only messages written for people go back to them; FFmpeg's own output stays in this log. */
  const friendly = e => /^(This plan|Video is|The trim|No picture|An overlay|The audio|A file|The finished|Unknown video|That kind)/.test(e.message) ? e.message : 'The video could not be read or converted. Try an MP4 file.';
  async function drain(until = Infinity) {
    let done = 0;
    try { await api({ op: 'cleanup' }); } catch (e) { D.log('clean-up: ' + e.message); }
    while (Date.now() < until) {
      const job = await api({ op: 'claim' }); if (!job.job) break;
      D.log('making ' + job.job);
      try { await make(job); done++; D.log('finished ' + job.job); }
      catch (e) { D.log('failed ' + job.job + ': ' + e.message); await api({ op: 'fail', job: job.job, lease: job.lease, message: friendly(e) }); }
    }
    return done;
  }
  return { drain, make, api };
}

module.exports = { buildArgs, makeWorker, SIZES };

if (require.main === module) {
  const env = process.env;
  if (!env.APP_URL || String(env.RENDER_SECRET || '').length < 32) { console.error('Set APP_URL and RENDER_SECRET (at least 32 characters).'); process.exit(1); }
  const w = makeWorker();
  if (env.PORT) {
    let busy = false;
    http.createServer(async (req, res) => {
      const say = (code, o) => { res.writeHead(code, { 'Content-Type': 'application/json' }); res.end(JSON.stringify(o)); };
      if (req.method === 'GET') return say(200, { ok: true });
      const a = Buffer.from(String(req.headers.authorization || '')), b = Buffer.from('Bearer ' + env.RENDER_SECRET);
      if (req.url !== '/run' || a.length !== b.length || !crypto.timingSafeEqual(a, b)) return say(401, { message: 'Not allowed' });
      if (busy) return say(200, { busy: true });
      busy = true;
      try { say(200, { done: await w.drain(Date.now() + 5 * 60000) }); } catch (e) { console.error(e.message); say(500, { message: 'Could not reach Mediary' }); } finally { busy = false; }
    }).listen(+env.PORT, () => console.log('waiting on port ' + env.PORT));
  } else if (env.ONCE) w.drain().catch(e => { console.error(e.message); process.exit(1); });
  else (async () => { for (;;) { try { await w.drain(); } catch (e) { console.error(e.message); } await new Promise(r => setTimeout(r, 15000)); } })();
}
