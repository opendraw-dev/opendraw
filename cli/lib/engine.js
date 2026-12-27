/* OpenDraw headless engine.
   Loads the OpenDraw web app (index.html + RDKit + NMR tables) in a DOM emulator (jsdom) without a window,
   and uses the app's own functions, so names, formulas, masses, pictures and file formats match the editor exactly.
   MIT licence. */
'use strict';
const fs = require('fs');
const path = require('path');
const { JSDOM, VirtualConsole, requestInterceptor } = require('jsdom');

const METRICS = require('./metrics.json');

/* Where the web app files are: OPENDRAW_APP, ../app (release bundle), or the repository root. */
function findAppDir(dir) {
  const cands = [dir, process.env.OPENDRAW_APP, path.join(__dirname, '..', '..', 'app'), path.join(__dirname, '..', 'app'), path.join(__dirname, '..', '..')].filter(Boolean);
  for (const d of cands) if (fs.existsSync(path.join(d, 'index.html')) && fs.existsSync(path.join(d, 'RDKit_minimal.js'))) return path.resolve(d);
  throw new Error('OpenDraw app files not found (index.html, RDKit_minimal.js, rdkit-wasm.js). Set OPENDRAW_APP to the folder that holds them.');
}

/* Text width like a browser canvas would give for Arial (Liberation Sans has the same metrics). */
function measure(font, text) {
  const m = /(\d+(?:\.\d+)?)px/.exec(font || '');
  const size = m ? +m[1] : 10;
  const T = /bold|[6-9]00/.test(font || '') ? METRICS.b : METRICS.r;
  let w = 0;
  for (const ch of String(text)) {
    const c = ch.codePointAt(0);
    let u = c - T.base >= 0 && c - T.base < T.w.length ? T.w[c - T.base] : -1;
    if (u < 0) u = T.extra[ch] != null ? T.extra[ch] : (c >= 0x2e80 ? 1000 : 556);
    w += u;
  }
  return w * size / 1000;
}

function canvasStub() {
  const ctx = { font: '10px Arial' };
  return new Proxy(ctx, {
    get(t, k) {
      if (k === 'measureText') return (s) => ({ width: measure(t.font, s), actualBoundingBoxAscent: 0.72 * parseFloat((/(\d+(?:\.\d+)?)px/.exec(t.font || '') || [0, 10])[1]), actualBoundingBoxDescent: 0 });
      if (k === 'getImageData') return (x, y, w, h) => ({ data: new Uint8ClampedArray(Math.max(0, w * h * 4)), width: w, height: h });
      if (k === 'createLinearGradient' || k === 'createRadialGradient' || k === 'createPattern') return () => ({ addColorStop() {} });
      if (k in t) return t[k];
      return () => {};
    },
    set(t, k, v) { t[k] = v; return true; },
  });
}

// The page gets a private web address so that storage works; its files are served from the app folder and nothing reaches the network.
const ORIGIN = 'http://opendraw.local/';
const MIME = { js: 'text/javascript', mjs: 'text/javascript', json: 'application/json', wasm: 'application/wasm', html: 'text/html', css: 'text/css', png: 'image/png', svg: 'image/svg+xml' };
function localOnly(appDir) {
  return { interceptors: [requestInterceptor((req) => {
    const u = String(req.url);
    if (!u.startsWith(ORIGIN)) return new Response('', { status: 403 });
    const rel = decodeURIComponent(u.slice(ORIGIN.length).split(/[?#]/)[0]);
    const f = path.resolve(appDir, rel);
    if (!f.startsWith(appDir + path.sep) || !fs.existsSync(f) || !fs.statSync(f).isFile()) return new Response('', { status: 404 });
    return new Response(fs.readFileSync(f), { status: 200, headers: { 'content-type': MIME[path.extname(f).slice(1).toLowerCase()] || 'application/octet-stream' } });
  })] };
}

function sniff(input) {
  if (Buffer.isBuffer(input) || input instanceof Uint8Array) {
    const b = Buffer.from(input);
    if (b.slice(0, 8).toString('latin1') === 'VjCD0100') return { kind: 'cdx', data: b };
    if (b[0] === 0x89 && b.slice(1, 4).toString('latin1') === 'PNG') return { kind: 'png', data: b };
    return sniff(b.toString('utf8'));
  }
  const t = String(input == null ? '' : input).replace(/^\uFEFF/, '').trim();
  if (!t) return { kind: 'empty', data: t };
  if (/^VjCD0100/.test(t)) return { kind: 'cdx', data: Buffer.from(t, 'latin1') };
  if (/<CDXML/i.test(t)) return { kind: 'cdxml', data: t };
  if (/V2000|V3000/.test(t) && /M\s+END/.test(t)) return { kind: /\$\$\$\$/.test(t) ? 'sdf' : 'mol', data: t };
  if (/^InChI=/.test(t)) return { kind: 'inchi', data: t };
  if (t.startsWith('{')) return { kind: 'od', data: t };
  return { kind: 'smiles', data: t };
}

const round = (x, n) => (x == null || !isFinite(x) ? null : +(+x).toFixed(n));

async function createEngine(opts = {}) {
  const appDir = findAppDir(opts.appDir);
  let html = fs.readFileSync(path.join(appDir, 'index.html'), 'utf8');
  // the app's code sits in one block; this hook evaluates inside it so the engine can reach its state (drawing, RDKit, tables)
  if (!html.includes('window.ZM={')) throw new Error('This index.html is not a supported OpenDraw version');
  html = html.replace('window.ZM={', 'window.__ODX=function(__s){return eval(__s)};window.ZM={');
  const logs = [];
  const vc = new VirtualConsole();
  vc.on('jsdomError', (e) => { const m = String(e && e.message); if (!/Could not load link/.test(m)) logs.push('error: ' + m.slice(0, 300)); });
  for (const lv of ['error', 'warn']) vc.on(lv, (...a) => logs.push(lv + ': ' + a.join(' ').slice(0, 300)));
  const dom = new JSDOM(html, {
    url: ORIGIN + 'index.html',
    runScripts: 'dangerously', resources: localOnly(appDir), pretendToBeVisual: true, virtualConsole: vc,
    beforeParse(w) {
      w.ResizeObserver = class { observe() {} unobserve() {} disconnect() {} };
      w.IntersectionObserver = w.ResizeObserver;
      w.matchMedia = () => ({ matches: false, addListener() {}, removeListener() {}, addEventListener() {}, removeEventListener() {} });
      w.HTMLCanvasElement.prototype.getContext = function () { return canvasStub(); };
      w.HTMLCanvasElement.prototype.toDataURL = () => 'data:,';
      w.SVGElement.prototype.getBBox = function () { return { x: 0, y: 0, width: 0, height: 0 }; };
      w.fetch = () => Promise.reject(new Error('offline'));
      w.alert = w.confirm = w.prompt = () => {};
      w.__OPENDRAW_HEADLESS = true;
      // the NMR tables are deflate-compressed; jsdom has no DecompressionStream, so nmrcore.js takes its Node path
      w.require = (m) => { if (m === 'zlib') return require('zlib'); throw new Error('not available: ' + m); };
      w.Buffer = Buffer;
      try { w.localStorage.setItem('zmdraw.seen', '1'); } catch (e) {}
    },
  });
  const w = dom.window;
  const ev = (src) => w.__ODX(src);

  // wait for the app and RDKit
  const t0 = Date.now(), limit = opts.timeoutMs || 60000;
  while (!(w.ZM && w.ZM.RD && w.ZM.RD())) {
    if (Date.now() - t0 > limit) throw new Error('OpenDraw engine did not start (RDKit not loaded). ' + logs.slice(-3).join(' | '));
    await new Promise((r) => setTimeout(r, 50));
  }
  const RD = w.ZM.RD();
  const version = (/OpenDraw<\/b>\s*(\d+\.\d+\.\d+)/.exec(html) || [])[1] || (() => { try { return require(path.join(appDir, 'package.json')).version; } catch (e) { return ''; } })();

  // calls run one at a time: the app has one drawing
  let chain = Promise.resolve();
  const serial = (fn) => { const p = chain.then(fn, fn); chain = p.catch(() => {}); return p; };

  function load(input) {
    const s = sniff(input);
    ev('newDoc()');
    w.__in = s.data;
    switch (s.kind) {
      case 'empty': throw new Error('No structure given');
      case 'cdx': {
        const u = new w.Uint8Array(s.data.length); u.set(s.data);
        w.__in = u.buffer;
        if (!ev('cdxmlImport(cdxToCDXML(__in))')) throw new Error('No structure found in the .cdx file');
        break;
      }
      case 'png': {
        const u = new w.Uint8Array(s.data.length); u.set(s.data);
        w.__in = u.buffer;
        if (!ev('restoreFromPNG(__in,true)')) throw new Error('This picture has no OpenDraw structure data in it (only pictures saved by OpenDraw can be read back)');
        break;
      }
      case 'cdxml': if (!ev('cdxmlImport(__in)')) throw new Error('No structure found in the CDXML'); break;
      case 'sdf': case 'mol': {
        let t = s.data;
        if (s.kind === 'sdf') t = t.split(/\$\$\$\$/)[0];
        if (/V3000/.test(t)) { const m = RD.get_mol(t); if (!m || !m.is_valid()) throw new Error('Could not read the MOL file'); t = m.get_molblock(); m.delete(); }
        w.__in = t; ev('importMP(parseMOL(__in))');
        break;
      }
      case 'inchi': {
        const m = RD.get_mol(s.data);
        if (!m || !m.is_valid()) throw new Error('Could not read the InChI');
        w.__in = m.get_smiles(); m.delete();
        ev('addSMILES(__in)');
        break;
      }
      case 'od': { const d = JSON.parse(s.data); if (!d.atoms) throw new Error('Not an OpenDraw document'); w.__in = d; ev('loadDoc(__in)'); break; }
      default: {
        const smi = s.data.split(/\s+/)[0];
        const m = RD.get_mol(smi);
        const ok = m && m.is_valid(); if (m) m.delete();
        if (!ok && !ev('parseSMILES(__in.split(/\\s+/)[0])')) throw new Error('Not a valid SMILES: ' + smi.slice(0, 80));
        w.__in = smi;
        for (const part of [smi]) { w.__in = part; ev('addSMILES(__in)'); }
      }
    }
    ev('sel.clear();draw()');
    if (!ev('D.atoms.length')) throw new Error('No atoms found');
    return s.kind;
  }

  function infoOf(subsetExpr) {
    const r = ev(`(()=>{const s=${subsetExpr};const I=compInfo(s);if(!I)return null;const rd=I.rd;let nm=null;try{const ri=rdInfo(s);nm=iupacName(chemGraph(s),ri&&ri.stereo)}catch(e){nm={err:String(e&&e.message||e)}}
      let warn=[];try{warn=checkStructure(s,rd)}catch(e){}
      return JSON.stringify({H:I.H,chg:I.chg,mw:I.mw,ex:I.ex,mz:I.mz,unk:I.unk,ea:I.ea,name:nm&&nm.name||'',nameNote:nm&&nm.note||'',nameErr:nm&&nm.err||'',
        smiles:rd?rd.smiles:toSMILES(s),inchi:rd&&rd.inchi||'',key:rd&&rd.key||'',desc:rd&&rd.desc||null,warn})})()`);
    if (!r) return null;
    const I = JSON.parse(r);
    const sub = (n) => String(n);
    const formula = I.H.map(([e, n]) => e + (n > 1 ? sub(n) : '')).join('') + (I.chg ? ev(`chgStr(${I.chg})`) : '');
    const d = I.desc;
    return {
      smiles: I.smiles,
      formula,
      molecularWeight: round(I.mw, 2),
      exactMass: round(I.ex, 4),
      mz: { M: round(I.mz.M, 4), 'M+H': round(I.mz.mh, 4), 'M+Na': round(I.mz.mna, 4), 'M-H': I.H.some(([e]) => e === 'H') ? round(I.mz.mmh, 4) : null },
      elementalAnalysis: Object.fromEntries(I.ea.map(([e, p]) => [e, round(p, 2)])),
      name: I.name || null,
      nameNote: I.nameNote || undefined,
      nameError: I.name ? undefined : (I.nameErr || 'No name'),
      inchi: I.inchi || null,
      inchikey: I.key || null,
      properties: d ? {
        cLogP: round(d.CrippenClogP, 2), tPSA: round(d.tpsa, 2), hBondDonors: d.NumHBD, hBondAcceptors: d.NumHBA,
        rotatableBonds: d.NumRotatableBonds, fsp3: round(d.FractionCSP3, 2), heavyAtoms: d.NumHeavyAtoms, rings: d.NumRings, aromaticRings: d.NumAromaticRings,
        stereocentres: d.NumAtomStereoCenters, undefinedStereocentres: d.NumUnspecifiedAtomStereoCenters,
        lipinskiViolations: (d.amw > 500) + (d.CrippenClogP > 5) + (d.lipinskiHBD > 5) + (d.lipinskiHBA > 10),
      } : null,
      unknownLabels: I.unk.length ? I.unk : undefined,
      warnings: I.warn,
    };
  }

  /* A drawing always fixes the geometry of double bonds, so stereo that the SMILES leaves open would show up as E/Z.
     For SMILES and InChI input, SMILES, InChI, InChIKey and the stereo descriptors in the name come from the input itself. */
  function fromInput(r, text) {
    let m = null;
    try {
      m = RD.get_mol(text);
      if (!m || !m.is_valid()) return;
      r.smiles = m.get_smiles();
      try { r.inchi = m.get_inchi() || r.inchi; r.inchikey = RD.get_inchikey_for_inchi(r.inchi) || r.inchikey; } catch (e) {}
      const cj = JSON.parse(m.get_json()), mol = cj.molecules[0], dz = (cj.defaults && cj.defaults.atom && cj.defaults.atom.z) || 6;
      const SYM = ['', 'H', 'He', 'Li', 'Be', 'B', 'C', 'N', 'O', 'F', 'Ne', 'Na', 'Mg', 'Al', 'Si', 'P', 'S', 'Cl', 'Ar', 'K', 'Ca'];
      const els = mol.atoms.map((a) => SYM[a.z == null ? dz : a.z] || '?').join(',');
      const drawn = ev('chemGraph(allSubset()).at.map(a=>a.el).join(",")');
      if (els !== drawn) return; // atom order differs (e.g. a ring template was used): keep the drawing's stereo
      w.__st = m.get_stereo_tags();
      const nm = JSON.parse(ev('JSON.stringify((()=>{try{return iupacName(chemGraph(allSubset()),JSON.parse(__st))}catch(e){return {err:String(e.message||e)}}})())'));
      if (nm && nm.name) { r.name = nm.name; delete r.nameError; if (nm.note) r.nameNote = nm.note; }
    } catch (e) { /* keep the values from the drawing */ } finally { if (m) m.delete(); }
  }

  function svgOf(o = {}) {
    const scale = o.scale || (o.bondLength ? o.bondLength / ev('BL') : ev('px100()') * (o.dpi || 96) / 96);
    const ex = ev(`exportSVG(${+scale || 1},false)`);
    if (!ex) throw new Error('Nothing to draw');
    let svg = ex.svg;
    if (o.transparent) svg = svg.replace(/<rect [^>]*fill="#ffffff"\/>/, '');
    return { svg, w: ex.w, h: ex.h };
  }

  let resvg = null;
  function png(svg, o = {}) {
    if (!resvg) {
      try { resvg = require('@resvg/resvg-js'); } catch (e) { throw new Error('PNG output needs the @resvg/resvg-js package (npm install in the cli folder).'); }
    }
    const fontDir = path.join(__dirname, '..', 'fonts');
    const fontFiles = fs.existsSync(fontDir) ? fs.readdirSync(fontDir).filter((f) => /\.(ttf|otf|ttc)$/i.test(f)).map((f) => path.join(fontDir, f)) : [];
    const r = new resvg.Resvg(svg, {
      background: o.transparent ? undefined : '#ffffff',
      font: { fontFiles, loadSystemFonts: true, defaultFontFamily: 'Liberation Sans', sansSerifFamily: 'Liberation Sans' },
    });
    return r.render().asPng();
  }

  async function nmrTables() {
    if (ev('typeof NMRT!=="undefined"&&NMRT')) return;
    await ev('nmrLoad()');
  }

  const api = {
    version, appDir,
    /** what kind of input this is (smiles, mol, sdf, cdxml, cdx, inchi, od) */
    sniff: (input) => sniff(input).kind,
    /** properties of the whole input, plus one entry per separate structure when there are several */
    info: (input) => serial(() => {
      const kind = load(input);
      const all = infoOf('allSubset()');
      if (kind === 'smiles' || kind === 'inchi') fromInput(all, sniff(input).data.split(/\s+/)[0]);
      const n = ev('compSubsets(allSubset()).length');
      if (n > 1) {
        all.components = [];
        for (let i = 0; i < n; i++) all.components.push(infoOf(`compSubsets(allSubset())[${i}]`));
      }
      return all;
    }),
    name: (input) => serial(() => {
      const kind = load(input); const r = infoOf('allSubset()');
      if (kind === 'smiles' || kind === 'inchi') fromInput(r, sniff(input).data.split(/\s+/)[0]);
      return { name: r.name, error: r.nameError, smiles: r.smiles };
    }),
    /** convert to: svg png mol sdf smi (SMILES file, with names) smiles (canonical SMILES only) cdxml cdx od inchi inchikey */
    convert: (input, to, o = {}) => serial(async () => {
      load(input);
      to = String(to || 'svg').toLowerCase().replace(/^\./, '');
      if (to === 'svg') return svgOf(o).svg;
      if (to === 'png') {
        const img = png(svgOf({ ...o, dpi: o.dpi || 300 }).svg, o);
        // like the app: the picture carries the structure, so OpenDraw (and this tool) can open it again for editing
        try { const u = new w.Uint8Array(img.length); u.set(img); w.__in = u.buffer; return Buffer.from(ev('pngAddText(__in,"ZMDraw",copyPayload())')); } catch (e) { return img; }
      }
      if (to === 'smiles' || to === 'can' || to === 'inchi' || to === 'inchikey') {
        const r = infoOf('allSubset()'); const k = sniff(input);
        if (k.kind === 'smiles' || k.kind === 'inchi') fromInput(r, k.data.split(/\s+/)[0]);
        return to === 'inchi' ? r.inchi : to === 'inchikey' ? r.inchikey : r.smiles;
      }
      if (to === 'zmd') to = 'od';
      if (to === 'mol' && ev('compSubsets(allSubset()).length') > 1) {
        // one MOL block for the whole drawing
        return ev('molBlockFor(allSubset(),"")');
      }
      if (!['mol', 'sdf', 'smi', 'cdxml', 'cdx', 'od'].includes(to)) throw new Error('Unknown output format: ' + to);
      let out = await ev(`buildExport(${JSON.stringify(to)},false)`);
      if (out == null) throw new Error('Nothing to export');
      if (out instanceof w.ArrayBuffer || ArrayBuffer.isView(out) || (out && out.byteLength != null && typeof out !== 'string')) out = Buffer.from(new Uint8Array(out.buffer || out));
      return out;
    }),
    /** predicted NMR: nucleus '1H' or '13C' */
    nmr: (input, nucleus = '1H', o = {}) => serial(async () => {
      await nmrTables();
      load(input);
      const nuc = /13|c/i.test(nucleus) ? 'C' : 'H';
      const mhz0 = o.mhz || 400, solv0 = o.solvent || 'CDCl3';
      w.localStorage.setItem('zmdraw.spec', JSON.stringify({ mhz: mhz0, solv: solv0 })); // the 1H model reads the solvent from the app's settings
      const R = ev('nmrCalc(null)');
      if (!R) throw new Error('No structure');
      const mhz = mhz0, solv = solv0; // mhz = spectrometer 1H frequency, as in the app
      w.__R = R;
      let text = '';
      try { text = ev(`nmrText(__R,${JSON.stringify(nuc.toLowerCase())},${+mhz},${JSON.stringify(solv)})`); } catch (e) { text = ''; }
      const list = (nuc === 'C' ? R.C : R.H).map((g) => ({
        ppm: round(g.ppm, nuc === 'C' ? 1 : 2), atoms: g.atoms.length, ...(nuc === 'H' ? { hydrogens: g.nh, multiplicity: g.mult, coupling: (g.comp || []).map((c) => c.J), exchangeable: g.ex || undefined } : { type: g.type }),
        basedOn: g.n, sphere: g.lv,
      }));
      return { nucleus: nuc === 'C' ? '13C' : '1H', mhz: +mhz, solvent: solv, text, peaks: list, unpredicted: nuc === 'C' ? R.missC : R.missH };
    }),
    /** run a function over many inputs; each result is {ok, ...} or {ok:false, error} */
    batch: async (inputs, fn) => {
      const out = [];
      for (const x of inputs) { try { out.push({ ok: true, ...(await fn(x)) }); } catch (e) { out.push({ ok: false, error: String(e && e.message || e) }); } }
      return out;
    },
    close: () => { try { w.close(); } catch (e) {} },
    _window: w, _logs: logs,
  };
  return api;
}

module.exports = { createEngine, sniff };
