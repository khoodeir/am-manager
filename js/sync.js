import { clean } from './logic.js';

const EXEC = /^https:\/\/script\.google\.com\/(?:a\/macros\/[\w.-]+|macros)\/s\/[\w-]{20,}\/exec$/;
const enc = s => btoa(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
const dec = s => { try { return atob(s.replace(/-/g, '+').replace(/_/g, '/')); } catch { return ''; } };

/** Accepts the Web app URL, or the link this app makes for another device. '' when it is neither. */
export const readLink = s => {
  s = String(s || '').trim();
  const m = /#\/link\/([\w-]+)$/.exec(s);
  const url = (m ? dec(m[1]) : s).split(/[?#]/)[0];
  return EXEC.test(url) ? url : '';
};
export const makeLink = (url, base) => `${base.split('#')[0].split('?')[0]}#/link/${enc(url)}`;

/** old: the sheet still runs a script from before partners, which leaves them out. */
export const script = { old: false };

/** Sends everything, gets everything back merged. The sheet's script does the joining. */
export const exchange = async (url, data) => {
  let r, j;
  try {
    // text/plain keeps this a simple request: Apps Script can't answer a preflight.
    r = await fetch(url, { method: 'POST', body: JSON.stringify(data), headers: { 'Content-Type': 'text/plain;charset=utf-8' }, credentials: 'omit', signal: AbortSignal.timeout(45000) });
  } catch (e) {
    throw new Error(e.name === 'TimeoutError' ? 'slow' : globalThis.navigator?.onLine === false ? 'offline' : 'access');
  }
  try { j = JSON.parse(await r.text()); } catch { throw new Error('access'); }
  if (!j.ok) throw new Error(j.error === 'busy' ? 'slow' : 'script');
  script.old = !j.data?.partners;
  try { return clean(j.data); } catch { throw new Error('script'); }
};
