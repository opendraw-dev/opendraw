/* OpenDraw 3D engine: 3D structure generation, force fields and geometry optimizers.
 * Runs in a page, a Web Worker or Node. Needs OpenChemLib (global OCL, see 3d/ocl.js) for
 * conformer generation and MMFF94; UFF and the optimizers below are OpenDraw's own code.
 * UFF follows Rappe et al., J. Am. Chem. Soc. 1992, 114, 10024, with the parameter table and the
 * atom typing / term conventions of the RDKit implementation (BSD licence), so energies can be compared.
 * MIT licence (OpenDraw). */
(function (root) {
'use strict';
const UFFP = __UFFP__; // label -> [r1, theta0(deg), x1, D1, zeta, Z1, V1, U1, Xi, Hard, Radius]
const PT = __PT__;     // Z-1 -> [symbol, default valence, first allowed valence, outer electrons]
const DEG = Math.PI / 180;
const SP = 2, SP2 = 3, SP3 = 4, SP3D = 5, SP3D2 = 6, SP2D = 7, S = 1;
const G6 = new Set([8, 16, 34, 52, 84]);

// ---------- molecular graph ----------
// G = {n, Z[], chg[], rad[], x: Float64Array(3n), bonds:[{a,b,o,ar}], nb: [[ [atom,bondIndex], ... ]]}
function graphFromOCL(m) {
  if (m.ensureHelperArrays) m.ensureHelperArrays(root.OCL ? root.OCL.Molecule.cHelperRings : 3);
  const n = m.getAllAtoms(), G = { n, Z: [], chg: [], rad: [], x: new Float64Array(3 * n), bonds: [], nb: [] };
  for (let i = 0; i < n; i++) {
    G.Z.push(m.getAtomicNo(i)); G.chg.push(m.getAtomCharge(i));
    const r = m.getAtomRadical(i); G.rad.push(r === 32 ? 1 : r ? 2 : 0);
    // OpenChemLib keeps y pointing down (screen); flip it so the frame is right-handed as in molfiles
    G.x[3 * i] = m.getAtomX(i); G.x[3 * i + 1] = -m.getAtomY(i); G.x[3 * i + 2] = -m.getAtomZ(i);
    G.nb.push([]);
  }
  for (let b = 0; b < m.getAllBonds(); b++) {
    const a = m.getBondAtom(0, b), c = m.getBondAtom(1, b);
    const bd = { a, b: c, o: m.getBondOrder(b), ar: m.isAromaticBond(b) };
    G.nb[a].push([c, G.bonds.length]); G.nb[c].push([a, G.bonds.length]); G.bonds.push(bd);
  }
  G.rings = [];
  try { const rs = m.getRingSet(); for (let r = 0; r < rs.getSize(); r++) G.rings.push({ atoms: Array.from(rs.getRingAtoms(r)), bonds: Array.from(rs.getRingBonds(r)) }); } catch (e) { /* no ring data */ }
  rdAromaticity(G);
  return G;
}
// Aromaticity with the rules RDKit uses (so UFF atom types and bond orders match it): Hueckel 4n+2 over
// each ring and over pairs of fused rings; exocyclic C=O, C=N... take the electrons of the ring atom.
const ENEG = { 1: 2.2, 5: 2.04, 6: 2.55, 7: 3.04, 8: 3.44, 9: 3.98, 14: 1.9, 15: 2.19, 16: 2.58, 17: 3.16, 33: 2.18, 34: 2.55, 35: 2.96, 52: 2.1, 53: 2.66 };
function rdAromaticity(G) {
  if (!G.rings.length) { for (const b of G.bonds) b.ar = false; return; }
  const n = G.n, inRingB = new Uint8Array(G.bonds.length); for (const r of G.rings) for (const b of r.bonds) inRingB[b] = 1;
  const deg = [], tv = [], ev = [];
  for (let i = 0; i < n; i++) { let v = 0, d = 0; for (const [, bi] of G.nb[i]) { const o = G.bonds[bi].o; if (o > 0) { v += o; d++; } } deg.push(d); tv.push(v); }
  const pt = i => PT[G.Z[i] - 1] || ['*', -1, -1, 0];
  const elec = i => { const [, dv, , no] = pt(i); if (dv <= 1) return -1; if (deg[i] > 3) return -1; const nlp = Math.max(no - dv - G.chg[i], 0); let r = (dv - deg[i]) + nlp - G.rad[i]; if (r > 1 && tv[i] - deg[i] > 1) r = 1; return r; };
  for (let i = 0; i < n; i++) {
    const z = G.Z[i]; let e = null; // null = not a candidate
    const mult = G.nb[i].filter(([, bi]) => G.bonds[bi].o >= 2), exo = mult.find(([, bi]) => !inRingB[bi]), cyc = mult.some(([, bi]) => inRingB[bi]);
    const ne = elec(i);
    if (ne < 0) e = null;
    else if (ne === 0) e = exo ? 0 : cyc ? 1 : null;
    else if (ne === 1) { if (exo) e = (ENEG[G.Z[exo[0]]] || 0) > (ENEG[z] || 0) ? 0 : 1; else if (mult.length) e = 1; else if (G.chg[i] === 1) e = 0; else e = null; }
    else { let k = ne; if (exo && (ENEG[G.Z[exo[0]]] || 0) > (ENEG[z] || 0)) k--; e = k % 2 ? 1 : 2; }
    if (e != null) {
      if (z > 18 && z !== 34 && z !== 52) e = null;
      else { const dv = pt(i)[1], dv2 = (PT[z - 1 - G.chg[i]] || [])[1]; if (dv > 0 && dv2 != null && tv[i] > dv2) e = null; }
      if (e != null && G.rad[i] && (z !== 6 || G.chg[i])) e = null;
      if (e != null && tv[i] - deg[i] > 1 && mult.length > 1) e = null;
    }
    ev.push(e);
  }
  const ar = new Uint8Array(G.bonds.length);
  const huckel = atoms => { let s = 0; for (const a of atoms) { if (ev[a] == null) return false; s += ev[a]; } return s >= 2 && (s - 2) % 4 === 0; };
  const R = G.rings.filter(r => r.atoms.length <= 24);
  const isAr = R.map(r => huckel(r.atoms));
  R.forEach((r, k) => { if (isAr[k]) for (const b of r.bonds) ar[b] = 1; });
  for (let a = 0; a < R.length; a++) for (let c = a + 1; c < R.length; c++) {
    if (isAr[a] && isAr[c]) continue; const sh = R[a].bonds.filter(b => R[c].bonds.includes(b)); if (sh.length !== 1) continue;
    const atoms = [...new Set(R[a].atoms.concat(R[c].atoms))]; if (!huckel(atoms)) continue;
    for (const b of R[a].bonds.concat(R[c].bonds)) if (b !== sh[0] || (isAr[a] || isAr[c])) ar[b] = 1;
  }
  G.bonds.forEach((b, i) => { b.ar = !!ar[i]; });
}
function coordsToOCL(G, x, m) { for (let i = 0; i < G.n; i++) { m.setAtomX(i, x[3 * i]); m.setAtomY(i, -x[3 * i + 1]); m.setAtomZ(i, -x[3 * i + 2]); } }
function coordsFromOCL(m, n) { const x = new Float64Array(3 * n); for (let i = 0; i < n; i++) { x[3 * i] = m.getAtomX(i); x[3 * i + 1] = -m.getAtomY(i); x[3 * i + 2] = -m.getAtomZ(i); } return x; }
const sym = z => (PT[z - 1] || ['*'])[0];

// ---------- perception (same rules as RDKit: conjugation, hybridization) ----------
function perceive(G) {
  if (G._p) return G._p;
  const n = G.n, deg = [], tv = [], arA = [], tri = [];
  for (let i = 0; i < n; i++) {
    let v = 0, ar = false, t = false;
    for (const [, bi] of G.nb[i]) { const b = G.bonds[bi]; v += b.o; if (b.ar) ar = true; if (b.o === 3) t = true; }
    deg.push(G.nb[i].filter(([, bi]) => G.bonds[bi].o > 0).length); tv.push(v); arA.push(ar); tri.push(t);
  }
  const pt = i => PT[G.Z[i] - 1] || ['*', -1, -1, 0];
  const elec = i => {
    const [, dv, , no] = pt(i); if (dv <= 1) return -1; const d = deg[i]; if (d > 3) return -1;
    let nlp = Math.max(no - dv - G.chg[i], 0); let r = (dv - d) + nlp - G.rad[i];
    if (r > 1 && tv[i] - d > 1) r = 1; return r;
  };
  const cand = [];
  for (let i = 0; i < n; i++) {
    const [, , vf, no] = pt(i);
    if (!G.chg[i] && vf >= 0 && tv[i] > vf) { cand.push(false); continue; }
    cand.push((G.Z[i] <= 10 || (no !== 5 && no !== 6) || (no === 6 && deg[i] < 2)) && elec(i) > 0);
  }
  const conj = G.bonds.map(b => b.ar);
  for (let i = 0; i < n; i++) {
    if (!cand[i] || deg[i] < 2 || deg[i] > 3) continue;
    for (const [o1, b1] of G.nb[i]) {
      const B1 = G.bonds[b1]; if (!(B1.ar || B1.o >= 2) || !cand[o1]) continue;
      for (const [o2, b2] of G.nb[i]) { if (b2 === b1) continue; if (cand[o2] && deg[o2] <= 3) { conj[b1] = true; conj[b2] = true; } }
    }
  }
  const hasConj = i => G.nb[i].some(([, bi]) => conj[bi]);
  const hyb = [];
  for (let i = 0; i < n; i++) {
    const z = G.Z[i]; let norbs;
    if (z <= 1) norbs = deg[i];
    else if (z >= 89) norbs = deg[i];
    else {
      const no = pt(i)[3], free = no - (tv[i] + G.chg[i]);
      if (tv[i] + no - G.chg[i] < 8) norbs = deg[i] + Math.trunc((free - G.rad[i]) / 2) + G.rad[i];
      else norbs = deg[i] + Math.trunc(free / 2);
    }
    hyb.push(norbs <= 1 ? S : norbs === 2 ? SP : norbs === 3 ? SP2 : norbs === 4 ? ((deg[i] > 3 || !hasConj(i)) ? SP3 : SP2) : norbs === 5 ? SP3D : norbs === 6 ? SP3D2 : 0);
  }
  // fragments
  const frag = new Int32Array(n).fill(-1); let nf = 0;
  for (let s = 0; s < n; s++) { if (frag[s] >= 0) continue; const st = [s]; frag[s] = nf; while (st.length) { const u = st.pop(); for (const [v] of G.nb[u]) if (frag[v] < 0) { frag[v] = nf; st.push(v); } } nf++; }
  return (G._p = { deg, tv, arA, tri, cand, conj, hyb, hasConj, frag, nf });
}

// ---------- UFF atom types ----------
function chargeFlag(G, P, i, key) {
  const z = G.Z[i], tv = P.tv[i], fc = G.chg[i];
  const pick = (want, list) => { for (const w of list) if (tv === w) return '+' + w; return '+' + want; };
  switch (z) {
    case 29: case 47: return key + '+1';
    case 4: case 20: case 25: case 26: case 28: case 46: case 78: return key + '+2';
    case 21: case 24: case 27: case 79: case 89: case 96: case 97: case 98: case 99: case 100: case 101: case 102: case 103: return key + '+3';
    case 2: case 18: case 22: case 36: case 54: case 90: case 91: case 92: case 93: case 94: case 95: return key + '+4';
    case 23: case 41: case 43: case 73: return key + '+5';
    case 42: return key + '+6';
    case 12: return key + '+2';
    case 15: return key + (tv === 3 ? '+3' : '+5');
    case 16: if (P.hyb[i] !== SP2) return key + (tv === 2 ? '+2' : tv === 4 ? '+4' : '+6'); return key;
    case 30: case 34: case 48: case 52: case 80: case 84: return key + '+2';
    case 31: case 33: case 49: case 51: case 81: case 82: case 83: return key + '+3';
    case 75: return key === 'Re6' ? 'Re6+5' : key === 'Re3' ? 'Re3+7' : key;
  }
  if (z >= 57 && z <= 71) return key + '+3';
  void fc; void pick; return key;
}
function uffLabel(G, P, i) {
  const z = G.Z[i]; let key = sym(z); if (key.length === 1) key += '_';
  const [, dv, , no] = PT[z - 1] || ['*', -1, -1, 0];
  if (dv === -1 || (no !== 1 && no !== 7)) {
    if ([12, 13, 14, 15, 50, 51, 52, 81, 82, 83, 84].includes(z)) key += '3';
    else if (z === 80) key += '1';
    else {
      const h = P.hyb[i];
      if (h === SP) key += '1';
      else if (h === SP2) key += ((P.arA[i] || P.hasConj(i)) && (z === 6 || z === 7 || z === 8 || z === 16)) ? 'R' : '2';
      else if (h === SP3) key += '3'; else if (h === SP2D) key += '4'; else if (h === SP3D) key += '5'; else if (h === SP3D2) key += '6';
    }
  }
  return chargeFlag(G, P, i, key);
}
function uffTypes(G) {
  const P = perceive(G), labels = [], params = [], missing = [];
  for (let i = 0; i < G.n; i++) {
    let L = uffLabel(G, P, i), p = UFFP[L];
    if (!p) { // nearest label of the same element (other charge state / hybridization)
      const s0 = sym(G.Z[i]), s = s0.length === 1 ? s0 + '_' : s0; const alt = Object.keys(UFFP).filter(k => k === s0 || k.startsWith(s));
      if (alt.length) { missing.push({ i, label: L, used: alt[0] }); L = alt[0]; p = UFFP[L]; } else missing.push({ i, label: L, used: null });
    }
    labels.push(L); params.push(p || null);
  }
  return { labels, params, missing, P };
}

// ---------- UFF force field ----------
const LAMBDA = 0.1332, GK = 332.06;
function restLen(bo, pi, pj) {
  const ri = pi[0], rj = pj[0], rBO = -LAMBDA * (ri + rj) * Math.log(bo), Xi = pi[8], Xj = pj[8];
  const rEN = ri * rj * (Math.sqrt(Xi) - Math.sqrt(Xj)) ** 2 / (Xi * ri + Xj * rj); return ri + rj + rBO - rEN;
}
function bondK(r0, pi, pj) { return 2 * GK * pi[5] * pj[5] / (r0 * r0 * r0); }
function angleK(th0, bo12, bo23, p1, p2, p3) {
  const c = Math.cos(th0), r12 = restLen(bo12, p1, p2), r23 = restLen(bo23, p2, p3);
  const r13 = Math.sqrt(r12 * r12 + r23 * r23 - 2 * r12 * r23 * c), beta = 2 * GK / (r12 * r23);
  const pre = beta * p1[5] * p3[5] / r13 ** 5, rT = r12 * r23; return pre * rT * (3 * rT * (1 - c * c) - r13 * r13 * c);
}
const eq17 = (bo, p2, p3) => 5 * Math.sqrt(p2[7] * p3[7]) * (1 + 4.18 * Math.log(bo));
function inRing(G, i, size) {
  if (size === 3) { const nb = G.nb[i].map(x => x[0]); for (let a = 0; a < nb.length; a++) for (let b = a + 1; b < nb.length; b++) if (G.nb[nb[a]].some(x => x[0] === nb[b])) return true; return false; }
  if (size === 4) { const nb = G.nb[i].map(x => x[0]); for (let a = 0; a < nb.length; a++) for (let b = a + 1; b < nb.length; b++) { const s = new Set(G.nb[nb[a]].map(x => x[0])); for (const [d] of G.nb[nb[b]]) if (d !== i && s.has(d) && !nb.includes(d)) return true; } return false; }
  return false;
}
function buildUFF(G, opts) {
  opts = opts || {};
  const T = uffTypes(G), P = T.P, prm = T.params, n = G.n;
  const bo = b => b.ar ? 1.5 : b.o;
  const ff = { n, labels: T.labels, missing: T.missing, bonds: [], angles: [], tors: [], invs: [], vdw: [] };
  for (const b of G.bonds) { if (b.o <= 0 || !prm[b.a] || !prm[b.b]) continue; const r0 = restLen(bo(b), prm[b.a], prm[b.b]); ff.bonds.push([b.a, b.b, r0, bondK(r0, prm[b.a], prm[b.b])]); }
  const bondBetween = (i, j) => { for (const [o, bi] of G.nb[i]) if (o === j) return G.bonds[bi]; return null; };
  for (let j = 0; j < n; j++) {
    if (!prm[j] || G.nb[j].length < 2) continue; const h = P.hyb[j];
    const nb = G.nb[j];
    for (let a = 0; a < nb.length; a++) for (let c = a + 1; c < nb.length; c++) {
      const i = nb[a][0], k = nb[c][0]; if (!prm[i] || !prm[k]) continue;
      let order = 0;
      if (h === SP) order = 1;
      else if (h === SP2) {
        order = 3;
        if (inRing(G, j, 3)) { const ri = inRing(G, i, 3), rk = inRing(G, k, 3); if (ri !== rk) order = 30; else if (ri && rk) order = 35; }
        else if (inRing(G, j, 4)) { const ri = inRing(G, i, 4), rk = inRing(G, k, 4); if (ri !== rk) order = 40; else if (ri && rk) order = 45; }
      } else if (h === SP3D2) order = 4;
      let th0 = prm[j][1] * DEG;
      if (order >= 30) { th0 = { 30: 150, 35: 60, 40: 135, 45: 90 }[order] * DEG; order = 0; }
      const kA = angleK(th0, bo(G.bonds[nb[a][1]]), bo(G.bonds[nb[c][1]]), prm[i], prm[j], prm[k]);
      let C0 = 0, C1 = 0, C2 = 0;
      if (order === 0) { const s = Math.sin(th0), c0 = Math.cos(th0); C2 = 1 / (4 * Math.max(s * s, 1e-8)); C1 = -4 * C2 * c0; C0 = C2 * (2 * c0 * c0 + 1); }
      ff.angles.push([i, j, k, kA, order, th0, C0, C1, C2]);
    }
  }
  // 1-2 and 1-3 pairs are excluded from van der Waals
  const excl = new Set(), key = (i, j) => i < j ? i * n + j : j * n + i;
  for (let j = 0; j < n; j++) { const nb = G.nb[j].map(x => x[0]); for (const i of nb) excl.add(key(i, j)); for (let a = 0; a < nb.length; a++) for (let c = a + 1; c < nb.length; c++) excl.add(key(nb[a], nb[c])); }
  const fragsApart = opts.interfrag !== true;
  for (let i = 0; i < n; i++) { if (!prm[i]) continue; for (let j = i + 1; j < n; j++) {
    if (!prm[j] || excl.has(key(i, j)) || (fragsApart && P.frag[i] !== P.frag[j])) continue;
    const xij = Math.sqrt(prm[i][2] * prm[j][2]), Dij = Math.sqrt(prm[i][3] * prm[j][3]); ff.vdw.push([i, j, xij, Dij, 10 * xij]); } }
  // torsions about bonds between non-terminal atoms that are not part of a triple bond
  for (const b of G.bonds) {
    const j = b.a, k = b.b; if (b.o <= 0 || !prm[j] || !prm[k]) continue;
    if (G.nb[j].length < 2 || G.nb[k].length < 2 || P.tri[j] || P.tri[k]) continue;
    const hj = P.hyb[j], hk = P.hyb[k]; if (!((hj === SP2 || hj === SP3) && (hk === SP2 || hk === SP3))) continue;
    const bo23 = bo(b), here = [];
    for (const [i, bi1] of G.nb[j]) { if (i === k) continue; for (const [l, bi2] of G.nb[k]) { if (l === j || bi2 === bi1 || l === i) continue;
      const hasSP2 = P.hyb[i] === SP2 || P.hyb[l] === SP2; const zj = G.Z[j], zk = G.Z[k];
      let V, nn, ct;
      if (hj === SP3 && hk === SP3) { V = Math.sqrt(prm[j][6] * prm[k][6]); nn = 3; ct = -1;
        if (bo23 === 1 && G6.has(zj) && G6.has(zk)) { const V2 = zj === 8 ? 2 : 6.8, V3 = zk === 8 ? 2 : 6.8; V = Math.sqrt(V2 * V3); nn = 2; ct = -1; } }
      else if (hj === SP2 && hk === SP2) { V = eq17(bo23, prm[j], prm[k]); nn = 2; ct = 1; }
      else { V = 1; nn = 6; ct = 1;
        if (bo23 === 1) {
          if ((hj === SP3 && G6.has(zj) && !G6.has(zk)) || (hk === SP3 && G6.has(zk) && !G6.has(zj))) { V = eq17(bo23, prm[j], prm[k]); nn = 2; ct = -1; }
          else if (hasSP2) { V = 2; nn = 3; ct = -1; }
        } }
      here.push([i, j, k, l, V, nn, ct]); } }
    for (const t of here) { t[4] /= here.length; ff.tors.push(t); }
  }
  // inversions (out-of-plane) on trigonal C, N, O and on P, As, Sb, Bi
  for (let j = 0; j < n; j++) {
    const z = G.Z[j]; if (![6, 7, 8, 15, 33, 51, 83].includes(z) || G.nb[j].length !== 3) continue;
    if ((z === 6 || z === 7 || z === 8) && P.hyb[j] !== SP2) continue;
    const nb = G.nb[j].map(x => x[0]); const toO = z === 6 && nb.some(a => G.Z[a] === 8 && P.hyb[a] === SP2);
    let K, C0, C1, C2;
    if (z === 6 || z === 7 || z === 8) { C0 = 1; C1 = -1; C2 = 0; K = toO ? 50 : 6; }
    else { const w0 = { 15: 84.4339, 33: 86.9735, 51: 87.7047, 83: 90 }[z] * DEG; C2 = 1; C1 = -4 * Math.cos(w0); C0 = -(C1 * Math.cos(w0) + C2 * Math.cos(2 * w0)); K = 22 / (C0 + C1 + C2); }
    K /= 3;
    for (const [a, c, d] of [[0, 1, 2], [0, 2, 1], [1, 2, 0]]) ff.invs.push([nb[a], j, nb[c], nb[d], K, C0, C1, C2]);
  }
  ff.energy = (x, g, parts) => uffEnergy(ff, x, g, parts);
  return ff;
}
function cosY(x, i, j, k, l) {
  const ax = x[3 * i] - x[3 * j], ay = x[3 * i + 1] - x[3 * j + 1], az = x[3 * i + 2] - x[3 * j + 2];
  const bx = x[3 * k] - x[3 * j], by = x[3 * k + 1] - x[3 * j + 1], bz = x[3 * k + 2] - x[3 * j + 2];
  const cx = x[3 * l] - x[3 * j], cy = x[3 * l + 1] - x[3 * j + 1], cz = x[3 * l + 2] - x[3 * j + 2];
  const la = ax * ax + ay * ay + az * az, lb = bx * bx + by * by + bz * bz, lc = cx * cx + cy * cy + cz * cz;
  if (la < 1e-16 || lb < 1e-16 || lc < 1e-16) return 0;
  let nx = ay * bz - az * by, ny = az * bx - ax * bz, nz = ax * by - ay * bx; const s = Math.sqrt(la) * Math.sqrt(lb); nx /= s; ny /= s; nz /= s;
  const ln = nx * nx + ny * ny + nz * nz; if (ln < 1e-16) return 0;
  return (nx * cx + ny * cy + nz * cz) / (Math.sqrt(lc) * Math.sqrt(ln));
}
function invE(x, t) { const c = Math.max(-1, Math.min(1, cosY(x, t[0], t[1], t[2], t[3]))); const s2 = 1 - c * c, s = s2 > 0 ? Math.sqrt(s2) : 0; return t[4] * (t[5] + t[6] * s + t[7] * (2 * s * s - 1)); }
function uffEnergy(ff, x, g, parts) {
  let Eb = 0, Ea = 0, Et = 0, Ei = 0, Ev = 0;
  if (g) g.fill(0);
  for (const [i, j, r0, k] of ff.bonds) {
    const dx = x[3 * i] - x[3 * j], dy = x[3 * i + 1] - x[3 * j + 1], dz = x[3 * i + 2] - x[3 * j + 2], r = Math.sqrt(dx * dx + dy * dy + dz * dz), d = r - r0;
    Eb += 0.5 * k * d * d;
    if (g) { const f = r > 0 ? k * d / r : 0; g[3 * i] += f * dx; g[3 * i + 1] += f * dy; g[3 * i + 2] += f * dz; g[3 * j] -= f * dx; g[3 * j + 1] -= f * dy; g[3 * j + 2] -= f * dz; }
  }
  for (const t of ff.angles) {
    const [i, j, k, kA, ord, th0, C0, C1, C2] = t;
    const ax = x[3 * i] - x[3 * j], ay = x[3 * i + 1] - x[3 * j + 1], az = x[3 * i + 2] - x[3 * j + 2];
    const bx = x[3 * k] - x[3 * j], by = x[3 * k + 1] - x[3 * j + 1], bz = x[3 * k + 2] - x[3 * j + 2];
    const la = Math.sqrt(ax * ax + ay * ay + az * az), lb = Math.sqrt(bx * bx + by * by + bz * bz);
    let c = (ax * bx + ay * by + az * bz) / (la * lb); c = Math.max(-1, Math.min(1, c));
    const s2 = 1 - c * c, c2 = c * c - s2; let e, dEdc; // energy and dE/dcos
    if (ord === 0) { e = C0 + C1 * c + C2 * c2; dEdc = C1 + 4 * C2 * c; e *= kA; dEdc *= kA; }
    else {
      let cn, dcn; // cos(n theta) as polynomial in c
      if (ord === 1) { cn = -c; dcn = -1; } else if (ord === 2) { cn = c2; dcn = 4 * c; }
      else if (ord === 3) { cn = c * (c * c - 3 * s2); dcn = 12 * c * c - 3; } else { cn = c ** 4 - 6 * c * c * s2 + s2 * s2; dcn = 32 * c * c * c - 16 * c; }
      e = kA * (1 - cn) / (ord * ord); dEdc = -kA * dcn / (ord * ord);
    }
    // RDKit adds a small penalty when a linear/trigonal/square angle is squeezed below ~30 degrees
    let corr = 0, dcorr = 0;
    if (ord && ord < 5 && c > 0.866) { const th = Math.acos(c); corr = Math.exp(-20 * (th - th0 + 0.25)); dcorr = -20 * corr; }
    Ea += e + corr;
    if (g) {
      let dEdcTot = dEdc; if (dcorr) { const s = Math.max(Math.sqrt(s2), 1e-8); dEdcTot += dcorr * (-1 / s); }
      const ia = 1 / la, ib = 1 / lb;
      for (let q = 0; q < 3; q++) {
        const A = [ax, ay, az][q] * ia, B = [bx, by, bz][q] * ib;
        const gi = dEdcTot * (B - c * A) * ia, gk = dEdcTot * (A - c * B) * ib;
        g[3 * i + q] += gi; g[3 * k + q] += gk; g[3 * j + q] -= gi + gk;
      }
    }
  }
  for (const t of ff.tors) {
    const [i, j, k, l, V, nn, ct] = t;
    const b1x = x[3 * j] - x[3 * i], b1y = x[3 * j + 1] - x[3 * i + 1], b1z = x[3 * j + 2] - x[3 * i + 2];
    const b2x = x[3 * k] - x[3 * j], b2y = x[3 * k + 1] - x[3 * j + 1], b2z = x[3 * k + 2] - x[3 * j + 2];
    const b3x = x[3 * l] - x[3 * k], b3y = x[3 * l + 1] - x[3 * k + 1], b3z = x[3 * l + 2] - x[3 * k + 2];
    const mx = b1y * b2z - b1z * b2y, my = b1z * b2x - b1x * b2z, mz = b1x * b2y - b1y * b2x;
    const qx = b2y * b3z - b2z * b3y, qy = b2z * b3x - b2x * b3z, qz = b2x * b3y - b2y * b3x;
    const m2 = mx * mx + my * my + mz * mz, q2 = qx * qx + qy * qy + qz * qz, lb2 = Math.sqrt(b2x * b2x + b2y * b2y + b2z * b2z);
    if (m2 < 1e-20 || q2 < 1e-20) { Et += V / 2 * (1 - ct); continue; }
    const yv = lb2 * (b1x * qx + b1y * qy + b1z * qz), xv = mx * qx + my * qy + mz * qz, phi = Math.atan2(yv, xv);
    Et += V / 2 * (1 - ct * Math.cos(nn * phi));
    if (g) {
      const dE = V / 2 * ct * nn * Math.sin(nn * phi); // dE/dphi
      const f1 = -lb2 / m2, f4 = lb2 / q2;
      const g1x = f1 * mx, g1y = f1 * my, g1z = f1 * mz, g4x = f4 * qx, g4y = f4 * qy, g4z = f4 * qz;
      const p = (b1x * b2x + b1y * b2y + b1z * b2z) / (lb2 * lb2), r = (b3x * b2x + b3y * b2y + b3z * b2z) / (lb2 * lb2);
      const G1 = [g1x, g1y, g1z], G4 = [g4x, g4y, g4z];
      for (let q = 0; q < 3; q++) {
        const d1 = G1[q], d4 = G4[q], d2 = -(1 + p) * d1 + r * d4, d3 = -(d1 + d2 + d4);
        g[3 * i + q] += dE * d1; g[3 * j + q] += dE * d2; g[3 * k + q] += dE * d3; g[3 * l + q] += dE * d4;
      }
    }
  }
  for (const t of ff.invs) {
    Ei += invE(x, t);
    if (g) { const h = 1e-6; for (const a of [t[0], t[1], t[2], t[3]]) for (let q = 0; q < 3; q++) { const o = x[3 * a + q]; x[3 * a + q] = o + h; const ep = invE(x, t); x[3 * a + q] = o - h; const em = invE(x, t); x[3 * a + q] = o; g[3 * a + q] += (ep - em) / (2 * h); } }
  }
  for (const [i, j, xij, D, th] of ff.vdw) {
    const dx = x[3 * i] - x[3 * j], dy = x[3 * i + 1] - x[3 * j + 1], dz = x[3 * i + 2] - x[3 * j + 2], r = Math.sqrt(dx * dx + dy * dy + dz * dz);
    if (r > th || r <= 0) continue; const u = xij / r, u6 = u ** 6; Ev += D * (u6 * u6 - 2 * u6);
    if (g) { const f = 12 * D / xij * (u ** 7 - u ** 13) / r; g[3 * i] += f * dx; g[3 * i + 1] += f * dy; g[3 * i + 2] += f * dz; g[3 * j] -= f * dx; g[3 * j + 1] -= f * dy; g[3 * j + 2] -= f * dz; }
  }
  if (parts) Object.assign(parts, { bond: Eb, angle: Ea, torsion: Et, inversion: Ei, vdw: Ev });
  return Eb + Ea + Et + Ei + Ev;
}

// ---------- optimizers ----------
// f(x, g) -> energy (fills gradient g). Returns {x, E, iters, converged, rms}
const CONV = { crude: [0.5, 1e-4], normal: [0.05, 1e-6], tight: [5e-3, 1e-8], vtight: [5e-4, 1e-10] }; // [max |grad| kcal/mol/A, dE]
function rmsOf(g) { let s = 0; for (let i = 0; i < g.length; i++) s += g[i] * g[i]; return Math.sqrt(s / Math.max(1, g.length)); }
function maxOf(g) { let s = 0; for (let i = 0; i < g.length; i++) s = Math.max(s, Math.abs(g[i])); return s; }
function optimize(f, x0, o) {
  o = o || {}; const alg = o.alg || 'lbfgs', [gtol, etol] = CONV[o.conv || 'normal'] || CONV.normal, maxIt = o.maxIt || 2000;
  const N = x0.length, x = Float64Array.from(x0), g = new Float64Array(N), xn = new Float64Array(N), gn = new Float64Array(N), d = new Float64Array(N);
  let E = f(x, g), it = 0, conv = false, step = 0.1;
  const mem = [], M = 10; let gPrevDot = 0, dPrev = null;
  const maxDisp = 0.3; // A per step and atom
  for (; it < maxIt; it++) {
    if (maxOf(g) < gtol) { conv = true; break; }
    // direction
    if (alg === 'sd') { for (let i = 0; i < N; i++) d[i] = -g[i]; }
    else if (alg === 'cg') {
      const gg = g.reduce((s, v) => s + v * v, 0);
      if (!dPrev || it % N === 0) { for (let i = 0; i < N; i++) d[i] = -g[i]; }
      else { let num = 0; for (let i = 0; i < N; i++) num += g[i] * (g[i] - dPrev.g[i]); const beta = Math.max(0, num / gPrevDot); for (let i = 0; i < N; i++) d[i] = -g[i] + beta * dPrev.d[i]; }
      let gd = 0; for (let i = 0; i < N; i++) gd += g[i] * d[i]; if (gd >= 0) for (let i = 0; i < N; i++) d[i] = -g[i];
      gPrevDot = gg;
    } else { // L-BFGS two-loop recursion
      const q = Float64Array.from(g), al = [];
      for (let m = mem.length - 1; m >= 0; m--) { const { s, y, rho } = mem[m]; let a = 0; for (let i = 0; i < N; i++) a += s[i] * q[i]; a *= rho; al[m] = a; for (let i = 0; i < N; i++) q[i] -= a * y[i]; }
      let gam = 1; if (mem.length) { const { s, y } = mem[mem.length - 1]; let sy = 0, yy = 0; for (let i = 0; i < N; i++) { sy += s[i] * y[i]; yy += y[i] * y[i]; } gam = sy / yy; } else gam = 0.01 / Math.max(1e-8, maxOf(g)) * 1;
      for (let i = 0; i < N; i++) q[i] *= gam;
      for (let m = 0; m < mem.length; m++) { const { s, y, rho } = mem[m]; let b = 0; for (let i = 0; i < N; i++) b += y[i] * q[i]; b *= rho; for (let i = 0; i < N; i++) q[i] += s[i] * (al[m] - b); }
      for (let i = 0; i < N; i++) d[i] = -q[i];
      let gd = 0; for (let i = 0; i < N; i++) gd += g[i] * d[i]; if (gd >= 0) { mem.length = 0; for (let i = 0; i < N; i++) d[i] = -g[i] * 0.01 / Math.max(1e-8, maxOf(g)); }
    }
    // limit the largest atom displacement
    let dmax = 0; for (let a = 0; a < N; a += 3) dmax = Math.max(dmax, Math.hypot(d[a], d[a + 1], d[a + 2]));
    let t = alg === 'lbfgs' ? 1 : step / Math.max(dmax, 1e-12); if (t * dmax > maxDisp) t = maxDisp / dmax;
    let gd = 0; for (let i = 0; i < N; i++) gd += g[i] * d[i];
    // backtracking line search (Armijo)
    let En = Infinity, tries = 0;
    for (; tries < 30; tries++) { for (let i = 0; i < N; i++) xn[i] = x[i] + t * d[i]; En = f(xn, gn); if (En <= E + 1e-4 * t * gd) break; t *= 0.5; }
    if (tries >= 30) { if (alg === 'lbfgs' && mem.length) { mem.length = 0; continue; } break; }
    if (alg !== 'lbfgs') step = Math.min(0.5, t * dmax * (tries === 0 ? 1.6 : 1));
    if (alg === 'lbfgs') { const s = new Float64Array(N), y = new Float64Array(N); let sy = 0; for (let i = 0; i < N; i++) { s[i] = xn[i] - x[i]; y[i] = gn[i] - g[i]; sy += s[i] * y[i]; } if (sy > 1e-10) { mem.push({ s, y, rho: 1 / sy }); if (mem.length > M) mem.shift(); } }
    if (alg === 'cg') dPrev = { g: Float64Array.from(g), d: Float64Array.from(d) };
    const dE = E - En; x.set(xn); g.set(gn); E = En;
    if (o.progress && it % 25 === 0) o.progress(it, E);
    if (Math.abs(dE) < etol * Math.max(1, Math.abs(E)) && maxOf(g) < gtol * 10) { conv = true; it++; break; }
  }
  return { x, E, iters: it, converged: conv, rms: rmsOf(g), gmax: maxOf(g) };
}

// ---------- geometry helpers ----------
function kabschRMSD(a, b, idx) { // RMSD of atoms idx after optimal superposition (Horn quaternion)
  const n = idx.length; if (!n) return 0; let ca = [0, 0, 0], cb = [0, 0, 0];
  for (const i of idx) for (let q = 0; q < 3; q++) { ca[q] += a[3 * i + q] / n; cb[q] += b[3 * i + q] / n; }
  const Sm = [[0, 0, 0], [0, 0, 0], [0, 0, 0]]; let ga = 0, gb = 0;
  for (const i of idx) { const p = [0, 1, 2].map(q => a[3 * i + q] - ca[q]), r = [0, 1, 2].map(q => b[3 * i + q] - cb[q]); for (let u = 0; u < 3; u++) { ga += p[u] * p[u]; gb += r[u] * r[u]; for (let v = 0; v < 3; v++) Sm[u][v] += p[u] * r[v]; } }
  const [[xx, xy, xz], [yx, yy, yz], [zx, zy, zz]] = Sm;
  const K = [[xx + yy + zz, yz - zy, zx - xz, xy - yx], [yz - zy, xx - yy - zz, xy + yx, zx + xz], [zx - xz, xy + yx, -xx + yy - zz, yz + zy], [xy - yx, zx + xz, yz + zy, -xx - yy + zz]];
  const lmax = jacobiMax(K); return Math.sqrt(Math.max(0, (ga + gb - 2 * lmax) / n));
}
function jacobiMax(A) { A = A.map(r => r.slice()); const n = 4; for (let sw = 0; sw < 60; sw++) { let off = 0; for (let p = 0; p < n; p++) for (let q = p + 1; q < n; q++) off += A[p][q] * A[p][q]; if (off < 1e-18) break;
    for (let p = 0; p < n; p++) for (let q = p + 1; q < n; q++) { if (Math.abs(A[p][q]) < 1e-30) continue; const th = (A[q][q] - A[p][p]) / (2 * A[p][q]); const t = Math.sign(th || 1) / (Math.abs(th) + Math.sqrt(th * th + 1)); const c = 1 / Math.sqrt(t * t + 1), s = t * c;
      for (let k = 0; k < n; k++) { const akp = A[k][p], akq = A[k][q]; A[k][p] = c * akp - s * akq; A[k][q] = s * akp + c * akq; } for (let k = 0; k < n; k++) { const apk = A[p][k], aqk = A[q][k]; A[p][k] = c * apk - s * aqk; A[q][k] = s * apk + c * aqk; } } }
  return Math.max(A[0][0], A[1][1], A[2][2], A[3][3]); }

// ---------- file writers ----------
function molfile3D(G, x, title, E) {
  const f = (v, w, d) => v.toFixed(d).padStart(w); const L = [(title || '').slice(0, 79), '  OpenDraw          3D' + (E != null ? `                              ${E.toFixed(4)}` : ''), ''];
  L.push(`${String(G.n).padStart(3)}${String(G.bonds.length).padStart(3)}  0  0  0  0  0  0  0  0999 V2000`);
  const cc = { 3: 1, 2: 2, 1: 3, '-1': 5, '-2': 6, '-3': 7 };
  for (let i = 0; i < G.n; i++) L.push(`${f(x[3 * i], 10, 4)}${f(x[3 * i + 1], 10, 4)}${f(x[3 * i + 2], 10, 4)} ${sym(G.Z[i]).padEnd(3)} 0${String(cc[G.chg[i]] || 0).padStart(3)}  0  0  0  0  0  0  0  0  0  0`);
  for (const b of G.bonds) L.push(`${String(b.a + 1).padStart(3)}${String(b.b + 1).padStart(3)}${String(b.o || 8).padStart(3)}  0`);
  const ch = []; for (let i = 0; i < G.n; i++) if (G.chg[i]) ch.push([i + 1, G.chg[i]]);
  for (let s = 0; s < ch.length; s += 8) { const p = ch.slice(s, s + 8); L.push('M  CHG' + String(p.length).padStart(3) + p.map(([a, c]) => String(a).padStart(4) + String(c).padStart(4)).join('')); }
  L.push('M  END'); return L.join('\n') + '\n';
}
function xyzFile(G, x, title) { const L = [String(G.n), title || '']; for (let i = 0; i < G.n; i++) L.push(`${sym(G.Z[i]).padEnd(2)} ${x[3 * i].toFixed(6).padStart(12)} ${x[3 * i + 1].toFixed(6).padStart(12)} ${x[3 * i + 2].toFixed(6).padStart(12)}`); return L.join('\n') + '\n'; }
function pdbFile(G, x, title) {
  const L = ['COMPND    ' + (title || 'OpenDraw'), 'AUTHOR    GENERATED BY OPENDRAW']; const cnt = {};
  for (let i = 0; i < G.n; i++) { const s = sym(G.Z[i]); cnt[s] = (cnt[s] || 0) + 1; const nm = (s + cnt[s]).slice(0, 4);
    L.push('HETATM' + String(i + 1).padStart(5) + ' ' + nm.padEnd(4) + ' UNL     1    ' + x[3 * i].toFixed(3).padStart(8) + x[3 * i + 1].toFixed(3).padStart(8) + x[3 * i + 2].toFixed(3).padStart(8) + '  1.00  0.00          ' + s.toUpperCase().padStart(2) + (G.chg[i] ? Math.abs(G.chg[i]) + (G.chg[i] > 0 ? '+' : '-') : '')); }
  const nbs = Array.from({ length: G.n }, () => []); for (const b of G.bonds) { nbs[b.a].push(b.b + 1); nbs[b.b].push(b.a + 1); } // the page's graph has no G.nb
  for (let i = 0; i < G.n; i++) { const nb = nbs[i]; for (let s = 0; s < nb.length; s += 4) L.push('CONECT' + String(i + 1).padStart(5) + nb.slice(s, s + 4).map(v => String(v).padStart(5)).join('')); }
  L.push('END'); return L.join('\n') + '\n';
}

// ---------- jobs ----------
const MMFF = { mmff94: 'MMFF94', mmff94s: 'MMFF94s', 'mmff94s+': 'MMFF94s+' };
const STRAT = { systematic: 'STRATEGY_LIKELY_SYSTEMATIC', random: 'STRATEGY_PURE_RANDOM', likely: 'STRATEGY_LIKELY_RANDOM', adaptive: 'STRATEGY_ADAPTIVE_RANDOM' };
const MMFFTOL = { crude: [1e-1, 1e-4], normal: [1e-3, 1e-6], tight: [1e-4, 1e-8], vtight: [1e-5, 1e-10] };
function OCLlib() { const O = root.OCL; if (!O) throw new Error('OpenChemLib (3d/ocl.js) is not loaded'); return O; }
function prepMolecule(molfile, info) {
  const O = OCLlib(); const m = O.Molecule.fromMolfile(molfile); if (!m.getAllAtoms()) throw new Error('empty structure');
  // salts and solvents: keep the largest fragment (the caller is told how many were left out)
  let nf = 1; try { nf = m.getFragments().length; } catch (e) { /* single fragment */ }
  if (nf > 1) { m.stripSmallFragments(false); if (info) info.frags = nf; }
  // stereocentres drawn without a wedge (parity "unknown"): the 3D model has to pick one configuration, so tell the user
  if (info) { m.ensureHelperArrays(O.Molecule.cHelperParities); info.undef = 0; for (let a = 0; a < m.getAllAtoms(); a++) if (m.getAtomicNo(a) !== 7 && m.getAtomParity(a) === 3) info.undef++; }
  m.addImplicitHydrogens(); return m;
}
function unpackGraph(g) { const G = { n: g.n, Z: g.Z, chg: g.chg, rad: g.rad || g.Z.map(() => 0), x: new Float64Array(3 * g.n), bonds: g.bonds.map(b => Object.assign({}, b)), nb: [] };
  for (let i = 0; i < G.n; i++) G.nb.push([]); G.bonds.forEach((b, k) => { G.nb[b.a].push([b.b, k]); G.nb[b.b].push([b.a, k]); }); G.rings = []; return G; }
function heavyIdx(G) { const r = []; for (let i = 0; i < G.n; i++) if (G.Z[i] > 1) r.push(i); return r; }
// Minimize one geometry. method: mmff94 | mmff94s | mmff94s+ | uff. Returns {x, E, iters, converged, ms, parts?}
function minimizeOne(m, G, x, job) {
  const t0 = Date.now(), method = job.method || 'mmff94';
  if (MMFF[method]) {
    const O = OCLlib(); coordsToOCL(G, x, m);
    const ff = new O.ForceFieldMMFF94(m, MMFF[method]); const [gt, ft] = MMFFTOL[job.conv || 'normal'] || MMFFTOL.normal;
    const E0 = ff.getTotalEnergy(); let E = E0;
    if (!job.singlePoint) { ff.minimise({ maxIts: job.maxIt || 4000, gradTol: gt, funcTol: ft }); E = ff.getTotalEnergy(); }
    return { x: coordsFromOCL(m, G.n), E, E0, iters: null, converged: true, ms: Date.now() - t0 };
  }
  if (method === 'uff') {
    const ff = job._uff || (job._uff = buildUFF(G)); const g = new Float64Array(x.length);
    const E0 = ff.energy(x, g);
    const r = job.singlePoint ? { x: Float64Array.from(x), E: E0, iters: 0, converged: true, gmax: maxOf(g) } : optimize(ff.energy, x, { alg: job.opt || 'lbfgs', conv: job.conv, maxIt: job.maxIt });
    const parts = {}; ff.energy(r.x, null, parts);
    return Object.assign(r, { E0, ms: Date.now() - t0, parts, missing: ff.missing });
  }
  throw new Error('unknown method ' + method);
}
// Full job: 3D coordinates from a 2D molfile, conformer search and minimization.
// job = {molfile, method, opt, conv, maxIt, nConf, strategy, step60, window, seed, rmsd, progress(i, n, msg)}
function run(job) {
  const O = OCLlib(), t0 = Date.now(), info = {}; const m = prepMolecule(job.molfile, info);
  const nConf = Math.max(1, Math.min(job.nConf || 1, 500)), out = [], warnings = [];
  const gen = new O.ConformerGenerator(job.seed || 13);
  const strat = O.ConformerGenerator[STRAT[job.strategy || 'likely']];
  const ok = gen.initializeConformers(m, { strategy: strat, maxTorsionSets: Math.max(nConf * 10, 100), use60degreeSteps: !!job.step60 });
  if (!ok) throw new Error('could not generate 3D coordinates');
  let G = null, base = null;
  for (let c = 0; c < nConf; c++) {
    const cm = gen.getNextConformerAsMolecule(null); if (!cm) break;
    if (!G) { G = graphFromOCL(cm); base = cm; }
    const x = coordsFromOCL(cm, G.n);
    let r; try { r = minimizeOne(base, G, x, job); } catch (e) { if (MMFF[job.method]) throw new Error('MMFF: ' + (e && e.message || e)); throw e; }
    out.push(Object.assign(r, { start: c }));
    if (job.progress) job.progress(c + 1, nConf, r.E);
  }
  if (!G) throw new Error('could not generate 3D coordinates');
  if (job._uff && job._uff.missing.length) warnings.push({ k: 'uffParams', atoms: job._uff.missing });
  // sort, remove duplicates (same energy and heavy-atom RMSD below the threshold), keep the energy window
  out.sort((a, b) => a.E - b.E); const hv = heavyIdx(G), keep = [], thr = job.rmsd == null ? 0.3 : job.rmsd;
  for (const r of out) { if (job.window && keep.length && r.E - keep[0].E > job.window) continue; if (keep.some(k => Math.abs(k.E - r.E) < 0.2 && kabschRMSD(k.x, r.x, hv) < thr)) continue; keep.push(r); }
  for (const k of keep) k.rmsd = kabschRMSD(keep[0].x, k.x, hv);
  if (info.frags) warnings.push({ k: 'frags', n: info.frags });
  if (info.undef) warnings.push({ k: 'undef', n: info.undef });
  return { graph: G, conformers: keep, frags: info.frags || 1, tried: out.length, method: job.method || 'mmff94', ms: Date.now() - t0, warnings, uffLabels: job._uff ? job._uff.labels : null };
}
// Re-minimize (or single-point) given 3D coordinates with another method; G from an earlier run.
function reminimize(G, x, job) { const m = MMFF[job.method] ? moleculeFromGraph(G, x) : null; return minimizeOne(m, G, Float64Array.from(x), job); }
function moleculeFromGraph(G, x) { const O = OCLlib(); const m = O.Molecule.fromMolfile(molfile3D(G, x, '')); return m; }
function graphFromMolfile(mb) { const O = OCLlib(); const m = O.Molecule.fromMolfile(mb); const G = graphFromOCL(m); return { G, x: Float64Array.from(G.x), m }; }
function measure(x, ids) {
  const p = i => [x[3 * i], x[3 * i + 1], x[3 * i + 2]], sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]], dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2], cr = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]], len = a => Math.sqrt(dot(a, a));
  if (ids.length === 2) return len(sub(p(ids[0]), p(ids[1])));
  if (ids.length === 3) { const a = sub(p(ids[0]), p(ids[1])), b = sub(p(ids[2]), p(ids[1])); return Math.acos(Math.max(-1, Math.min(1, dot(a, b) / (len(a) * len(b))))) / DEG; }
  if (ids.length === 4) { const b1 = sub(p(ids[1]), p(ids[0])), b2 = sub(p(ids[2]), p(ids[1])), b3 = sub(p(ids[3]), p(ids[2])); const n1 = cr(b1, b2), n2 = cr(b2, b3); return Math.atan2(len(b2) * dot(b1, n2), dot(n1, n2)) / DEG; }
  return null;
}
const api = { run, reminimize, unpackGraph, minimizeOne, buildUFF, uffTypes, perceive, optimize, graphFromOCL, graphFromMolfile, prepMolecule, molfile3D, xyzFile, pdbFile, kabschRMSD, measure, sym, METHODS: Object.keys(MMFF).concat(['uff']), STRATEGIES: Object.keys(STRAT), CONV: Object.keys(CONV) };
if (typeof module !== 'undefined' && module.exports) module.exports = api; root.OD3D = api;
})(typeof self !== 'undefined' ? self : typeof globalThis !== 'undefined' ? globalThis : this);
