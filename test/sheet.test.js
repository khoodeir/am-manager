// Runs the real sheet/code.js against a small stand-in for Google Sheets.
import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import { readFileSync } from 'node:fs';
import { emptyData, merge, stable } from '../js/logic.js';

class Sheet {
  constructor(name) { this.name = name; this.g = []; this.f = {}; this.fx = {}; this.max = 60; this.cols = 12; this.writes = 0; }
  cell(r, c) { return this.g[r]?.[c] ?? ''; }
  set(r, c, v) {
    assert.ok(r <= this.max && c <= this.cols, `write outside the grid ${r},${c}`);
    this.writes++;
    if (typeof v === 'string') {
      if (v[0] === "'") v = v.slice(1);
      else if (v[0] === '=') { this.fx[r + ',' + c] = v; v = 'FORMULA'; }
      else if (this.f[c] !== '@' && v.trim() !== '' && !isNaN(v)) v = Number(v); // Sheets turns "007" into 7
    }
    (this.g[r] ??= [])[c] = v;
  }
  getLastRow() { let n = 0; this.g.forEach((r, i) => { if (r?.some(v => v !== '' && v !== undefined)) n = i; }); return n; }
  getLastColumn() { return Math.max(0, ...this.g.filter(Boolean).map(r => r.reduce((a, v, i) => v !== '' && v !== undefined ? i : a, 0))); }
  getMaxRows() { return this.max; } getMaxColumns() { return this.cols; }
  insertColumnsAfter(_, n) { this.cols += n; } insertRowsAfter(_, n) { this.max += n; }
  deleteRow(n) { this.g.splice(n, 1); this.max--; this.writes++; }
  setRightToLeft() {} setFrozenRows() {} hideColumns(c) { this.hidden = c; } hideSheet() { this.isHidden = true; }
  getRange(r, c, nr = 1, nc = 1) {
    const s = this, each = f => { for (let i = 0; i < nr; i++) for (let j = 0; j < nc; j++) f(r + i, c + j, i, j); };
    const o = {
      getValues: () => Array.from({ length: nr }, (_, i) => Array.from({ length: nc }, (_, j) => s.cell(r + i, c + j))),
      setValues: v => { assert.equal(v.length, nr); each((a, b, i, j) => s.set(a, b, v[i][j])); return o; },
      setValue: v => { s.set(r, c, v); return o; }, clearContent: () => each((a, b) => s.set(a, b, '')),
      setNumberFormat: f => { for (let j = 0; j < nc; j++) s.f[c + j] = f; return o; },
      getFormula: () => s.fx[r + ',' + c] || '', copyTo: t => t.setValue('=copied'),
    };
    for (const k of ['setBackground', 'setFontColor', 'setFontWeight', 'setHorizontalAlignment']) o[k] = () => o;
    return o;
  }
}
const book = () => {
  const sheets = [];
  const ss = { getSheetByName: n => sheets.find(s => s.name === n) || null, insertSheet: n => { const s = new Sheet(n); sheets.push(s); return s; }, getSheets: () => sheets, getSpreadsheetTimeZone: () => 'UTC' };
  const ctx = vm.createContext({
    console: { error() {} }, Date, LockService: { getScriptLock: () => ({ tryLock: () => true, releaseLock() {} }) },
    SpreadsheetApp: { getActiveSpreadsheet: () => ss, flush() {} },
    ContentService: { MimeType: {}, createTextOutput: t => ({ setMimeType: () => t }) },
    Utilities: {
      getUuid: () => crypto.randomUUID(), parseDate: s => new Date(s + 'T00:00:00Z'),
      formatDate: (d, _, f) => d.toISOString().slice(0, f === 'yyyy-MM' ? 7 : 10),
    },
  });
  vm.runInContext(readFileSync(new URL('../sheet/code.js', import.meta.url), 'utf8'), ctx);
  const post = d => { const r = JSON.parse(ctx.doPost({ postData: { contents: JSON.stringify(d) } })); assert.ok(r.ok, r.detail); return r.data; };
  const tab = n => ss.getSheetByName(n), col = (n, h) => tab(n).g[1].indexOf(h);
  return { post, tab, ss, get: (n, r, h) => tab(n).cell(r, col(n, h)), type: (n, r, o) => { for (const [h, v] of Object.entries(o)) tab(n).set(r, col(n, h), v); }, writes: () => sheets.filter(s => s.name !== '_AM').reduce((a, s) => a + s.writes, 0) };
};
const live = (d, c) => Object.values(d[c]).filter(r => !r.del);
const seed = () => {
  const d = emptyData(), add = (c, r) => { d[c][r.id] = { u: 1, ...r }; };
  add('accounts', { id: 'a', name: 'host@x.com' });
  add('clients', { id: 'c', name: 'أحمد', phone: '01012345678', note: 'سطر\nتاني ' });
  add('clients', { id: 'c2', name: '007', phone: '@insta', note: '=HYPERLINK("http://bad")' });
  add('subs', { id: 's', clientId: 'c', item: 'استضافة', amount: 1500, cur: 'EGP', cycle: 'monthly', start: '2026-11', end: '', accountId: 'a' });
  add('sites', { id: 'w', clientId: 'c', name: 'site', url: 'https://x.com/', accountId: '', status: 'live', renew: '2027-01-05' });
  add('expenses', { id: 'e', item: 'AI', note: 'اشتراك', amount: 615.5, cur: 'EGP', cycle: 'once', start: '2026-12', end: '', clientId: '', accountId: 'a' });
  add('followups', { id: 'f', text: 'اتصل', date: '2026-12-30', clientId: 'c', done: false });
  add('partners', { id: 'p', name: 'محمد', pct: 30, start: '2026-11', end: '' });
  add('payments', { id: 's:2026-12', amount: 1500, cur: 'EGP', at: '2026-12-26' });
  add('payments', { id: 'e:2026-12', amount: 615.5, cur: 'EGP', at: '2026-12-26' });
  return d;
};

test('app data fills the tabs, and a second sync changes nothing', () => {
  const b = book(), d = seed(), out = b.post(d);
  assert.equal(stable(merge(d, out)), stable(d));
  assert.equal(b.get('البنود', 2, 'المشترك'), 'أحمد');
  assert.equal(b.get('المشتركين', 2, 'التواصل'), '01012345678');
  assert.equal(b.get('الدفعات', 2, 'النوع'), 'اشتراك');
  assert.deepEqual(b.tab('المشتركين').fx, {}); // text starting with = stays text
  const n = b.writes(), again = b.post(d);
  assert.equal(b.writes(), n);
  assert.equal(stable(again), stable(out));
});
test('edits typed in the sheet reach the app', () => {
  const b = book(); b.post(seed());
  b.type('البنود', 2, { 'المبلغ': 2000, 'الأكونت': 'أكونت جديد', 'بيتدفع': 'كل سنة' });
  b.type('المشتركين', 2, { 'الاسم': 'أحمد علي' });
  b.type('المتابعة', 2, { 'خلصت؟': 'أيوه' });
  const d = merge(seed(), b.post(seed()));
  assert.equal(d.subs.s.amount, 2000);
  assert.equal(d.subs.s.cycle, 'yearly');
  assert.equal(d.subs.s.clientId, 'c'); // renaming a client doesn't detach its rows
  assert.equal(live(d, 'clients').length, 2);
  assert.equal(d.accounts[d.subs.s.accountId].name, 'أكونت جديد');
  assert.equal(d.followups.f.done, true);
  assert.equal(b.get('البنود', 2, 'المشترك'), 'أحمد علي');
  assert.equal(b.get('الأكونتات', 3, 'الأكونت'), 'أكونت جديد');
});
test('invalid cells go back, unfinished rows stay as typed', () => {
  const b = book(); b.post(seed());
  b.type('البنود', 2, { 'المبلغ': 'abc', 'آخر شهر': new Date('2020-01-01') });
  b.type('البنود', 3, { 'المشترك': 'أحمد', 'البند': 'لسه بكتب' });
  const d = b.post(seed());
  assert.equal(d.subs.s.amount, 1500); assert.equal(d.subs.s.end, '');
  assert.equal(live(d, 'subs').length, 1);
  assert.equal(b.get('البنود', 2, 'المبلغ'), 1500);
  assert.equal(b.get('البنود', 3, 'البند'), 'لسه بكتب');
  b.type('البنود', 3, { 'المبلغ': 300 });
  assert.equal(live(b.post(seed()), 'subs').length, 2);
});
test('new rows, new payments and copied rows become records once', () => {
  const b = book(); b.post(seed());
  b.type('المشتركين', 4, { 'الاسم': 'سارة' });
  b.type('الدفعات', 4, { 'النوع': 'اشتراك', 'المشترك': 'احمد', 'البند': 'استضافه', 'عن شهر': new Date('2026-11-01') });
  b.tab('المواقع').g[3] = [...b.tab('المواقع').g[2]]; // copy and paste, hidden id included
  const d = b.post(seed());
  assert.equal(live(d, 'clients').length, 3);
  assert.equal(d.payments['s:2026-11'].amount, 1500);
  assert.equal(live(d, 'sites').length, 2);
  const again = b.post(d);
  assert.equal(stable(again), stable(d));
});
test('deleting in the app removes the row; a user\'s extra column stays with its row', () => {
  const b = book(), d = seed(); b.post(d);
  const s = b.tab('المشتركين'), x = s.getLastColumn() + 1;
  s.set(1, x, 'خاص'); s.set(2, x, 'للأول'); s.set(3, x, 'للتاني');
  d.clients.c = { id: 'c', del: true, u: 5 }; d.subs.s = { id: 's', del: true, u: 5 }; d.payments['s:2026-12'] = { id: 's:2026-12', del: true, u: 5 };
  b.post(d);
  assert.equal(b.get('المشتركين', 2, 'الاسم'), '007');
  assert.equal(s.cell(2, x), 'للتاني');
  assert.equal(b.tab('البنود').getLastRow(), 1);
  assert.equal(b.tab('الدفعات').getLastRow(), 2);
});
test('the rows already in the sheet are matched, not duplicated', () => {
  const b = book(), first = book(); first.post(seed());
  for (const n of ['المشتركين', 'البنود', 'المواقع', 'المصروفات', 'الأكونتات', 'الدفعات', 'المتابعة', 'الشركاء']) {
    const s = b.ss.insertSheet(n), src = first.tab(n), id = src.g[1].indexOf('_id');
    src.g.forEach((r, i) => r?.forEach((v, c) => { if (c && c !== id && v !== '') (s.g[i] ??= [])[c] = v; }));
  }
  const d = seed(), out = b.post(d);
  assert.equal(stable(merge(d, out)), stable(d));
  for (const c of ['clients', 'subs', 'sites', 'expenses', 'accounts', 'payments', 'followups', 'partners']) assert.equal(live(out, c).length, live(d, c).length, c);
});
test('a failure half way does not turn app edits into sheet edits', () => {
  const b = book(), d = seed(); b.post(d);
  d.subs.s = { ...d.subs.s, amount: 1800, u: 50 };
  const real = b.ss.getSheetByName; let n = 0;
  b.ss.getSheetByName = k => { if (k === '_AM' && n++) throw new Error('quota'); return real(k); };
  assert.throws(() => b.post(d));
  b.ss.getSheetByName = real;
  d.subs.s = { ...d.subs.s, amount: 1900, u: Date.now() + 1000 };
  assert.equal(b.post(d).subs.s.amount, 1900);
});
test('two devices agree through the sheet', () => {
  const b = book(); let p = seed(), q = emptyData();
  q.clients.z = { id: 'z', name: 'جديد', phone: '', note: '', u: 3 };
  p = merge(p, b.post(p)); q = merge(q, b.post(q)); p = merge(p, b.post(p));
  assert.equal(stable(p), stable(q));
});
test('partners: typed, edited and written with % or without', () => {
  const b = book(); b.post(seed());
  assert.equal(b.get('الشركاء', 2, 'النسبة %'), 30);
  b.type('الشركاء', 2, { 'النسبة %': 0.35 }); // what Sheets stores for 35%
  b.type('الشركاء', 3, { 'الشريك': 'سارة', 'النسبة %': '20%', 'من شهر': new Date('2026-12-01') });
  b.type('الشركاء', 4, { 'الشريك': 'غلط', 'النسبة %': 150 });
  const d = b.post(seed());
  assert.equal(d.partners.p.pct, 35);
  assert.deepEqual(live(d, 'partners').map(p => [p.name, p.pct, p.start]), [['محمد', 35, '2026-11'], ['سارة', 20, '2026-12']]);
  assert.equal(b.get('الشركاء', 4, 'الشريك'), 'غلط');
  assert.equal(stable(b.post(d)), stable(d));
  b.type('الشركاء', 2, { 'النسبة %': 0 });
  assert.equal(b.post(d).partners.p.pct, 35);
});
