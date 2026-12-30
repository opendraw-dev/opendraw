// OpenDraw desktop: runs the bundled semi-empirical programs (xtb, MOPAC) for the 3D window.
// Programs live in <resources>/qm/bin/ with lib/ and share/xtb/ beside it (built by scripts/fetch-qm.py);
// OPENDRAW_QM (same layout) or the PATH also work.
// MIT licence (OpenDraw). xtb is LGPL-3.0 and MOPAC Apache-2.0; both run as separate programs.
'use strict';
const path = require('path'), fs = require('fs'), os = require('os'), cp = require('child_process');
const KCAL = 627.509474; // kcal/mol per hartree
const XTB_SOLV = new Set(['water', 'methanol', 'ethanol', 'acetonitrile', 'dmso', 'chcl3', 'ch2cl2', 'toluene', 'thf', 'acetone']);
const EPS = { water: 78.4, methanol: 32.6, ethanol: 24.3, acetonitrile: 35.7, dmso: 46.7, chcl3: 4.81, ch2cl2: 8.93, toluene: 2.38, thf: 7.58, acetone: 20.7 };
const MOPAC_M = { pm7: 'PM7', pm6: 'PM6', 'pm6-d3h4': 'PM6-D3H4', am1: 'AM1', rm1: 'RM1', pm3: 'PM3', mndo: 'MNDO' };
const XTB_M = { gfnff: ['--gfnff'], gfn0: ['--gfn', '0'], gfn1: ['--gfn', '1'], gfn2: ['--gfn', '2'] };
let current = null;

function roots(base) { return [process.env.OPENDRAW_QM, base && path.join(base, 'qm'), path.join(__dirname, 'qm')].filter(Boolean); }
function locate(name, base) {
  const exe = process.platform === 'win32' ? name + '.exe' : name;
  for (const r of roots(base)) { const p = path.join(r, 'bin', exe); if (fs.existsSync(p)) return { exe: p, home: r }; }
  for (const d of (process.env.PATH || '').split(path.delimiter)) { const p = path.join(d, exe); if (d && fs.existsSync(p)) return { exe: p, home: path.dirname(d) }; }
  return null;
}
function status(base) { const x = locate('xtb', base), m = locate('mopac', base); return { xtb: !!x, mopac: !!m, xtbPath: x && x.exe, mopacPath: m && m.exe }; }
function run(exe, args, opts) {
  return new Promise(res => {
    const ch = cp.spawn(exe, args, Object.assign({ windowsHide: true }, opts)); let out = '', err = '';
    current = ch; const t = setTimeout(() => { try { ch.kill(); } catch (e) { /* gone */ } }, opts.timeout || 1800000);
    ch.stdout.on('data', d => { out += d; if (out.length > 4e6) out = out.slice(-2e6); }); ch.stderr.on('data', d => { err += d; if (err.length > 1e6) err = err.slice(-5e5); });
    ch.on('error', e => { clearTimeout(t); current = null; res({ code: -1, out, err: String(e.message || e) }); });
    ch.on('exit', (c, sig) => { clearTimeout(t); current = null; res({ code: c == null ? -1 : c, sig, out, err }); });
  });
}
function cancel() { if (current) { try { current.kill(); } catch (e) { /* gone */ } return true; } return false; }
const xyzText = (el, x) => `${el.length}\nOpenDraw\n` + el.map((e, i) => `${e} ${x[3 * i].toFixed(6)} ${x[3 * i + 1].toFixed(6)} ${x[3 * i + 2].toFixed(6)}`).join('\n') + '\n';
const num = s => parseFloat(String(s).replace(/D/i, 'E'));
function tmpdir() { return fs.mkdtempSync(path.join(os.tmpdir(), 'opendraw-qm-')); }
function threads() { return String(Math.max(1, Math.min(4, (os.cpus() || []).length || 1))); }

async function xtb(job, base) {
  const L = locate('xtb', base); if (!L) return { ok: false, error: 'xtb not found' };
  const dir = tmpdir(); fs.writeFileSync(path.join(dir, 'in.xyz'), xyzText(job.elements, job.x));
  const conv = { crude: 'crude', normal: 'normal', tight: 'tight', vtight: 'vtight' }[job.conv] || 'normal';
  const args = ['in.xyz', ...(XTB_M[job.method] || XTB_M.gfn2), '--opt', conv, '--chrg', String(job.charge | 0), '--uhf', String(job.uhf | 0)];
  if (job.solvent && XTB_SOLV.has(job.solvent) && job.method !== 'gfn0') args.push('--alpb', job.solvent);
  const eng = { ancopt: 'rf', lbfgs: 'lbfgs', fire: 'inertial' }[job.opt] || 'rf';
  fs.writeFileSync(path.join(dir, 'opt.inp'), `$opt\n   engine=${eng}\n   maxcycle=${job.maxIt || 500}\n$end\n`); args.push('--input', 'opt.inp');
  const share = [path.join(L.home, 'share', 'xtb'), path.join(L.home, 'Library', 'share', 'xtb')].find(p => fs.existsSync(p));
  const env = Object.assign({}, process.env, { OMP_NUM_THREADS: threads(), OPENBLAS_NUM_THREADS: '1', OMP_STACKSIZE: '512M' }); if (share) env.XTBPATH = share;
  if (process.platform === 'win32') env.PATH = path.dirname(L.exe) + path.delimiter + (env.PATH || '');
  const r = await run(L.exe, args, { cwd: dir, env, timeout: job.timeout });
  const out = r.out; const log = (out + '\n' + r.err).slice(-6000);
  const mE = out.match(/TOTAL ENERGY\s+(-?\d+\.\d+)\s+Eh/g); if (r.code !== 0 || !mE) { cleanup(dir); return { ok: false, error: (r.err || out).split('\n').filter(l => /error|abnormal|fail/i.test(l)).slice(-3).join(' ') || 'xtb failed (' + r.code + ')', log }; }
  const Eh = num(mE[mE.length - 1].match(/-?\d+\.\d+/)[0]);
  let x = null; try { x = readXYZ(fs.readFileSync(path.join(dir, 'xtbopt.xyz'), 'utf8')); } catch (e) { /* no optimized file */ }
  const it = (out.match(/CONVERGED AFTER\s+(\d+)\s+(?:CYCLES|ITERATIONS)/i) || [])[1];
  const failed = /FAILED TO CONVERGE GEOMETRY OPTIMIZATION/i.test(out);
  const dip = (() => { const i = out.lastIndexOf('molecular dipole:'); if (i < 0) return null; const m = out.slice(i).match(/full:\s+(-?[\d.]+)\s+(-?[\d.]+)\s+(-?[\d.]+)\s+(-?[\d.]+)/); return m ? num(m[4]) : null; })();
  const homo = (out.match(/(-?\d+\.\d+)\s+\(HOMO\)/g) || []).map(s => num(s)).pop(), lumo = (out.match(/(-?\d+\.\d+)\s+\(LUMO\)/g) || []).map(s => num(s)).pop();
  const gap = (out.match(/HOMO-LUMO GAP\s+(-?\d+\.\d+)\s+eV/g) || []).map(s => num(s.match(/(-?\d+\.\d+)/)[0])).pop();
  let charges = null; try { charges = fs.readFileSync(path.join(dir, 'charges'), 'utf8').trim().split(/\s+/).map(Number); } catch (e) { /* GFN-FF writes gfnff_charges */ try { charges = fs.readFileSync(path.join(dir, 'gfnff_charges'), 'utf8').trim().split(/\s+/).map(Number); } catch (e2) { charges = null; } }
  cleanup(dir);
  return { ok: true, engine: 'xtb', Eh, E: Eh * KCAL, unit: 'kcal/mol', x, iters: it ? +it : null, converged: !failed, dipole: dip, homo: homo != null && !isNaN(homo) ? homo : null, lumo: lumo != null && !isNaN(lumo) ? lumo : null, gap: gap != null && job.method !== 'gfnff' ? gap : null, charges, log };
}
function readXYZ(t) { const L = t.split(/\r?\n/); const n = parseInt(L[0], 10); const x = []; for (let i = 0; i < n; i++) { const f = L[2 + i].trim().split(/\s+/); x.push(num(f[1]), num(f[2]), num(f[3])); } return x; }

async function mopac(job, base) {
  const L = locate('mopac', base); if (!L) return { ok: false, error: 'MOPAC not found' };
  const dir = tmpdir(); const m = MOPAC_M[job.method] || 'PM7';
  const kw = [m, { ef: 'EF', bfgs: 'BFGS', lbfgs: 'LBFGS' }[job.opt] || 'EF', 'CHARGE=' + (job.charge | 0), 'AUX(PRECISION=9)', 'GEO-OK', 'CYCLES=' + (job.maxIt || 1000), 'THREADS=' + threads()];
  if (job.uhf) kw.push('UHF', 'DOUBLET');
  const eps = job.solvent && EPS[job.solvent]; if (eps) kw.push('EPS=' + eps);
  if (job.conv === 'crude') kw.push('GNORM=5'); else if (job.conv === 'tight') kw.push('GNORM=0.1'); else if (job.conv === 'vtight') kw.push('GNORM=0.05', ...(eps ? [] : ['PRECISE']));
  const geo = job.elements.map((e, i) => `${e.padEnd(2)} ${job.x[3 * i].toFixed(6)} 1 ${job.x[3 * i + 1].toFixed(6)} 1 ${job.x[3 * i + 2].toFixed(6)} 1`).join('\n');
  fs.writeFileSync(path.join(dir, 'mol.mop'), kw.join(' ') + '\nOpenDraw\n\n' + geo + '\n');
  const env = Object.assign({}, process.env, { OMP_NUM_THREADS: threads(), OPENBLAS_NUM_THREADS: '1' }); if (process.platform === 'win32') env.PATH = path.dirname(L.exe) + path.delimiter + (env.PATH || '');
  const r = await run(L.exe, ['mol.mop'], { cwd: dir, env, timeout: job.timeout });
  let out = '', aux = ''; try { out = fs.readFileSync(path.join(dir, 'mol.out'), 'utf8'); } catch (e) { /* none */ } try { aux = fs.readFileSync(path.join(dir, 'mol.aux'), 'utf8'); } catch (e) { /* none */ }
  const log = (out.slice(-5000) + '\n' + r.err).slice(-6000);
  const hf = (out.match(/FINAL HEAT OF FORMATION\s*=\s*(-?\d+\.\d+)\s*KCAL/) || [])[1];
  if (!hf) { cleanup(dir); return { ok: false, error: (out.split('\n').filter(l => /ERROR|ERRONEOUS|NOT RECOGNIZED|UNABLE|FAIL/i.test(l)).slice(-3).join(' ').trim() || r.err.trim() || 'MOPAC failed (' + r.code + ')'), log }; }
  const block = k => { const i = aux.indexOf(' ' + k); if (i < 0) return null; const rest = aux.slice(aux.indexOf('\n', i) + 1); const vals = []; for (const line of rest.split('\n')) { if (/^\s*[A-Z_]+[:=\[]/.test(line)) break; for (const v of line.trim().split(/\s+/)) if (v) vals.push(num(v)); } return vals; };
  const x = block('ATOM_X_OPT:ANGSTROMS') || null; const charges = block('ATOM_CHARGES');
  const hl = out.match(/HOMO LUMO ENERGIES \(EV\)\s*=\s*(-?\d+\.\d+)\s+(-?\d+\.\d+)/) || out.match(/ALPHA SOMO LUMO \(EV\)\s*=\s*(-?\d+\.\d+)\s+(-?\d+\.\d+)/);
  const dip = (out.match(/^\s*SUM\s+(-?[\d.]+)\s+(-?[\d.]+)\s+(-?[\d.]+)\s+(-?[\d.]+)/m) || [])[4];
  const cyc = (out.match(/CYCLE:\s+\d+/g) || []).length;
  const notConv = /FAILED TO ACHIEVE SCF|EXCESS NUMBER OF OPTIMIZATION CYCLES|GRADIENT IS TOO LARGE|NOT ENOUGH TIME/i.test(out);
  cleanup(dir);
  return { ok: true, engine: 'mopac', Hf: num(hf), E: num(hf), unit: 'kcal/mol', x: x && x.length === 3 * job.elements.length ? x : null, iters: cyc || null, converged: !notConv,
    dipole: dip != null ? num(dip) : null, homo: hl ? num(hl[1]) : null, lumo: hl ? num(hl[2]) : null, gap: hl ? num(hl[2]) - num(hl[1]) : null, charges: charges && charges.length === job.elements.length ? charges : null, log };
}
function cleanup(dir) { try { fs.rmSync(dir, { recursive: true, force: true }); } catch (e) { /* leave it */ } }
async function runJob(job, base) {
  if (!job || !Array.isArray(job.elements) || !Array.isArray(job.x) || job.x.length !== 3 * job.elements.length) return { ok: false, error: 'bad job' };
  if (job.elements.some(e => !/^[A-Z][a-z]?$/.test(e))) return { ok: false, error: 'bad element' };
  if (job.x.some(v => typeof v !== 'number' || !isFinite(v))) return { ok: false, error: 'bad coordinates' };
  try { return job.engine === 'mopac' ? await mopac(job, base) : await xtb(job, base); } catch (e) { return { ok: false, error: String(e && e.message || e) }; }
}
module.exports = { runJob, cancel, status, locate };
