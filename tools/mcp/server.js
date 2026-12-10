// The Studbench MCP server (#147): the tools of builder.js, render.js and exports.js over the Model
// Context Protocol (@modelcontextprotocol/sdk). One McpServer is one session (one open model);
// stdio has one, streamable HTTP one per client session (http.js).
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { pathToFileURL } from 'node:url';
import * as z from 'zod';
import { createBuilder } from './builder.js';
import { FORMATS, textExport } from './exports.js';
import { VIEWS } from './render.js';
import { ldrFileName } from '../../public/js/ldraw-io.js';
import { LANGUAGES } from '../../public/js/i18n.js';

export const VERSION = '0.1.0';

export const INSTRUCTIONS = `Studbench builds with LDraw bricks on a stud grid. Units: studs (20 LDU) across, plates (8 LDU) and bricks (24 LDU, 3 plates) up.
Start with list_models, then new_model or open_model. Find parts with search_parts (names in English, German, Spanish, French, Hindi or Chinese) and colours with list_colours.
place_part puts a part on the baseplate (on_baseplate: column and row of its corner stud, 0,0 is the back left corner) or on top of another part (on_top_of: that part's number and the stud of it the new part's corner goes on); no coordinates needed.
describe_model lists every part with its number, corner stud, top and bottom, the bounding box and parts that float. render shows a picture; export writes LDraw, a parts list, a BrickLink wanted list or PDF instructions.
Every change is saved at once into the shared model folder, so Studbench shows it.`;

const text = (summary, data) => ({ content: [{ type: 'text', text: data === undefined ? summary : `${summary}\n${JSON.stringify(data, null, 2)}` }] });
const failure = (err) => ({ isError: true, content: [{ type: 'text', text: err?.message || String(err) }] });

/** Runs a tool body; an error becomes a clear text for the AI instead of a protocol error. */
const guard = (fn) => async (args) => {
  try {
    return await fn(args ?? {});
  } catch (err) {
    return failure(err);
  }
};

const stud = z.number().int().min(-64).max(128);

/**
 * The server. `workspace`, `library` (workspace.js, library.js), `renderer` (render.js, or null when
 * rendering is off), `config` the MCP settings plus the app's baseplate defaults.
 */
export function createMcpServer({ workspace, library, renderer = null, config = {} }) {
  const builder = createBuilder({ workspace, library, config });
  const server = new McpServer({ name: 'studbench', version: VERSION }, { instructions: INSTRUCTIONS });
  const read = { readOnlyHint: true, openWorldHint: false };
  const write = { readOnlyHint: false, destructiveHint: false, openWorldHint: false };

  server.registerTool('search_parts', {
    title: 'Search parts',
    description: 'Finds LDraw parts by name, number or category, in English, German, Spanish, French, Hindi or Chinese ("brick 2x4", "Platte 2 x 2", "3001"). Gives part numbers, names, studs and height.',
    inputSchema: {
      query: z.string().max(200).describe('Words or a part number; every word must start a word of the name'),
      language: z.enum(Object.keys(LANGUAGES)).optional().describe('Language of the query; without it every language is tried'),
      category: z.string().max(80).optional().describe('Only this category, e.g. "Brick" or "Plate"'),
      limit: z.number().int().min(1).max(100).optional().describe('At most this many parts (default 20)'),
    },
    annotations: read,
  }, guard(async (a) => {
    const r = await builder.searchParts(a);
    return text(r.total ? `${r.total} part${r.total === 1 ? '' : 's'} found${r.total > r.parts.length ? `, the first ${r.parts.length} shown` : ''}.` : 'No part found. Try fewer or other words.', r);
  }));

  server.registerTool('list_colours', {
    title: 'List colours',
    description: 'The LDraw colours: code, name and RGB. The common ones by default; all: true lists every colour of the library.',
    inputSchema: { all: z.boolean().optional() },
    annotations: read,
  }, guard(async (a) => {
    const r = await builder.listColours(a);
    return text(`${r.colours.length} colours.`, r);
  }));

  server.registerTool('list_models', {
    title: 'List models',
    description: 'The profiles and the models of one profile in the shared model folder.',
    inputSchema: { profile: z.string().max(32).optional().describe('Profile id (default: the current one)') },
    annotations: read,
  }, guard(async (a) => {
    const r = await builder.listModels(a);
    return text(`${r.models.length} model${r.models.length === 1 ? '' : 's'} in profile ${r.profile}.`, r);
  }));

  server.registerTool('new_model', {
    title: 'New model',
    description: 'Starts a new, empty model with a name and saves it, so it shows in Studbench. The baseplate is the default one unless given.',
    inputSchema: {
      name: z.string().min(1).max(60),
      profile: z.string().max(32).optional(),
      baseplate: z.union([z.literal('none'), z.object({ width: z.number().int().min(8).max(64), depth: z.number().int().min(8).max(64), colour: z.number().int().min(0).optional() })]).optional()
        .describe('"none", or the size in studs (even, 8 to 64) and an LDraw colour'),
    },
    annotations: write,
  }, guard(async (a) => {
    const r = await builder.newModel(a);
    return text(`New model "${r.name}" in profile ${r.profile} is open.`, r);
  }));

  server.registerTool('open_model', {
    title: 'Open model',
    description: 'Opens a model of the shared folder for building.',
    inputSchema: { name: z.string().min(1).max(60), profile: z.string().max(32).optional() },
    annotations: read,
  }, guard(async (a) => {
    const r = await builder.openModel(a);
    return text(`Opened "${r.name}" with ${r.parts} part${r.parts === 1 ? '' : 's'}. Use describe_model to see them.`, r);
  }));

  server.registerTool('place_part', {
    title: 'Place a part',
    description: 'Adds a part. Give exactly one of: on_baseplate (column and row of the part\'s corner stud on the plate, 0,0 is the back left corner), on_top_of (a part number and the stud of that part, counted from its corner, where the new part\'s corner goes; 0,0 lines the corners up), or position (LDraw units, -y is up). The part snaps to the studs; it is refused when it would overlap another part or leave the baseplate.',
    inputSchema: {
      part: z.string().max(40).describe('LDraw part number, e.g. 3001 (Brick 2 x 4)'),
      colour: z.union([z.number().int().min(0), z.string().max(40)]).describe('LDraw colour code or name, e.g. 4 or "red"'),
      rotation: z.number().int().optional().describe('Quarter turns around the vertical axis, 0 to 3; 1 turns a 2 x 4 into a 4 x 2'),
      on_baseplate: z.object({ column: stud, row: stud }).optional(),
      on_top_of: z.object({ part: z.number().int().min(1), column: stud.optional(), row: stud.optional() }).optional(),
      position: z.object({ x: z.number(), y: z.number(), z: z.number() }).optional(),
      force: z.boolean().optional().describe('Place it even where it overlaps or leaves the plate'),
    },
    annotations: write,
  }, guard(async (a) => {
    const r = await builder.placePart(a);
    return text(`Placed part ${r.placed.id} (${r.placed.name}).${r.warning ? ` ${r.warning}` : ''}`, r);
  }));

  server.registerTool('move_part', {
    title: 'Move a part',
    description: 'Moves a part by whole studs (dx to the right, dz to the front) and plates (dy, up is positive), or to a position in LDraw units. Checked like place_part.',
    inputSchema: {
      id: z.number().int().min(1),
      dx: z.number().int().optional(), dz: z.number().int().optional(), dy: z.number().int().optional(),
      position: z.object({ x: z.number(), y: z.number(), z: z.number() }).optional(),
      force: z.boolean().optional(),
    },
    annotations: write,
  }, guard(async (a) => {
    const r = await builder.movePart(a);
    return text(`Moved part ${r.moved.id}.${r.warning ? ` ${r.warning}` : ''}`, r);
  }));

  server.registerTool('turn_part', {
    title: 'Turn a part',
    description: 'Turns a part by quarter turns around the vertical axis (1 = 90 degrees), around its middle, snapped to the studs.',
    inputSchema: { id: z.number().int().min(1), turns: z.number().int().optional(), force: z.boolean().optional() },
    annotations: write,
  }, guard(async (a) => {
    const r = await builder.turnPart(a);
    return text(`Turned part ${r.turned.id}.${r.warning ? ` ${r.warning}` : ''}`, r);
  }));

  server.registerTool('remove_part', {
    title: 'Remove a part',
    description: 'Removes a part from the open model.',
    inputSchema: { id: z.number().int().min(1) },
    annotations: { ...write, destructiveHint: true },
  }, guard(async (a) => {
    const r = await builder.removePart(a);
    return text(`Removed part ${r.removed.id}.${r.warning ? ` ${r.warning}` : ''}`, r);
  }));

  server.registerTool('describe_model', {
    title: 'Describe the model',
    description: 'Every part of the open model (number, part, colour, corner stud, top and bottom), the counts per part and colour, the bounding box, parts that float and one-stud joints that would let parts fall.',
    inputSchema: {},
    annotations: read,
  }, guard(async () => {
    const r = await builder.describeModel();
    return text(`"${r.name}": ${r.count} part${r.count === 1 ? '' : 's'}${r.floating.length ? `, floating: ${r.floating.join(', ')}` : ''}.`, r);
  }));

  if (renderer) {
    server.registerTool('render', {
      title: 'Render a picture',
      description: 'A PNG picture of the open model as Studbench draws it, from a named view or an angle.',
      inputSchema: {
        view: z.enum(Object.keys(VIEWS)).optional(),
        azimuth: z.number().min(-360).max(360).optional().describe('Degrees around the model, 0 = front, 90 = right'),
        elevation: z.number().min(-89).max(89).optional().describe('Degrees above the ground'),
        width: z.number().int().min(160).max(1600).optional(),
        height: z.number().int().min(120).max(1200).optional(),
        dark: z.boolean().optional(),
      },
      annotations: read,
    }, guard(async (a) => {
      const model = await builder.snapshot();
      const angle = a.azimuth !== undefined || a.elevation !== undefined ? { azimuth: a.azimuth, elevation: a.elevation } : null;
      const data = await renderer.picture({ name: model.name, text: model.text, view: a.view, angle, width: a.width, height: a.height, dark: a.dark });
      return { content: [{ type: 'image', data, mimeType: 'image/png' }, { type: 'text', text: `"${model.name}", ${model.parts.length} parts, view ${angle ? `${angle.azimuth ?? 0}/${angle.elevation ?? 30} degrees` : a.view ?? 'home'}.` }] };
    }));
  }

  server.registerTool('export', {
    title: 'Export the model',
    description: 'Writes the open model as LDraw (ldr, mpd), a parts list (csv: LDraw part numbers and colour codes), a BrickLink wanted list (bricklink, XML to upload) or PDF building instructions (pdf), into the exports folder of the profile, and returns it.',
    inputSchema: { format: z.enum(Object.keys(FORMATS)) },
    annotations: write,
  }, guard(async ({ format }) => {
    const model = await builder.snapshot();
    if (format === 'pdf') {
      if (!renderer) throw new Error('PDF instructions need rendering, which is off on this server (mcp.render).');
      const data = await renderer.pdf({ name: model.name, text: model.text });
      const fileName = ldrFileName(model.name, 'pdf');
      const path = await workspace.writeExport(builder.profile, fileName, Buffer.from(data, 'base64'));
      // a PDF is large: the answer links the file instead of carrying it
      return { content: [{ type: 'text', text: `PDF instructions written to ${path}.` }, { type: 'resource_link', uri: pathToFileURL(path).href, name: fileName, mimeType: 'application/pdf' }] };
    }
    const out = textExport(format, model);
    const path = await workspace.writeExport(builder.profile, out.fileName, out.text);
    return {
      content: [
        { type: 'text', text: `Written to ${path}.${out.notes.length ? `\n${out.notes.join('\n')}` : ''}` },
        { type: 'resource', resource: { uri: `studbench://exports/${builder.profile}/${out.fileName}`, mimeType: out.mime, text: out.text } },
      ],
    };
  }));

  return server;
}
