import { $, html, put, morph, icon, sheet, openDialog, ask, toast } from './ui.js';
import { all, get, uid, commit, paid, setPaid, snapshot, absorb, join, importBackup, onChange, loadError } from './store.js';
import { monthOf, dayOf, addMonths, parseAmount, safeUrl, fold, payId, merge, stable, emptyData, overLimit, setRate } from './logic.js';
import { routes, nav, top, ui, CUR, CYCLE, SITE, defCur, monthName, moneyText } from './views.js';
import { readLink, makeLink, exchange, script } from './sync.js';

/* ---------- screen ---------- */
const where = () => location.hash.replace(/^#\/?/, '').split('/');
let shownAt = null;
const replay = (el, c) => { el.classList.remove(c); void el.offsetWidth; el.classList.add(c); };
const draw = () => {
  const [r, id] = where(), at = Object.hasOwn(routes, r) ? r : '', view = $('#view'), here = at + '/' + (id || '');
  morph($('#nav'), nav(at)); morph($('#top'), top());
  if (here === shownAt) morph(view, routes[at](id));
  else { put(view, routes[at](id)); replay(view, 'enter'); shownAt = here; }
  filter();
};
const filter = () => {
  if (!$('[data-search]')) return;
  const q = fold(ui.q.trim()), rows = document.querySelectorAll('[data-key]');
  let n = 0;
  rows.forEach(e => { e.hidden = !e.dataset.key.includes(q); n += !e.hidden; });
  const none = $('[data-none]');
  if (none) { none.hidden = n > 0; none.previousElementSibling.hidden = !n; }
};
addEventListener('hashchange', () => {
  if (where()[0] === 'link') return linkDevice();
  document.querySelectorAll('dialog').forEach(d => d.close());
  ui.q = ''; draw(); scrollTo(0, 0); $('#view').focus({ preventScroll: true });
});
onChange(local => { draw(); if (local) queueSync(); });

/* ---------- forms ---------- */
const curs = Object.entries(CUR).map(([k, l]) => [k, `${l} ${k}`]);
const monthOpts = (from, to, keep) => {
  const now = monthOf(new Date()), o = [];
  for (let i = from; i <= to; i++) o.push(addMonths(now, i));
  if (keep && !o.includes(keep)) o.push(keep);
  return o.sort().map(m => [m, monthName(m)]);
};
const clientOpts = first => [['', first], ...all('clients').sort((a, b) => a.name.localeCompare(b.name, 'ar')).map(c => [c.id, c.name])];
const names = (c, k) => [...new Set(all(c).map(x => x[k]).filter(Boolean))];
const accField = () => ({ k: 'acc', label: 'الأكونت', suggest: names('accounts', 'name'), hint: 'اختار أكونت أو اكتب اسم جديد وهيتضاف لوحده.' });
/** Typed account name to id, adding the account when it is new. */
const accOf = (name, ops) => {
  if (!name) return '';
  const a = all('accounts').find(x => fold(x.name) === fold(name));
  if (a) return a.id;
  const n = { id: uid(), name };
  ops.push(['accounts', n]);
  return n.id;
};
const amountFields = item => [
  { k: 'amount', label: 'المبلغ', type: 'money', half: true, ph: '0' }, { k: 'cur', label: 'العملة', type: 'select', options: curs, half: true },
  { k: 'cycle', label: 'بيتدفع', type: 'select', options: Object.entries(CYCLE), half: true },
  { k: 'start', label: 'من شهر', type: 'select', options: monthOpts(-36, 12, item?.start), half: true }];
const endField = item => ({ k: 'end', label: 'آخر شهر', type: 'select', options: [['', 'مستمر'], ...monthOpts(-36, 36, item?.end)], hint: 'لو وقف، اختار آخر شهر اتحسب عليه. الشهور القديمة بتفضل محفوظة.' });
const BAD = { amount: 'اكتب مبلغ صحيح، زي 500', url: 'اللينك مش مظبوط، زي example.com', end: 'آخر شهر لازم يكون بعد أول شهر' };

/** Editing the price also corrects this month's payment; older months keep what was really paid. */
const fixPayments = (old, r, ops) => {
  if (!old) return;
  const once = r.cycle === 'once', m = once ? old.start : monthOf(new Date()), p = paid(old.id, m);
  if (!p) return;
  const moved = once && old.start !== r.start;
  if (moved) ops.push(['payments', { id: p.id, del: true }]);
  if (moved || old.amount !== r.amount || old.cur !== r.cur) ops.push(['payments', { ...p, id: payId(r.id, moved ? r.start : m), amount: r.amount, cur: r.cur }]);
};
const dropWith = (c, id) => [[c, { id, del: true }], ...all('payments').filter(p => p.id.startsWith(id + ':')).map(p => ['payments', { id: p.id, del: true }])];
const remover = (title, text, ops, after) => async () => {
  if (!await ask(title, text, 'حذف')) return false;
  commit(ops()); after?.(); toast('اتحذف'); return true;
};

const forms = {
  client(id) {
    const c = get('clients', id);
    sheet({
      title: c ? 'تعديل المشترك' : 'مشترك جديد', values: c || { cur: defCur(), start: monthOf(new Date()), cycle: 'monthly' },
      fields: [{ k: 'name', label: 'الاسم', req: 'اكتب اسم المشترك' }, { k: 'phone', label: 'الموبايل', type: 'tel', ph: '01xxxxxxxxx' },
        ...(c ? [] : [{ k: 'item', label: 'البند اللي مشترك فيه', suggest: names('subs', 'item'), ph: 'استضافة، صيانة، إعلانات' }, ...amountFields(), accField(), { k: 'url', label: 'لينك الموقع', type: 'url', ph: 'example.com' }]),
        { k: 'note', label: 'ملاحظات', type: 'area' }],
      save(v) {
        const e = {}, amount = c ? 0 : parseAmount(v.amount), url = c ? '' : safeUrl(v.url);
        if (!c) {
          if (v.item && amount === null) e.amount = BAD.amount;
          if (!v.item && v.amount) e.item = 'اكتب اسم البند';
          if (v.url && !url) e.url = BAD.url;
        }
        if (Object.keys(e).length) return e;
        const rec = { ...c, id: c?.id || uid(), name: v.name, phone: v.phone, note: v.note }, ops = [['clients', rec]];
        if (!c) {
          const accountId = accOf(v.acc, ops);
          if (v.item) ops.push(['subs', { id: uid(), clientId: rec.id, item: v.item, amount, cur: v.cur, cycle: v.cycle, start: v.start, end: '', accountId }]);
          if (url) ops.push(['sites', { id: uid(), clientId: rec.id, name: new URL(url).hostname.replace(/^www\./, ''), url, accountId, status: 'live', renew: '' }]);
        }
        commit(ops); toast(c ? 'اتحفظ' : `${v.name} اتضاف`);
      },
      remove: c && remover(`حذف ${c.name}؟`, 'هتتحذف بنوده ودفعاته ومواقعه ومتابعاته. لو بس وقف الاشتراك، عدّل البند واختار آخر شهر عشان الحسابات القديمة تفضل.', () => [
        ['clients', { id, del: true }], ...all('subs').filter(s => s.clientId === id).flatMap(s => dropWith('subs', s.id)),
        ...['sites', 'followups'].flatMap(k => all(k).filter(x => x.clientId === id).map(x => [k, { id: x.id, del: true }]))], () => { location.hash = '#/clients'; }),
    });
  },
  sub(id, clientId) {
    const s = get('subs', id);
    sheet({
      title: s ? 'تعديل البند' : 'بند جديد', values: s ? { ...s, acc: get('accounts', s.accountId)?.name } : { cur: defCur(), start: monthOf(new Date()), cycle: 'monthly' },
      fields: [{ k: 'item', label: 'البند', req: 'اكتب اسم البند', suggest: names('subs', 'item'), ph: 'استضافة، صيانة، إعلانات' }, ...amountFields(s), accField(), endField(s)],
      save(v) {
        const amount = parseAmount(v.amount);
        if (amount === null) return { amount: BAD.amount };
        if (v.end && v.end < v.start) return { end: BAD.end };
        const ops = [], r = { ...s, id: s?.id || uid(), clientId: s?.clientId || clientId, item: v.item, amount, cur: v.cur, cycle: v.cycle, start: v.start, end: v.end, accountId: accOf(v.acc, ops) };
        fixPayments(s, r, ops);
        commit([...ops, ['subs', r]]); toast('اتحفظ');
      },
      remove: s && remover(`حذف بند ${s.item}؟`, 'هتتحذف كل دفعاته من الشهور اللي فاتت كمان. لو بس وقف، اختار آخر شهر بدل الحذف.', () => dropWith('subs', id)),
    });
  },
  site(id, clientId) {
    const s = get('sites', id);
    sheet({
      title: s ? 'تعديل الموقع' : 'موقع جديد', values: s ? { ...s, acc: get('accounts', s.accountId)?.name } : { clientId, status: 'live' },
      fields: [{ k: 'name', label: 'اسم الموقع', req: 'اكتب اسم الموقع' }, { k: 'url', label: 'اللينك', type: 'url', req: 'اكتب لينك الموقع', ph: 'example.com' },
        { k: 'clientId', label: 'صاحبه', type: 'select', options: clientOpts('من غير مشترك'), half: true }, { k: 'status', label: 'الحالة', type: 'select', options: Object.entries(SITE), half: true },
        accField(), { k: 'renew', label: 'ميعاد تجديد الدومين أو الاستضافة', type: 'date' }],
      save(v) {
        const url = safeUrl(v.url);
        if (!url) return { url: BAD.url };
        const ops = [], accountId = accOf(v.acc, ops);
        commit([...ops, ['sites', { ...s, id: s?.id || uid(), name: v.name, url, clientId: v.clientId, status: v.status, renew: v.renew, accountId }]]); toast('اتحفظ');
      },
      remove: s && remover(`حذف ${s.name}؟`, 'هيتشال من القايمة هنا بس. الموقع نفسه مش هيتأثر.', () => [['sites', { id, del: true }]]),
    });
  },
  followup(id, clientId) {
    const f = get('followups', id);
    sheet({
      title: f ? 'تعديل المتابعة' : 'متابعة جديدة', values: f || { clientId, date: dayOf(new Date()) },
      fields: [{ k: 'text', label: 'هتتابع إيه', req: 'اكتب المطلوب متابعته' }, { k: 'date', label: 'الميعاد', type: 'date', req: 'اختار الميعاد' }, { k: 'clientId', label: 'المشترك', type: 'select', options: clientOpts('عام') }],
      save(v) { commit([['followups', { ...f, id: f?.id || uid(), ...v }]]); toast('اتحفظ'); },
      remove: f && remover('حذف المتابعة؟', f.text, () => [['followups', { id, del: true }]]),
    });
  },
  expense(id) {
    const x = get('expenses', id);
    sheet({
      title: x ? 'تعديل المصروف' : 'مصروف جديد', values: x ? { ...x, acc: get('accounts', x.accountId)?.name } : { cur: defCur(), start: ui.month, cycle: 'once', paid: true },
      fields: [{ k: 'item', label: 'البند', req: 'اكتب اسم البند', suggest: [...new Set([...names('expenses', 'item'), 'استضافة', 'دومين', 'إعلانات', 'أدوات'])] }, { k: 'note', label: 'التفاصيل', ph: 'مثلاً تجديد دومين الموقع' },
        ...amountFields(x), ...(x ? [endField(x)] : [{ k: 'paid', label: 'اتدفع خلاص', type: 'check' }]), accField(), { k: 'clientId', label: 'يخص مشترك', type: 'select', options: clientOpts('عام') }],
      save(v) {
        const amount = parseAmount(v.amount), end = v.end || '';
        if (amount === null) return { amount: BAD.amount };
        if (end && end < v.start) return { end: BAD.end };
        const ops = [], r = { ...x, id: x?.id || uid(), item: v.item, note: v.note, amount, cur: v.cur, cycle: v.cycle, start: v.start, end, clientId: v.clientId, accountId: accOf(v.acc, ops) };
        fixPayments(x, r, ops);
        if (!x && v.paid) ops.push(['payments', { id: payId(r.id, r.start), amount, cur: r.cur, at: dayOf(new Date()) }]);
        if (!x) ui.month = r.start;
        commit([...ops, ['expenses', r]]); toast('اتحفظ');
      },
      remove: x && remover('حذف المصروف؟', 'هيتحذف من كل الشهور. لو بس وقف، اختار آخر شهر بدل الحذف.', () => dropWith('expenses', id)),
    });
  },
  account(id) {
    const a = get('accounts', id);
    sheet({
      title: a ? 'تعديل الأكونت' : 'أكونت جديد', values: a || {},
      fields: [{ k: 'name', label: 'اسم الأكونت', req: 'اكتب اسم الأكونت', ph: 'مثلاً استضافة 1' }, { k: 'login', label: 'الإيميل أو اسم المستخدم', type: 'code', hint: 'متكتبش الباسورد هنا.' }, { k: 'url', label: 'لينك الدخول', type: 'url' }],
      save(v) {
        const url = safeUrl(v.url);
        if (v.url && !url) return { url: BAD.url };
        if (all('accounts').some(x => x.id !== id && fold(x.name) === fold(v.name))) return { name: 'فيه أكونت بنفس الاسم' };
        commit([['accounts', { ...a, id: a?.id || uid(), ...v, url }]]); toast('اتحفظ');
      },
      remove: a && remover(`حذف ${a.name}؟`, 'المشتركين والمواقع اللي عليه هيفضلوا، بس من غير أكونت.', () => [['accounts', { id, del: true }]]),
    });
  },
  partner(id) {
    const p = get('partners', id), now = monthOf(new Date()), from = p && (now < p.start || (p.end && now > p.end)) ? p.start : now;
    sheet({
      title: p ? 'تعديل الشريك' : 'شريك جديد', values: p ? { ...p, from } : { start: now },
      fields: [{ k: 'name', label: 'اسم الشريك', req: 'اكتب اسم الشريك' }, { k: 'pct', label: 'النسبة من الصافي %', type: 'money', req: 'اكتب النسبة', ph: '30', half: true },
        { k: 'start', label: 'شريك من شهر', type: 'select', options: monthOpts(-36, 12, p?.start), half: true },
        ...(p ? [{ k: 'from', label: 'لو غيّرت النسبة، تمشي من شهر', type: 'select', options: monthOpts(-36, 12, from), hint: 'الشهور اللي قبله هتفضل محسوبة بالنسبة القديمة.' },
          { ...endField(p), hint: 'لو الشراكة خلصت، اختار آخر شهر ليه. حساب الشهور القديمة بيفضل محفوظ.' }] : [])],
      save(v) {
        const pct = parseAmount(v.pct.replace(/[%٪]/g, '')), end = v.end || '', same = (a, b) => fold(a).trim() === fold(b).trim();
        if (pct === null || pct < 1 || pct > 100) return { pct: 'اكتب نسبة من 1 لـ 100' };
        if (end && end < v.start) return { end: BAD.end };
        if (p && pct !== p.pct && end && v.from > end) return { from: 'الشهر ده بعد آخر شهر للشريك' };
        const next = { ...p, id: p?.id || uid(), name: v.name, pct, start: v.start, end };
        const recs = p ? setRate(p, next, v.from, uid()) : [next];
        // The other periods of the same person follow a new name.
        const renamed = p && p.name !== v.name ? all('partners').filter(x => x.id !== id && same(x.name, p.name)).map(x => ({ ...x, name: v.name })) : [];
        const others = all('partners').filter(x => x.id !== id).map(x => renamed.find(r => r.id === x.id) || x);
        if (others.some(o => same(o.name, v.name) && o.start <= (end || '9999') && v.start <= (o.end || '9999'))) return { name: 'فيه شريك بنفس الاسم في نفس الشهور' };
        const over = overLimit([...others, ...recs]);
        if (over) return { pct: `مجموع النسب في ${monthName(over)} هيعدّي 100%` };
        commit([...renamed, ...recs].map(r => ['partners', r])); toast('اتحفظ');
      },
      remove: p && remover(`حذف نسبة ${p.name}؟`, 'نصيبه هيتشال من كل الشهور اللي النسبة دي ماشية عليها. لو الشراكة خلصت، اختار آخر شهر بدل الحذف.', () => [['partners', { id, del: true }]]),
    });
  },
};

/* ---------- actions ---------- */
const togglePay = ({ c, id, m }) => {
  const r = get(c, id), was = paid(id, m);
  if (!r) return;
  setPaid(r, m, !was, dayOf(new Date()));
  if (!was) { document.querySelectorAll(`[data-act=pay][data-id="${CSS.escape(id)}"][data-m="${m}"]`).forEach(b => replay(b, 'just')); navigator.vibrate?.(12); }
  const who = get('clients', r.clientId)?.name || r.item;
  toast(was ? `اتلغى دفع ${who} لشهر ${monthName(m)}` : `اتسجل ${moneyText(r.amount, r.cur)} من ${c === 'subs' ? who : r.item}`, () => commit([['payments', was || { id: payId(id, m), del: true }]]));
};
const acts = {
  pay: togglePay,
  month: ({ n }) => { const was = ui.month; ui.month = n === '0' ? monthOf(new Date()) : addMonths(was, +n); $('#view').style.setProperty('--dir', ui.month < was ? 1 : -1); draw(); replay($('#view'), 'swap'); },
  year: ({ n }) => { ui.year += +n; draw(); },
  filter: ({ k, v }) => { ui[k] = v; draw(); },
  done: ({ id }) => { const f = get('followups', id); commit([['followups', { ...f, done: !f.done }]]); if (!f.done) toast('خلصت', () => commit([['followups', f]])); },
  copy: async ({ text, said }) => { try { await navigator.clipboard.writeText(text); toast(said || 'اللينك اتنسخ'); } catch { toast('النسخ مانفعش. جرّب تاني.'); } },
  export: () => {
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob([JSON.stringify(snapshot())], { type: 'application/json' }));
    a.download = `AM-${dayOf(new Date())}.json`; a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 1e4);
  },
  import: () => {
    const i = document.createElement('input');
    i.type = 'file'; i.accept = '.json,application/json';
    i.onchange = async () => {
      let raw;
      try { raw = JSON.parse(await i.files[0].text()); importBackup(raw); toast('النسخة رجعت'); }
      catch { toast('الملف ده مش نسخة احتياطية من التطبيق.'); }
    };
    i.click();
  },
  install: async () => { ui.install?.prompt(); await ui.install?.userChoice; ui.install = null; draw(); },
  sync: () => runSync(true),
  unsync: async () => {
    if (!await ask('تفصل الجهاز ده؟', 'البيانات هتفضل على الجهاز وفي الشيت، بس التعديلات الجديدة مش هتتنقل بينهم.', 'افصل')) return;
    localStorage.removeItem(CFG); setSync('off');
  },
  code: async (_, b) => {
    try {
      const text = fetch('sheet/code.js').then(r => { if (!r.ok) throw 0; return r.text(); });
      // Safari only allows copying inside the tap itself, so it gets the promise rather than the text.
      if (window.ClipboardItem && navigator.clipboard.write) await navigator.clipboard.write([new ClipboardItem({ 'text/plain': text.then(t => new Blob([t], { type: 'text/plain' })) })]);
      else await navigator.clipboard.writeText(await text);
      b.lastChild.textContent = 'الكود اتنسخ'; replay(b, 'just');
    } catch { b.lastChild.textContent = 'النسخ مانفعش، جرّب تاني'; }
  },
  connect: () => sheet({
    title: 'ربط بالشيت', action: 'اربط', waiting: 'بيجرّب الاتصال',
    fields: [{ node: html`<ol class="steps">
      <li>افتح الشيت من الكمبيوتر، ومن قايمة Extensions (الإضافات) اختار Apps Script.</li>
      <li>امسح المكتوب هناك، والصق الكود ده مكانه، واحفظ.<br><button type="button" class="btn" data-act="code">${icon('copy')}<span>انسخ الكود</span></button></li>
      <li>دوس Deploy وبعدها New deployment، ومن الترس اختار Web app.</li>
      <li>خلي Execute as على Me، وWho has access على Anyone، ودوس Deploy.</li>
      <li>وافق على الإذن. لو ظهر تحذير، دوس Advanced وبعدها Go to project.</li>
      <li>انسخ Web app URL والصقه هنا.</li></ol>` },
    { k: 'url', label: 'لينك الربط', type: 'url', ph: 'https://script.google.com/…/exec', req: 'الصق اللينك', hint: 'لو جهاز تاني مربوط خلاص، الصق اللينك اللي طلعلك منه.' }],
    async save(v) {
      const url = readLink(v.url);
      if (!url) return { url: 'ده مش لينك الربط. لازم يبدأ بـ script.google.com وينتهي بـ exec' };
      try { join(await exchange(url, emptyData())); } catch (e) { return { url: WHY[e.message] || WHY.script }; }
      localStorage.setItem(CFG, url); runSync(true);
    },
  }),
  phone: async () => {
    const link = makeLink(localStorage.getItem(CFG), location.href);
    const { default: qrcode } = await import('./qrcode.js');
    const q = qrcode(0, 'M'); q.addData(link); q.make();
    const n = q.getModuleCount(); let d = '';
    for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) if (q.isDark(y, x)) d += `M${x} ${y}h1v1h-1z`;
    openDialog(html`<div class="dh"><h2>اربط جهاز تاني</h2><button type="button" class="ib" data-x aria-label="إغلاق">${icon('x')}</button></div>
      <div class="db"><svg class="qr" viewBox="-3 -3 ${n + 6} ${n + 6}" role="img" aria-label="كود الربط"><path d="${d}"/></svg>
      <p>افتح كاميرا الموبايل على الكود، وافتح اللينك اللي يظهر.</p><p class="t2">على الآيفون: ثبّت التطبيق على الشاشة الرئيسية الأول، وبعدها انسخ اللينك والصقه جواه من الإعدادات.</p>
      <p class="note">أي حد معاه الكود ده يقدر يشوف بياناتك ويعدّلها. متبعتوش لحد غيرك.</p></div>
      <div class="df"><button type="button" class="btn pri" data-act="copy" data-text="${link}">${icon('copy')}انسخ اللينك</button></div>`).dataset.easy = 1;
  },
};
/** Opened from another device's code. Always asks: linking sends this device's data to that sheet. */
async function linkDevice() {
  const url = readLink(location.href);
  history.replaceState(null, '', '#/'); shownAt = null; draw();
  if (!url) return toast('لينك الربط مش مظبوط. اعمل كود جديد من الجهاز الأول.');
  if (localStorage.getItem(CFG) === url) return toast('الجهاز ده مربوط خلاص');
  if (!await ask('تربط الجهاز ده بالشيت؟', 'بيانات الجهاز ده هتتجمع مع اللي في الشيت. وافق بس لو إنت اللي عامل الكود.', 'اربط', true)) return;
  toast('بيجيب البيانات من الشيت');
  try { join(await exchange(url, emptyData())); } catch (e) { return toast(`الربط ماتمش. ${WHY[e.message] || WHY.script}`); }
  localStorage.setItem(CFG, url); runSync(true);
}
document.addEventListener('click', e => {
  const b = e.target.closest('[data-act]');
  if (!b) return;
  const d = b.dataset;
  try { acts[d.act] ? acts[d.act](d, b) : forms[d.act](d.id, d.client); }
  catch (x) { console.error(x); toast('الحفظ مانفعش. نزّل نسخة احتياطية وجرّب تاني.'); }
});
document.addEventListener('input', e => { if (e.target.matches('[data-search]')) { ui.q = e.target.value; filter(); } });
document.addEventListener('change', e => {
  const k = e.target.dataset.set;
  if (k === 'cur') commit([['settings', { id: 'main', cur: e.target.value }]]);
  if (k === 'theme') { localStorage.setItem('am-manager:theme', e.target.value); theme(); }
});

/* ---------- sync ---------- */
const CFG = 'am-manager:sheet';
['am-manager:sync', 'am-manager:sync:repo'].forEach(k => localStorage.removeItem(k)); // the old GitHub link and its key
const WHY = {
  offline: 'مفيش اتصال بالإنترنت.', slow: 'الشيت بطيء دلوقتي. هنجرّب تاني لوحدنا.',
  access: 'مقدرناش نوصل للشيت. راجع النت، وإن Who has access على Anyone.', script: 'الكود اللي في الشيت رجّع خطأ. انسخ الكود من جديد واعمل New deployment.',
};
const setSync = (s, msg = '') => { if (ui.sync === s && ui.syncMsg === msg) return; ui.sync = s; ui.syncMsg = msg; if (where()[0] === 'settings') draw(); else morph($('#top'), top()); };
let timer, running = false, again = false, last = 0;
const queueSync = () => { if (localStorage.getItem(CFG)) { clearTimeout(timer); timer = setTimeout(runSync, 1200); } };
async function runSync(loud) {
  const url = localStorage.getItem(CFG);
  if (!url) return;
  if (running) { again = true; return; }
  running = true; if (loud !== 'quiet') setSync('busy');
  try {
    const data = await exchange(url, snapshot());
    if (localStorage.getItem(CFG) === url) {
      if (stable(merge(snapshot(), data)) !== stable(snapshot())) absorb(data);
      if (!!ui.oldScript !== script.old) { ui.oldScript = script.old; draw(); }
      setSync('ok'); last = Date.now();
      if (loud === true) toast('كله متزامن');
    }
  } catch (e) {
    if (!WHY[e.message]) console.error(e);
    if (localStorage.getItem(CFG) === url) setSync(e.message === 'offline' ? 'offline' : 'error', WHY[e.message] || WHY.script);
    if (loud === true) toast(ui.syncMsg);
  }
  running = false;
  if (again) { again = false; queueSync(); }
}
// Picks up what was typed in the sheet while the app is open.
setInterval(() => { if (!document.hidden && !document.querySelector('dialog') && Date.now() - last > 20000) { last = Date.now(); runSync('quiet'); } }, 5000);
addEventListener('online', () => runSync());

/* ---------- start ---------- */
const dark = matchMedia('(prefers-color-scheme:dark)');
const theme = () => { const t = localStorage.getItem('am-manager:theme') || 'auto'; document.documentElement.dataset.theme = t === 'auto' ? (dark.matches ? 'dark' : 'light') : t; };
dark.addEventListener('change', theme);
let day = dayOf(new Date());
document.addEventListener('visibilitychange', () => {
  if (document.hidden) return;
  const d = dayOf(new Date());
  if (d !== day) { if (ui.month === day.slice(0, 7)) ui.month = d.slice(0, 7); day = d; draw(); } // left open overnight
  runSync('quiet');
});
addEventListener('beforeinstallprompt', e => { e.preventDefault(); ui.install = e; if (where()[0] === 'settings') draw(); });
theme();
if (localStorage.getItem(CFG)) ui.sync = 'busy';
if (where()[0] === 'link') linkDevice(); else draw();
runSync();
if (loadError) toast('البيانات المحفوظة كان فيها مشكلة. استرجع آخر نسخة احتياطية من الإعدادات.');
navigator.storage?.persist?.();
if ('serviceWorker' in navigator && !(location.hostname === 'localhost' && !new URLSearchParams(location.search).has('sw'))) {
  const had = navigator.serviceWorker.controller;
  navigator.serviceWorker.register('sw.js').catch(console.warn);
  // A new version is ready: move to it, but never while a form is open.
  navigator.serviceWorker.addEventListener('controllerchange', () => { if (had) (function go() { document.querySelector('dialog') ? setTimeout(go, 2000) : location.reload(); })(); });
}
