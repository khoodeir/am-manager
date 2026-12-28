import { html, icon, mark } from './ui.js';
import { all, get, paid } from './store.js';
import { monthOf, dayOf, addMonths, isDue, arrears, sum, minus, waNumber, toLatin, safeUrl, fold, inTerm, split, overLimit } from './logic.js';

export const CUR = { EGP: 'ج.م', USD: '$', SAR: 'ر.س', AED: 'د.إ', EUR: '€' };
export const CYCLE = { monthly: 'كل شهر', yearly: 'كل سنة', once: 'مرة واحدة' };
export const SITE = { live: 'شغال', build: 'تحت التنفيذ', watch: 'محتاج متابعة', down: 'واقف' };
export const ui = { month: monthOf(new Date()), year: new Date().getFullYear(), pay: 'all', site: 'all', q: '', sync: 'off' };

const nf = new Intl.NumberFormat('en-US', { maximumFractionDigits: 2 });
const mf = new Intl.DateTimeFormat('ar-EG-u-nu-latn', { month: 'long', year: 'numeric' });
const ms = new Intl.DateTimeFormat('ar-EG-u-nu-latn', { month: 'short' });
const df = new Intl.DateTimeFormat('ar-EG-u-nu-latn', { day: 'numeric', month: 'long', year: 'numeric' });
const asDate = s => new Date(s.length === 7 ? s + '-01T12:00' : s + 'T12:00');
export const monthName = m => mf.format(asDate(m));
export const dateName = d => df.format(asDate(d));
export const defCur = () => get('settings', 'main')?.cur || 'EGP';
export const moneyText = (n, c) => `${n < 0 ? '-' : ''}${c === 'USD' || c === 'EUR' ? CUR[c] + nf.format(Math.abs(n)) : nf.format(Math.abs(n)) + ' ' + (CUR[c] || c)}`;
const money = (n, c) => html`<bdi class="num">${moneyText(n, c)}</bdi>`;
const total = t => {
  const e = Object.entries(t).filter(([, n]) => n);
  return e.length ? e.map(([c, n], i) => html`${i ? ' + ' : ''}${money(n, c)}`) : money(0, defCur());
};
const byName = (a, b) => (a.name || '').localeCompare(b.name || '', 'ar');
const count = (n, one, two, few, many) => n === 1 ? one : n === 2 ? two : `${n} ${n >= 3 && n <= 10 ? few : many}`;
const monthsCount = n => count(n, 'شهر', 'شهرين', 'شهور', 'شهر');
const accName = id => get('accounts', id)?.name;
export const late = s => arrears(s, paid, monthOf(new Date()));

/** Everything due in a month; a paid row counts at the amount actually paid then. */
const dues = (c, m) => all(c).filter(r => isDue(r, m) || paid(r.id, m)).map(r => ({ r, p: paid(r.id, m) }));
const expected = rows => sum(rows.map(({ r, p }) => p ? [p.amount, p.cur] : [r.amount, r.cur]));
const got = rows => sum(rows.filter(x => x.p).map(({ p }) => [p.amount, p.cur]));

const subDues = m => dues('subs', m).filter(x => get('clients', x.r.clientId));
const net = m => minus(got(subDues(m)), got(dues('expenses', m)));
const pct = n => html`<bdi class="num">${nf.format(n)}%</bdi>`;

const payBtn = (c, r, m, what) => {
  const on = !!paid(r.id, m);
  return html`<button class="pay" data-act="pay" data-c="${c}" data-id="${r.id}" data-m="${m}" aria-pressed="${String(on)}" aria-label="${what}: ${on ? 'اتدفع' : 'سجّل الدفع'}">${on ? html`${icon('check')}اتدفع` : 'سجّل الدفع'}</button>`;
};
const months = () => html`<div class="months"><button class="ib" data-act="month" data-n="-1" aria-label="الشهر اللي فات">${icon('back')}</button><b>${monthName(ui.month)}</b>
  <button class="ib" data-act="month" data-n="1" aria-label="الشهر الجاي">${icon('next')}</button>
  ${ui.month !== monthOf(new Date()) && html`<button class="now" data-act="month" data-n="0">الشهر الحالي</button>`}</div>`;
const empty = (h, p, act, label) => html`<div class="card empty">${mark}<h2>${h}</h2><p>${p}</p>${act && html`<button class="btn" data-act="${act}">${icon('plus')}${label}</button>`}</div>`;
const add = (act, label, id = '') => html`<button class="btn txt" data-act="${act}" data-client="${id}">${icon('plus')}${label}</button>`;
const search = ph => html`<div class="search">${icon('search')}<input type="search" data-search value="${ui.q}" placeholder="${ph}" aria-label="${ph}"></div>`;
const key = (...s) => fold(s.join(' '));
const none = html`<p class="empty" data-none hidden>مفيش نتايج بالاسم ده.</p>`;
const chips = (k, opts) => html`<div class="chips" role="group">${opts.map(([v, l]) => html`<button class="chip" data-act="filter" data-k="${k}" data-v="${v}" aria-pressed="${String(ui[k] === v)}">${l}</button>`)}</div>`;

const reminder = (c, rows) => {
  const n = waNumber(c.phone);
  if (n.length < 7) return '';
  const lines = rows.map(({ r }) => `- ${r.item}: ${moneyText(r.amount, r.cur)}`).join('\n');
  const text = `أهلاً ${c.name}،\nتذكير باشتراك ${monthName(ui.month)}:\n${lines}\nشكراً ليك.`;
  return html`<a class="ib" href="https://wa.me/${n}?text=${encodeURIComponent(text)}" target="_blank" rel="noopener noreferrer" aria-label="تذكير ${c.name} على واتساب">${icon('chat')}</a>`;
};

const home = () => {
  const rows = subDues(ui.month), shares = split(net(ui.month), all('partners').sort(byName), ui.month);
  const ex = dues('expenses', ui.month), in_ = got(rows), want = expected(rows), spent = got(ex);
  const nPaid = rows.filter(x => x.p).length;
  const groups = all('clients').sort(byName).map(c => ({ c, rows: rows.filter(x => x.r.clientId === c.id) })).filter(g => g.rows.length);
  const show = groups.map(g => ({ ...g, vis: g.rows.filter(x => ui.pay === 'all' || (ui.pay === 'yes') === !!x.p) })).filter(g => g.vis.length);
  const today = dayOf(new Date());
  const due = all('followups').filter(f => !f.done && f.date <= today).sort((a, b) => a.date.localeCompare(b.date));
  return html`<div class="hero"><div class="hero-in">${months()}
    <p class="big"><small>اتحصّل من ${total(want)}</small>${total(in_)}</p>
    ${rows.length ? html`<div class="segs" role="img" aria-label="${nPaid} من ${rows.length} اتدفعوا">${rows.map((_, i) => html`<i class="${i < nPaid ? 'on' : ''}"></i>`)}</div>` : html`<br>`}
    <dl class="stats"><div><dt>لسه</dt><dd>${total(minus(want, in_))}</dd></div><div><dt>المصروفات</dt><dd>${total(spent)}</dd></div><div><dt>الصافي</dt><dd>${total(minus(in_, spent))}</dd></div></dl>
    ${shares.rows.length > 0 && html`<dl class="split">${shares.rows.map(({ p, t }) => html`<div><dt>${p.name} ${pct(p.pct)}</dt><dd>${total(t)}</dd></div>`)}<div class="rest"><dt>الباقي ليك</dt><dd>${total(shares.rest)}</dd></div></dl>`}</div></div>
  ${due.length > 0 && html`<div class="sh"><h2>متابعات النهارده</h2><a class="btn txt" href="#/followups">الكل</a></div><div class="card list" style="margin-bottom:24px">${due.slice(0, 3).map(follow)}</div>`}
  ${!all('clients').length ? empty('ابدأ بأول مشترك', 'ضيف المشترك وبنوده، وكل شهر هتلاقي اسمه هنا وجنبه زرار الدفع.', 'client', 'إضافة مشترك')
    : !rows.length ? empty('مفيش حاجة مستحقة الشهر ده', 'البنود اللي ليها ميعاد في الشهر ده هتظهر هنا.')
      : html`${chips('pay', [['all', `الكل ${rows.length}`], ['no', `لسه ${rows.length - nPaid}`], ['yes', `دفعوا ${nPaid}`]])}
    ${show.length ? html`<div class="two">${show.map(({ c, rows, vis }) => {
    const open = rows.filter(x => !x.p);
    return html`<article class="card" data-node="${c.id}"><div class="ch"><a href="#/client/${c.id}">${c.name}</a>${open.length > 0 && html`<span class="acts">${reminder(c, open)}</span>`}</div>
      ${vis.map(({ r, p }) => {
      const l = late(r).filter(m => m !== ui.month);
      return html`<div class="row" data-node="${r.id}"><div class="grow"><p>${r.item}</p><p class="t3">${money(p?.amount ?? r.amount, p?.cur ?? r.cur)}${accName(r.accountId) && html` · ${accName(r.accountId)}`}</p>
        ${l.length > 0 && html`<p class="t3 bad">متأخر ${monthsCount(l.length)}</p>`}</div>${payBtn('subs', r, ui.month, `${c.name}، ${r.item}`)}</div>`;
    })}</article>`;
  })}</div>` : html`<div class="card empty"><p>${ui.pay === 'no' ? 'كله دفع الشهر ده.' : 'لسه محدش دفع الشهر ده.'}</p></div>`}`}`;
};

const clients = () => {
  const cs = all('clients').sort(byName);
  return html`<div class="head"><h1>المشتركين</h1><button class="btn pri" data-act="client">${icon('plus')}إضافة مشترك</button></div>
  ${!cs.length ? empty('لسه مفيش مشتركين', 'ضيف أول مشترك باسمه ورقمه والبند اللي بيدفعه.') : html`${search('دوّر بالاسم أو الرقم أو البند')}
  <div class="card list">${cs.map(c => {
    const s = all('subs').filter(x => x.clientId === c.id), n = s.reduce((a, x) => a + late(x).length, 0);
    const now = s.filter(x => isDue(x, monthOf(new Date())));
    const open = now.filter(x => !paid(x.id, monthOf(new Date()))).length;
    return html`<a class="row" data-node="${c.id}" href="#/client/${c.id}" data-key="${key(c.name, c.phone, ...s.map(x => x.item))}"><div class="grow"><p class="name">${c.name}</p><p class="t3">${s.map(x => x.item).join('، ') || 'مفيش بنود'}</p></div>
    <p class="end t3 ${n ? 'bad' : ''}">${n ? `متأخر ${monthsCount(n)}` : !now.length ? '' : open ? 'لسه مدفعش' : 'دفع الشهر ده'}</p>${icon('next')}</a>`;
  })}</div>${none}`}`;
};

const siteRow = (s, withClient) => {
  const u = safeUrl(s.url), soon = s.renew && s.renew <= dayOf(new Date(Date.now() + 30 * 864e5));
  return html`<div class="row" data-node="${s.id}" data-key="${key(s.name, s.url, get('clients', s.clientId)?.name, accName(s.accountId))}"><div class="grow"><p class="name">${s.name}</p>
    ${u && html`<a class="t3 ltr" style="display:block" href="${u}" target="_blank" rel="noopener noreferrer">${u.replace(/^https?:\/\/(www\.)?|\/$/g, '')}</a>`}
    <p class="t3">${[SITE[s.status], withClient && get('clients', s.clientId)?.name, accName(s.accountId)].filter(Boolean).join(' · ')}</p>
    ${s.renew && html`<p class="t3 ${soon ? 'bad' : ''}">التجديد ${dateName(s.renew)}</p>`}</div>
    <span class="acts">${u && html`<a class="ib" href="${u}" target="_blank" rel="noopener noreferrer" aria-label="افتح ${s.name}">${icon('open')}</a><button class="ib" data-act="copy" data-text="${u}" aria-label="انسخ لينك ${s.name}">${icon('copy')}</button>`}
    <button class="ib" data-act="site" data-id="${s.id}" aria-label="تعديل ${s.name}">${icon('edit')}</button></span></div>`;
};
const sites = () => {
  const ss = all('sites').sort(byName), vis = ss.filter(s => ui.site === 'all' || s.status === ui.site);
  return html`<div class="head"><h1>المواقع</h1><button class="btn pri" data-act="site">${icon('plus')}إضافة موقع</button></div>
  ${!ss.length ? empty('لسه مفيش مواقع', 'ضيف لينك الموقع وصاحبه والأكونت اللي عليه.') : html`${search('دوّر باسم الموقع أو صاحبه أو الأكونت')}
  ${chips('site', [['all', `الكل ${ss.length}`], ...Object.entries(SITE).map(([k, l]) => [k, l, ss.filter(s => s.status === k).length]).filter(([k, , n]) => n || ui.site === k).map(([k, l, n]) => [k, `${l} ${n}`])])}
  ${vis.length ? html`<div class="card list">${vis.map(s => siteRow(s, true))}</div>${none}` : html`<div class="card empty"><p>مفيش مواقع في الحالة دي.</p></div>`}`}`;
};

const follow = f => {
  const c = get('clients', f.clientId), over = !f.done && f.date < dayOf(new Date());
  return html`<div class="row" data-node="${f.id}"><button class="check" data-act="done" data-id="${f.id}" aria-pressed="${String(!!f.done)}" aria-label="خلصت: ${f.text}"><span>${icon('check')}</span></button>
    <div class="grow"><p>${f.text}</p><p class="t3"><span class="${over ? 'bad' : ''}">${dateName(f.date)}</span>${c && html` · <a href="#/client/${c.id}">${c.name}</a>`}</p></div>
    <button class="ib" data-act="followup" data-id="${f.id}" aria-label="تعديل المتابعة">${icon('edit')}</button></div>`;
};
const followups = () => {
  const fs = all('followups').sort((a, b) => a.date.localeCompare(b.date)), open = fs.filter(f => !f.done), done = fs.filter(f => f.done).reverse();
  return html`<div class="head"><h1>المتابعة</h1><button class="btn pri" data-act="followup">${icon('plus')}إضافة متابعة</button></div>
  ${!fs.length && empty('مفيش متابعات', 'اكتب اللي عايز تفتكره وميعاده، وهيظهرلك في أول صفحة لما ييجي وقته.')}
  ${open.length > 0 && html`<div class="card list">${open.map(follow)}</div>`}
  ${done.length > 0 && html`<section><div class="sh"><h2>خلصت</h2></div><div class="card list">${done.slice(0, 50).map(follow)}</div></section>`}`;
};

const client = id => {
  const c = get('clients', id);
  if (!c) return html`<div class="head"><a class="ib" href="#/clients" aria-label="رجوع">${icon('back')}</a><h1>المشترك ده مش موجود</h1></div>`;
  const s = all('subs').filter(x => x.clientId === id), now = monthOf(new Date());
  const st = all('sites').filter(x => x.clientId === id).sort(byName), fu = all('followups').filter(x => x.clientId === id).sort((a, b) => !!a.done - !!b.done || a.date.localeCompare(b.date));
  const debt = sum(s.flatMap(x => late(x).map(() => [x.amount, x.cur])));
  const n = waNumber(c.phone);
  return html`<div class="head"><a class="ib" href="#/clients" aria-label="رجوع">${icon('back')}</a><h1>${c.name}</h1><button class="ib" data-act="client" data-id="${id}" aria-label="تعديل بيانات المشترك">${icon('edit')}</button></div>
  ${c.phone && html`<div class="btns">${n.length > 6 ? html`<a class="btn" href="tel:${toLatin(c.phone).replace(/[^\d+]/g, '')}">${icon('phone')}<span class="ltr">${c.phone}</span></a>` : html`<button class="btn" data-act="copy" data-text="${c.phone}" data-said="اتنسخ">${icon('copy')}<span class="ltr">${c.phone}</span></button>`}${n.length > 6 && html`<a class="btn" href="https://wa.me/${n}" target="_blank" rel="noopener noreferrer">${icon('chat')}واتساب</a>`}</div>`}
  ${c.note && html`<p class="t2" style="margin-top:12px;white-space:pre-line">${c.note}</p>`}
  <section><div class="sh"><h2>البنود</h2>${add('sub', 'إضافة بند', id)}</div>
  ${Object.keys(debt).length > 0 && html`<p class="note bad">عليه من شهور فاتت ${total(debt)}</p>`}
  ${s.length ? html`${s.map(x => html`<div class="card" data-node="${x.id}"><div class="row"><div class="grow"><p class="name">${x.item}</p><p class="t3">${money(x.amount, x.cur)} · ${CYCLE[x.cycle]}</p>
      <p class="t3">${accName(x.accountId) ? `أكونت: ${accName(x.accountId)}` : 'من غير أكونت'}${x.end && ` · لحد ${monthName(x.end)}`}</p></div>
      ${isDue(x, now) && payBtn('subs', x, now, `${x.item} ${monthName(now)}`)}<button class="ib" style="margin-inline:-6px -12px" data-act="sub" data-id="${x.id}" aria-label="تعديل ${x.item}">${icon('edit')}</button></div>
      <div class="year">${Array.from({ length: 12 }, (_, i) => {
    const m = `${ui.year}-${String(i + 1).padStart(2, '0')}`, on = paid(x.id, m), l = ms.format(asDate(m));
    return isDue(x, m) || on ? html`<button data-act="pay" data-c="subs" data-id="${x.id}" data-m="${m}" aria-pressed="${String(!!on)}" class="${!on && m < now ? 'late' : ''}" aria-label="${x.item} ${monthName(m)}: ${on ? 'اتدفع' : 'لسه'}">${l}</button>` : html`<span>${l}</span>`;
  })}</div></div>`)}
    <div class="months" style="justify-content:center;margin:8px 0 0"><button class="ib" data-act="year" data-n="-1" aria-label="السنة اللي فاتت">${icon('back')}</button><b class="num" style="min-width:64px">${ui.year}</b><button class="ib" data-act="year" data-n="1" aria-label="السنة الجاية">${icon('next')}</button></div>`
    : html`<div class="card empty"><p>ضيف البند اللي مشترك فيه عشان يظهر في كشف الشهر.</p></div>`}</section>
  <section><div class="sh"><h2>المواقع</h2>${add('site', 'إضافة موقع', id)}</div>${st.length ? html`<div class="card list">${st.map(x => siteRow(x))}</div>` : html`<div class="card empty"><p>مفيش مواقع متسجلة ليه.</p></div>`}</section>
  <section><div class="sh"><h2>المتابعة</h2>${add('followup', 'إضافة متابعة', id)}</div>${fu.length ? html`<div class="card list">${fu.map(follow)}</div>` : html`<div class="card empty"><p>مفيش متابعات.</p></div>`}</section>`;
};

const expenses = () => {
  const rows = dues('expenses', ui.month), t = got(rows), left = minus(expected(rows), t);
  const cats = [...new Set(rows.map(x => x.r.item))].map(name => { const rs = rows.filter(x => x.r.item === name); return { name, rs, t: expected(rs) }; });
  const max = {};
  for (const c of cats) for (const [k, n] of Object.entries(c.t)) max[k] = Math.max(max[k] || 0, n);
  const main = Object.keys(max).sort((a, b) => cats.filter(c => c.t[b]).length - cats.filter(c => c.t[a]).length)[0];
  cats.sort((a, b) => (b.t[main] || 0) - (a.t[main] || 0));
  return html`<div class="hero"><div class="hero-in">${months()}<p class="big"><small>المصروفات المدفوعة</small>${total(t)}</p>
    ${Object.values(left).some(Boolean) && html`<p style="color:var(--on-ink-2)">لسه عليك ${total(left)}</p>`}</div></div>
  <div class="head"><h1>المصروفات</h1><button class="btn pri" data-act="expense">${icon('plus')}إضافة مصروف</button></div>
  ${!rows.length ? empty('مفيش مصروفات في الشهر ده', 'سجّل الاستضافة والدومينات والاشتراكات، وهتتجمع لوحدها تحت كل بند.') : html`<div class="two">${cats.map(c => html`<div class="card" data-node="${c.name}"><div class="ch" style="display:block"><div style="display:flex;gap:12px"><h2 class="grow">${c.name}</h2><b class="name">${total(c.t)}</b></div>
    ${c.t[main] && html`<div class="meter" aria-hidden="true"><i style="width:${Math.round(c.t[main] / max[main] * 100)}%"></i></div>`}</div>
    ${c.rs.map(({ r, p }) => html`<div class="row" data-node="${r.id}"><button class="grow" style="text-align:start" data-act="expense" data-id="${r.id}" aria-label="تعديل ${r.note || r.item}"><p>${r.note || CYCLE[r.cycle]}</p>
      <p class="t3">${money(p?.amount ?? r.amount, p?.cur ?? r.cur)} · ${[r.note && CYCLE[r.cycle], accName(r.accountId), get('clients', r.clientId)?.name].filter(Boolean).join(' · ') || 'تعديل'}</p></button>${payBtn('expenses', r, ui.month, r.note || r.item)}</div>`)}</div>`)}</div>`}`;
};

const accounts = () => {
  const as = all('accounts').sort(byName);
  return html`<div class="head"><h1>الأكونتات</h1><button class="btn pri" data-act="account">${icon('plus')}إضافة أكونت</button></div>
  ${!as.length ? empty('لسه مفيش أكونتات', 'الأكونت هو الحساب اللي المشترك أو الموقع شغال عليه، زي حساب الاستضافة.') : html`<div class="two">${as.map(a => {
    const ss = all('subs').filter(s => s.accountId === a.id && get('clients', s.clientId) && !(s.end && s.end < monthOf(new Date()))), st = all('sites').filter(s => s.accountId === a.id), u = safeUrl(a.url);
    return html`<div class="card"><div class="row"><div class="grow"><p class="name">${a.name}</p>${a.login && html`<p class="t3 ltr">${a.login}</p>`}<p class="t3">${count(new Set(ss.map(s => s.clientId)).size, 'مشترك واحد', 'مشتركين اتنين', 'مشتركين', 'مشترك')} · ${count(st.length, 'موقع واحد', 'موقعين', 'مواقع', 'موقع')}</p></div>
      <span class="acts">${u && html`<a class="ib" href="${u}" target="_blank" rel="noopener noreferrer" aria-label="افتح ${a.name}">${icon('open')}</a>`}<button class="ib" data-act="account" data-id="${a.id}" aria-label="تعديل ${a.name}">${icon('edit')}</button></span></div>
      ${ss.map(s => html`<a class="row" style="min-height:48px" href="#/client/${s.clientId}"><span class="grow">${get('clients', s.clientId).name}</span><span class="t3 end">${s.item}</span></a>`)}
      ${st.map(s => html`<div class="row" style="min-height:48px"><span class="grow">${s.name}</span><span class="t3 end">${SITE[s.status]}</span></div>`)}</div>`;
  })}</div>`}`;
};

const partners = () => {
  const ps = all('partners').sort((a, b) => byName(a, b) || b.start.localeCompare(a.start)), now = monthOf(new Date()), over = overLimit(ps);
  const people = [...new Set(ps.map(p => fold(p.name)))].map(k => ps.filter(p => fold(p.name) === k)), { rows, rest } = split(net(now), ps, now);
  return html`<div class="head"><h1>الشركاء</h1><button class="btn pri" data-act="partner">${icon('plus')}إضافة شريك</button></div>
  ${ps.length > 0 && ui.sync !== 'off' && ui.oldScript && html`<div class="note"><p>الشركاء محفوظين على الجهاز ده بس. عشان يتزامنوا، حدّث الكود اللي في الشيت مرة واحدة:</p>
    <ol class="steps"><li><button class="btn" data-act="code">${icon('copy')}<span>انسخ الكود</span></button></li><li>من الشيت افتح Extensions وبعدها Apps Script، والصق الكود مكان القديم، واحفظ.</li>
    <li>دوس Deploy وبعدها Manage deployments، ومن القلم اختار New version، ودوس Deploy. اللينك هيفضل زي ما هو.</li></ol></div>`}
  ${over && html`<p class="note bad">مجموع النسب في ${monthName(over)} أكتر من 100%. راجع نسب الشركاء.</p>`}
  ${!ps.length ? empty('لسه مفيش شركاء', 'ضيف الشريك ونسبته، ونصيبه من صافي كل شهر هيتحسب لوحده.') : html`<div class="two">${people.map(ts => {
    const mine = rows.find(x => ts.includes(x.p));
    return html`<div class="card" data-node="${ts[0].id}"><div class="ch share"><h2 class="grow">${ts[0].name}</h2>${mine ? html`<b>${total(mine.t)}</b>` : html`<span class="t3">مش شريك الشهر ده</span>`}</div>
      ${ts.map(p => html`<div class="row" data-node="${p.id}"><b class="rate">${pct(p.pct)}</b><p class="grow t3">${p.end === p.start ? `${monthName(p.start)} بس` : `من ${monthName(p.start)}${p.end ? ` لحد ${monthName(p.end)}` : ''}`}${inTerm(p, now) && ' · النسبة الحالية'}</p>
        <button class="ib" style="margin-inline-end:-12px" data-act="partner" data-id="${p.id}" aria-label="تعديل ${p.name} من ${monthName(p.start)}">${icon('edit')}</button></div>`)}</div>`;
  })}</div><p class="t2" style="margin-top:16px">الأرقام من صافي ${monthName(now)} لحد دلوقتي. الباقي ليك ${total(rest)}.</p>`}`;
};

export const SYNC = { off: '', busy: 'بيزامن', ok: 'متزامن', offline: 'من غير نت', error: 'المزامنة واقفة' };
const link = (href, i, l, s) => html`<a class="row" href="${href}">${icon(i)}<div class="grow"><p>${l}</p><p class="t3">${s}</p></div>${icon('next')}</a>`;
const more = () => html`<div class="head"><h1>المزيد</h1></div><div class="card">
  ${link('#/followups', 'bell', 'المتابعة', `${all('followups').filter(f => !f.done).length} مفتوحة`)}${link('#/accounts', 'key', 'الأكونتات', 'مين مشترك في أنهي أكونت')}${link('#/partners', 'pie', 'الشركاء', 'نصيب كل شريك من الصافي')}${link('#/settings', 'gear', 'الإعدادات', 'ربط الشيت والنسخة الاحتياطية والمظهر')}</div>`;

const settings = () => {
  const theme = localStorage.getItem('am-manager:theme') || 'auto', on = ui.sync !== 'off';
  return html`<div class="head"><h1>الإعدادات</h1></div>
  <div class="card"><div class="row"><label class="grow" for="s-cur">العملة الأساسية</label><select id="s-cur" data-set="cur" style="width:150px">${Object.entries(CUR).map(([k, l]) => html`<option value="${k}" ${k === defCur() ? html`selected` : ''}>${l} ${k}</option>`)}</select></div>
  <div class="row"><label class="grow" for="s-th">المظهر</label><select id="s-th" data-set="theme" style="width:150px">${[['auto', 'زي الجهاز'], ['light', 'فاتح'], ['dark', 'غامق']].map(([k, l]) => html`<option value="${k}" ${k === theme ? html`selected` : ''}>${l}</option>`)}</select></div></div>
  <section><div class="sh"><h2>النسخة الاحتياطية</h2></div><div class="card" style="padding:16px"><p class="t2" style="margin-bottom:12px">${on ? 'بياناتك على الجهاز ده وفي الشيت. النسخة دي أمان زيادة.' : 'بياناتك محفوظة على الجهاز ده بس. لو مسحت بيانات المتصفح هتتمسح، فنزّل نسخة كل فترة.'}</p>
    <div class="btns"><button class="btn" data-act="export">${icon('down')}تنزيل نسخة</button><button class="btn" data-act="import">${icon('up')}استرجاع نسخة</button></div></div></section>
  <section><div class="sh"><h2>Google Sheets</h2></div><div class="card" style="padding:16px"><p class="t2" style="margin-bottom:12px">${on ? html`${SYNC[ui.sync]}${ui.syncMsg && html`: ${ui.syncMsg}`}` : 'اربط التطبيق بالشيت بتاعك، وكل أجهزتك هتشوف نفس البيانات.'}</p>
    <div class="btns">${on ? html`<button class="btn" data-act="sync">${icon('cloud')}زامن دلوقتي</button><button class="btn" data-act="phone">${icon('phone')}اربط جهاز تاني</button><button class="btn del" data-act="unsync">افصل الجهاز ده</button>` : html`<button class="btn pri" data-act="connect">${icon('sheet')}ربط بالشيت</button>`}</div></div></section>
  <section><div class="sh"><h2>التثبيت على الموبايل</h2></div><div class="card" style="padding:16px">${matchMedia('(display-mode:standalone)').matches ? html`<p>التطبيق متثبت على الجهاز ده.</p>` : html`${ui.install && html`<button class="btn" data-act="install" style="margin-bottom:12px">${icon('down')}ثبّت التطبيق</button>`}
    <p class="t2">أندرويد: افتح قايمة Chrome واختار «تثبيت التطبيق».</p><p class="t2">آيفون: من Safari دوس زرار المشاركة واختار «إضافة إلى الشاشة الرئيسية».</p>`}</div></section>`;
};

export const routes = { '': home, clients, client, sites, expenses, followups, accounts, partners, more, settings };
const NAV = [['', 'month', 'الشهر'], ['clients', 'users', 'المشتركين'], ['sites', 'globe', 'المواقع'], ['expenses', 'wallet', 'المصروفات'],
  ['followups', 'bell', 'المتابعة', 'wide'], ['accounts', 'key', 'الأكونتات', 'wide'], ['partners', 'pie', 'الشركاء', 'wide'], ['settings', 'gear', 'الإعدادات', 'wide'], ['more', 'more', 'المزيد', 'narrow']];
export const nav = at => html`<div class="brand">${mark}</div>${NAV.map(([r, i, l, k]) => {
  const on = r === at || (r === 'clients' && at === 'client') || (r === 'more' && ['followups', 'accounts', 'partners', 'settings'].includes(at));
  return html`<a href="#/${r}" class="${k}" ${on ? html`aria-current="page"` : ''}>${icon(i)}${l}</a>`;
})}`;
// Syncing shows here only when it needs attention; its normal state is in the settings.
export const top = () => html`<div class="bar"><a href="#/" aria-label="الصفحة الأولى">${mark}</a>${['error', 'offline'].includes(ui.sync) && html`<button class="sync ${ui.sync}" data-act="sync" aria-label="${SYNC[ui.sync]}، زامن دلوقتي">${icon('cloud')}${SYNC[ui.sync]}</button>`}</div>`;
