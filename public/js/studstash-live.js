// The Studstash connection of the page (#97): "Load from Studstash" in the Used vs. owned panel
// (it feeds the same owned counts as the file import, which stays as the fallback) and
// "Send to Studstash" in the bar. Everything here is created only when studstashEnabled(config);
// with no address (or the service mode, #111) the elements stay hidden and no request is made.
import { t } from './i18n.js';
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
  ui.where.textContent = t('studstash_live.where', { base });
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
    say(t('studstash_live.loading'));
    try {
      const rows = await fetchOwnedRows(base, { tag: ui.tag.value.trim(), fetchFn });
      const result = await app.usedOwned.set('Studstash', rowsToCsv(rows));
      loaded = true;
      ui.loaded.textContent = t('studstash_live.last_loaded', { time: time(new Date()) });
      say(result.error || (result.unmatched ? t('studstash_live.loaded_unmatched', { count: rows.length, unmatched: result.unmatched }) : t('studstash_live.loaded', { count: rows.length })), result.error ? 'error' : 'info');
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
      sayMain(t('studstash_live.no_parts'), 'error');
      return;
    }
    try {
      const result = buildPartsExport(await idMap(), model.inventory(), ui.name.value);
      if (result.pieces === 0) {
        sayMain(t('studstash_live.none_written'), 'error');
        return;
      }
      const name = ui.name.value.trim() || t('studstash_live.default_name');
      await sendMoc(base, { csv: result.csv, fileName: result.fileName, name, token: ui.token.value.trim(), fetchFn });
      sayMain(t(result.messages.length ? 'studstash_live.sent_left_out' : 'studstash_live.sent', { name, pieces: result.pieces, kinds: result.kinds }),
        result.messages.length ? 'error' : 'info');
      report(t('exports.left_out_title'), result.messages);
    } catch (err) {
      sayMain(t('studstash_live.send_failed', { error: err.message }), 'error');
    }
  });
  return { refresh };
}
