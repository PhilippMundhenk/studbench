// Exports of the model to other tools. "Export parts list for Studstash" (#14): the model's parts,
// counted by part and colour, mapped from LDraw to Rebrickable numbers (id-map.js) and written as
// the CSV Studstash's MOC import reads (moc-export.js). What cannot be mapped is listed in plain
// words, not dropped silently.
import { loadIdMap, mapLdrawToRebrickable } from './id-map.js';
import { mocFileName, mocPartsCsv } from './moc-export.js';
import { t } from './i18n.js';

/**
 * The parts list of a model for Studstash.
 * @param {ReturnType<import('./id-map.js').createIdMap>} map
 * @param {{part: string, colour: number, count: number}[]} inventory from Model.inventory()
 * @param {string} modelName
 * @returns {{csv: string, fileName: string, pieces: number, kinds: number, messages: string[]}}
 */
export function buildPartsExport(map, inventory, modelName) {
  const { parts, messages } = mapLdrawToRebrickable(map, inventory.map((e) => ({ part: e.part, color: e.colour, count: e.count })));
  return {
    csv: mocPartsCsv(parts),
    fileName: mocFileName(modelName),
    pieces: parts.reduce((sum, p) => sum + p.count, 0),
    kinds: new Set(parts.map((p) => `${p.part} ${p.color}`)).size,
    messages,
  };
}

let mapPromise = null;
/** The shipped mapping table, loaded once. */
export function idMap(fetchFn = (...args) => globalThis.fetch(...args)) {
  mapPromise ??= loadIdMap(fetchFn).catch((err) => {
    mapPromise = null;
    throw err;
  });
  return mapPromise;
}

/** Wires the export button; `app.files` (files.js) gives the status line, report and download. */
export function initExports(app, ui) {
  const { say, report, download } = app.files;
  ui.exportList.addEventListener('click', async () => {
    try {
      const model = app.editor.model;
      if (model.size === 0) {
        say(t('exports.no_parts'), 'error');
        return;
      }
      const result = buildPartsExport(await idMap(), model.inventory(), ui.name.value);
      if (result.pieces === 0) {
        say(t('exports.none_written'), 'error');
      } else {
        download(result.csv, result.fileName, 'text/csv');
        // somebody else's model: the CSV has no place for a credit (Studstash and Rebrickable read part lines
        // only), so the message names the author and the licence (#149)
        const origin = app.files.origin;
        const credit = origin ? ` ${t('exports.model_credit', { author: origin.author || t('files.not_stated'), licence: origin.licence || t('files.not_stated') })}` : '';
        say(t(result.messages.length ? 'exports.saved_some_left_out' : 'exports.saved', { name: result.fileName, pieces: result.pieces, kinds: result.kinds }) + credit,
          result.messages.length ? 'error' : 'info');
      }
      report(t('exports.left_out_title'), result.messages);
    } catch (err) {
      say(err.message, 'error');
    }
  });
}
