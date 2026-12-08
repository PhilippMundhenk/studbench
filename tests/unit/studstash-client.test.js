import { test } from 'node:test';
import assert from 'node:assert/strict';
import { StudstashError, exportUrl, fetchOwnedRows, importUrl, pageOrigin, rowsToCsv, sendMoc, studstashBase, studstashEnabled } from '../../public/js/studstash-client.js';

const BASE = 'http://192.168.1.20:8080/';
const ORIGIN = 'http://192.168.1.30:8123';
const answer = (status, data, raw) => async () => ({ ok: status >= 200 && status < 300, status, json: async () => { if (raw) throw new Error('not json'); return data; } });
const down = async () => { throw new TypeError('Failed to fetch'); };

test('the integration is on only with a safe address and not in the service mode', () => {
  assert.equal(studstashEnabled({ studstashUrl: BASE }), true);
  assert.equal(studstashEnabled({ studstashUrl: '' }), false);
  assert.equal(studstashEnabled({ studstashUrl: 'javascript:alert(1)' }), false);
  assert.equal(studstashEnabled({ studstashUrl: BASE, mode: 'service' }), false);
  assert.equal(studstashEnabled({ studstashUrl: BASE, mode: 'home' }), true);
});

test('the base address always ends in a slash and the endpoints are built from it', () => {
  assert.equal(studstashBase({ studstashUrl: 'http://s.lan:8080' }), 'http://s.lan:8080/');
  assert.equal(studstashBase({ studstashUrl: 'http://s.lan:8080/sub/' }), 'http://s.lan:8080/sub/');
  assert.equal(studstashBase({ studstashUrl: '' }), '');
  assert.equal(exportUrl(BASE), `${BASE}parts-export.php?format=json`);
  assert.equal(exportUrl(BASE, 'location=Kids room'), `${BASE}parts-export.php?format=json&tag=location%3DKids%20room`);
  assert.equal(importUrl(BASE), `${BASE}parts-api.php?action=moc_import`);
  assert.equal(pageOrigin(), '');
});

test('rows become the CSV the file import reads', () => {
  assert.equal(rowsToCsv([{ part: '3001', color: '4', quantity: 2 }]), 'Part,Color,Quantity\n3001,4,2\n');
});

test('the owned parts are read from the JSON export, with the tag in the address', async () => {
  const seen = [];
  const fetchFn = async (url, init) => { seen.push([url, init.headers.Accept]); return answer(200, { ok: true, parts: [{ part: '3001', color: '4', quantity: 2, missing: 0 }, { part: '3023', color: 71, quantity: 'x' }] })(); };
  const rows = await fetchOwnedRows(BASE, { tag: 'a=b', fetchFn });
  assert.deepEqual(rows, [{ part: '3001', color: '4', quantity: 2 }, { part: '3023', color: '71', quantity: 0 }]);
  assert.deepEqual(seen, [[`${BASE}parts-export.php?format=json&tag=a%3Db`, 'application/json']]);
});

test('every way the read can fail has a message in plain words', async () => {
  const cases = [
    [down, 'unreachable', /did not answer at http:\/\/192\.168\.1\.20:8080\/.*add http:\/\/192\.168\.1\.30:8123 to "Addresses that may use Studstash"/],
    [answer(403, { kind: 'origin_denied' }), 'origin_denied', /add http:\/\/192\.168\.1\.30:8123 to "Addresses that may use Studstash"/],
    [answer(403, { kind: 'simple_mode' }), 'simple_mode', /simple mode/],
    [answer(404, null, true), 'old_version', /does not offer the Studbench connection/],
    [answer(200, { ok: true }), 'old_version', /not with a parts list/],
    [answer(200, { ok: true, parts: [] }), 'empty', /no parts yet/],
    [answer(500, { error: 'boom' }), 'error', /error \(boom\)/],
    [answer(502, null, true), 'error', /answered with an error\. Try again/],
  ];
  for (const [fetchFn, kind, message] of cases) {
    await assert.rejects(fetchOwnedRows(BASE, { fetchFn, origin: ORIGIN }), (err) => {
      assert.ok(err instanceof StudstashError);
      assert.equal(err.kind, kind);
      assert.match(err.message, message);
      return true;
    });
  }
  await assert.rejects(fetchOwnedRows(BASE, { fetchFn: down }), /add the address of Studbench to/);
  await assert.rejects(fetchOwnedRows(BASE, { tag: 'kids', fetchFn: answer(200, { ok: true, parts: [] }) }), /no parts for the tag "kids"/);
  await assert.rejects(fetchOwnedRows(BASE, { fetchFn: answer(403, { kind: 'origin_denied' }) }), /add the address of Studbench to/);
});

test('the parts list is posted as a form with the token in a header', async () => {
  let call;
  const fetchFn = async (url, init) => { call = { url, init }; return answer(200, { ok: true, slug: 'tower' })(); };
  const slug = await sendMoc(BASE, { csv: 'Part,Color,Quantity\n3001,4,2\n', fileName: 'Tower-parts.csv', name: 'Tower', token: 'tok', fetchFn });
  assert.equal(slug, 'tower');
  assert.equal(call.url, `${BASE}parts-api.php?action=moc_import`);
  assert.equal(call.init.method, 'POST');
  assert.deepEqual(call.init.headers, { 'X-Studstash': '1', 'X-Studstash-Token': 'tok' });
  assert.equal(call.init.body.get('name'), 'Tower');
  assert.equal(call.init.body.get('source'), 'Studbench');
  assert.equal(call.init.body.get('file').name, 'Tower-parts.csv');
  assert.equal(await call.init.body.get('file').text(), 'Part,Color,Quantity\n3001,4,2\n');
});

test('without a token no token header is sent, and a missing slug falls back to the name', async () => {
  let headers;
  const slug = await sendMoc(BASE, { csv: 'x', fileName: 'x.csv', name: 'Tower', fetchFn: async (url, init) => { headers = init.headers; return answer(200, { ok: true })(); } });
  assert.deepEqual(headers, { 'X-Studstash': '1' });
  assert.equal(slug, 'Tower');
});

test('every way the send can fail has a message in plain words', async () => {
  const args = { csv: 'x', fileName: 'x.csv', name: 'Tower', origin: ORIGIN };
  const cases = [
    [{ fetchFn: down }, 'unreachable', /did not answer/],
    [{ fetchFn: answer(403, { kind: 'origin_denied' }) }, 'origin_denied', /add http:\/\/192\.168\.1\.30:8123/],
    [{ fetchFn: answer(403, { kind: 'simple_mode' }) }, 'simple_mode', /only accepts this with its integration token/],
    [{ fetchFn: answer(403, { kind: 'simple_mode' }), token: 'wrong' }, 'simple_mode', /did not accept the integration token/],
    [{ fetchFn: answer(400, { error: 'Not a Rebrickable CSV' }) }, 'invalid', /refused the parts list: Not a Rebrickable CSV/],
    [{ fetchFn: answer(405, null, true) }, 'old_version', /Update Studstash/],
    [{ fetchFn: answer(500, null, true) }, 'error', /answered with an error/],
  ];
  for (const [extra, kind, message] of cases) {
    await assert.rejects(sendMoc(BASE, { ...args, ...extra }), (err) => {
      assert.equal(err.kind, kind);
      assert.match(err.message, message);
      return true;
    });
  }
});
