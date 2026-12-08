// Talking to Studstash by address (#97): read the owned parts, send a parts list as a MOC.
// Pure functions with an injectable fetch, so every failure is tested in node. The errors are
// StudstashError with a message in plain words that says what to do. Nothing here touches the DOM;
// studstash-live.js wires the page. To switch the whole integration off (public service, #111)
// leave `studstashUrl` empty: studstashEnabled() is the one place that decides.

import { safeUrl } from './config.js';

export class StudstashError extends Error {
  constructor(kind, message) {
    super(message);
    this.name = 'StudstashError';
    this.kind = kind;
  }
}

/** True when the integration is configured and not switched off by the service mode. */
export function studstashEnabled(config) {
  return config.mode !== 'service' && safeUrl(config.studstashUrl) !== '';
}

/** The address of Studstash with a closing slash, '' when none is set. */
export function studstashBase(config) {
  const url = safeUrl(config.studstashUrl);
  if (!url) return '';
  return url.endsWith('/') ? url : `${url}/`;
}

/** The address a browser shows for this page ("http://host:port"), for the message that names it. */
export const pageOrigin = () => globalThis.location?.origin ?? '';

export const exportUrl = (base, tag = '') => `${base}parts-export.php?format=json${tag ? `&tag=${encodeURIComponent(tag)}` : ''}`;
export const importUrl = (base) => `${base}parts-api.php?action=moc_import`;

/** The rows as the Rebrickable CSV that parseOwnedParts reads (and that is kept in the browser). */
export function rowsToCsv(rows) {
  return ['Part,Color,Quantity', ...rows.map((r) => `${r.part},${r.color},${r.quantity}`)].join('\n') + '\n';
}

async function body(res) {
  try {
    return await res.json();
  } catch {
    return null;
  }
}

/** The plain-words error for an answer that is not a success. */
function refusal(res, data, { base, origin, hadToken }) {
  const kind = data?.kind ?? '';
  if (res.status === 403 && kind === 'origin_denied') {
    return new StudstashError('origin_denied', `Studstash does not allow this address yet. In Studstash open Settings and add ${origin || 'the address of Studbench'} to "Addresses that may use Studstash".`);
  }
  if (res.status === 403 && kind === 'simple_mode') {
    return new StudstashError('simple_mode', hadToken
      ? 'Studstash did not accept the integration token. Copy it again from Studstash Settings ("Integration token").'
      : 'Studstash is in simple mode and only accepts this with its integration token. Set one in Studstash Settings ("Integration token") and enter it in the Studstash box here.');
  }
  if (res.status === 404 || res.status === 405) {
    return new StudstashError('old_version', `${base} answered, but it does not offer the Studbench connection. Is it an older Studstash or another program? Update Studstash.`);
  }
  const why = typeof data?.error === 'string' ? ` (${data.error})` : '';
  return new StudstashError('error', `Studstash answered with an error${why}. Try again in a moment; the details are in the log of Studstash.`);
}

// A browser hides the reason when Studstash refuses an address (the refusal has no CORS headers by design), so
// "no answer" also names the setting that is usually missing.
const unreachable = (base, origin) => new StudstashError('unreachable', `Studstash did not answer at ${base}. Check that it is running and that the address is right. If it is running, open Settings in Studstash and add ${origin || 'the address of Studbench'} to "Addresses that may use Studstash". A page on https cannot reach a Studstash on http.`);

/**
 * The parts in the house, one row per part and colour (Rebrickable numbers).
 * @returns {Promise<{part: string, color: string, quantity: number}[]>}
 */
export async function fetchOwnedRows(base, { tag = '', fetchFn = globalThis.fetch.bind(globalThis), origin = pageOrigin() } = {}) {
  let res;
  try {
    res = await fetchFn(exportUrl(base, tag), { headers: { Accept: 'application/json' }, cache: 'no-store' });
  } catch {
    throw unreachable(base, origin);
  }
  const data = await body(res);
  if (!res.ok) throw refusal(res, data, { base, origin, hadToken: false });
  if (!data?.ok || !Array.isArray(data.parts)) {
    throw new StudstashError('old_version', `${base} answered, but not with a parts list. Is it an older Studstash? Update Studstash.`);
  }
  if (data.parts.length === 0) {
    throw new StudstashError('empty', tag ? `Studstash has no parts for the tag "${tag}".` : 'Studstash has no parts yet. Add sets or loose parts there first.');
  }
  return data.parts.map((p) => ({ part: String(p.part), color: String(p.color), quantity: Number(p.quantity) || 0 }));
}

/**
 * Sends a parts list as a new MOC in Studstash.
 * @returns {Promise<string>} the name of the MOC in Studstash (its slug)
 */
export async function sendMoc(base, { csv, fileName, name, token = '', fetchFn = globalThis.fetch.bind(globalThis), origin = pageOrigin() }) {
  const form = new FormData();
  form.append('name', name);
  form.append('source', 'Studbench');
  form.append('file', new Blob([csv], { type: 'text/csv' }), fileName);
  const headers = { 'X-Studstash': '1' };
  if (token) headers['X-Studstash-Token'] = token;
  let res;
  try {
    res = await fetchFn(importUrl(base), { method: 'POST', headers, body: form });
  } catch {
    throw unreachable(base, origin);
  }
  const data = await body(res);
  if (res.status === 400 && typeof data?.error === 'string') throw new StudstashError('invalid', `Studstash refused the parts list: ${data.error}`);
  if (!res.ok) throw refusal(res, data, { base, origin, hadToken: token !== '' });
  return String(data?.slug ?? name);
}
