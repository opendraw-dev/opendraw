/* OpenDraw MCP server (stdio): lets AI assistants and agent tools name structures, compute formulas and masses,
   draw structure pictures, convert file formats and predict NMR, all offline. MIT licence. */
'use strict';
const fs = require('fs');
const path = require('path');
const { z } = require('zod');

const STRUCT = 'A structure: SMILES, InChI, MOL/SDF text, CDXML text, or the path of a file (.mol .sdf .cdxml .cdx .od .smi)';

function readStructure(s) {
  if (typeof s !== 'string' || !s.trim()) throw new Error('No structure given');
  const t = s.trim();
  if (t.length < 1024 && !/\n/.test(t) && /\.(mol|sdf|sd|cdxml|cdx|od|zmd|smi)$/i.test(t) && fs.existsSync(t)) return fs.readFileSync(t);
  return s;
}

async function runMcp(o = {}) {
  const { McpServer } = require('@modelcontextprotocol/sdk/server/mcp.js');
  const { StdioServerTransport } = require('@modelcontextprotocol/sdk/server/stdio.js');
  const { createEngine } = require('./engine');
  let enginePromise = null;
  const engine = () => (enginePromise = enginePromise || createEngine({ appDir: o.app }));

  const server = new McpServer({ name: 'opendraw', version: require('../package.json').version });
  const json = (x) => ({ content: [{ type: 'text', text: JSON.stringify(x, null, 2) }] });
  const fail = (e) => ({ isError: true, content: [{ type: 'text', text: 'Error: ' + (e && e.message || e) }] });
  const wrap = (fn) => async (args) => { try { return await fn(args, await engine()); } catch (e) { return fail(e); } };

  server.registerTool('structure_info', {
    title: 'Structure properties',
    description: 'Offline IUPAC name, molecular formula, molecular weight, exact mass, m/z of common ions, elemental analysis, canonical SMILES, InChI, InChIKey, cLogP, tPSA, H-bond donors/acceptors and structure warnings for one structure (or each part of a mixture/salt).',
    inputSchema: { structure: z.string().describe(STRUCT) },
  }, wrap(async ({ structure }, e) => json(await e.info(readStructure(structure)))));

  server.registerTool('structure_name', {
    title: 'IUPAC name',
    description: 'Offline IUPAC name of a structure. Gives an error instead of a name it is not sure about.',
    inputSchema: { structure: z.string().describe(STRUCT) },
  }, wrap(async ({ structure }, e) => json(await e.name(readStructure(structure)))));

  server.registerTool('draw_structure', {
    title: 'Draw structure picture',
    description: 'Draws a structure in ACS Document 1996 style. Returns a PNG image (or SVG text). With output_path the file is also written to disk.',
    inputSchema: {
      structure: z.string().describe(STRUCT),
      format: z.enum(['png', 'svg']).optional().describe('png (default) or svg'),
      dpi: z.number().int().min(72).max(1200).optional().describe('PNG resolution, default 300'),
      transparent: z.boolean().optional(),
      output_path: z.string().optional().describe('Write the picture to this file as well'),
    },
  }, wrap(async ({ structure, format = 'png', dpi, transparent, output_path }, e) => {
    const data = await e.convert(readStructure(structure), format, { dpi, transparent });
    if (output_path) fs.writeFileSync(path.resolve(output_path), data);
    if (format === 'svg') return { content: [{ type: 'text', text: String(data) }] };
    return { content: [{ type: 'image', data: data.toString('base64'), mimeType: 'image/png' }, ...(output_path ? [{ type: 'text', text: 'Wrote ' + path.resolve(output_path) }] : [])] };
  }));

  server.registerTool('convert_structure', {
    title: 'Convert structure file format',
    description: 'Converts a structure to another format: smi (SMILES), mol (MOL V2000), sdf, cdxml, cdx (binary, needs output_path or returns base64), od (OpenDraw document), inchi, inchikey, svg, png.',
    inputSchema: {
      structure: z.string().describe(STRUCT),
      format: z.enum(['smi', 'mol', 'sdf', 'cdxml', 'cdx', 'od', 'inchi', 'inchikey', 'svg', 'png']),
      output_path: z.string().optional().describe('Write the result to this file'),
    },
  }, wrap(async ({ structure, format, output_path }, e) => {
    const data = await e.convert(readStructure(structure), format, {});
    if (output_path) { fs.writeFileSync(path.resolve(output_path), data); return json({ written: path.resolve(output_path), bytes: Buffer.byteLength(data) }); }
    if (Buffer.isBuffer(data)) return json({ format, base64: data.toString('base64') });
    return { content: [{ type: 'text', text: String(data) }] };
  }));

  server.registerTool('predict_nmr', {
    title: 'Predict NMR',
    description: 'Predicted 1H or 13C NMR shifts (from nmrshiftdb2 experimental data), with multiplicities and a journal-style text line.',
    inputSchema: {
      structure: z.string().describe(STRUCT),
      nucleus: z.enum(['1H', '13C']).optional(),
      mhz: z.number().optional().describe('Spectrometer 1H frequency, default 400'),
      solvent: z.enum(['CDCl3', 'DMSO-d6', 'CD3OD', 'D2O', 'C6D6', 'CD3CN', 'acetone-d6']).optional(),
    },
  }, wrap(async ({ structure, nucleus = '1H', mhz, solvent }, e) => json(await e.nmr(readStructure(structure), nucleus, { mhz, solvent }))));

  server.registerTool('batch_structure_info', {
    title: 'Properties of many structures',
    description: 'Name, formula, MW, exact mass, SMILES and InChIKey for a list of structures (up to 2000). Failed entries give an error instead of stopping the batch.',
    inputSchema: { structures: z.array(z.string()).min(1).max(2000).describe('SMILES or other structure strings') },
  }, wrap(async ({ structures }, e) => {
    const { runBatch } = require('./batch');
    const rows = await runBatch(e, structures.map((s, i) => ({ id: String(i + 1), input: s })));
    return json(rows.map(({ extra, full, image, ...r }) => r));
  }));

  await server.connect(new StdioServerTransport());
  engine().catch((e) => console.error('OpenDraw engine failed to start: ' + e.message));
}

module.exports = { runMcp };
