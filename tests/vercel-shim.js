// Tiny stand-in for Vercel: serves public/ files, applies the rewrites in vercel.json, and calls api/site.js like a Node function.
// (Vercel itself cannot be reached from the sandbox. This checks OUR config and handler, not Vercel.)
const http = require('http'), fs = require('fs'), path = require('path'), url = require('url');
const root = path.join(__dirname, '..');
const cfg = JSON.parse(fs.readFileSync(path.join(root, 'vercel.json'), 'utf8'));
const compile = src => { const names = []; const re = '^' + src.replace(/\/:(\w+)\*/g, (m, n) => { names.push(n); return '(?:/(.*))?'; }).replace(/:(\w+)/g, (m, n) => { names.push(n); return '([^/]+)'; }) + '/?$'; return { re: new RegExp(re), names }; };
const rules = cfg.rewrites.map(r => Object.assign(compile(r.source), { dest: r.destination }));
const types = { '.html': 'text/html', '.svg': 'image/svg+xml', '.txt': 'text/plain', '.js': 'application/javascript', '.json': 'application/json', '.png': 'image/png', '.webmanifest': 'application/manifest+json' };
function serve(port) {
  process.env.SUPABASE_URL = process.env.SUPABASE_URL || 'http://localhost:54321';
  const handler = require('../api/site.js');
  const srv = http.createServer((req, res) => {
    const u = url.parse(req.url, true); let p = decodeURIComponent(u.pathname);
    const file = path.join(root, 'public', p);
    if (file.startsWith(path.join(root, 'public')) && fs.existsSync(file) && fs.statSync(file).isFile()) { res.writeHead(200, { 'Content-Type': types[path.extname(file)] || 'application/octet-stream' }); return res.end(fs.readFileSync(file)); }
    if (p === '/api/site') { req.query = u.query; return handler(req, res); }
    for (const r of rules) {
      const m = r.re.exec(p); if (!m) continue;
      const d = url.parse(r.dest.replace(/:(\w+)/g, (x, n) => { const i = r.names.indexOf(n); return i >= 0 ? encodeURIComponent(m[i + 1] || '') : x; }), true);
      if (d.pathname === '/api/site') { req.query = Object.assign({}, u.query, d.query); return handler(req, res); }
      const f = path.join(root, 'public', d.pathname); if (fs.existsSync(f)) { res.writeHead(200, { 'Content-Type': types[path.extname(f)] || 'text/plain' }); return res.end(fs.readFileSync(f)); }
    }
    res.writeHead(404); res.end('no route');
  });
  return new Promise(r => srv.listen(port, () => r(srv)));
}
module.exports = { serve };
if (require.main === module) serve(+process.argv[2] || 8766).then(() => console.log('shim up'));
