import test from 'node:test';
import assert from 'node:assert/strict';
import * as L from '../js/logic.js';
import { readLink, makeLink, exchange, script } from '../js/sync.js';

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

test('the same data under other ids is recognised, with its links and payments', () => {
  const make = (p, u) => { const d = L.emptyData(), add = (c, r) => { d[c][r.id] = { u, ...r }; };
    add('accounts', { id: p + 'a', name: 'x@y.com' }); add('clients', { id: p + 'c', name: 'أحمد' });
    add('subs', { id: p + 's', clientId: p + 'c', item: 'استضافة', accountId: p + 'a', amount: 5, start: '2026-12' });
    add('sites', { id: p + 'w', clientId: p + 'c', url: 'https://x.com/' }); add('expenses', { id: p + 'e', item: 'AI', note: '', amount: 1, start: '2026-12' });
    add('followups', { id: p + 'f', text: 't', date: '2026-12-01', clientId: p + 'c' }); add('payments', { id: p + 'e:2026-12', amount: 1 }); return d; };
  const mine = make('m', 1), theirs = make('t', 2);
  mine.payments['ms:2026-12'] = { id: 'ms:2026-12', amount: 5, u: 1 };
  mine.clients.new = { id: 'new', name: 'سارة', u: 1 }; mine.clients.twin = { id: 'twin', name: 'أحمد', u: 1 };
  const out = L.merge(L.align(mine, theirs), theirs);
  assert.deepEqual(Object.keys(out.clients).sort(), ['new', 'tc', 'twin']); // a second person with the same name is kept
  for (const c of ['accounts', 'subs', 'sites', 'expenses', 'followups']) assert.equal(Object.keys(out[c]).length, 1, c);
  assert.deepEqual(Object.keys(out.payments).sort(), ['te:2026-12', 'ts:2026-12']);
  assert.equal(L.stable(L.align(theirs, theirs)), L.stable(theirs));
});

const mo = { id: 'p', name: 'محمد', pct: 30, start: '2026-10', end: '', u: 1 };
test('partners share the net, per currency, losses included', () => {
  const r = L.split({ EGP: 6000, USD: -10 }, [mo, { ...mo, id: 'q', pct: 12.5 }], '2026-10');
  assert.deepEqual(r.rows.map(x => x.t), [{ EGP: 1800, USD: -3 }, { EGP: 750, USD: -1.25 }]);
  assert.deepEqual(r.rest, { EGP: 3450, USD: -5.75 });
  assert.deepEqual(L.split({ EGP: 0.05 }, [{ ...mo, pct: 33.33 }], '2026-10').rest, { EGP: 0.03 });
});
test('a partner counts only between the first and last month', () => {
  const n = (p, m) => L.split({ EGP: 100 }, [p], m).rows.length;
  assert.equal(n(mo, '2026-09'), 0); assert.equal(n(mo, '2027-05'), 1);
  assert.equal(n({ ...mo, end: '2026-11' }, '2026-11'), 1); assert.equal(n({ ...mo, end: '2026-11' }, '2026-12'), 0);
});
test('shares never pass 100% in any month', () => {
  assert.equal(L.overLimit([mo, { ...mo, id: 'q', pct: 70 }]), null);
  assert.equal(L.overLimit([mo, { ...mo, id: 'q', pct: 71, start: '2027-02' }]), '2027-02');
  assert.equal(L.overLimit([{ ...mo, end: '2027-01' }, { ...mo, id: 'q', pct: 90, start: '2027-02' }]), null);
});
test('a new rate leaves earlier months at the old one', () => {
  const out = L.setRate(mo, { ...mo, pct: 40 }, '2027-01', 'n');
  assert.deepEqual(out.map(r => [r.id, r.pct, r.start, r.end]), [['p', 30, '2026-10', '2026-12'], ['n', 40, '2027-01', '']]);
  assert.deepEqual(L.setRate(mo, { ...mo, pct: 40 }, '2026-10', 'n').map(r => [r.id, r.pct]), [['p', 40]]);
  assert.equal(L.setRate(mo, { ...mo, name: 'x' }, '2027-01', 'n').length, 1);
});
test('partners in files: old backups load, broken records are dropped, twins match', () => {
  const old = L.emptyData(); delete old.partners;
  assert.deepEqual(L.clean(old).partners, {});
  const d = L.emptyData(); d.partners = { p: mo, x: { ...mo, id: 'x', pct: 130 }, y: { ...mo, id: 'y', start: '' } };
  assert.deepEqual(Object.keys(L.clean(d).partners), ['p']);
  assert.deepEqual(Object.keys(L.align(mk('partners', { ...mo, id: 'm' }), mk('partners', mo)).partners), ['p']);
});
test('a sheet still on the old script is noticed', async () => {
  const data = L.emptyData(), answer = d => { globalThis.fetch = async () => ({ text: async () => JSON.stringify({ ok: true, data: d }) }); };
  answer(data); await exchange(URL_, {}); assert.equal(script.old, false);
  const { partners, ...rest } = data; answer(rest); await exchange(URL_, {}); assert.equal(script.old, true);
});
