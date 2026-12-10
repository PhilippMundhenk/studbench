import { test } from 'node:test';
import assert from 'node:assert/strict';
import { fitBox, grid, makeInstructionsPdf, pdfText } from '../../public/js/instructions-pdf.js';

// a stand-in for jsPDF that records what is drawn
class FakePdf {
  constructor(options) {
    this.options = options;
    this.pages = [[]];
  }
  log(...call) { this.pages.at(-1).push(call); }
  setProperties(p) { this.properties = p; }
  setFontSize() {}
  setTextColor() {}
  setDrawColor() {}
  roundedRect(...a) { this.log('box', ...a); }
  text(t) { this.log('text', t); }
  addImage(url) { this.log('image', url); }
  addPage() { this.pages.push([]); }
  splitTextToSize(t) { return [t]; }
}

const pic = (url) => ({ url, width: 200, height: 100 });
const texts = (page) => page.filter((c) => c[0] === 'text').map((c) => c[1]);

test('text is limited to what the standard fonts show', () => {
  assert.equal(pdfText('Brick 2 x 4 · Ré'), 'Brick 2 x 4 · Ré');
  assert.equal(pdfText('Haus \u{1F3E0}'), 'Haus ??');
  assert.equal(pdfText(null), '');
});

test('pictures keep their aspect inside the area; cells go in rows', () => {
  assert.deepEqual(fitBox(200, 100, { x: 0, y: 0, w: 100, h: 100 }), { x: 0, y: 25, w: 100, h: 50 });
  assert.deepEqual(fitBox(100, 200, { x: 10, y: 0, w: 100, h: 100 }), { x: 35, y: 0, w: 50, h: 100 });
  assert.deepEqual(grid(3, 2, { width: 10, height: 20 }), [{ x: 0, y: 0 }, { x: 10, y: 0 }, { x: 0, y: 20 }]);
});

test('the booklet: a cover, a page per step with its parts, the parts list', () => {
  const item = (count, name, picture = pic('p')) => ({ count, name, picture });
  const doc = makeInstructionsPdf(FakePdf, {
    title: 'Tower', author: 'Ann', cover: pic('cover'),
    steps: [{ picture: pic('s1'), items: [item(2, 'Brick 2 x 4, Red')] }, { picture: pic('s2'), items: [item(1, 'Plate, Blue', null)] }],
    parts: [item(2, 'Brick 2 x 4, Red'), item(1, 'Plate, Blue', null)],
  });
  assert.equal(doc.options.orientation, 'landscape');
  assert.equal(doc.properties.title, 'Tower');
  assert.equal(doc.pages.length, 4);
  assert.ok(texts(doc.pages[0]).includes('by Ann · 3 parts in 2 steps'));
  assert.ok(doc.pages[0].some((c) => c[0] === 'image' && c[1] === 'cover'));
  assert.ok(texts(doc.pages[1]).includes('Step 1 of 2'));
  assert.ok(texts(doc.pages[1]).includes('2x'));
  assert.deepEqual(doc.pages[2].filter((c) => c[0] === 'image').map((c) => c[1]), ['s2']);
  assert.ok(texts(doc.pages[3]).includes('Parts list'));
  assert.ok(texts(doc.pages[3]).includes('4'));
});

test('somebody else\'s model: the author, the licence and "modified" are on the cover (#149)', () => {
  const book = { title: 'Garage', author: 'Ann Builder', cover: pic('cover'), steps: [], parts: [{ count: 2, name: 'Brick', picture: null }] };
  const licence = 'Licensed under CC BY 4.0 : see CAreadme.txt';
  const changed = texts(makeInstructionsPdf(FakePdf, { ...book, licence, modified: true }).pages[0]);
  assert.ok(changed.includes('by Ann Builder · 2 parts in 0 steps'));
  assert.ok(changed.includes(`Model licence: ${licence}. Modified with Studbench.`));
  const same = texts(makeInstructionsPdf(FakePdf, { ...book, licence, modified: false }).pages[0]);
  assert.ok(same.includes(`Model licence: ${licence}.`));
  assert.ok(texts(makeInstructionsPdf(FakePdf, { ...book, licence: '', modified: true }).pages[0]).includes('Modified with Studbench.'));
  assert.equal(texts(makeInstructionsPdf(FakePdf, book).pages[0]).some((line) => /licence|Modified/.test(line)), false);
});

test('a long parts list goes on to more pages; an empty model still has its pages', () => {
  const parts = Array.from({ length: 50 }, (_, i) => ({ count: 1, name: `Part ${i}`, picture: null }));
  const doc = makeInstructionsPdf(FakePdf, { title: '', author: '', cover: null, steps: [], parts });
  assert.equal(doc.pages.length, 3);
  assert.ok(texts(doc.pages[0]).includes('Untitled model'));
  assert.ok(texts(doc.pages[0]).includes('50 parts in 0 steps'));
  assert.ok(texts(doc.pages[2]).includes('Parts list (continued)'));
  const empty = makeInstructionsPdf(FakePdf, { title: 'x', author: '', cover: null, steps: [], parts: [] });
  assert.equal(empty.pages.length, 2);
  assert.ok(texts(empty.pages[0]).includes('0 parts in 0 steps'));
  assert.ok(texts(makeInstructionsPdf(FakePdf, { title: 'x', author: '', cover: null, steps: [], parts: [{ count: 1, name: 'a', picture: null }] }).pages[0]).includes('1 part in 0 steps'));
});
