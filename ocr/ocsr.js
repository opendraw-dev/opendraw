/* OpenDraw structure recognition (prototype).
 * Runs the MolScribe model (MIT licence, Qian et al. 2023) exported to ONNX, with onnxruntime-web.
 * Input: an image (canvas / ImageBitmap / HTMLImageElement). Output: V2000 molfile + atoms/bonds.
 */
(function (global) {
  'use strict';
  const SIZE = 384, BINS = 64, OFFSET = 101, SOS = 1, EOS = 2, PAD = 0, MAXLEN = 480;
  const MEAN = [0.485, 0.456, 0.406], STD = [0.229, 0.224, 0.225];
  const BOND = ['', 'single', 'double', 'triple', 'aromatic', 'wedge', 'hash'];
  let S = null; // sessions

  async function load(opts) {
    const ort = global.ort;
    const base = opts.base || './';
    if (opts.wasmPaths) ort.env.wasm.wasmPaths = opts.wasmPaths;
    if (opts.threads) ort.env.wasm.numThreads = opts.threads;
    const so = { executionProviders: opts.providers || ['wasm'], graphOptimizationLevel: 'all' };
    const get = async (n) => (opts.fetchModel ? opts.fetchModel(n) : base + n);
    const [vocab, enc, dec, edge] = await Promise.all([
      opts.vocab ? Promise.resolve(opts.vocab) : fetch(base + 'vocab.json').then(r => r.json()),
      ort.InferenceSession.create(await get(opts.enc || 'enc_q8.onnx'), so),
      ort.InferenceSession.create(await get(opts.dec || 'dec_f32.onnx'), so),
      ort.InferenceSession.create(await get(opts.edge || 'edge_f32.onnx'), so),
    ]);
    S = { ort, vocab, enc, dec, edge };
    return S;
  }

  // ---- preprocessing: crop white margins (+5 px), squash to 384x384, grey, ImageNet normalise
  function preprocess(src) {
    const w0 = src.width, h0 = src.height;
    const c0 = document.createElement('canvas'); c0.width = w0; c0.height = h0;
    const x0 = c0.getContext('2d', { willReadFrequently: true });
    x0.fillStyle = '#fff'; x0.fillRect(0, 0, w0, h0); x0.drawImage(src, 0, 0);
    const d = x0.getImageData(0, 0, w0, h0).data;
    let top = h0, bot = -1, left = w0, right = -1;
    for (let y = 0; y < h0; y++) for (let x = 0; x < w0; x++) {
      const i = (y * w0 + x) * 4;
      if (d[i] < 245 || d[i + 1] < 245 || d[i + 2] < 245) {
        if (y < top) top = y; if (y > bot) bot = y; if (x < left) left = x; if (x > right) right = x;
      }
    }
    if (bot < 0) { top = 0; bot = h0 - 1; left = 0; right = w0 - 1; }
    const pad = 5, cw = right - left + 1 + 2 * pad, ch = bot - top + 1 + 2 * pad;
    const c1 = document.createElement('canvas'); c1.width = SIZE; c1.height = SIZE;
    const x1 = c1.getContext('2d', { willReadFrequently: true });
    x1.fillStyle = '#fff'; x1.fillRect(0, 0, SIZE, SIZE);
    x1.imageSmoothingEnabled = true; x1.imageSmoothingQuality = 'high';
    // draw crop (with white padding) into 384x384
    const sx = SIZE / cw, sy = SIZE / ch;
    x1.drawImage(c0, left, top, right - left + 1, bot - top + 1, pad * sx, pad * sy, (right - left + 1) * sx, (bot - top + 1) * sy);
    const p = x1.getImageData(0, 0, SIZE, SIZE).data;
    const t = new Float32Array(3 * SIZE * SIZE), N = SIZE * SIZE;
    for (let i = 0; i < N; i++) {
      const g = (0.299 * p[i * 4] + 0.587 * p[i * 4 + 1] + 0.114 * p[i * 4 + 2]) / 255;
      for (let c = 0; c < 3; c++) t[c * N + i] = (g - MEAN[c]) / STD[c];
    }
    return { tensor: t, cropW: cw, cropH: ch };
  }

  const isX = id => id >= OFFSET && id < OFFSET + BINS;
  const isY = id => id >= OFFSET + BINS && id < OFFSET + 2 * BINS;
  const isSym = id => (id >= 5 && id < OFFSET) || id === 3;

  async function recognize(src, onProgress) {
    if (!S) throw new Error('model not loaded');
    const { ort, vocab } = S;
    const t0 = performance.now();
    const pre = preprocess(src);
    const img = new ort.Tensor('float32', pre.tensor, [1, 3, SIZE, SIZE]);
    const memory = (await S.enc.run({ image: img })).memory;
    const t1 = performance.now();
    // greedy decoding (no KV cache: the whole prefix is re-run each step)
    const seq = [SOS];
    for (let step = 0; step < MAXLEN; step++) {
      const tok = new ort.Tensor('int64', BigInt64Array.from(seq.map(BigInt)), [1, seq.length]);
      const lp = (await S.dec.run({ memory, tokens: tok })).logprobs.data;
      const last = seq[seq.length - 1];
      let best = -1, bv = -Infinity;
      for (let v = 0; v < lp.length; v++) {
        if (isX(last) && !isY(v)) continue;          // after x only y
        if (isY(last) && (isX(v) || isY(v))) continue; // after y no coordinate
        if (step === 0 && v === EOS) continue;
        if (lp[v] > bv) { bv = lp[v]; best = v; }
      }
      seq.push(best);
      if (onProgress && step % 10 === 0) onProgress(step);
      if (best === EOS) break;
    }
    const t2 = performance.now();
    // parse prediction (without SOS) into atoms
    const pred = seq.slice(1);
    const it = id => vocab[id];
    const atoms = []; let smiles = '';
    let i = 0;
    while (i < pred.length) {
      const l = pred[i];
      if (l === EOS || l === PAD) break;
      if (isX(l) || isY(l)) { i++; continue; }
      const ch = it(l);
      const isAtom = /^[A-Za-z]$/.test(ch) || ch === '[' || ch === '*';
      if (!isAtom) { smiles += ch; i++; continue; }
      let j;
      if (ch === '[') {
        j = i + 1;
        while (j < pred.length) { if (!isSym(pred[j])) break; if (it(pred[j]) === ']') { j++; break; } j++; }
      } else if (i + 1 < pred.length && isSym(pred[i + 1]) && ((ch === 'C' && it(pred[i + 1]) === 'l') || (ch === 'B' && it(pred[i + 1]) === 'r'))) j = i + 2;
      else j = i + 1;
      let token = ''; for (let k = i; k < j; k++) token += it(pred[k]);
      smiles += token;
      if (j + 2 < pred.length && isX(pred[j]) && isY(pred[j + 1])) {
        atoms.push({ sym: token, x: (pred[j] - OFFSET) / (BINS - 1), y: (pred[j + 1] - OFFSET - BINS) / (BINS - 1), hidx: j + 2 });
        i = j + 2;
      } else i = j;
    }
    // bonds from hidden states at each atom's y-token
    const n = atoms.length; let bonds = [];
    if (n > 0) {
      const tok = new ort.Tensor('int64', BigInt64Array.from(seq.map(BigInt)), [1, seq.length]);
      const hid = (await S.dec.run({ memory, tokens: tok })).hidden; // [1,T,256]
      const D = hid.dims[2], H = new Float32Array(n * D);
      atoms.forEach((a, k) => H.set(hid.data.subarray(a.hidx * D, (a.hidx + 1) * D), k * D));
      const P = (await S.edge.run({ hidden: new ort.Tensor('float32', H, [1, n, D]) })).edges.data; // [n,n,7]
      const p = (a, b, k) => P[(a * n + b) * 7 + k];
      for (let a = 0; a < n; a++) for (let b = a + 1; b < n; b++) {
        const q = [];
        for (let k = 0; k < 5; k++) q[k] = (p(a, b, k) + p(b, a, k)) / 2;
        q[5] = (p(a, b, 5) + p(b, a, 6)) / 2; q[6] = (p(a, b, 6) + p(b, a, 5)) / 2;
        let bk = 0; for (let k = 1; k < 7; k++) if (q[k] > q[bk]) bk = k;
        if (bk) bonds.push({ a, b, type: bk, p: q[bk] });
      }
    }
    // Drop stray letters: stereo labels such as (S)/(R)/(E)/(Z) next to a structure are sometimes read
    // as lone atoms. Remove atoms with no bonds whose symbol is one of those letters.
    if (n > 2) {
      const deg = new Array(n).fill(0); bonds.forEach(b => { deg[b.a]++; deg[b.b]++; });
      const stray = k => deg[k] === 0 && /^\[?(S|R|E|Z|H|s|\*)\]?$/.test(atoms[k].sym);
      if (atoms.some((a, k) => stray(k))) {
        const map = []; const keep = [];
        atoms.forEach((a, k) => { if (!stray(k)) { map[k] = keep.length; keep.push(a); } });
        bonds = bonds.map(b => ({ ...b, a: map[b.a], b: map[b.b] }));
        atoms.length = 0; atoms.push(...keep);
      }
    }
    const t3 = performance.now();
    const aspect = pre.cropW / pre.cropH;
    atoms.forEach(a => { a.X = a.x * aspect; a.Y = a.y; });
    return { smiles, atoms, bonds, molfile: toMolfile(atoms, bonds), ms: { encoder: t1 - t0, decoder: t2 - t1, bonds: t3 - t2, total: t3 - t0, steps: seq.length } };
  }

  // ---- molfile writer ----
  const ELEM = /^(Cl|Br|Si|Se|Na|Li|Mg|Al|Ca|Fe|Zn|Cu|Sn|Pd|Pt|Ni|Co|Mn|Cr|Ag|Au|Hg|Ti|Ge|As|Te|K|B|C|N|O|P|S|F|I|H)/;
  const AROM = /^(se|as|te|c|n|o|s|p|b)/;
  function parseSym(sym) {
    let s = sym, bracket = false;
    if (s[0] === '[' && s[s.length - 1] === ']') { s = s.slice(1, -1); bracket = true; }
    let m = s.match(/^\d+/); let iso = 0; if (m) { iso = +m[0]; s = s.slice(m[0].length); }
    let el = null, arom = false;
    if ((m = s.match(ELEM))) el = m[0];
    else if ((m = s.match(AROM))) { el = m[0][0].toUpperCase() + m[0].slice(1); arom = true; }
    if (!el) return { el: 'C', alias: s, charge: 0 };
    let rest = s.slice(m[0].length).replace(/@+/g, '');
    let h = null, charge = 0;
    const hm = rest.match(/^H(\d*)/); if (hm) { h = hm[1] ? +hm[1] : 1; rest = rest.slice(hm[0].length); }
    const cm = rest.match(/^([+-])(\d*)$/) || rest.match(/^(\++|-+)$/);
    if (cm) { charge = (cm[1][0] === '+' ? 1 : -1) * (cm[2] ? +cm[2] : cm[1].length); rest = ''; }
    if (rest && !(bracket && rest === '')) return { el: 'C', alias: s, charge: 0 }; // abbreviation such as OMe, CF3, Boc
    return { el, charge, h, iso, arom };
  }

  function toMolfile(atoms, bonds) {
    // scale so median bond = 1.5
    const L = bonds.map(b => Math.hypot(atoms[b.a].X - atoms[b.b].X, atoms[b.a].Y - atoms[b.b].Y)).sort((x, y) => x - y);
    const f = L.length ? 1.5 / (L[L.length >> 1] || 1) : 10;
    const pad = (v, w) => String(v).padStart(w);
    const num = v => v.toFixed(4).padStart(10);
    let out = '\n  OpenDraw OCSR\n\n' + pad(atoms.length, 3) + pad(bonds.length, 3) + '  0  0  0  0  0  0  0  0999 V2000\n';
    const chg = [], als = [];
    atoms.forEach((a, k) => {
      const q = parseSym(a.sym); a.parsed = q;
      const el = q.alias ? 'C' : q.el;
      if (q.alias) als.push([k + 1, q.alias]);
      if (q.charge) chg.push([k + 1, q.charge]);
      out += num(a.X * f) + num(-a.Y * f) + num(0) + ' ' + el.padEnd(3) + ' 0  0  0  0  0  0  0  0  0  0  0  0\n';
    });
    // Wedge labels are relative to the first atom. Put the narrow end on the likely stereocentre:
    // an atom with 3+ neighbours and no double bond; seen from the other end, wedge and hash swap.
    const deg = new Array(atoms.length).fill(0), unsat = new Array(atoms.length).fill(false);
    bonds.forEach(b => { deg[b.a]++; deg[b.b]++; if (b.type === 2 || b.type === 3 || b.type === 4) unsat[b.a] = unsat[b.b] = true; });
    const score = k => (deg[k] >= 3 ? 2 : 0) + (unsat[k] ? 0 : 1) + (deg[k] === 1 ? -5 : 0);
    bonds.forEach(b => {
      if ((b.type === 5 || b.type === 6) && score(b.b) > score(b.a)) { const t = b.a; b.a = b.b; b.b = t; b.type = b.type === 5 ? 6 : 5; }
    });
    bonds.forEach(b => {
      const order = b.type === 2 ? 2 : b.type === 3 ? 3 : b.type === 4 ? 4 : 1;
      const st = b.type === 5 ? 1 : b.type === 6 ? 6 : 0;
      out += pad(b.a + 1, 3) + pad(b.b + 1, 3) + pad(order, 3) + pad(st, 3) + '\n';
    });
    for (let i = 0; i < chg.length; i += 8) {
      const c = chg.slice(i, i + 8);
      out += 'M  CHG' + pad(c.length, 3) + c.map(([k, v]) => pad(k, 4) + pad(v, 4)).join('') + '\n';
    }
    als.forEach(([k, s]) => { out += 'A  ' + pad(k, 3) + '\n' + s + '\n'; });
    return out + 'M  END\n';
  }

  global.OCSR = { load, recognize, preprocess, toMolfile, BOND };
})(typeof window !== 'undefined' ? window : globalThis);
