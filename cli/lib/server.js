/* OpenDraw HTTP API (and the web editor), for other systems such as an electronic lab notebook or a CMC data system. MIT licence.

   GET  /api/health                                   {ok, version}
   GET  /api/info?structure=<SMILES>                  JSON properties (also POST, see below)
   GET  /api/render?structure=<SMILES>&format=png     picture, usable directly in <img src="...">
   POST /api/info      {structure}                    JSON properties
   POST /api/name      {structure}                    {name, error, smiles}
   POST /api/convert   {structure, format, dpi?, transparent?, base64?}   file (or {data} as base64 when base64:true)
   POST /api/nmr       {structure, nucleus?, mhz?, solvent?}              predicted spectrum
   POST /api/batch     {structures:[s1, s2...] | [{id, structure}], images?:'png'|'svg'}   array of results
   A structure is a SMILES, InChI, MOL/SDF text, CDXML text, or {"base64": "..."} for a .cdx file.
   A POST body that is not JSON is taken as the structure itself (for /api/info, /api/name, /api/nmr).
   /  serves the web editor (unless --no-editor). */
'use strict';
const http = require('http');
const fs = require('fs');
const path = require('path');
const { URL } = require('url');
const { createEngine } = require('./engine');

const MIME = { html: 'text/html; charset=utf-8', js: 'text/javascript; charset=utf-8', mjs: 'text/javascript; charset=utf-8', json: 'application/json', wasm: 'application/wasm', css: 'text/css', png: 'image/png', svg: 'image/svg+xml', onnx: 'application/octet-stream', txt: 'text/plain; charset=utf-8', md: 'text/plain; charset=utf-8', ico: 'image/x-icon' };
const FILE_MIME = { svg: 'image/svg+xml', png: 'image/png', mol: 'chemical/x-mdl-molfile', sdf: 'chemical/x-mdl-sdfile', smi: 'chemical/x-daylight-smiles', smiles: 'chemical/x-daylight-smiles', cdxml: 'chemical/x-cdxml', cdx: 'chemical/x-cdx', od: 'application/json', inchi: 'text/plain', inchikey: 'text/plain' };
const MAX_BODY = 20 * 1024 * 1024;

function structureOf(v) {
  if (v && typeof v === 'object' && v.base64) return Buffer.from(v.base64, 'base64');
  if (typeof v !== 'string' || !v.trim()) throw Object.assign(new Error('Missing "structure"'), { status: 400 });
  return v;
}

async function serve(o = {}) {
  const engine = await createEngine({ appDir: o.app });
  const port = +(o.port || process.env.PORT || 8765), host = o.host || '127.0.0.1';
  const token = o.token || process.env.OPENDRAW_TOKEN || '';
  const cors = o.cors === undefined ? '*' : o.cors;
  const editor = !o['no-editor'];

  const send = (res, status, body, type) => {
    const h = { 'content-type': type || 'application/json; charset=utf-8', 'cache-control': 'no-store' };
    if (cors) Object.assign(h, { 'access-control-allow-origin': cors, 'access-control-allow-headers': 'content-type, authorization', 'access-control-allow-methods': 'GET, POST, OPTIONS' });
    res.writeHead(status, h);
    res.end(typeof body === 'string' || Buffer.isBuffer(body) ? body : JSON.stringify(body));
  };
  const readBody = (req) => new Promise((resolve, reject) => {
    const chunks = []; let n = 0;
    req.on('data', (c) => { n += c.length; if (n > MAX_BODY) { reject(Object.assign(new Error('Body too large'), { status: 413 })); req.destroy(); } else chunks.push(c); });
    req.on('end', () => resolve(Buffer.concat(chunks))); req.on('error', reject);
  });
  const params = async (req, url) => {
    const q = Object.fromEntries(url.searchParams);
    if (q.smiles && !q.structure) q.structure = q.smiles;
    if (req.method !== 'POST') return q;
    const raw = await readBody(req);
    const ct = String(req.headers['content-type'] || '');
    if (/json/.test(ct) || /^\s*[{[]/.test(raw.toString('utf8', 0, 20))) {
      let j; try { j = JSON.parse(raw.toString('utf8')); } catch (e) { throw Object.assign(new Error('Invalid JSON'), { status: 400 }); }
      if (j && j.smiles && !j.structure) j.structure = j.smiles;
      return Array.isArray(j) ? { ...q, structures: j } : { ...q, ...j };
    }
    return { ...q, structure: raw.slice(0, 8).toString('latin1') === 'VjCD0100' ? { base64: raw.toString('base64') } : raw.toString('utf8') };
  };

  const api = {
    health: async () => ({ ok: true, version: engine.version }),
    info: async (p) => engine.info(structureOf(p.structure)),
    name: async (p) => engine.name(structureOf(p.structure)),
    nmr: async (p) => engine.nmr(structureOf(p.structure), p.nucleus || '1H', { mhz: p.mhz && +p.mhz, solvent: p.solvent }),
    convert: async (p, res) => {
      const fmt = String(p.format || 'svg').toLowerCase();
      const data = await engine.convert(structureOf(p.structure), fmt, { dpi: p.dpi && +p.dpi, transparent: p.transparent === true || p.transparent === 'true' || p.transparent === '1' });
      if (p.base64 === true || p.base64 === 'true') return { format: fmt, data: Buffer.isBuffer(data) ? data.toString('base64') : Buffer.from(String(data)).toString('base64') };
      send(res, 200, Buffer.isBuffer(data) ? data : String(data), FILE_MIME[fmt] || 'application/octet-stream');
      return undefined;
    },
    batch: async (p) => {
      const list = p.structures;
      if (!Array.isArray(list)) throw Object.assign(new Error('Missing "structures" array'), { status: 400 });
      if (list.length > 5000) throw Object.assign(new Error('At most 5000 structures per request'), { status: 413 });
      const out = [];
      for (let i = 0; i < list.length; i++) {
        const it = list[i] && typeof list[i] === 'object' && !list[i].base64 ? list[i] : { structure: list[i] };
        const id = it.id != null ? it.id : i + 1;
        try {
          const r = { id, ok: true, ...(await engine.info(structureOf(it.structure || it.smiles))) };
          if (p.images === 'png' || p.images === 'svg') {
            const d = await engine.convert(structureOf(it.structure || it.smiles), p.images, { dpi: p.dpi && +p.dpi });
            r.image = { format: p.images, base64: (Buffer.isBuffer(d) ? d : Buffer.from(d)).toString('base64') };
          }
          out.push(r);
        } catch (e) { out.push({ id, ok: false, error: e.message }); }
      }
      return out;
    },
  };
  api.render = async (p, res) => api.convert({ format: 'png', ...p }, res);

  const appDir = engine.appDir;
  const server = http.createServer(async (req, res) => {
    let url;
    try { url = new URL(req.url, 'http://x'); } catch (e) { return send(res, 400, { error: 'Bad URL' }); }
    if (req.method === 'OPTIONS') return send(res, 204, '');
    const m = /^\/api\/([a-z]+)\/?$/.exec(url.pathname);
    if (m) {
      if (token && m[1] !== 'health') {
        const got = String(req.headers.authorization || '').replace(/^Bearer\s+/i, '') || url.searchParams.get('token');
        if (got !== token) return send(res, 401, { error: 'Missing or wrong token' });
      }
      const fn = api[m[1]];
      if (!fn) return send(res, 404, { error: 'Unknown API: ' + m[1] });
      try {
        const p = await params(req, url);
        const r = await fn(p, res);
        if (r !== undefined) send(res, 200, r);
      } catch (e) { if (!res.headersSent) send(res, e.status || 422, { error: e.message }); }
      return;
    }
    if (!editor || req.method !== 'GET') return send(res, 404, { error: 'Not found' });
    let rel = decodeURIComponent(url.pathname).replace(/^\/+/, '') || 'index.html';
    const f = path.resolve(appDir, rel);
    if (!f.startsWith(appDir + path.sep) || /(^|[\\/])(\.|node_modules([\\/]|$))|^cli([\\/]|$)/.test(path.relative(appDir, f))) return send(res, 404, { error: 'Not found' });
    fs.stat(f, (err, st) => {
      if (err || !st.isFile()) return send(res, 404, { error: 'Not found' });
      res.writeHead(200, { 'content-type': MIME[path.extname(f).slice(1).toLowerCase()] || 'application/octet-stream', 'content-length': st.size, 'cache-control': 'no-cache' });
      fs.createReadStream(f).pipe(res);
    });
  });
  await new Promise((r, j) => { server.once('error', j); server.listen(port, host, r); });
  console.error(`OpenDraw ${engine.version} API on http://${host}:${port}/api/  ` + (editor ? `editor on http://${host}:${port}/` : '') + (token ? '  (token required)' : ''));
  return server;
}

module.exports = { serve };
