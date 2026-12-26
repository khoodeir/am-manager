import { emptyData, clean, merge, restore, align, payId } from './logic.js';

// Keys are prefixed because every site under the same github.io name shares storage.
const KEY = 'am-manager:data';
let data = emptyData();
const listeners = new Set();
export const onChange = f => listeners.add(f);
const emit = local => listeners.forEach(f => f(local));

export const loadError = (() => {
  const raw = localStorage.getItem(KEY);
  if (!raw) return false;
  try { data = clean(JSON.parse(raw)); return false; }
  catch { localStorage.setItem(KEY + ':damaged', raw); return true; }
})();

const save = next => {
  localStorage.setItem(KEY, JSON.stringify(next)); // throws when full: memory then stays as it was
  data = next;
};
addEventListener('storage', e => {
  if (e.key === KEY && e.newValue) { try { data = clean(JSON.parse(e.newValue)); emit(false); } catch { /* keep ours */ } }
});

export const snapshot = () => data;
export const get = (c, id) => { const r = data[c][id]; return r && !r.del ? r : null; };
export const all = c => Object.values(data[c]).filter(r => !r.del);
export const uid = () => crypto.randomUUID();

/** Apply several writes as one save. ops: [collection, record | {id, del:true}] */
export const commit = ops => {
  const next = { ...data };
  for (const [c, rec] of ops) {
    next[c] = { ...next[c] };
    const u = Math.max(Date.now(), (next[c][rec.id]?.u || 0) + 1);
    next[c][rec.id] = rec.del ? { id: rec.id, u, del: true } : { ...rec, u };
  }
  save(next);
  emit(true);
};

export const paid = (id, m) => get('payments', payId(id, m));
export const setPaid = (rec, m, on, at) => commit([['payments', on
  ? { id: payId(rec.id, m), amount: rec.amount, cur: rec.cur, at }
  : { id: payId(rec.id, m), del: true }]]);

export const absorb = remote => { save(merge(data, remote)); emit(false); return data; };
export const importBackup = raw => { save(restore(data, align(clean(raw), data), Date.now())); emit(true); };
/** First meeting with a sheet: what both already have must not appear twice. */
export const join = remote => { save(merge(align(data, remote), remote)); emit(false); };
