/* Reading lists of structures (CSV, TSV, SMILES files, SDF) and writing result tables. MIT licence. */
'use strict';

function parseCSV(text, sep) {
  text = text.replace(/^\uFEFF/, '');
  if (!sep) {
    const first = text.split(/\r?\n/, 1)[0];
    sep = (first.match(/\t/g) || []).length > (first.match(/,/g) || []).length ? '\t' : (first.match(/;/g) || []).length > (first.match(/,/g) || []).length ? ';' : ',';
  }
  const rows = []; let row = [], f = '', q = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (q) {
      if (c === '"') { if (text[i + 1] === '"') { f += '"'; i++; } else q = false; } else f += c;
    } else if (c === '"' && f === '') q = true;
    else if (c === sep) { row.push(f); f = ''; }
    else if (c === '\n' || c === '\r') { if (c === '\r' && text[i + 1] === '\n') i++; row.push(f); f = ''; if (row.some((x) => x !== '')) rows.push(row); row = []; }
    else f += c;
  }
  row.push(f); if (row.some((x) => x !== '')) rows.push(row);
  return rows;
}

const csvCell = (v) => { if (v == null) return ''; const s = String(v); return /[",\r\n]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s; };
const toCSV = (rows) => '\uFEFF' + rows.map((r) => r.map(csvCell).join(',')).join('\r\n') + '\r\n';

const SMILES_HEADS = ['smiles', 'structure', 'mol', 'molfile', 'inchi', '结构', '结构式', 'canonical_smiles'];
const ID_HEADS = ['id', 'name', 'compound', 'code', 'batch', 'cas', '编号', '名称', '化合物', '批号'];

/** Returns [{id, input}] from a file's text. opts.column / opts.idColumn pick columns by name or 1-based number. */
function readStructures(text, file, opts = {}) {
  const ext = (file || '').toLowerCase().split('.').pop();
  if (ext === 'sdf' || ext === 'sd' || (/\$\$\$\$/.test(text) && /M\s+END/.test(text))) {
    return text.split(/^\$\$\$\$\s*$/m).map((b) => b.replace(/^\s*\n/, '')).filter((b) => /M\s+END/.test(b)).map((b, i) => {
      const title = b.split(/\r?\n/)[0].trim();
      const prop = opts.idColumn && new RegExp('>\\s*<' + opts.idColumn + '>[^\\n]*\\n([^\\n]*)').exec(b);
      return { id: (prop && prop[1].trim()) || title || String(i + 1), input: b.split(/M\s+END/)[0] + 'M  END\n', extra: {} };
    });
  }
  if (ext === 'smi' || ext === 'txt' || ext === 'smiles') {
    return text.replace(/^\uFEFF/, '').split(/\r?\n/).map((l) => l.trim()).filter((l) => l && !l.startsWith('#')).map((l, i) => {
      const [s, ...rest] = l.split(/\s+/);
      return { id: rest.join(' ') || String(i + 1), input: s, extra: {} };
    });
  }
  const rows = parseCSV(text);
  if (!rows.length) return [];
  const head = rows[0].map((h) => h.trim());
  const pick = (want, list) => {
    if (want != null && want !== '') { const n = +want; if (Number.isInteger(n) && n >= 1) return n - 1; const k = head.findIndex((h) => h.toLowerCase() === String(want).toLowerCase()); if (k < 0) throw new Error('Column not found: ' + want); return k; }
    return head.findIndex((h) => list.includes(h.toLowerCase()));
  };
  let sc = pick(opts.column, SMILES_HEADS), ic = pick(opts.idColumn, ID_HEADS), body = rows.slice(1), hasHead = true;
  if (sc < 0) { // no header: first column is the structure, second (if any) the id
    sc = 0; ic = head.length > 1 ? 1 : -1; body = rows; hasHead = false;
  }
  return body.map((r, i) => ({
    id: ic >= 0 ? (r[ic] || '').trim() || String(i + 1) : String(i + 1),
    input: (r[sc] || '').trim(),
    extra: hasHead ? Object.fromEntries(head.map((h, k) => [h || 'column' + (k + 1), r[k] == null ? '' : r[k]])) : {},
  }));
}

module.exports = { parseCSV, toCSV, readStructures };
