/* Batch: a list of structures -> table of names, formulas, masses (+ optional pictures). Used by the CLI and the HTTP API. MIT licence. */
'use strict';
const fs = require('fs');
const path = require('path');

const COLUMNS = ['id', 'input', 'ok', 'name', 'formula', 'molecular_weight', 'exact_mass', 'smiles', 'inchikey', 'inchi', 'm_plus_h', 'clogp', 'tpsa', 'hbd', 'hba', 'rotatable_bonds', 'stereocentres', 'warnings', 'image', 'error'];

function flat(id, input, r, image) {
  if (!r || r.ok === false) return { id, input, ok: false, error: r && r.error };
  const p = r.properties || {};
  return {
    id, input, ok: true, name: r.name || '', formula: r.formula, molecular_weight: r.molecularWeight, exact_mass: r.exactMass, smiles: r.smiles,
    inchikey: r.inchikey || '', inchi: r.inchi || '', m_plus_h: r.mz && r.mz['M+H'], clogp: p.cLogP, tpsa: p.tPSA, hbd: p.hBondDonors, hba: p.hBondAcceptors,
    rotatable_bonds: p.rotatableBonds, stereocentres: p.stereocentres, warnings: (r.warnings || []).join('; '), image: image || '', error: r.name ? '' : (r.nameError ? 'name: ' + r.nameError : ''),
  };
}

const safeName = (s, i) => (String(s || '').replace(/[\\/:*?"<>|,;\s]+/g, '_').replace(/^_+|_+$/g, '').slice(0, 80) || 'structure') + '';

/** items: [{id, input}]; opts: {images: dir, imageFormat: 'png'|'svg', dpi, onProgress(i,n)} */
async function runBatch(engine, items, opts = {}) {
  const rows = [], used = new Set();
  if (opts.images) fs.mkdirSync(opts.images, { recursive: true });
  for (let i = 0; i < items.length; i++) {
    const { id, input } = items[i];
    let r;
    try { r = { ok: true, ...(await engine.info(input)) }; } catch (e) { r = { ok: false, error: String(e && e.message || e) }; }
    let image = '';
    if (r.ok && opts.images) {
      const fmt = opts.imageFormat === 'svg' ? 'svg' : 'png';
      let base = safeName(id), k = 2; while (used.has(base.toLowerCase())) base = safeName(id) + '_' + k++;
      used.add(base.toLowerCase());
      try {
        const data = await engine.convert(input, fmt, { dpi: opts.dpi });
        fs.writeFileSync(path.join(opts.images, base + '.' + fmt), data);
        image = path.join(path.basename(opts.images), base + '.' + fmt).replace(/\\/g, '/');
      } catch (e) { r.error = 'image: ' + e.message; }
    }
    rows.push({ ...flat(id, input, r, image), extra: items[i].extra, full: r });
    if (opts.onProgress) opts.onProgress(i + 1, items.length);
  }
  return rows;
}

module.exports = { runBatch, COLUMNS };
