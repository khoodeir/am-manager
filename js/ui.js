// Rendering helpers: every value put in a template is escaped unless it is itself html``.
class Raw { constructor(s) { this.s = s; } }
const esc = s => String(s).replace(/[&<>"']/g, c => `&#${c.charCodeAt(0)};`);
const out = v => v instanceof Raw ? v.s : Array.isArray(v) ? v.map(out).join('') : v === null || v === undefined || v === false ? '' : esc(v);
export const html = (s, ...v) => new Raw(s.reduce((a, t, i) => a + out(v[i - 1]) + t));
export const put = (el, h) => { el.innerHTML = out(h); };

/** Updates el to match h while keeping the nodes that are already there, so focus, scroll and transitions survive. */
export const morph = (el, h) => { const t = document.createElement('template'); t.innerHTML = out(h); kids(el, t.content); };
const same = (a, b) => a.nodeName === b.nodeName && a.dataset?.node === b.dataset?.node;
const kids = (a, b) => {
  const keyed = new Map([...a.children].filter(n => n.dataset.node).map(n => [n.dataset.node, n]));
  let cur = a.firstChild;
  for (const n of [...b.childNodes]) {
    const m = n.dataset?.node ? keyed.get(n.dataset.node) : cur;
    if (!m || !same(m, n)) { a.insertBefore(n, cur); continue; }
    if (m === cur) cur = cur.nextSibling; else a.insertBefore(m, cur);
    if (m.nodeType !== 1) { if (m.data !== n.data) m.data = n.data; continue; }
    for (const { name } of [...m.attributes]) if (!n.hasAttribute(name)) m.removeAttribute(name);
    for (const { name, value } of n.attributes) if (m.getAttribute(name) !== value) m.setAttribute(name, value);
    kids(m, n);
    if (m.nodeName === 'SELECT') m.value = n.value;
  }
  while (cur) { const x = cur; cur = cur.nextSibling; x.remove(); }
};
export const $ = (q, r = document) => r.querySelector(q);

const I = {
  month: 'M8 2v4M16 2v4M3 10h18M5 4h14a2 2 0 0 1 2 2v13a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2zM9 15.5l2 2 4-4',
  users: 'M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2M13 7a4 4 0 1 1-8 0 4 4 0 0 1 8 0M22 21v-2a4 4 0 0 0-3-3.87M16 3.13a4 4 0 0 1 0 7.75',
  globe: 'M22 12a10 10 0 1 1-20 0 10 10 0 0 1 20 0M2 12h20M12 2a15.3 15.3 0 0 1 4 10 15.3 15.3 0 0 1-4 10 15.3 15.3 0 0 1-4-10 15.3 15.3 0 0 1 4-10',
  wallet: 'M19 7V5a1 1 0 0 0-1-1H5a2 2 0 0 0 0 4h15a1 1 0 0 1 1 1v3M3 6v12a2 2 0 0 0 2 2h15a1 1 0 0 0 1-1v-3M18 12a2 2 0 0 0 0 4h4v-4z',
  pie: 'M21.21 15.89A10 10 0 1 1 8 2.83M22 12A10 10 0 0 0 12 2v10z',
  more: 'M4 6h16M4 12h16M4 18h16', plus: 'M12 5v14M5 12h14', x: 'M18 6 6 18M6 6l12 12', check: 'M20 6 9 17l-5-5',
  back: 'M9 18l6-6-6-6', next: 'M15 18l-6-6 6-6',
  phone: 'M22 16.92v3a2 2 0 0 1-2.18 2 19.8 19.8 0 0 1-8.63-3.07 19.5 19.5 0 0 1-6-6A19.8 19.8 0 0 1 2.12 4.18 2 2 0 0 1 4.11 2h3a2 2 0 0 1 2 1.72c.13.96.36 1.9.7 2.81a2 2 0 0 1-.45 2.11L8.09 9.91a16 16 0 0 0 6 6l1.27-1.27a2 2 0 0 1 2.11-.45c.91.34 1.85.57 2.81.7A2 2 0 0 1 22 16.92z',
  chat: 'M7.9 20A9 9 0 1 0 4 16.1L2 22zM8 12h.01M12 12h.01M16 12h.01',
  open: 'M15 3h6v6M10 14 21 3M18 13v6a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h6',
  copy: 'M10 8h10a2 2 0 0 1 2 2v10a2 2 0 0 1-2 2H10a2 2 0 0 1-2-2V10a2 2 0 0 1 2-2zM4 16a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h10a2 2 0 0 1 2 2',
  edit: 'M12 20h9M16.5 3.5a2.12 2.12 0 0 1 3 3L7 19l-4 1 1-4z',
  key: 'M20 21v-2a4 4 0 0 0-4-4H8a4 4 0 0 0-4 4v2M16 7a4 4 0 1 1-8 0 4 4 0 0 1 8 0',
  bell: 'M6 8a6 6 0 0 1 12 0c0 7 3 9 3 9H3s3-2 3-9M10.3 21a1.94 1.94 0 0 0 3.4 0',
  sheet: 'M5 3h14a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2zM3 9h18M3 15h18M12 9v12',
  gear: 'M4 21v-7M4 10V3M12 21v-9M12 8V3M20 21v-5M20 12V3M1 14h6M9 8h6M17 16h6',
  down: 'M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4M7 10l5 5 5-5M12 15V3', up: 'M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4M17 8l-5-5-5 5M12 3v12',
  cloud: 'M17.5 19H9a7 7 0 1 1 6.71-9h1.79a4.5 4.5 0 1 1 0 9z', search: 'M19 11a8 8 0 1 1-16 0 8 8 0 0 1 16 0M21 21l-4.35-4.35',
};
export const icon = n => html`<svg class="i" viewBox="0 0 24 24" aria-hidden="true"><path d="${I[n]}"/></svg>`;
export const mark = html`<svg class="mark" viewBox="175 168 755 460" role="img" aria-label="AM"><path class="a" d="M175 515 406 168 567 414 721 187 930 515H848L718 303 562 533 405 291 258 515Z"/><path class="b" d="M391 385 551 628H469L351 446Z"/></svg>`;

let timer;
export const toast = (msg, undo) => {
  const t = $('#toast');
  put(t, html`<span>${msg}</span>${undo && html`<button type="button">تراجع</button>`}`);
  if (undo) $('button', t).onclick = () => { t.classList.remove('on'); undo(); };
  t.classList.add('on');
  clearTimeout(timer);
  timer = setTimeout(() => t.classList.remove('on'), undo ? 6000 : 3500);
};

export const openDialog = body => {
  const d = document.createElement('dialog');
  put(d, body);
  document.body.append(d);
  const close = d.close.bind(d);
  d.close = () => {
    if (d.inert) return;
    d.inert = true; // closing: a second tap can't save twice
    const end = () => { if (d.open) close(); d.remove(); };
    if (matchMedia('(prefers-reduced-motion:reduce)').matches) return end();
    d.classList.add('out'); setTimeout(end, 170);
  };
  d.addEventListener('cancel', e => { e.preventDefault(); d.close(); });
  d.addEventListener('close', () => d.remove());
  d.addEventListener('click', e => {
    if (e.target.closest('[data-x]')) return d.close();
    if (e.target !== d || !d.dataset.easy) return; // tapping outside closes only sheets with nothing typed in them
    const b = d.getBoundingClientRect();
    if (e.clientY < b.top || e.clientY > b.bottom || e.clientX < b.left || e.clientX > b.right) d.close();
  });
  d.showModal();
  return d;
};

export const ask = (title, text, yes, calm) => new Promise(res => {
  const d = openDialog(html`<div class="dh"><h2>${title}</h2></div><div class="db"><p>${text}</p></div>
    <div class="df"><button type="button" class="btn ${calm ? 'pri' : 'del'} grow" data-yes>${yes}</button><button type="button" class="btn grow" data-x autofocus>إلغاء</button></div>`);
  let ok = false;
  $('[data-yes]', d).onclick = () => { ok = true; d.close(); res(true); };
  d.dataset.easy = 1;
  d.addEventListener('close', () => res(ok));
});

const field = (f, v) => {
  const id = 'f-' + f.k, at = html`id="${id}" name="${f.k}" aria-describedby="${id}-e"`;
  if (f.type === 'check') return html`<div class="f ck"><label><input type="checkbox" ${at} ${v ? html`checked` : ''}>${f.label}</label></div>`;
  const ltr = ['url', 'tel', 'money', 'secret', 'code'].includes(f.type);
  const ctl = f.type === 'select'
    ? html`<select ${at}>${f.options.map(([o, l]) => html`<option value="${o}" ${o === (v ?? '') ? html`selected` : ''}>${l}</option>`)}</select>`
    : f.type === 'area' ? html`<textarea ${at} maxlength="2000">${v}</textarea>`
      : html`<input ${at} value="${v}" maxlength="500" autocomplete="off" type="${{ tel: 'tel', date: 'date', secret: 'password' }[f.type] || 'text'}"
        inputmode="${{ url: 'url', tel: 'tel', money: 'decimal' }[f.type] || 'text'}" ${ltr ? html`dir="ltr" autocapitalize="off" spellcheck="false"` : ''} placeholder="${f.ph}">`;
  return html`<div class="f ${f.half ? 'half' : ''}"><label for="${id}">${f.label}</label>${ctl}
    ${f.suggest?.length ? html`<div class="sug">${f.suggest.slice(0, 8).map(s => html`<button type="button" data-fill="${id}">${s}</button>`)}</div>` : ''}
    ${f.hint && html`<p class="t3">${f.hint}</p>`}<p class="err" id="${id}-e" hidden></p></div>`;
};

/** A form in a sheet. save(values) returns {field: message} to reject, or nothing to close. */
export const sheet = ({ title, fields, values = {}, save, remove, action = 'حفظ', waiting }) => {
  const d = openDialog(html`<form novalidate><div class="dh"><h2>${title}</h2><button type="button" class="ib" data-x aria-label="إغلاق">${icon('x')}</button></div>
    <div class="db">${fields.map(f => f.node || field(f, values[f.k]))}</div>
    <div class="df"><button class="btn pri">${action}</button>${remove && html`<button type="button" class="btn del" data-rm>حذف</button>`}</div></form>`);
  d.addEventListener('click', e => {
    const b = e.target.closest('[data-fill]');
    if (b) $('#' + b.dataset.fill, d).value = b.textContent;
  });
  if (remove) $('[data-rm]', d).onclick = async () => { if (await remove()) d.close(); };
  let busy = false;
  $('form', d).onsubmit = async e => {
    e.preventDefault();
    if (busy) return;
    busy = true;
    const go = $('.df .pri', d);
    const v = {};
    for (const f of fields) if (f.k) { const el = $('#f-' + f.k, d); v[f.k] = f.type === 'check' ? el.checked : el.value.trim(); }
    let errs = {};
    for (const f of fields) if (f.req && !v[f.k]) errs[f.k] = f.req;
    try { if (!Object.keys(errs).length) { if (waiting) { go.textContent = waiting; go.classList.add('wait'); } errs = await save(v) || {}; } }
    catch (x) { console.error(x); toast('الحفظ مانفعش. مساحة التخزين في المتصفح ممكن تكون مليانة.'); busy = false; go.classList.remove('wait'); return; }
    const bad = Object.keys(errs);
    if (!bad.length) return d.close();
    busy = false; go.textContent = action; go.classList.remove('wait');
    for (const f of fields) if (f.k && f.type !== 'check') {
      const p = $(`#f-${f.k}-e`, d);
      p.hidden = !errs[f.k]; p.textContent = errs[f.k] || '';
      $('#f-' + f.k, d).setAttribute('aria-invalid', !!errs[f.k]);
    }
    $('#f-' + bad[0], d).focus();
  };
  // Focus the first field only where it won't throw a keyboard over the form.
  if (matchMedia('(hover:hover)').matches) $('input,select,textarea', d)?.focus(); else $('.dh h2', d).focus?.();
  return d;
};
