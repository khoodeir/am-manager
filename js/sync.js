import { clean, merge, stable } from './logic.js';

const API = 'https://api.github.com/repos/';
const FILE = 'am-data.json';
const b64 = s => { let o = ''; for (const b of new TextEncoder().encode(s)) o += String.fromCharCode(b); return btoa(o); };
const unb64 = s => new TextDecoder().decode(Uint8Array.from(atob(s.replace(/\s/g, '')), c => c.charCodeAt(0)));

const call = async (cfg, path, opt = {}) => {
  let r;
  try {
    r = await fetch(API + cfg.repo + path, {
      cache: 'no-store', ...opt,
      headers: { Authorization: `Bearer ${cfg.token}`, Accept: opt.accept || 'application/vnd.github+json' },
    });
  } catch { throw new Error('offline'); }
  if (r.status === 401) throw new Error('token');
  if (r.status === 403 || r.status === 429) throw new Error('forbidden');
  return r;
};

/** The data must never go to a repository other people can read. */
export const check = async cfg => {
  if (!/^[\w.-]+\/[\w.-]+$/.test(cfg.repo)) throw new Error('repo');
  const r = await call(cfg, '');
  if (!r.ok) throw new Error('repo');
  if ((await r.json()).private !== true) throw new Error('public');
};

export const syncOnce = async (cfg, getLocal, absorb) => {
  for (let i = 0; i < 4; i++) {
    const r = await call(cfg, `/contents/${FILE}`);
    let remote = null, sha;
    if (r.ok) {
      const f = await r.json();
      sha = f.sha;
      const text = f.encoding === 'base64' ? unb64(f.content)
        : await (await call(cfg, `/contents/${FILE}`, { accept: 'application/vnd.github.raw+json' })).text();
      try { remote = clean(JSON.parse(text)); } catch { throw new Error('format'); }
    } else if (r.status !== 404) throw new Error('server');
    if (remote && stable(merge(getLocal(), remote)) !== stable(getLocal())) absorb(remote);
    const local = getLocal();
    if (remote && stable(local) === stable(remote)) return;
    const put = await call(cfg, `/contents/${FILE}`, {
      method: 'PUT', body: JSON.stringify({ message: 'sync', content: b64(JSON.stringify(local)), sha }),
    });
    if (put.ok) return;
    if (put.status === 404) throw new Error('repo');
    if (put.status !== 409 && put.status !== 422) throw new Error('server');
    // someone else wrote first: read again and merge
  }
  throw new Error('server');
};
