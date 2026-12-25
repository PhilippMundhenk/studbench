// Settings of the MCP server (#147): the `mcp` section of the data folder's config.json (the same file
// the container uses; the page never gets this section), then STUDBENCH_MCP_* environment variables,
// then command line options (each wins over the one before). The baseplate of new models comes from
// the top-level `baseplate` and `baseplateColour`, as in the app.
import { readFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';

export const MCP_DEFAULTS = Object.freeze({
  // stdio for a local client (Claude Code, Claude Desktop); http for the container (streamable HTTP)
  transport: 'stdio',
  host: '127.0.0.1',
  port: 8090,
  // the bearer token HTTP clients must send; http does not start without one
  token: '',
  // the shared model folder and the LDraw library; empty: <data>/models and <data>/ldraw
  models: '',
  library: '',
  // the profile new and opened models belong to unless a tool names another
  profile: 'main',
  // the author written into the models
  author: '',
  // pictures and PDF instructions through headless Chromium
  render: true,
});

const ENV = {
  transport: 'STUDBENCH_MCP_TRANSPORT', host: 'STUDBENCH_MCP_HOST', port: 'STUDBENCH_MCP_PORT', token: 'STUDBENCH_MCP_TOKEN',
  models: 'STUDBENCH_MCP_MODELS', library: 'STUDBENCH_MCP_LIBRARY', profile: 'STUDBENCH_MCP_PROFILE', author: 'STUDBENCH_MCP_AUTHOR', render: 'STUDBENCH_MCP_RENDER',
};
const FLAGS = { '--transport': 'transport', '--host': 'host', '--port': 'port', '--token': 'token', '--models': 'models', '--library': 'library', '--profile': 'profile', '--author': 'author', '--render': 'render' };

/** A value of the right type for a key, or undefined (with a warning) when it cannot be one. */
function typed(key, value, warnings, where) {
  const want = typeof MCP_DEFAULTS[key];
  if (typeof value === want) return value;
  if (typeof value === 'string' && want === 'number' && /^\d+$/.test(value)) return Number(value);
  if (typeof value === 'string' && want === 'boolean' && /^(true|false|on|off)$/i.test(value)) return /^(true|on)$/i.test(value);
  warnings.push(`${where}: "${key}" must be a ${want}; ignored`);
  return undefined;
}

/**
 * The settings: { mcp, app: { baseplate, baseplateColour }, data, file, raw (the parsed file), warnings }.
 * `argv` the command line options, `env` the environment, `read` reads a file (tests).
 */
export async function loadMcpConfig({ argv = [], env = process.env, read = (f) => readFile(f, 'utf8') } = {}) {
  const warnings = [];
  const args = {};
  for (let i = 0; i < argv.length; i += 1) {
    const [flag, inline] = argv[i].split(/=(.*)/s);
    if (flag === '--config') { args.config = inline ?? argv[++i]; continue; }
    if (!(flag in FLAGS)) { warnings.push(`unknown option ${argv[i]} ignored`); continue; }
    args[FLAGS[flag]] = inline ?? argv[++i];
  }
  const data = env.STUDBENCH_DATA || '/data';
  const file = args.config || env.STUDBENCH_CONFIG || join(data, 'config.json');
  let raw = {};
  try {
    raw = JSON.parse(await read(file));
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) { warnings.push(`${file} is not a JSON object; using the defaults`); raw = {}; }
  } catch (err) {
    if (err.code !== 'ENOENT') warnings.push(`${file} could not be read (${err.message}); using the defaults`);
  }
  const mcp = { ...MCP_DEFAULTS };
  const section = raw.mcp && typeof raw.mcp === 'object' ? raw.mcp : {};
  for (const [key, value] of Object.entries(section)) {
    if (!(key in MCP_DEFAULTS)) { warnings.push(`config.json: unknown key "mcp.${key}" ignored`); continue; }
    const v = typed(key, value, warnings, 'config.json mcp');
    if (v !== undefined) mcp[key] = v;
  }
  for (const [key, name] of Object.entries(ENV)) {
    if (env[name] === undefined) continue;
    const v = typed(key, env[name], warnings, name);
    if (v !== undefined) mcp[key] = v;
  }
  for (const [key, value] of Object.entries(args)) {
    if (key === 'config') continue;
    const v = typed(key, value, warnings, `--${key}`);
    if (v !== undefined) mcp[key] = v;
  }
  if (mcp.transport !== 'stdio' && mcp.transport !== 'http') {
    warnings.push(`transport must be "stdio" or "http", not "${mcp.transport}"; using stdio`);
    mcp.transport = 'stdio';
  }
  mcp.models = resolve(mcp.models || join(data, 'models'));
  mcp.library = resolve(mcp.library || join(data, 'ldraw'));
  const app = {
    baseplate: env.STUDBENCH_BASEPLATE ?? (typeof raw.baseplate === 'string' ? raw.baseplate : '32x32'),
    baseplateColour: /^\d+$/.test(env.STUDBENCH_BASEPLATE_COLOUR ?? '') ? Number(env.STUDBENCH_BASEPLATE_COLOUR) : (Number.isInteger(raw.baseplateColour) ? raw.baseplateColour : 71),
  };
  return { mcp, app, data, file, raw, warnings };
}
