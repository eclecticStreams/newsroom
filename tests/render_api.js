// api/render.js + worker/render.js end to end with real FFmpeg; the database and R2 are simulated. DB rules: supabase/video-selftest.sql.
const fs = require('fs'), path = require('path'), os = require('os'), { execFileSync } = require('child_process');
const render = require('../api/render.js'), { makeWorker, buildArgs } = require('../worker/render.js');
let fails = 0; const check = (ok, name) => { console.log((ok ? 'PASS ' : 'FAIL ') + name); if (!ok) fails++; };
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'rt-'));
const ff = a => execFileSync('ffmpeg', ['-v', 'error', '-y', ...a]);
ff(['-f', 'lavfi', '-i', 'testsrc2=size=640x360:rate=25', '-f', 'lavfi', '-i', 'sine=frequency=440', '-t', '4', '-c:v', 'libx264', '-pix_fmt', 'yuv420p', '-c:a', 'aac', tmp + '/in.mp4']);
ff(['-f', 'lavfi', '-i', 'color=c=red@0.5:size=720x1280,format=rgba', '-frames:v', '1', tmp + '/over.png']);
ff(['-f', 'lavfi', '-i', 'sine=frequency=880', '-t', '1', tmp + '/music.mp3']);
const probe = f => JSON.parse(execFileSync('ffprobe', ['-v', 'error', '-show_streams', '-show_format', '-of', 'json', f]));

const env = { SUPABASE_URL: 'http://db', SUPABASE_PUBLISHABLE_KEY: 'pk', R2_ACCOUNT_ID: 'acct', R2_ACCESS_KEY_ID: 'k', R2_SECRET_ACCESS_KEY: 's', R2_BUCKET: 'public', R2_PRIVATE_BUCKET: 'private' };
const store = new Map(), calls = [];
let jobs = [], finished = [], failed = [], purge = [], signing = null;
const rpcs = {
  render_claim: () => jobs.shift() || null, render_progress: () => true, render_output: a => 'out/' + a.job + '.mp4', render_finish: a => (finished.push(a), true),
  render_fail: a => (failed.push(a), true), video_purge_list: () => purge, video_purged: () => null, video_for_signing: () => signing, video_confirm: () => null
};
const reply = (status, body) => new Response(body == null ? null : body, { status });
async function world(url, o = {}) {
  const u = new URL(url);
  if (u.hostname === 'db') {
    const name = u.pathname.split('/').pop(), args = JSON.parse(o.body); calls.push({ name, args, auth: o.headers.Authorization });
    if (args.secret !== undefined && args.secret !== 'good-secret') return reply(403, JSON.stringify({ message: 'Not allowed' }));
    return reply(200, JSON.stringify(rpcs[name](args)));
  }
  if (u.hostname === 'app') {
    return new Promise(done => { const res = { setHeader() { }, end(b) { done(reply(this.statusCode, b)); } }; handler({ method: o.method, headers: { authorization: o.headers.Authorization }, body: JSON.parse(o.body) }, res); });
  }
  const key = decodeURIComponent(u.pathname.slice(1));
  if (!key.startsWith('private/')) return reply(403);
  const k = key.slice(8), method = o.method || 'GET';
  if (method === 'PUT') { const parts = []; for await (const c of o.body) parts.push(c); store.set(k, Buffer.concat(parts)); return reply(200); }
  if (method === 'DELETE') { store.delete(k); return reply(204); }
  if (!store.has(k)) return reply(404);
  return method === 'HEAD' ? new Response(null, { headers: { 'content-length': String(store.get(k).length) } }) : reply(200, store.get(k));
}
const handler = render.makeHandler({ env, fetch: world });
const worker = makeWorker({ env: { APP_URL: 'http://app', RENDER_SECRET: 'good-secret' }, fetch: world, log: () => { } });
const user = (body, o = {}) => new Promise(done => { const res = { setHeader() { }, end(b) { done([this.statusCode, JSON.parse(b)]); } }; (o.handler || handler)({ method: 'POST', headers: o.anon ? {} : { authorization: 'Bearer jwt' }, body }, res); });
const job = (id, spec, extra) => Object.assign({ job: id, lease: 'L', spec, max_seconds: 60, input: { path: 'in', mime: 'video/mp4' }, files: {}, output: 'out/' + id + '.mp4' }, extra);
const made = id => { const f = tmp + '/' + id + '.mp4'; fs.writeFileSync(f, store.get('out/' + id + '.mp4')); const p = probe(f); return { v: p.streams.find(s => s.codec_type === 'video'), a: p.streams.find(s => s.codec_type === 'audio'), d: +p.format.duration }; };

(async () => {
  store.set('in', fs.readFileSync(tmp + '/in.mp4')); store.set('o', fs.readFileSync(tmp + '/over.png')); store.set('m', fs.readFileSync(tmp + '/music.mp3')); store.set('bad', Buffer.from('#EXTM3U\n/etc/passwd\n'));
  const files = { o: { path: 'o', mime: 'image/png' }, m: { path: 'm', mime: 'audio/mpeg' } };
  jobs = [job('plain', { ratio: '9:16', res: '720', fit: 'cover' }), job('rich', { ratio: '1:1', res: '720', fit: 'contain', start: 1, end: 3, audio: 'm', box: { x: 0.05, y: 0.05, w: 0.9, h: 0.9 }, overlays: [{ id: 'o', from: 0, to: 1 }] }, { files }),
    job('muted', { ratio: '16:9', res: '720', volume: 0 }), job('long', { ratio: '9:16', res: '720' }, { max_seconds: 2 }), job('fake', { ratio: '9:16', res: '720' }, { input: { path: 'bad', mime: 'video/mp4' } })];
  const n = await worker.drain();
  check(n === 3 && finished.length === 3, 'three good jobs are made and reported: ' + n);
  let m = made('plain'); check(m.v.codec_name === 'h264' && m.v.width === 720 && m.v.height === 1280 && m.a && Math.abs(m.d - 4) < 0.3, '9:16 MP4 with sound at 720p');
  m = made('rich'); check(m.v.width === 720 && m.v.height === 720 && m.a && Math.abs(m.d - 2) < 0.3, '1:1 with trim, frame box, timed overlay and replaced audio');
  m = made('muted'); check(m.v.width === 1280 && !m.a, 'volume 0 gives a silent video');
  check(failed.length === 2 && /up to 2 seconds/.test(failed[0].message), 'a video longer than the plan allows is refused');
  check(/could not be read/.test(failed[1].message) && !store.has('out/fake.mp4'), 'a playlist posing as a video is refused');
  check(finished.every(f => f.out_size > 1000), 'the size recorded is the stored size');

  let [c, j] = await user({ op: 'claim' }); check(c === 403, 'a wrong render secret is refused');
  signing = { path: 'up', mime: 'video/mp4', size: 100, status: 'pending' };
  [c, j] = await user({ op: 'sign', file_id: 'f' }); check(c === 200 && j.url.startsWith('https://acct.r2.cloudflarestorage.com/private/up?') && !j.url.includes('=s&'), 'uploads go to the private bucket');
  [c] = await user({ op: 'confirm', file_id: 'f' }); check(c === 404, 'a missing upload is not confirmed');
  store.set('up', Buffer.alloc(200)); [c] = await user({ op: 'confirm', file_id: 'f' }); check(c === 422 && !store.has('up'), 'an oversized upload is removed');
  store.set('up', Buffer.alloc(90)); [c] = await user({ op: 'confirm', file_id: 'f' }); check(c === 200 && calls.at(-1).name === 'video_confirm' && calls.at(-1).args.real_size === 90, 'a good upload is confirmed with its real size');
  signing = { path: 'up', status: 'ready' }; [c, j] = await user({ op: 'download', file_id: 'f' }); check(c === 200 && j.url.includes('X-Amz-Expires=600'), 'downloads are short-lived links');
  signing = null; [c] = await user({ op: 'download', file_id: 'f' }); check(c === 404, 'someone else gets nothing');
  [c] = await user({ op: 'sign' }, { anon: true }); check(c === 401, 'signed-out people are refused');
  [c] = await user({ op: 'sign' }, { handler: render.makeHandler({ env: Object.assign({}, env, { R2_PRIVATE_BUCKET: 'public' }), fetch: world }) }); check(c === 503, 'the public bucket cannot be used as the private one');
  purge = [{ id: 'p1', path: 'up' }]; const r = await worker.api({ op: 'cleanup' }); check(r.removed === 1 && !store.has('up'), 'expired and deleted files are removed');

  // every database call uses the parameter names the SQL declares
  const sql = fs.readFileSync(path.join(__dirname, '../supabase/migrate-1.29-to-1.30.sql'), 'utf8'), wrong = [];
  calls.forEach(c => { const m = new RegExp('function public\\.' + c.name + '\\(([^)]*)\\)').exec(sql); const names = m ? m[1].split(',').map(s => s.trim().split(' ')[0]) : [];
    if (!m || Object.keys(c.args).join() !== names.join()) wrong.push(c.name); });
  check(!wrong.length, 'database calls match the SQL: ' + wrong.join());
  let threw = false; try { buildArgs({ ratio: "9:16'; rm", res: '720' }, {}, 'o', 1); } catch (e) { threw = true; } check(threw, 'unknown sizes never reach FFmpeg');
  fs.rmSync(tmp, { recursive: true, force: true });
  // 1.32.1: Vercel refuses a deploy when a header entry holds anything besides key and value
  const vj = JSON.parse(fs.readFileSync(path.join(__dirname, '../vercel.json'), 'utf8'));
  check(vj.headers.every(e => e.source && e.headers.every(h => Object.keys(h).sort().join() === 'key,value')), 'vercel.json headers hold only key and value');
  console.log('fails=' + fails); process.exit(fails ? 1 : 0);
})();
