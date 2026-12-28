// Pure rules: months, dues, money, merging. No DOM, no storage.
export const COLLECTIONS = ['accounts', 'clients', 'subs', 'sites', 'followups', 'expenses', 'payments', 'partners', 'settings'];

const pad = n => String(n).padStart(2, '0');
export const monthOf = d => `${d.getFullYear()}-${pad(d.getMonth() + 1)}`;
export const dayOf = d => `${monthOf(d)}-${pad(d.getDate())}`;
export const addMonths = (m, n) => {
  const [y, mo] = m.split('-').map(Number);
  return monthOf(new Date(y, mo - 1 + n, 1));
};

/** Is a subscription or expense due in month m ("YYYY-MM")? */
export const isDue = (r, m) => {
  if (m < r.start || (r.end && m > r.end)) return false;
  if (r.cycle === 'once') return m === r.start;
  if (r.cycle === 'yearly') return m.slice(5) === r.start.slice(5);
  return true;
};

export const payId = (id, m) => `${id}:${m}`;

/** Unpaid due months strictly before `before`. */
export const arrears = (r, isPaid, before) => {
  const out = [];
  for (let m = r.start; m < before && out.length < 600; m = addMonths(m, 1)) {
    if (isDue(r, m) && !isPaid(r.id, m)) out.push(m);
  }
  return out;
};

/** Money is kept per currency; different currencies are never added together. */
export const sum = rows => {
  const t = {};
  for (const [amount, cur] of rows) t[cur] = Math.round(((t[cur] || 0) + amount) * 100) / 100;
  return t;
};
export const minus = (a, b) => sum([...Object.entries(a), ...Object.entries(b).map(([c, n]) => [c, -n])].map(([c, n]) => [n, c]));

/** A partner's share holds from `start` to `end`; a changed rate is a new record from its own month. */
export const inTerm = (p, m) => m >= p.start && (!p.end || m <= p.end);
/** What each partner takes from a month's net, and what stays. A loss is shared too. */
export const split = (net, partners, m) => {
  const rows = partners.filter(p => inTerm(p, m)).map(p => ({ p, t: sum(Object.entries(net).map(([c, n]) => [n * p.pct / 100, c])) }));
  return { rows, rest: rows.reduce((a, r) => minus(a, r.t), net) };
};
/** First month where the shares pass 100%, or null. The total only ever rises in a month where someone starts. */
export const overLimit = partners => partners.map(p => p.start).sort()
  .find(m => partners.reduce((a, p) => a + (inTerm(p, m) ? p.pct : 0), 0) > 100.001) || null;
/** Records to save after an edit: a new rate from a later month closes the old one the month before. */
export const setRate = (old, next, from, id) => old.pct === next.pct || from <= next.start ? [next]
  : [{ ...next, pct: old.pct, end: addMonths(from, -1) }, { ...next, id, start: from }];

export const toLatin = s => String(s)
  .replace(/[٠-٩]/g, d => d.charCodeAt(0) - 0x660)
  .replace(/[۰-۹]/g, d => d.charCodeAt(0) - 0x6f0);
/** Accepts "1,500", "١٥٠٠", "١٬٥٠٠٫٥". Returns null when it isn't a valid amount. */
export const parseAmount = s => {
  const t = toLatin(s).replace(/[,٬،\s]/g, '').replace('٫', '.');
  return /^\d{1,9}(\.\d{1,2})?$/.test(t) ? Number(t) : null;
};

/** Only http(s) links are ever opened. Returns '' for anything else. */
export const safeUrl = s => {
  let t = String(s || '').trim();
  if (!t) return '';
  if (!/^[a-z][a-z\d+.-]*:\/\//i.test(t)) {
    if (/^(javascript|data|vbscript|file|mailto|tel):/i.test(t)) return '';
    t = 'https://' + t;
  }
  try {
    const u = new URL(t);
    return /^https?:$/.test(u.protocol) && (u.hostname.includes('.') || u.hostname === 'localhost') ? u.href : '';
  } catch { return ''; }
};

/** wa.me needs the country code; local Egyptian mobiles (01…) get 20. */
export const waNumber = p => {
  let d = toLatin(p || '').replace(/[^\d+]/g, '');
  if (d.startsWith('+')) d = d.slice(1);
  else if (d.startsWith('00')) d = d.slice(2);
  else if (/^01\d{9}$/.test(d)) d = '2' + d;
  return d.replace(/\D/g, '');
};

export const fold = s => toLatin(s || '').toLowerCase()
  .replace(/[\u064B-\u0652\u0640]/g, '').replace(/[أإآ]/g, 'ا').replace(/ة/g, 'ه').replace(/ى/g, 'ي');

export const emptyData = () => ({ v: 1, ...Object.fromEntries(COLLECTIONS.map(c => [c, {}])) });

const isObj = x => x && typeof x === 'object' && !Array.isArray(x);
const MONTH = /^\d{4}-(0[1-9]|1[0-2])$/;
const validRecord = (c, r, id) => {
  if (!isObj(r) || r.id !== id || !Number.isFinite(r.u)) return false;
  if (r.del) return true;
  if (c === 'subs' || c === 'expenses') return MONTH.test(r.start) && (!r.end || MONTH.test(r.end)) && Number.isFinite(r.amount);
  if (c === 'partners') return typeof r.name === 'string' && MONTH.test(r.start) && (!r.end || MONTH.test(r.end)) && r.pct > 0 && r.pct <= 100;
  if (c === 'payments') return Number.isFinite(r.amount);
  return true;
};
/** Keep only well-formed records from a file or the cloud. Throws if it isn't our format. */
export const clean = raw => {
  if (!isObj(raw) || raw.v !== 1 || !isObj(raw.clients)) throw new Error('bad-format');
  const out = emptyData();
  for (const c of COLLECTIONS) {
    for (const [id, r] of Object.entries(isObj(raw[c]) ? raw[c] : {})) if (validRecord(c, r, id)) out[c][id] = r;
  }
  return out;
};

/** Stable text: same data gives the same string whatever the key order. */
export const stable = x => Array.isArray(x) ? `[${x.map(stable)}]`
  : isObj(x) ? `{${Object.keys(x).filter(k => x[k] !== undefined).sort().map(k => JSON.stringify(k) + ':' + stable(x[k]))}}`
    : JSON.stringify(x);

/** Record by record, the latest edit wins; both devices reach the same answer. */
export const merge = (a, b) => {
  const out = emptyData();
  for (const c of COLLECTIONS) {
    Object.assign(out[c], a[c]);
    for (const [id, r] of Object.entries(b[c])) {
      const mine = out[c][id];
      if (!mine || r.u > mine.u || (r.u === mine.u && stable(r) > stable(mine))) out[c][id] = r;
    }
  }
  return out;
};

const KEYS = { // in this order: later ones refer to earlier ones
  accounts: r => [r.name], clients: r => [r.name], subs: r => [r.clientId, r.item], expenses: r => [r.item, r.note, r.start],
  sites: r => [safeUrl(r.url)], followups: r => [r.text, r.date], partners: r => [r.name, r.start],
};
/** The same thing entered separately in two places has two ids. Gives mine the ids theirs already uses. */
export const align = (mine, theirs) => {
  const ids = {}, ref = r => { const o = { ...r }; for (const k of ['clientId', 'accountId']) if (ids[o[k]]) o[k] = ids[o[k]]; return o; };
  const out = { ...mine }, key = (c, r) => KEYS[c](r).map(v => fold(v).trim()).join('\n');
  for (const c of Object.keys(KEYS)) {
    out[c] = {};
    const free = Object.values(theirs[c]).filter(r => !r.del && !mine[c][r.id]);
    for (const r of Object.values(mine[c]).map(ref)) {
      const i = r.del || theirs[c][r.id] ? -1 : free.findIndex(t => key(c, t) === key(c, r));
      if (i >= 0) { const [t] = free.splice(i, 1); ids[r.id] = t.id; r.id = t.id; }
      out[c][r.id] = r;
    }
  }
  out.payments = {};
  for (const p of Object.values(mine.payments)) {
    const [id, m] = p.id.split(':'), to = payId(ids[id] || id, m);
    out.payments[to] = { ...p, id: to };
  }
  return out;
};

/** Restoring a backup also brings back records deleted since it was taken. */
export const restore = (current, backup, now) => {
  const revived = emptyData();
  for (const c of COLLECTIONS) for (const [id, r] of Object.entries(backup[c])) {
    if (r.del) continue;
    const mine = current[c][id];
    revived[c][id] = mine?.del ? { ...r, u: Math.max(now, mine.u + 1) } : r;
  }
  return merge(current, revived);
};
