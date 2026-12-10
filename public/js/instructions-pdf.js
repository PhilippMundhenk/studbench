// Building instructions as a PDF (#44), made in the browser with jsPDF (MIT, vendored in
// public/vendor/jspdf/, loaded only when a PDF is made). The page layout follows the usual
// instruction booklet (ideas from LPub3D, no code): a cover with the whole model, one page per
// step with the step number, a box with the parts of the step and the model as it is after the
// step, then the parts list of the whole model. A4 landscape, sizes in millimetres.

import { t } from './i18n.js';

export const PAGE = { width: 297, height: 210, margin: 12 };
const CELL = { width: 24, height: 28, picture: 18 }; // a part in a step's parts box
const LIST = { width: 34, height: 40, picture: 22 }; // a part in the parts list

/** Text the PDF's standard fonts can show (Latin-1); anything else becomes "?". */
export const pdfText = (text) => String(text ?? '').replace(/[^\x20-\x7e\xa0-\xff]/g, '?');

/** The largest box of the picture's aspect inside `area`, centred: { x, y, w, h }. */
export function fitBox(width, height, area) {
  const scale = Math.min(area.w / Math.max(1, width), area.h / Math.max(1, height));
  const w = width * scale;
  const h = height * scale;
  return { x: area.x + (area.w - w) / 2, y: area.y + (area.h - h) / 2, w, h };
}

/** Places `count` cells of `cell` size in rows of at most `perRow`: [{ x, y }] relative to the grid. */
export function grid(count, perRow, cell) {
  return Array.from({ length: count }, (_, i) => ({ x: (i % perRow) * cell.width, y: Math.floor(i / perRow) * cell.height }));
}

let loading = null;
/** Loads the vendored jsPDF once (a classic script, as its UMD build expects) and returns its constructor. */
export function loadJsPdf(doc = document) {
  loading ??= new Promise((done, fail) => {
    const script = Object.assign(doc.createElement('script'), { src: new URL('../vendor/jspdf/jspdf.umd.min.js', import.meta.url).href });
    script.addEventListener('load', () => done(globalThis.jspdf.jsPDF));
    script.addEventListener('error', () => {
      loading = null;
      fail(new Error(t('instructions_pdf.load_failed')));
    });
    doc.head.append(script);
  });
  return loading;
}

/**
 * The PDF document. `book`: { title, author, licence, modified, cover: picture, steps: [{ picture, items }],
 * parts: items } where a picture is { url, width, height } (a PNG data URL) and an item is
 * { picture | null, count, name }. `licence` and `modified` are for a model somebody else made (#149):
 * its licence line and whether it was changed here are printed on the cover.
 */
export function makeInstructionsPdf(JsPdf, book) {
  const doc = new JsPdf({ orientation: 'landscape', unit: 'mm', format: 'a4' });
  const { width, height, margin } = PAGE;
  doc.setProperties({ title: pdfText(book.title), author: pdfText(book.author), creator: 'Studbench' });
  let page = 1;
  const footer = () => {
    doc.setFontSize(7);
    doc.setTextColor(90);
    doc.text(pdfText(t('instructions_pdf.footer')), margin, height - 6);
    doc.text(String(page), width - margin, height - 6, { align: 'right' });
    doc.setTextColor(0);
  };
  const newPage = () => {
    footer();
    doc.addPage();
    page += 1;
  };
  const image = (picture, area) => {
    const box = fitBox(picture.width, picture.height, area);
    doc.addImage(picture.url, 'PNG', box.x, box.y, box.w, box.h);
  };

  // cover
  doc.setFontSize(26);
  doc.text(pdfText(book.title || t('instructions_pdf.untitled')), margin, margin + 12);
  doc.setFontSize(12);
  const pieces = book.parts.reduce((sum, item) => sum + item.count, 0);
  const steps = book.steps.length;
  const by = book.author ? t('instructions_pdf.by_author', { author: book.author }) : '';
  const summary = `instructions_pdf.summary_${pieces === 1 ? 'one' : 'other'}_${steps === 1 ? 'one' : 'other'}`;
  doc.text(pdfText(t(summary, { by, pieces, steps })), margin, margin + 20);
  const credit = [book.licence ? t('instructions_pdf.model_licence', { licence: book.licence }) : '', book.modified ? t('instructions_pdf.model_modified') : ''].filter(Boolean).join(' ');
  if (credit) {
    doc.setFontSize(9);
    doc.text(pdfText(credit), margin, margin + 26);
  }
  const top = margin + (credit ? 30 : 26);
  if (book.cover) image(book.cover, { x: margin, y: top, w: width - 2 * margin, h: height - margin - top - 10 });

  // one page per step
  book.steps.forEach((step, i) => {
    newPage();
    doc.setFontSize(28);
    doc.text(`${i + 1}`, margin, margin + 10);
    doc.setFontSize(9);
    doc.text(t('instructions_pdf.step_of', { n: i + 1, total: steps }), margin + 16, margin + 9);
    const perRow = Math.min(8, Math.max(1, step.items.length));
    const cells = grid(step.items.length, perRow, CELL);
    const box = { x: margin, y: margin + 15, w: perRow * CELL.width + 4, h: Math.ceil(step.items.length / perRow) * CELL.height + 4 };
    doc.setDrawColor(150);
    doc.roundedRect(box.x, box.y, box.w, box.h, 2, 2);
    step.items.forEach((item, n) => {
      const x = box.x + 2 + cells[n].x;
      const y = box.y + 2 + cells[n].y;
      if (item.picture) image(item.picture, { x: x + (CELL.width - CELL.picture) / 2, y, w: CELL.picture, h: CELL.picture });
      doc.setFontSize(10);
      doc.text(`${item.count}x`, x + CELL.width / 2, y + CELL.picture + 6, { align: 'center' });
    });
    const top = box.y + box.h + 4;
    if (step.picture) image(step.picture, { x: margin, y: top, w: width - 2 * margin, h: height - top - margin - 2 });
  });

  // parts list
  const perRow = Math.floor((width - 2 * margin) / LIST.width);
  const perPage = perRow * Math.floor((height - 2 * margin - 22) / LIST.height);
  let start = 0;
  do {
    newPage();
    doc.setFontSize(18);
    doc.text(start ? t('instructions_pdf.parts_list_continued') : t('instructions_pdf.parts_list'), margin, margin + 8);
    const items = book.parts.slice(start, start + perPage);
    const cells = grid(items.length, perRow, LIST);
    items.forEach((item, n) => {
      const x = margin + cells[n].x;
      const y = margin + 14 + cells[n].y;
      if (item.picture) image(item.picture, { x: x + (LIST.width - LIST.picture) / 2, y, w: LIST.picture, h: LIST.picture });
      doc.setFontSize(10);
      doc.text(`${item.count}x`, x + 2, y + LIST.picture + 4);
      doc.setFontSize(7);
      doc.text(doc.splitTextToSize(pdfText(item.name), LIST.width - 3).slice(0, 2), x + 2, y + LIST.picture + 8);
    });
    start += perPage;
  } while (start < book.parts.length);
  footer();
  return doc;
}
