import test from 'node:test';
import assert from 'node:assert/strict';
import * as L from '../js/logic.js';
import { readLink, makeLink, exchange } from '../js/sync.js';

const sub = { id: 's', start: '2026-10', cycle: 'monthly', amount: 500, cur: 'EGP' };

test('months cross the year', () => {
  assert.equal(L.addMonths('2026-12', 1), '2027-01');
  assert.equal(L.addMonths('2026-01', -1), '2025-12');
});
test('due by cycle and range', () => {
  assert.equal(L.isDue(sub, '2026-09'), false);
  assert.equal(L.isDue(sub, '2027-03'), true);
  assert.equal(L.isDue({ ...sub, end: '2026-11' }, '2026-12'), false);
  assert.equal(L.isDue({ ...sub, cycle: 'yearly' }, '2027-10'), true);
  assert.equal(L.isDue({ ...sub, cycle: 'yearly' }, '2027-09'), false);
  assert.equal(L.isDue({ ...sub, cycle: 'once' }, '2026-11'), false);
});
test('arrears skip paid months and the current one', () => {
  assert.deepEqual(L.arrears(sub, (_, m) => m === '2026-11', '2027-01'), ['2026-10', '2026-12']);
});
test('currencies stay separate', () => {
  assert.deepEqual(L.sum([[0.1, 'USD'], [0.2, 'USD'], [5, 'EGP']]), { USD: 0.3, EGP: 5 });
  assert.deepEqual(L.minus({ EGP: 10 }, { EGP: 4, USD: 2 }), { EGP: 6, USD: -2 });
});
test('amounts in Arabic and Latin digits', () => {
  assert.equal(L.parseAmount('١٬٥٠٠٫٥'), 1500.5);
  assert.equal(L.parseAmount('1,500'), 1500);
  for (const bad of ['', '-5', 'abc', '1.234', '1e5']) assert.equal(L.parseAmount(bad), null);
});
test('links: only http(s)', () => {
  assert.equal(L.safeUrl('example.com/a'), 'https://example.com/a');
  assert.equal(L.safeUrl('example.com:8080'), 'https://example.com:8080/');
  for (const bad of ['javascript:alert(1)', 'data:text/html,x', 'ftp://a.com', 'java\nscript:alert(1)', 'hello']) assert.equal(L.safeUrl(bad), '', bad);
});
test('whatsapp numbers', () => {
  assert.equal(L.waNumber('٠١٠١٢٣٤٥٦٧٨'), '201012345678');
  assert.equal(L.waNumber('+966 50 123 4567'), '966501234567');
  assert.equal(L.waNumber('0020 1012345678'), '201012345678');
});

const mk = (c, ...rs) => { const d = L.emptyData(); for (const r of rs) d[c][r.id] = r; return d; };
test('merge: latest wins, either order, deletions included', () => {
  const a = mk('clients', { id: '1', name: 'old', u: 1 }, { id: '2', name: 'x', u: 1 });
  const b = mk('clients', { id: '1', name: 'new', u: 2 }, { id: '2', del: true, u: 5 }, { id: '3', name: 'y', u: 1 });
  assert.equal(L.stable(L.merge(a, b)), L.stable(L.merge(b, a)));
  assert.equal(L.merge(a, b).clients['1'].name, 'new');
  assert.equal(L.merge(a, b).clients['2'].del, true);
});
test('restore revives deleted records without undoing newer edits', () => {
  const now = mk('clients', { id: '1', del: true, u: 9 }, { id: '2', name: 'newer', u: 9 });
  const r = L.restore(now, mk('clients', { id: '1', name: 'back', u: 1 }, { id: '2', name: 'older', u: 1 }), 5);
  assert.equal(r.clients['1'].name, 'back');
  assert.equal(r.clients['2'].name, 'newer');
});
test('clean rejects other files and drops broken records', () => {
  assert.throws(() => L.clean({ hello: 1 }));
  const d = L.emptyData(); d.subs.x = { id: 'x', u: 1, start: 'junk', amount: 1 };
  assert.deepEqual(L.clean(d).subs, {});
});

const URL_ = 'https://script.google.com/macros/s/AKfycbx_0123456789-abcdefghij/exec';
test('links: the web app URL, a shared link, and nothing else', () => {
  assert.equal(readLink(' ' + URL_ + '?x=1 '), URL_);
  assert.equal(readLink(makeLink(URL_, 'https://a.github.io/am/?r=1#/settings')), URL_);
  assert.equal(readLink(URL_.replace('macros', 'a/macros/x-y.com')), URL_.replace('macros', 'a/macros/x-y.com'));
  for (const bad of ['', 'https://evil.com/macros/s/AKfycbx_0123456789-abcdefghij/exec', 'https://script.google.com.evil.com/macros/s/AKfycbx_0123456789-abcdefghij/exec', 'https://a.io/#/link/' + btoa('https://evil.com'), 'https://docs.google.com/spreadsheets/d/1']) assert.equal(readLink(bad), '', bad);
});
test('exchange explains what went wrong', async () => {
  const answer = t => { globalThis.fetch = async () => ({ text: async () => t }); };
  answer(JSON.stringify({ ok: true, data: L.emptyData() }));
  assert.deepEqual(await exchange(URL_, {}), L.emptyData());
  answer('<html>Sign in</html>'); await assert.rejects(exchange(URL_, {}), /access/);
  answer('{"ok":false,"error":"busy"}'); await assert.rejects(exchange(URL_, {}), /slow/);
  answer('{"ok":true,"data":{}}'); await assert.rejects(exchange(URL_, {}), /script/);
});
