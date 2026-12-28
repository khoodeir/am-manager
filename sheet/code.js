/**
 * AM: يربط التطبيق بالشيت ده في الاتجاهين.
 * الصق الملف كله في Extensions > Apps Script، وبعدها Deploy > New deployment > Web app.
 * @OnlyCurrentDoc
 */
const STORE = '_AM', ID = '_id';
const CYCLE = { monthly: 'كل شهر', yearly: 'كل سنة', once: 'مرة واحدة' };
const STATUS = { live: 'شغال', build: 'تحت التنفيذ', watch: 'محتاج متابعة', down: 'واقف' };
const DONE = { true: 'أيوه', false: 'لأ' };
const CURS = ['EGP', 'USD', 'SAR', 'AED', 'EUR'];
const COLLECTIONS = ['accounts', 'clients', 'subs', 'sites', 'followups', 'expenses', 'payments', 'partners', 'settings'];

// [field, header, type]. Columns are found by header, so they can be moved and extra ones added.
const MONEY = [['amount', 'المبلغ', 'money'], ['cur', 'العملة', 'cur']];
const TERM = [['cycle', 'بيتدفع', 'cycle'], ['start', 'من شهر', 'month'], ['end', 'آخر شهر', 'month?']];
const CLIENT = ['clientId', 'المشترك', 'client'], ACCOUNT = ['accountId', 'الأكونت', 'account'];
const TABS = [
  { c: 'accounts', name: 'الأكونتات', need: ['name'], key: ['name'], calc: ['عدد البنود', 'عدد المواقع'], cols: [['name', 'الأكونت', 'text'], ['login', 'اسم الدخول', 'text'], ['url', 'لينك الدخول', 'url']] },
  { c: 'clients', name: 'المشتركين', need: ['name'], key: ['name'], cols: [['name', 'الاسم', 'text'], ['phone', 'التواصل', 'text'], ['note', 'ملاحظات', 'text']] },
  { c: 'subs', name: 'البنود', need: ['clientId', 'item', 'amount'], key: ['clientId', 'item'], calc: ['المستحق في شهر الملخص', 'دفع؟'], cols: [CLIENT, ['item', 'البند', 'text'], ...MONEY, ...TERM, ACCOUNT] },
  { c: 'expenses', name: 'المصروفات', need: ['item', 'amount'], key: ['item', 'note', 'start'], cols: [['item', 'البند', 'text'], ['note', 'التفاصيل', 'text'], ...MONEY, ...TERM, ACCOUNT, CLIENT] },
  { c: 'sites', name: 'المواقع', need: ['name', 'url'], key: ['url'], cols: [['name', 'الموقع', 'text'], ['url', 'اللينك', 'url'], CLIENT, ACCOUNT, ['status', 'الحالة', 'status'], ['renew', 'ميعاد التجديد', 'date?']] },
  { c: 'followups', name: 'المتابعة', need: ['text'], key: ['text', 'date'], cols: [['text', 'المطلوب', 'text'], ['date', 'الميعاد', 'date'], CLIENT, ['done', 'خلصت؟', 'done']] },
  { c: 'partners', name: 'الشركاء', need: ['name', 'pct'], key: ['name', 'start'], cols: [['name', 'الشريك', 'text'], ['pct', 'النسبة %', 'pct'], ['start', 'من شهر', 'month'], ['end', 'آخر شهر', 'month?']] },
  { c: 'payments', name: 'الدفعات', fixed: ['kind', 'clientId', 'item', 'month'], cols: [['kind', 'النوع', 'text'], CLIENT, ['item', 'البند', 'text'], ['month', 'عن شهر', 'month'], ...MONEY, ['at', 'تاريخ الدفع', 'date?']] },
];
const FORMAT = { money: '#,##0.##', pct: 'General', month: 'yyyy-mm', date: 'yyyy-mm-dd' };

function doGet() { return reply({ ok: true, app: 'AM' }); }
function doPost(e) {
  const lock = LockService.getScriptLock();
  if (!lock.tryLock(25000)) return reply({ ok: false, error: 'busy' });
  try {
    const raw = JSON.parse(e.postData.contents);
    if (!raw || raw.v !== 1 || !raw.clients) return reply({ ok: false, error: 'format' });
    return reply({ ok: true, data: sync(SpreadsheetApp.getActiveSpreadsheet(), raw) });
  } catch (x) {
    console.error(x);
    return reply({ ok: false, error: 'script', detail: String(x) });
  } finally { lock.releaseLock(); }
}
const reply = o => ContentService.createTextOutput(JSON.stringify(o)).setMimeType(ContentService.MimeType.JSON);

function sync(ss, incoming) {
  const x = { tz: ss.getSpreadsheetTimeZone(), now: Date.now(), db: {} };
  const saved = readStore(ss), before = JSON.parse(JSON.stringify(saved));
  x.db = saved;
  const tabs = TABS.map(t => openTab(ss, t));

  // 1. What was changed by hand in the sheet since the last sync?
  for (const tab of tabs) for (const row of tab.rows) {
    const old = before[tab.t.c][row.id];
    if (!old || old.del) continue;
    const was = view(tab.t, old, before), patch = {};
    for (const [k, , type] of tab.t.cols) {
      if ((tab.t.fixed || []).includes(k)) continue;
      const s = seen(row.cells[k], type, x.tz);
      if (s === shown(was[k], type, before)) continue;
      const v = parse(s, type, x);
      if (v !== undefined && !(v === '' && (tab.t.need || []).includes(k))) patch[k] = v;
    }
    const next = Object.assign({}, x.db[tab.t.c][row.id], patch);
    if (Object.keys(patch).length && !(next.end && next.end < next.start)) x.db[tab.t.c][row.id] = Object.assign(next, { u: Math.max(x.now, old.u + 1) });
  }

  // 2. Join with what the device sent: the latest edit of each record wins.
  for (const c of COLLECTIONS) for (const [id, r] of Object.entries(incoming[c] || {})) {
    if (!r || r.id !== id || typeof r.u !== 'number') continue;
    const mine = x.db[c][id];
    if (!mine || r.u > mine.u || (r.u === mine.u && stable(r) > stable(mine))) x.db[c][id] = r;
  }

  // 3. Rows typed in the sheet: match a record that has no row yet, or become a new one.
  for (const tab of tabs) {
    const c = tab.t.c, taken = new Set(tab.rows.map(r => r.id).filter(id => x.db[c][id]));
    for (const row of tab.rows) {
      if (row.id && x.db[c][row.id]) continue;
      const rec = adopt(tab.t, row, taken, x);
      if (!rec) { row.keep = true; continue; } // not complete yet: left exactly as typed
      row.newId = rec.id; taken.add(rec.id);
    }
  }

  // 4. Bring every tab up to date, touching only cells that differ.
  for (const tab of tabs) writeTab(tab, x);
  SpreadsheetApp.flush();
  // The store goes last: if anything above failed, the next sync simply does it again.
  writeStore(ss, x.db);
  return Object.assign({ v: 1 }, x.db);
}

function adopt(t, row, taken, x) {
  const s = {}, v = {};
  for (const [k, , type] of t.cols) { s[k] = seen(row.cells[k], type, x.tz); }
  if (t.c === 'payments') return adoptPayment(s, taken, x);
  const live = Object.values(x.db[t.c]).filter(r => !r.del && !taken.has(r.id));
  const type = k => t.cols.find(c => c[0] === k)[2];
  const twin = live.find(r => t.key.every(k => fold(shown(r[k], type(k), x.db)) === fold(s[k])));
  if (twin) return twin;
  for (const k of t.need) if (!s[k]) return null;
  if (t.need.includes('amount') && parse(s.amount, 'money', x) === undefined) return null;
  if (t.need.includes('pct') && parse(s.pct, 'pct', x) === undefined) return null;
  if (t.need.includes('url') && !parse(s.url, 'url', x)) return null;
  for (const [k, , ty] of t.cols) v[k] = s[k] === '' ? undefined : parse(s[k], ty, x);
  const day = dateText(new Date(x.now), 'yyyy-MM-dd', x.tz);
  const rec = { id: row.id || Utilities.getUuid(), u: x.now };
  for (const [k, , ty] of t.cols) rec[k] = v[k] !== undefined ? v[k] : { cur: 'EGP', cycle: t.c === 'expenses' ? 'once' : 'monthly', month: day.slice(0, 7), date: day, status: 'live', done: false }[ty] ?? '';
  if (rec.end && rec.end < rec.start) rec.end = '';
  return x.db[t.c][rec.id] = rec;
}
function adoptPayment(s, taken, x) {
  if (!s.month || !s.item) return null;
  const expense = s.kind === 'مصروف', c = expense ? 'expenses' : 'subs';
  const hits = Object.values(x.db[c]).filter(r => !r.del && fold(r.item) === fold(s.item) && s.month >= r.start
    && (r.cycle !== 'once' || r.start === s.month) && (expense && !s.clientId || fold(shown(r.clientId, 'client', x.db)) === fold(s.clientId)));
  const free = hits.find(r => !taken.has(r.id + ':' + s.month));
  if (!free) return null;
  const id = free.id + ':' + s.month, now = x.db.payments[id];
  if (now && !now.del) return now;
  const amount = s.amount ? parse(s.amount, 'money', x) : free.amount;
  if (amount === undefined) return null;
  return x.db.payments[id] = { id, amount, cur: parse(s.cur, 'cur', x) || free.cur, at: s.at || dateText(new Date(x.now), 'yyyy-MM-dd', x.tz), u: Math.max(x.now, now ? now.u + 1 : 0) };
}

/** A record as its tab shows it; null when it has no place there. */
function view(t, r, db) {
  if (t.c !== 'payments') return r;
  const cut = r.id.lastIndexOf(':'), id = r.id.slice(0, cut), month = r.id.slice(cut + 1);
  const sub = db.subs[id], p = sub && !sub.del ? sub : db.expenses[id];
  if (!p || p.del) return null;
  return { kind: p === sub ? 'اشتراك' : 'مصروف', clientId: p.clientId, item: p.item, month, amount: r.amount, cur: r.cur, at: r.at };
}

/* ---- one cell: record value <-> plain text <-> sheet value ---- */
const base = type => type.replace('?', '');
function shown(v, type, db) {
  switch (base(type)) {
    case 'cycle': return CYCLE[v] || '';
    case 'status': return STATUS[v] || '';
    case 'done': return DONE[!!v];
    case 'client': case 'account': { const r = db[type + 's'][v]; return r && !r.del ? String(r.name).trim() : ''; }
    default: return v === undefined || v === null ? '' : String(v).trim();
  }
}
function seen(cell, type, tz) {
  if (cell === '' || cell === null || cell === undefined) return type === 'done' ? DONE.false : '';
  const b = base(type);
  if (cell instanceof Date) return dateText(cell, b === 'month' ? 'yyyy-MM' : 'yyyy-MM-dd', tz);
  if (typeof cell === 'boolean') return DONE[cell];
  const s = String(cell).trim();
  if (b === 'money') { const n = latin(s).replace(/[,٬،\s]/g, '').replace('٫', '.'); return n !== '' && !isNaN(n) ? String(Number(n)) : s; }
  if (b === 'pct') { // a cell typed as 30% holds 0.3
    const n = Number(latin(s).replace(/[%٪\s]/g, '').replace('٫', '.'));
    return isNaN(n) ? s : String(Math.round((n > 0 && n < 1 ? n * 100 : n) * 100) / 100);
  }
  if (b === 'month' || b === 'date') { const m = /^(\d{4})[-/](\d{1,2})(?:[-/](\d{1,2}))?$/.exec(latin(s)); if (m) return m[1] + '-' + m[2].padStart(2, '0') + (b === 'date' ? '-' + (m[3] || '1').padStart(2, '0') : ''); }
  return s;
}
/** undefined means "not valid here", and the cell goes back to what it was. */
function parse(s, type, x) {
  const pick = map => Object.keys(map).find(k => fold(map[k]) === fold(s));
  switch (type) {
    case 'money': { const n = Number(s); return s !== '' && n >= 0 && n < 1e9 ? Math.round(n * 100) / 100 : undefined; }
    case 'pct': { const n = Number(s); return n >= 1 && n <= 100 ? n : undefined; }
    case 'cur': return CURS.includes(s.toUpperCase()) ? s.toUpperCase() : undefined;
    case 'cycle': return pick(CYCLE);
    case 'status': return pick(STATUS);
    case 'done': { const k = pick(DONE); return k && k === 'true'; }
    case 'month': return /^\d{4}-(0[1-9]|1[0-2])$/.test(s) ? s : undefined;
    case 'month?': return s === '' ? '' : parse(s, 'month', x);
    case 'date': return /^\d{4}-\d{2}-\d{2}$/.test(s) ? s : undefined;
    case 'date?': return s === '' ? '' : parse(s, 'date', x);
    case 'url': { if (!s) return ''; const u = /^[a-z][a-z\d+.-]*:\/\//i.test(s) ? s : 'https://' + s; return /^https?:\/\/[^\s/]+\.[^\s]+$/i.test(u) ? u : undefined; }
    case 'client': case 'account': {
      if (!s) return '';
      const c = type + 's', r = Object.values(x.db[c]).find(r => !r.del && fold(r.name) === fold(s));
      if (r) return r.id;
      const id = Utilities.getUuid();
      x.db[c][id] = { id, name: s, u: x.now };
      return id;
    }
    default: return s;
  }
}
function put(s, type, tz) {
  const b = base(type);
  if (s === '') return '';
  if (b === 'money' || b === 'pct') return Number(s);
  if (b === 'month') return Utilities.parseDate(s + '-01', tz, 'yyyy-MM-dd');
  if (b === 'date') return Utilities.parseDate(s, tz, 'yyyy-MM-dd');
  return s[0] === '=' ? "'" + s : s; // never let a typed name turn into a formula
}
const dateText = (d, f, tz) => Utilities.formatDate(d, tz, f);
const latin = s => String(s).replace(/[٠-٩]/g, d => d.charCodeAt(0) - 0x660);
const fold = s => latin(s || '').toLowerCase().trim().replace(/\s+/g, ' ').replace(/[\u064B-\u0652\u0640]/g, '').replace(/[أإآ]/g, 'ا').replace(/ة/g, 'ه').replace(/ى/g, 'ي').replace(/\/$/, '');
const stable = v => Array.isArray(v) ? '[' + v.map(stable) + ']' : v && typeof v === 'object'
  ? '{' + Object.keys(v).filter(k => v[k] !== undefined).sort().map(k => JSON.stringify(k) + ':' + stable(v[k])) + '}' : JSON.stringify(v);

/* ---- tabs ---- */
function openTab(ss, t) {
  let sh = ss.getSheetByName(t.name);
  if (!sh) { sh = ss.insertSheet(t.name, ss.getSheets().length); sh.setRightToLeft(true); sh.setFrozenRows(1); }
  let width = sh.getLastColumn();
  const heads = width ? sh.getRange(1, 1, 1, width).getValues()[0].map(h => String(h).trim()) : [];
  const at = {}, fresh = !heads.includes(ID);
  for (const [k, head, type] of [...t.cols, [ID, ID, 'text']]) {
    let i = heads.indexOf(head);
    if (i < 0) {
      i = heads.push(head) - 1;
      if (i + 1 > sh.getMaxColumns()) sh.insertColumnsAfter(sh.getMaxColumns(), 1);
      sh.getRange(1, i + 1).setValue(head).setBackground('#16294A').setFontColor('#FFFFFF').setFontWeight('bold').setHorizontalAlignment('right');
      if (head === ID) sh.hideColumns(i + 1);
    }
    at[k] = i;
    if (fresh) sh.getRange(2, i + 1, sh.getMaxRows() - 1, 1).setNumberFormat(FORMAT[base(type)] || '@');
  }
  const last = sh.getLastRow(), rows = [], ids = new Set();
  const all = last > 1 ? sh.getRange(2, 1, last - 1, heads.length).getValues() : [];
  all.forEach((v, i) => {
    const cells = {};
    for (const [k] of t.cols) cells[k] = v[at[k]];
    let id = String(v[at[ID]] || '');
    if (!id && Object.values(cells).every(c => c === '' || c === false)) return;
    if (ids.has(id)) id = ''; // a copied row carries the hidden id along: it is a new one
    if (id) ids.add(id);
    rows.push({ n: i + 2, id, cells, had: String(v[at[ID]] || '') });
  });
  return { t, sh, at, heads, rows };
}
function writeTab({ t, sh, at, heads, rows }, x) {
  const drop = [], placed = new Set();
  for (const row of rows) {
    if (row.keep) { if (row.had && row.had !== row.id) sh.getRange(row.n, at[ID] + 1).setValue(''); continue; }
    const id = row.newId || row.id, r = x.db[t.c][id], v = r && !r.del && view(t, r, x.db);
    if (!v) { drop.push(row.n); continue; }
    placed.add(id);
    for (const [k, , type] of t.cols) {
      const want = shown(v[k], type, x.db);
      if (want !== seen(row.cells[k], type, x.tz)) {
        const cell = sh.getRange(row.n, at[k] + 1);
        if (type === 'pct') cell.setNumberFormat(FORMAT.pct); // or 35 shows as 3500% where 30% was typed
        cell.setValue(put(want, type, x.tz));
      }
    }
    if (row.had !== id) sh.getRange(row.n, at[ID] + 1).setValue(id);
  }
  const add = Object.values(x.db[t.c]).filter(r => !r.del && !placed.has(r.id)).map(r => [r, view(t, r, x.db)]).filter(p => p[1]);
  if (add.length) {
    const from = rows.length ? rows[rows.length - 1].n + 1 : 2, short = from + add.length - 1 - sh.getMaxRows();
    if (short > 0) sh.insertRowsAfter(sh.getMaxRows(), short);
    for (const [k, , type] of t.cols) sh.getRange(from, at[k] + 1, add.length, 1).setValues(add.map(([, v]) => [put(shown(v[k], type, x.db), type, x.tz)]));
    sh.getRange(from, at[ID] + 1, add.length, 1).setValues(add.map(([r]) => [r.id]));
    for (const head of t.calc || []) {
      const c = heads.indexOf(head) + 1;
      if (c && from > 2 && !sh.getRange(from + add.length - 1, c).getFormula()) sh.getRange(from - 1, c).copyTo(sh.getRange(from, c, add.length, 1));
    }
  }
  drop.sort((a, b) => b - a).forEach(n => sh.deleteRow(n));
}

/* ---- hidden copy of every record, used to tell what changed ---- */
function readStore(ss) {
  const db = {}, sh = ss.getSheetByName(STORE);
  for (const c of COLLECTIONS) db[c] = {};
  if (sh && sh.getLastRow()) for (const [c, id, json] of sh.getRange(1, 1, sh.getLastRow(), 3).getValues()) if (db[c]) db[c][id] = JSON.parse(json);
  return db;
}
function writeStore(ss, db) {
  let sh = ss.getSheetByName(STORE);
  if (!sh) { sh = ss.insertSheet(STORE, ss.getSheets().length); sh.hideSheet(); }
  const rows = COLLECTIONS.flatMap(c => Object.values(db[c]).map(r => [c, r.id, JSON.stringify(r)]));
  const had = sh.getLastRow();
  if (rows.length > sh.getMaxRows()) sh.insertRowsAfter(sh.getMaxRows(), rows.length - sh.getMaxRows());
  if (rows.length) sh.getRange(1, 1, rows.length, 3).setNumberFormat('@').setValues(rows);
  if (had > rows.length) sh.getRange(rows.length + 1, 1, had - rows.length, 3).clearContent();
}
