#!/usr/bin/env node
/* OpenDraw command line. MIT licence. */
'use strict';
const fs = require('fs');
const path = require('path');

const HELP = `OpenDraw command line (offline)

Usage:
  opendraw info <structure>                 name, formula, MW, exact mass, InChIKey, properties (JSON)
  opendraw name <structure>                 offline IUPAC name
  opendraw convert <structure> -o <file>    write svg, png, mol, sdf, smi, cdxml, cdx or od (format from the file
                                            extension, or --to <format>; also --to smiles|inchi|inchikey).
                                            Without -o the canonical SMILES goes to stdout
  opendraw nmr <structure> [--nucleus 1H|13C] [--mhz 400] [--solvent CDCl3] [--json]
  opendraw batch <list> [-o results.csv|.json] [--images <dir>] [--image-format png|svg]
                                            many structures at once; <list> is .csv/.tsv (a column named
                                            smiles/structure/结构 or the first column), .smi/.txt or .sdf
  opendraw serve [--port 8765] [--host 127.0.0.1] [--token <secret>] [--cors <origin>] [--no-editor]
                                            HTTP API + the web editor, for other systems
  opendraw mcp                              MCP server on stdin/stdout, for AI assistants

<structure> is a SMILES, an InChI, a file (.mol .sdf .cdxml .cdx .od .smi, or a .png saved by OpenDraw)
or - for stdin.

Options:
  --dpi <n>          picture resolution for png (default 300)
  --transparent      no white background in png/svg
  --column <name|n>  structure column in a CSV (batch);  --id-column <name|n>  id column
  --pretty           indented JSON
  --app <dir>        folder with index.html, RDKit_minimal.js, rdkit-wasm.js (default: bundled)
  -v, --version      show version

Examples:
  opendraw info "CC(=O)Oc1ccccc1C(=O)O"
  opendraw convert aspirin.cdx -o aspirin.png --dpi 600
  opendraw batch compounds.csv -o results.csv --images pictures
  opendraw serve --host 0.0.0.0 --port 8765 --token change-me
`;

function parseArgs(argv) {
  const pos = [], o = {};
  const flags = new Set(['transparent', 'pretty', 'json', 'no-editor', 'help', 'version', 'quiet']);
  const short = { o: 'out', h: 'help', v: 'version', q: 'quiet' };
  for (let i = 0; i < argv.length; i++) {
    let a = argv[i];
    if (a === '-') { pos.push(a); continue; }
    if (a.startsWith('--') || (a.startsWith('-') && a.length === 2 && isNaN(+a))) {
      let k = a.replace(/^--?/, ''), v;
      if (k.includes('=')) [k, v] = [k.slice(0, k.indexOf('=')), k.slice(k.indexOf('=') + 1)];
      k = short[k] || k;
      if (v === undefined) v = flags.has(k) ? true : argv[++i];
      o[k] = v;
    } else pos.push(a);
  }
  return { pos, o };
}

function readInput(arg) {
  if (arg == null) throw new Error('Give a structure (SMILES, InChI or a file). See: opendraw --help');
  if (arg === '-') return fs.readFileSync(0);
  try {
    if (arg.length < 1024 && fs.existsSync(arg) && fs.statSync(arg).isFile()) return fs.readFileSync(arg);
  } catch (e) {}
  return arg;
}

const out = (o, pretty) => process.stdout.write(JSON.stringify(o, null, pretty ? 2 : 0) + '\n');

async function main() {
  const { pos, o } = parseArgs(process.argv.slice(2));
  const cmd = pos.shift();
  if (o.version) { const { createEngine } = require('../lib/engine'); const e = await createEngine({ appDir: o.app }); console.log('OpenDraw ' + e.version); process.exit(0); }
  if (!cmd || o.help || cmd === 'help') { process.stdout.write(HELP); process.exit(cmd ? 0 : 1); }
  if (cmd === 'serve') return require('../lib/server').serve(o);
  if (cmd === 'mcp') return require('../lib/mcp').runMcp(o);

  const { createEngine } = require('../lib/engine');
  const engine = await createEngine({ appDir: o.app });
  const pretty = !!o.pretty;

  switch (cmd) {
    case 'info': out(await engine.info(readInput(pos[0])), pretty); break;
    case 'name': {
      const r = await engine.name(readInput(pos[0]));
      if (o.json) out(r, pretty); else if (r.name) console.log(r.name); else { console.error('No name: ' + (r.error || '')); process.exitCode = 2; }
      break;
    }
    case 'convert': {
      const file = o.out;
      const to = o.to || (file ? path.extname(file).slice(1) : 'smiles');
      const data = await engine.convert(readInput(pos[0]), to, { dpi: o.dpi && +o.dpi, transparent: !!o.transparent });
      if (file) { fs.writeFileSync(file, data); if (!o.quiet) console.error('Wrote ' + file); }
      else if (Buffer.isBuffer(data)) { if (process.stdout.isTTY) throw new Error('Binary output: use -o <file>'); process.stdout.write(data); }
      else process.stdout.write(String(data).replace(/\n?$/, '\n'));
      break;
    }
    case 'nmr': {
      const r = await engine.nmr(readInput(pos[0]), o.nucleus || '1H', { mhz: o.mhz && +o.mhz, solvent: o.solvent });
      if (o.json) out(r, pretty); else console.log(r.text);
      break;
    }
    case 'batch': {
      const { readStructures, toCSV } = require('../lib/table');
      const { runBatch, COLUMNS } = require('../lib/batch');
      const src = pos[0];
      if (!src) throw new Error('Give a list file: opendraw batch compounds.csv -o results.csv');
      const text = src === '-' ? fs.readFileSync(0, 'utf8') : fs.readFileSync(src, 'utf8');
      const items = readStructures(text, src, { column: o.column, idColumn: o['id-column'] });
      if (!items.length) throw new Error('No structures found in ' + src);
      const file = o.out;
      const images = o.images ? path.resolve(file ? path.dirname(path.resolve(file)) : '.', o.images) : null;
      const rows = await runBatch(engine, items, {
        images, imageFormat: o['image-format'], dpi: o.dpi && +o.dpi,
        onProgress: (i, n) => { if (!o.quiet && process.stderr.isTTY) process.stderr.write(`\r${i}/${n}`); },
      });
      if (!o.quiet && process.stderr.isTTY) process.stderr.write('\n');
      const bad = rows.filter((r) => !r.ok).length;
      if (file && /\.json$/i.test(file)) fs.writeFileSync(file, JSON.stringify(rows.map((r) => ({ id: r.id, input: r.input, image: r.image || undefined, ...r.full })), null, 2));
      else {
        const extraCols = Object.keys((items.find((x) => Object.keys(x.extra || {}).length) || { extra: {} }).extra).filter((k) => !COLUMNS.includes(k));
        const cols = COLUMNS.filter((c) => c !== 'image' || images);
        const csv = toCSV([[...cols, ...extraCols], ...rows.map((r) => [...cols.map((c) => r[c]), ...extraCols.map((k) => r.extra && r.extra[k])])]);
        if (file) fs.writeFileSync(file, csv); else process.stdout.write(csv);
      }
      if (!o.quiet) console.error(`${rows.length} structures, ${rows.length - bad} read, ${bad} failed` + (file ? ` -> ${file}` : '') + (images ? `, pictures in ${images}` : ''));
      break;
    }
    default: throw new Error('Unknown command: ' + cmd + '. See: opendraw --help');
  }
  engine.close();
  process.exit(process.exitCode || 0);
}

main().catch((e) => { console.error('Error: ' + (e && e.message || e)); process.exit(1); });
