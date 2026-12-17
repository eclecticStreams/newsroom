/* ---------- Storage service (v1.11.0) ----------
   Every image goes: shrink (photos only) -> fingerprint -> ask the database (type, size, plan allowance, duplicate?) -> upload to the provider
   the owner chose (Supabase or Cloudflare R2) -> confirm. The same picture is never stored twice for an outlet. */
const MEDIA_FOLDER = { stories: 'news-images', brand: 'logos', graphics: 'graphics', frontpages: 'frontpages' };
const MEDIA_MAX_SIDE = 2000;
const Media = {
  isOurs(u) { return typeof u === 'string' && (u.startsWith(Cloud.pub()) || /^https:\/\/[^/]+\/(?:[^?#]*\/)?mediary\/outlets\/[0-9A-Za-z-]+\//.test(u)); },
  url(provider, path, base) { return provider === 'r2' ? String(base).replace(/\/+$/, '') + '/' + path : Cloud.pub() + 'photos/' + path; },
  /* photos wider than 2000 px are resized (WebP, or JPEG where WebP is unavailable); logos, GIFs and SVGs are left exactly as they are */
  async optimise(blob, folder) {
    if (folder === 'logos' || !/^image\/(jpeg|png|webp)$/.test(blob.type)) return blob;
    try {
      const bmp = await createImageBitmap(blob), big = Math.max(bmp.width, bmp.height) > MEDIA_MAX_SIDE;
      if (!big && blob.size < 1.5 * 1048576) { bmp.close && bmp.close(); return blob; }
      const k = Math.min(1, MEDIA_MAX_SIDE / Math.max(bmp.width, bmp.height)), c = document.createElement('canvas'); c.width = Math.round(bmp.width * k); c.height = Math.round(bmp.height * k);
      c.getContext('2d').drawImage(bmp, 0, 0, c.width, c.height); bmp.close && bmp.close();
      let out = await new Promise(r => c.toBlob(r, 'image/webp', 0.85)); if (!out || out.type !== 'image/webp') out = await new Promise(r => c.toBlob(r, 'image/jpeg', 0.88));
      return out && out.size < blob.size ? out : blob;
    } catch (e) { return blob; }
  },
  async sha(blob) { const d = await crypto.subtle.digest('SHA-256', await blob.arrayBuffer()); return [...new Uint8Array(d)].map(b => b.toString(16).padStart(2, '0')).join(''); },
  async api(body) {
    const r = await fetch('/api/media', { method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + await Auth.token() }, body: JSON.stringify(body) });
    const j = await r.json().catch(() => ({})); if (!r.ok) { const e = new Error(j.message || 'Storage service error'); e.status = r.status; throw e; } return j;
  },
  async putSupabase(path, blob) {
    const put = tok => httpJson(CLOUD.url + '/storage/v1/object/photos/' + path, { method: 'POST', headers: { 'Content-Type': blob.type, 'x-upsert': 'true', 'cache-control': 'max-age=31536000' }, body: blob }, tok);
    try { await put(await Auth.token()); } catch (e) { if (e.status === 401) { await Auth.refresh(); await put(Auth.session.access_token); } else if (e.status === 403) throw new Error('The photo was refused by storage. This outlet may have used its storage allowance.'); else throw e; }
  },
  async putR2(id, blob) {
    const s = await Media.api({ op: 'sign', media_id: id });
    const r = await fetch(s.url, { method: 'PUT', headers: s.headers, body: blob }); if (!r.ok) throw new Error('Upload to storage failed (' + r.status + ')');
  },
  report(org, provider, e) { try { Rest.rpc('log_media_error', { org, prov: provider || '', msg: e && e.message || 'upload failed' }).catch(() => { }); } catch (x) { } }
};
async function uploadDataUrl(dataUrl, folder) {
  const [org, f0] = folder.split('/'), f = MEDIA_FOLDER[f0] || f0;
  if (typeof Ent !== 'undefined' && Ent.storageFull()) { const er = new Error('This outlet has used its storage allowance, so new photos cannot be saved. Upgrade, or remove files you no longer need.'); Ent.upsell(er.message, Ent.nextHint()); throw er; }
  const blob = await Media.optimise(dataUrlToBlob(dataUrl), f), sha = await Media.sha(blob);
  let req;
  try { req = await Rest.rpc('request_upload', { org, file_folder: f, file_name: sha.slice(0, 12), file_mime: blob.type, file_size: blob.size, file_sha: sha }); }
  catch (e) { if (e.status === 404) return legacyUpload(dataUrl, blob, folder); throw e; }   // database not yet on 1.11.0: the old way keeps working
  if (req.duplicate) return Media.url(req.provider, req.path, req.base);
  try {
    if (req.provider === 'r2') { await Media.putR2(req.id, blob); await Media.api({ op: 'confirm', media_id: req.id }); }
    else { await Media.putSupabase(req.path, blob); await Rest.rpc('confirm_upload', { media_id: req.id }); }
  } catch (e) { Media.report(org, req.provider, e); throw e; }
  return Media.url(req.provider, req.path, req.base);
}
async function legacyUpload(dataUrl, blob, folder) {
  const hash = await sha256Hex(dataUrl), ext = ({ 'image/jpeg': 'jpg', 'image/png': 'png', 'image/webp': 'webp', 'image/gif': 'gif', 'image/svg+xml': 'svg' })[blob.type] || 'bin', path = `${folder}/${hash}.${ext}`;
  await Media.putSupabase(path, blob); return Cloud.pub() + 'photos/' + path;
}
