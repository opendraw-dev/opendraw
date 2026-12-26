/* OpenDraw embed helper: put the OpenDraw editor in your own web page and read/write the structure.
   MIT licence.

   <div id="ed" style="height:520px"></div>
   <script src="opendraw/embed/opendraw-embed.js"></script>
   <script>
     OpenDraw.embed('#ed', { src: 'opendraw/index.html', smiles: 'CCO', lang: 'zh' }).then(async (ed) => {
       ed.on('change', async () => console.log(await ed.getInfo()));
       const mol = await ed.getStructure('mol');
     });
   </script>
*/
(function (root) {
  'use strict';
  let seq = 0;
  function embed(target, opts) {
    opts = opts || {};
    const host = typeof target === 'string' ? document.querySelector(target) : target;
    if (!host) return Promise.reject(new Error('OpenDraw.embed: container not found'));
    const src = opts.src || 'index.html';
    const q = new URLSearchParams({ embed: '1' });
    if (opts.lang) q.set('lang', opts.lang);
    if (opts.smiles || opts.structure) q.set('smiles', opts.smiles || opts.structure);
    q.set('origin', location.protocol === 'file:' || !location.origin || location.origin === 'null' ? '*' : location.origin);
    const frame = document.createElement('iframe');
    frame.src = src + (src.includes('?') ? '&' : '?') + q.toString();
    frame.title = 'OpenDraw';
    frame.style.cssText = 'width:100%;height:100%;border:0;display:block';
    frame.setAttribute('allow', 'clipboard-read; clipboard-write');
    const target0 = new URL(src, location.href).origin;
    const targetOrigin = target0 === 'null' || location.protocol === 'file:' ? '*' : target0;
    const waits = new Map(), handlers = { change: [], ready: [] };
    let resolveReady;
    const ready = new Promise((r) => { resolveReady = r; });
    function onMsg(ev) {
      if (ev.source !== frame.contentWindow) return;
      const m = ev.data || {};
      if (m.type === 'opendraw:reply' && waits.has(m.id)) { const w = waits.get(m.id); waits.delete(m.id); m.ok ? w.res(m.result) : w.rej(new Error(m.error)); }
      else if (m.type === 'opendraw:ready') { api.version = m.version; resolveReady(api); handlers.ready.forEach((f) => f(m)); }
      else if (m.type === 'opendraw:change') handlers.change.forEach((f) => f(m));
    }
    window.addEventListener('message', onMsg);
    function call(cmd, args) {
      return ready.then(() => new Promise((res, rej) => {
        const id = 'od' + (++seq);
        waits.set(id, { res, rej });
        frame.contentWindow.postMessage({ type: 'opendraw', id, cmd, args }, targetOrigin);
        setTimeout(() => { if (waits.has(id)) { waits.delete(id); rej(new Error('OpenDraw did not answer: ' + cmd)); } }, opts.timeout || 30000);
      }));
    }
    const api = {
      frame, version: '',
      /** replace the drawing: SMILES, InChI, MOL, CDXML, OpenDraw JSON, or {base64} for .cdx */
      setStructure: (structure) => call('setStructure', { structure }),
      addStructure: (structure) => call('addStructure', { structure }),
      /** smiles mol sdf cdxml cdx(base64) od svg png(data URL) inchi inchikey */
      getStructure: (format) => call('getStructure', { format: format || 'smiles' }),
      /** {name, formula, molecularWeight, exactMass, smiles, inchi, inchikey, components} or null when empty */
      getInfo: () => call('getInfo'),
      clear: () => call('clear'),
      fit: () => call('fit'),
      setLang: (lang) => call('setLang', { lang }),
      on: (ev, f) => { (handlers[ev] = handlers[ev] || []).push(f); return api; },
      destroy: () => { window.removeEventListener('message', onMsg); frame.remove(); },
    };
    host.appendChild(frame);
    return ready;
  }
  root.OpenDraw = Object.assign(root.OpenDraw || {}, { embed });
})(typeof window !== 'undefined' ? window : this);
