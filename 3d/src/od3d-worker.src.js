/* OpenDraw 3D worker part: runs OD3D jobs off the page so the editor stays responsive. MIT licence.
   build.mjs wraps OpenChemLib, od3d-core.js and this file in one function (3d/od3d-all.js); the page starts it as a
   Blob worker, which also works when the app is opened from file:// (a plain Worker script is refused there). */
function pack(r) {
  const G = r.graph;
  return { graph: { n: G.n, Z: G.Z, chg: G.chg, rad: G.rad, bonds: G.bonds.map(b => ({ a: b.a, b: b.b, o: b.o, ar: b.ar })) },
    conformers: r.conformers.map(c => ({ x: Array.from(c.x), E: c.E, E0: c.E0, iters: c.iters, converged: c.converged, ms: c.ms, rmsd: c.rmsd, parts: c.parts, gmax: c.gmax })),
    tried: r.tried, method: r.method, ms: r.ms, warnings: r.warnings, uffLabels: r.uffLabels, frags: r.frags };
}
if (typeof document === 'undefined') onmessage = e => {
  const { id, cmd, job } = e.data;
  try {
    if (cmd === 'run') { job.progress = (i, n, E) => postMessage({ id, progress: [i, n, E] }); postMessage({ id, result: pack(OD3D.run(job)) }); }
    else if (cmd === 'remin') { const G = OD3D.unpackGraph(job.graph); const r = OD3D.reminimize(G, Float64Array.from(job.x), job); postMessage({ id, result: { x: Array.from(r.x), E: r.E, E0: r.E0, iters: r.iters, converged: r.converged, ms: r.ms, parts: r.parts, gmax: r.gmax } }); }
    else if (cmd === 'ping') postMessage({ id, result: 'ok' });
  } catch (err) { postMessage({ id, error: String(err && err.message || err) }); }
};
