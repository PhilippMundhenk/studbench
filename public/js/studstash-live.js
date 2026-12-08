// The Studstash connection of the page (#97): "Load from Studstash" in the Used vs. owned panel
// (it feeds the same owned counts as the file import, which stays as the fallback) and
// "Send to Studstash" in the bar. Everything here is created only when studstashEnabled(config);
// with no address (or the service mode, #111) the elements stay hidden and no request is made.
import { buildPartsExport, idMap } from './exports.js';
import { fetchOwnedRows, rowsToCsv, sendMoc, studstashBase, studstashEnabled } from './studstash-client.js';

const TOKEN = 'studbench.studstashToken';
const TAG = 'studbench.studstashTag';

const time = (date) => `${String(date.getHours()).padStart(2, '0')}:${String(date.getMinutes()).padStart(2, '0')}`;

export function initStudstashLive(app, ui, storage = localStorage, fetchFn = (...args) => globalThis.fetch(...args)) {
  if (!studstashEnabled(app.config)) return null;
  const base = studstashBase(app.config);
  ui.box.hidden = false;
  ui.send.hidden = false;
  ui.where.textContent = `Studstash at ${base}`;
  ui.tag.value = storage.getItem(TAG) ?? '';
  ui.token.value = storage.getItem(TOKEN) ?? '';
  ui.tag.addEventListener('change', () => storage.setItem(TAG, ui.tag.value.trim()));
  ui.token.addEventListener('change', () => storage.setItem(TOKEN, ui.token.value.trim()));
  let loaded = false;
  const say = (text, kind = 'info') => {
    ui.status.textContent = text;
    ui.status.dataset.state = kind;
  };

  async function refresh() {
    ui.load.disabled = true;
    say('Loading the parts from Studstash…');
    try {
      const rows = await fetchOwnedRows(base, { tag: ui.tag.value.trim(), fetchFn });
      const result = await app.usedOwned.set('Studstash', rowsToCsv(rows));
      loaded = true;
      ui.loaded.textContent = `Last loaded ${time(new Date())}.`;
      say(result.error || `Loaded ${rows.length} lines from Studstash${result.unmatched ? `; ${result.unmatched} could not be matched` : ''}.`, result.error ? 'error' : 'info');
    } catch (err) {
      say(err.message, 'error');
    } finally {
      ui.load.disabled = false;
    }
  }
  ui.load.addEventListener('click', refresh);
  // the first time the panel opens it fills itself
  ui.open.addEventListener('click', () => { if (!loaded) refresh(); });

  ui.send.addEventListener('click', async () => {
    const { say: sayMain, report } = app.files;
    const model = app.editor.model;
    if (model.size === 0) {
      sayMain('The model has no parts yet, so there is nothing to send.', 'error');
      return;
    }
    try {
      const result = buildPartsExport(await idMap(), model.inventory(), ui.name.value);
      if (result.pieces === 0) {
        sayMain('None of the parts could be written to a parts list.', 'error');
        return;
      }
      const name = ui.name.value.trim() || 'Studbench model';
      await sendMoc(base, { csv: result.csv, fileName: result.fileName, name, token: ui.token.value.trim(), fetchFn });
      sayMain(`Sent "${name}" to Studstash: ${result.pieces} pieces in ${result.kinds} part and colour lines. It is a new MOC there.${result.messages.length ? ' Some parts were left out.' : ''}`,
        result.messages.length ? 'error' : 'info');
      report('Left out of the parts list', result.messages);
    } catch (err) {
      sayMain(`${err.message} You can still save the parts list as a file and import it in Studstash.`, 'error');
    }
  });
  return { refresh };
}
