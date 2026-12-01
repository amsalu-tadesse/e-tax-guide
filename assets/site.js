/* e-Tax Guide public site. All repeating content comes from the backend
   (/api/content, falling back to data/content.json for static hosting). */
let C = null, R = {}, TAX = {}, NOTES = {}, MAJORS = [], ALLDIV = [];

/* ---------------- Helpers ---------------- */
const $ = id => document.getElementById(id);
const fmt = n => 'ETB ' + (Math.round(n * 100) / 100).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const brk = (v, B) => { for (const b of B) { if (b.upTo == null || v <= b.upTo) return { tax: Math.max(0, v * b.rate / 100 - b.deduction), rate: b.rate / 100 }; } return { tax: 0, rate: 0 }; };
const payeTable = () => { const B = R.payeBrackets; return `<div class="tbl"><table><tr><th>Monthly income (ETB)</th><th>Rate</th><th>Deduction (ETB)</th></tr>${B.map((b, i) => `<tr><td>${i ? (B[i - 1].upTo + 1).toLocaleString() : '0'} – ${b.upTo == null ? 'above' : b.upTo.toLocaleString()}</td><td>${b.rate}%</td><td>${(+b.deduction).toLocaleString()}</td></tr>`).join('')}</table></div><p style="font-size:13px;color:#5b6478">Tax = income × rate − deduction.</p>`; };
/* Expand {{SNIPPET}} tokens written in the admin */
const fill = s => (s || '').replace(/\{\{(\w+)\}\}/g, (m, k) => k === 'PAYE_TABLE' ? payeTable() : (C.snippets[k] != null ? C.snippets[k] : ''));
const exHtml = e => !e || !e.title ? '' : `<div class="ex"><div class="ex-h"><span>Example</span>${e.title}</div><div class="ex-s">${e.story || ''}</div><div class="tbl" style="border:none;border-radius:0"><table>${(e.rows || []).map(r => `<tr class="${r.style || ''}"><td>${r.label}</td><td>${r.amount}</td></tr>`).join('')}</table></div>${e.note ? `<div class="ex-n">${e.note}</div>` : ''}</div>`;

/* ---------------- Load content ---------------- */
async function loadContent() {
  for (const u of ['/api/content', 'data/content.json']) {
    try { const r = await fetch(u, { cache: 'no-cache' }); if (r.ok) return await r.json(); } catch (e) { /* try next */ }
  }
  throw new Error('Content unavailable');
}

function init(c) {
  C = c; R = c.rates;
  TAX = Object.fromEntries(c.taxes.map(t => [t.id, t]));
  NOTES = Object.fromEntries(c.noteGroups.map(g => [g.id, g.notes]));
  MAJORS = c.majors;
  ALLDIV = MAJORS.flatMap(M => M.divisions.map(d => ({ ...d, M })));

  const s = c.site;
  $('heroPill').textContent = s.heroPill;
  $('heroTitle').textContent = s.heroTitle;
  $('heroText').innerHTML = s.heroText;
  $('heroAmharic').textContent = s.heroAmharic || '';
  $('heroStats').innerHTML = (s.stats || []).map(x => `<div><b>${x.value}</b><span>${x.label}</span></div>`).join('');
  $('asOf').textContent = c.meta.asOf;
  document.querySelectorAll('.asOfTxt').forEach(el => el.textContent = c.meta.asOf);
  document.querySelectorAll('[data-r]').forEach(el => { const v = R[el.dataset.r]; if (v != null) el.textContent = el.dataset.fmt === 'n' ? (+v).toLocaleString('en-US') : v; });
  $('li').value = R.interestDefault;

  $('calGrid').innerHTML = c.calendar.map(x => `<div class="cal-item ${x.kind}"><div class="when">${x.when}</div><h4>${x.title}</h4><p>${x.text}</p></div>`).join('');
  $('penGrid').innerHTML = c.penalties.map(p => `<div class="pen"><h4>${p.title}</h4><p>${p.text}</p><div class="art">${p.ref}</div></div>`).join('');
  $('srcGrid').innerHTML = c.sources.map(x => { const ext = /^https?:/.test(x.url); return `<a href="${x.url}" target="_blank"${ext ? ' rel="noopener"' : ''}><span class="ic">${x.ic}</span><span><b>${x.title}</b><small>${x.desc}</small></span></a>`; }).join('');

  renderSectors(); calcSal(); calcC(); calcV(); calcR(); calcL();
  initEffects();
  renderProcs();
  showProc(procFromUrl(), false);
}

/* ---------------- Taxpayer type suggestion ---------------- */
const TT_NAME = { co: 'Company', pe: 'Federal public enterprise', gov: 'Federal government body / agency', ngo: 'NGO / civil society / international organization', nr: 'Non-resident' };
function suggestType(d) {
  let why = `Businesses licensed under <b>ESIC ${d.c}</b> are normally registered as a <b>company</b> (Share Co., PLC, one-person PLC or partnership), so we picked that.`;
  if (d.alt && d.alt.type) why += ` If you are one of the ${d.alt.who}, change it to <b>${TT_NAME[d.alt.type]}</b>.`;
  if (d.flags.dig) why += ` A foreign company selling digital services into Ethiopia without a local branch should choose <b>Non-resident</b>.`;
  return { tt: 'co', why };
}
function ttChanged() { $('ttAuto').hidden = true; }

/* ---------------- Sectors ---------------- */
let sel = null, curMajor = null;
const range = M => M.divisions.length ? `Division${M.divisions.length > 1 ? 's' : ''} ${M.divisions[0].c}${M.divisions.length > 1 ? '–' + M.divisions[M.divisions.length - 1].c : ''}` : 'No divisions yet';
function renderSectors() {
  const q = $('q').value.trim().toLowerCase();
  const box = $('divBox');
  if (q) {
    $('sectors').innerHTML = '';
    const hits = ALLDIV.filter(d => (d.c + ' ' + d.n + ' ' + d.M.n + ' ' + (d.eg || '')).toLowerCase().includes(q));
    box.hidden = false;
    $('divTitle').textContent = hits.length ? `${hits.length} matching division${hits.length > 1 ? 's' : ''}` : 'No match. Try a broader word.';
    $('divList').innerHTML = hits.map(divBtn).join('');
    return;
  }
  $('sectors').innerHTML = MAJORS.map(M =>
    `<button class="sector ${curMajor === M.m ? 'sel' : ''}" onclick="openMajor(${M.m})"><span class="ic">${M.ic}</span><span class="code">MAJOR DIVISION ${M.m}</span><b>${M.n}</b><span>${range(M)}</span></button>`).join('');
  if (curMajor) {
    const M = MAJORS.find(x => x.m === curMajor); box.hidden = false;
    $('divTitle').textContent = `${M.ic} Major Division ${M.m}: choose your division`;
    $('divList').innerHTML = M.divisions.map(d => divBtn({ ...d, M })).join('');
  } else box.hidden = true;
}
function divBtn(d) { return `<button class="div ${sel && sel.c === d.c ? 'sel' : ''}" onclick="pick('${d.c}')"><span class="dc">${d.c}</span><span><b>${d.n}</b><small>${d.M.n}</small>${d.eg ? `<small style="display:block;margin-top:4px">${d.eg}</small>` : ''}</span></button>`; }
function openMajor(m) { curMajor = curMajor === m ? null : m; renderSectors(); if (curMajor) $('divBox').scrollIntoView({ behavior: 'smooth', block: 'nearest' }); }
function pick(c) {
  const d = ALLDIV.find(x => x.c === c);
  sel = { ...d, dig: !!d.flags.dig, ic: d.M.ic, notes: NOTES[d.notes] || [] }; curMajor = d.M.m;
  $('to2').disabled = false;
  $('selInfo').innerHTML = `Selected: <b>ESIC ${d.c}</b> · ${d.n}`;
  ['exc', 'imp', 'rent', 'div', 'exp', 'prof'].forEach(k => { $('c_' + k).checked = !!d.flags[k]; });
  const sg = suggestType(d);
  $('ttype').value = sg.tt;
  $('ttAuto').hidden = false;
  $('ttWhy').innerHTML = sg.why;
  renderSectors();
}
function go(n) {
  if (n === 2 && !sel) return;
  if (n === 3) buildResults();
  [1, 2, 3].forEach(i => { $('p' + i).hidden = i !== n; $('st' + i).className = 'step' + (i === n ? ' on' : i < n ? ' done' : ''); });
  $('guide').scrollIntoView({ behavior: 'smooth' });
}
const val = n => document.querySelector(`input[name=${n}]:checked`).value;
const ck = id => $('c_' + id).checked;

/* When each tax type applies (chosen per tax in the admin) */
const RULES = {
  always: () => true,
  commercial: x => x.commercial,
  emp: () => ck('emp'),
  vat: x => x.vat,
  imp: () => ck('imp'),
  exc: () => ck('exc'),
  rent: () => ck('rent'),
  div: x => ck('div') || x.tt === 'co',
  dig: x => sel.dig || x.tt === 'nr',
  stamp: x => x.commercial || ck('stamp') || ck('emp'),
  prof: () => ck('prof'),
  exp: () => ck('exp')
};

function buildResults() {
  const tt = $('ttype').value, turn = val('turn');
  const ttName = { co: 'Company', pe: 'Federal public enterprise', gov: 'Federal government body', ngo: 'NGO / international org.', nr: 'Non-resident' }[tt];
  const vat = turn === 'high' || ck('vatvol');
  const commercial = turn !== 'none' && tt !== 'gov';
  const x = { tt, vat, commercial };
  const list = C.taxes.filter(t => t.enabled !== false && (RULES[t.rule] || RULES.always)(x)).map(t => t.id);
  const thr = (+R.vatThreshold).toLocaleString('en-US');
  $('profile').innerHTML =
    `<span class="badge">${sel.ic} ESIC ${sel.c} · ${sel.n}</span><span class="badge cat">Federal · ${commercial ? 'Category A' : 'Withholding agent'}</span>
    <span class="badge">${ttName}</span>
    <span class="badge ${vat ? '' : 'warn'}">${vat ? `VAT-registered (${R.vat}%)` : 'Not VAT-registered'}</span>
    <span class="badge">${list.length} tax types</span>`;
  let notes = '';
  if (ck('inc')) notes += `<div class="note"><b>🎁 Investment incentive:</b> an income tax holiday exempts business income tax for the approved period, but you must <b>still file annual returns</b>, withhold PAYE and 3% WHT, and charge VAT. MAT (${R.mat}%) applies after incentives (Proc. 1395/2025; Reg. 586/2026).</div>`;
  if (tt === 'gov' || tt === 'ngo') notes += `<div class="note"><b>🏛 Withholding agent:</b> your main federal duties are withholding employees' PAYE and 3% on supplier payments, and remitting both monthly. Any income-generating business activity is taxed like a company.</div>`;
  if (sel.notes.length) notes += `<div class="note"><b>💡 ESIC ${sel.c}, ${sel.n}: key points</b><ul style="margin:8px 0 0;padding-left:20px">${sel.notes.map(n => `<li>${n}</li>`).join('')}</ul></div>`;
  if (turn === 'low' && !vat) notes += `<div class="note warn">Once your turnover passes <b>ETB ${thr}</b> in any 12 months, you must register for VAT. Register within the time set by the authority to avoid penalties of ETB 2,000 a month plus 100% of the VAT you should have charged.</div>`;
  if (!vat && ['co', 'pe', 'nr'].includes(tt)) notes += `<div class="note warn"><b>⚠️ VAT registration may be required anyway:</b> VAT Registration Directive No. 1104/2025 requires Category A taxpayers, which include every company and other body, and anyone who must keep books, to register for VAT whatever their turnover. Confirm your position with MoR (see procedure 1, VAT registration).</div>`;
  notes += `<div class="note"><b>First step for everyone:</b> get a <b>TIN</b> and register on the e-Tax portal. <b>Failing to register</b> costs 25% of the tax due for the unregistered period, or ETB 1,000 a month if no tax was due (Art. 101 → 118).</div>`;
  $('sectorNotes').innerHTML = notes;

  buildDash(list);
  const tabs = [['period', '📅 Tax period'], ['calc', '🧮 How to calculate'], ['when', '⏰ When to pay'], ['where', '📍 Where to pay'], ['late', '⚠️ If not paid on time'], ['docs', '📂 Documentation & other issues']];
  $('taxCount').textContent = `${list.length} tax${list.length === 1 ? '' : 'es'}`;
  $('taxCountSub').textContent = `${list.length} item${list.length === 1 ? '' : 's'} · tap one to open`;
  $('taxList').innerHTML = list.map((k, i) => {
    const t = TAX[k];
    return `
   <div class="tax ${i === 0 ? 'open' : ''}" id="tx_${k}">
    <button class="tax-h" onclick="this.parentElement.classList.toggle('open')"><span class="tax-num" aria-label="Tax ${i + 1} of ${list.length}">${i + 1}</span><span class="ic">${t.ic}</span><span><b>${t.name}</b><small>${t.am ? t.am + ' · ' : ''}${t.sub}</small></span><span class="meta"><span class="chip ${t.freq}">${t.freqLabel}</span><span class="chev">▾</span></span></button>
    <div class="tax-b">
      <div class="tabs">${tabs.map((tb, j) => `<button class="${j === 0 ? 'on' : ''}" onclick="tab('${k}',${j})">${tb[1]}</button>`).join('')}</div>
      ${tabs.map((tb, j) => `<div class="tab-c ${j === 0 ? 'on' : ''}" data-title="${tb[1]}">${fill(t.content[tb[0]] || (tb[0] === 'where' ? '{{WHERE}}' : '')) + (tb[0] === 'calc' ? exHtml(t.example) : '')}</div>`).join('')}
    </div></div>`;
  }).join('');
}

function buildDash(list) {
  const items = { m: [], q: [], a: [] };
  list.forEach(k => (TAX[k].deadlines || []).forEach(d => items[d.col] && items[d.col].push([d.label, d.when])));
  items.a.push(['Keep records for at least 5 years', 'Art. 17']);
  const monthly = list.filter(k => TAX[k].freq === 'm');
  const hasBIT = list.includes('BIT');
  const col = (t, its) => `<div class="tl-col"><h4>${t}</h4>${its.length ? its.map(i => `<div class="tl-item"><i></i><span>${i[0]}<small>${i[1]}</small></span></div>`).join('') : '<div class="tl-item"><span style="color:#5b6478">Nothing here</span></div>'}</div>`;
  $('dash').innerHTML = `
   <div class="dash">
     <div class="tile"><b>${list.length}</b><span>Federal tax types</span></div>
     <div class="tile m"><b>${monthly.length}</b><span>Monthly obligations</span></div>
     <div class="tile q"><b>${hasBIT ? 4 : 0}</b><span>Quarterly advances / year</span></div>
     <div class="tile a"><b>${hasBIT ? C.site.annualDeadline : '–'}</b><span>Annual return deadline</span></div>
   </div>
   <div class="check-card"><h3>🗓️ Your filing deadlines at a glance</h3>
     <div class="tl">${col('Every month', items.m)}${col('Quarterly / per transaction', items.q)}${col('Every year', items.a)}</div></div>
   <div class="toolbar"><div class="jump">${list.map(k => `<button onclick="openTax('${k}')">${TAX[k].ic} ${TAX[k].short || TAX[k].name}</button>`).join('')}</div>
     <div><button class="linkbtn" onclick="allTax(true)">Expand all</button><button class="linkbtn" onclick="allTax(false)">Collapse all</button></div></div>`;
}
function openTax(k) { const el = $('tx_' + k); el.classList.add('open'); el.scrollIntoView({ behavior: 'smooth', block: 'start' }); }
function allTax(o) { document.querySelectorAll('.tax').forEach(t => t.classList.toggle('open', o)); }
function ctab(i) { document.querySelectorAll('.calc-tabs button').forEach((b, j) => b.classList.toggle('on', i === j)); document.querySelectorAll('.calc').forEach((c, j) => c.classList.toggle('on', i === j)); }
function tab(k, j) {
  const el = $('tx_' + k);
  el.querySelectorAll('.tabs button').forEach((b, i) => b.classList.toggle('on', i === j));
  el.querySelectorAll('.tab-c').forEach((c, i) => c.classList.toggle('on', i === j));
}

/* ---------------- Calculators ---------------- */
const g = id => Math.max(0, parseFloat($(id).value) || 0);
const ln = (a, b) => `<div class="ln"><span>${a}</span><b>${b}</b></div>`;
function calcSal() {
  if (!C) return; const s = g('sal'); const r = brk(s, R.payeBrackets); const pen = s * R.pensionEmployee / 100;
  $('salOut').innerHTML = `<div class="ln"><span>Monthly income tax</span></div><div class="big">${fmt(r.tax)}</div>${ln('Marginal rate', Math.round(r.rate * 100) + '%')}${ln('Effective rate', s ? (r.tax / s * 100).toFixed(2) + '%' : '0%')}${ln(`Employee pension (${R.pensionEmployee}%)`, fmt(pen))}${ln('Net pay (approx.)', fmt(s - r.tax - pen))}`;
}
function calcC() {
  if (!C) return; const t = $('bt').value, to = g('to'), p = g('tp');
  $('toL').textContent = { std: 'Annual turnover (ETB)', bank: 'Net banking income (ETB)', ins: 'Gross premium income (ETB)' }[t];
  const reg = p * R.cit / 100, mat = to * R.mat / 100, pay = Math.max(reg, mat);
  $('cOut').innerHTML = `<div class="ln"><span>Tax payable</span></div><div class="big">${fmt(pay)}</div>${ln(`Regular tax (${R.cit}%)`, fmt(reg))}${ln(`Minimum tax (${R.mat}%)`, fmt(mat))}${ln('Applies', reg >= mat ? 'Regular tax' : 'Minimum alternative tax')}`;
}
function calcV() {
  if (!C) return; const s = g('vs'), z = g('vz'), p = g('vp'), c = g('vc'); const o = s * R.vat / 100, i = p * R.vat / 100, n = o - i - c;
  $('vOut').innerHTML = `<div class="ln"><span>${n >= 0 ? 'VAT payable this month' : 'Credit carried forward'}</span></div><div class="big">${fmt(Math.abs(n))}</div>${ln(`Output VAT (${R.vat}%)`, fmt(o))}${ln('Zero-rated output', fmt(0) + ' on ' + fmt(z))}${ln('Input VAT', fmt(i))}${ln('Credit b/f', fmt(c))}`;
}
function calcR() {
  if (!C) return; const gr = g('rg'), net = Math.max(0, gr - g('re')), tax = net * R.rental / 100;
  $('rOut').innerHTML = `<div class="ln"><span>Annual rental income tax</span></div><div class="big">${fmt(tax)}</div>${ln('Taxable rental income', fmt(net))}${ln('Effective rate on gross', gr ? (tax / gr * 100).toFixed(2) + '%' : '0%')}`;
}
function calcL() {
  const t = g('lt'), m = g('lm'), filed = $('lf').value === 'yes', ir = g('li');
  let lf = 0; if (!filed && m > 0) { lf = Math.min(t * .05 * Math.ceil(m), t * .25); lf = Math.max(lf, Math.min(10000, t)); if (t === 0) lf = 10000 * Math.ceil(m); }
  let lp = 0; if (m > 0 && t > 0) { lp = Math.min(t * .05 + t * .02 * Math.max(0, Math.ceil(m) - 1), t); }
  const it = t * ir / 100 * m / 12; const tot = t + lf + lp + it;
  $('lOut').innerHTML = `<div class="ln"><span>Total amount due (estimate)</span></div><div class="big">${fmt(tot)}</div>${ln('Original tax', fmt(t))}${ln('Late filing penalty', fmt(lf))}${ln('Late payment penalty', fmt(lp))}${ln('Interest (' + ir + '% p.a.)', fmt(it))}<div class="ln" style="font-size:12px;margin-top:6px"><span>The interest rate is set each quarter: the highest commercial lending rate + 15%. Check the rate published by MoR.</span></div>`;
}

/* ---------------- 13 tax administration procedures ---------------- */
/* #4 (module "declaration") is the custom guide on this page; others are generic pages
   (assets/procedure.js) once their status is "live", otherwise "coming soon". */
const procs = () => C.procedures || [];
const declProc = () => procs().find(p => p.module === 'declaration') || { n: 4 };
const isLive = p => !!p && (p.module === 'declaration' || (p.status === 'live' && !!p.page));
const preview = () => new URLSearchParams(location.search).get('preview') === '1';
let curProc = 4;
const procFromUrl = () => { const n = +new URLSearchParams(location.search).get('procedure'); return procs().some(p => p.n === n) ? n : declProc().n; };
function renderProcs() {
  const P = procs();
  if (!P.length) { $('procs').hidden = true; return; }
  const live = P.filter(isLive).length;
  $('procsProg').innerHTML = `${live} of ${P.length} live <span class="bar"><i style="width:${live / P.length * 100}%"></i></span>`;
  $('procTrack').innerHTML = P.map(p => `<button type="button" role="tab" class="proc ${isLive(p) ? 'live' : ''} ${p.n === curProc ? 'sel' : ''}" aria-selected="${p.n === curProc}" onclick="showProc(${p.n})" title="${p.name}">
    <span class="top"><span class="no">${p.n}</span><span class="pic">${p.ic}</span><span class="st">${isLive(p) ? '● Live' : 'Soon'}</span></span><b>${p.name}</b></button>`).join('');
}
function showProc(n, push = true) {
  const P = procs(), p = P.find(x => x.n === n) || declProc();
  curProc = p.n;
  if (push) { const u = new URL(location.href); if (curProc === declProc().n) u.searchParams.delete('procedure'); else u.searchParams.set('procedure', curProc); u.hash = ''; history.pushState({ p: curProc }, '', u); }
  const mode = p.module === 'declaration' ? 'decl' : p.page && (p.status === 'live' || (p.status === 'draft' && preview())) ? 'page' : 'soon';
  $('modDecl').hidden = mode !== 'decl';
  $('modProc').hidden = mode !== 'page';
  $('soon').hidden = mode !== 'soon';
  if (mode === 'page') renderProcPage(p, p.status !== 'live');
  if (mode === 'soon') renderSoon(p);
  renderProcs();
  /* Centre the selected card inside the strip only (don't move the page) */
  requestAnimationFrame(() => { const el = document.querySelector('.proc.sel'), t = $('procTrack'); if (el && t) t.scrollTo({ left: el.offsetLeft - t.offsetLeft - (t.clientWidth - el.clientWidth) / 2, behavior: push ? 'smooth' : 'auto' }); });
  document.title = p.name + ' · Ethiopian Federal e-Tax Guide';
  if (push) scrollTo({ top: 0, behavior: 'smooth' });
}
function renderSoon(p) {
  const P = procs(), i = P.indexOf(p), prev = P[i - 1], next = P[i + 1], live = declProc();
  const stepBtn = (q, dir) => q ? `<button type="button" onclick="showProc(${q.n})"><span style="font-size:20px">${dir < 0 ? '←' : ''}</span><span><small>${dir < 0 ? 'Previous' : 'Next'} · Procedure ${q.n}</small><b>${q.ic} ${q.name}</b></span><span style="font-size:20px">${dir > 0 ? '→' : ''}</span></button>` : '<span></span>';
  $('soon').innerHTML = `
   <div class="soon-card" data-n="${String(p.n).padStart(2, '0')}">
     <div class="soon-ic">${p.ic}</div>
     <span class="pill">Procedure ${p.n} of ${P.length}</span>
     <h2>${p.name}</h2>
     <p>${p.desc}</p>
     <div class="soon-badge"><i></i>Coming soon</div>
     <div class="soon-actions">
       ${live ? `<button type="button" class="btn btn-light" onclick="showProc(${live.n})">${live.ic} Go to ${live.name} (live) →</button>` : ''}
       <a class="btn btn-outline" href="https://etax.mor.gov.et" target="_blank" rel="noopener">🌐 MoR e-Tax portal ↗</a>
     </div>
   </div>
   <div class="soon-grid">
     <div class="soon-tile">🛠️<b>Being digitized</b><span>${p.soonNote || 'We are digitizing this procedure. It will be available here soon.'}</span></div>
     <div class="soon-tile">🏢<b>Until then</b><span>Contact your Ministry of Revenues tax branch office, or use the e-Tax portal where the service is available.</span></div>
     <div class="soon-tile">✅<b>Already available</b><span>${P.filter(isLive).map(q => `<a href="?procedure=${q.n}" onclick="event.preventDefault();showProc(${q.n})">${q.n}. ${q.name}</a>`).join(' · ')}</span></div>
   </div>
   <div class="soon-step">${stepBtn(prev, -1)}${stepBtn(next, 1)}</div>`;
}
function scrollProcs(d) { const t = $('procTrack'); t.scrollBy({ left: d * t.clientWidth * .8, behavior: 'smooth' }); }
addEventListener('popstate', () => C && showProc(procFromUrl(), false));
/* Menu and footer links point into procedure 4: switch to it first (unless the target is on the current page) */
document.addEventListener('click', e => {
  const a = e.target.closest('a[href^="#"]');
  if (!a || !C || curProc === declProc().n) return;
  const id = a.getAttribute('href').slice(1), tgt = document.getElementById(id);
  if (tgt && !tgt.closest('[hidden]')) return;
  e.preventDefault(); showProc(declProc().n);
  setTimeout(() => { const el = document.getElementById(id); if (el) el.scrollIntoView({ behavior: 'smooth' }); }, 60);
});

/* ---------------- Nav, scroll effects ---------------- */
const links = [...document.querySelectorAll('.nav a')];
const io = new IntersectionObserver(es => es.forEach(e => { if (e.isIntersecting) links.forEach(a => a.classList.toggle('active', a.getAttribute('href') === '#' + e.target.id)); }), { rootMargin: '-40% 0px -55% 0px' });
document.querySelectorAll('main section').forEach(s => io.observe(s));
links.forEach(a => a.addEventListener('click', () => $('nav').classList.remove('show')));
const pb = $('progress'), tt = $('totop');
addEventListener('scroll', () => { const h = document.documentElement; pb.style.width = (h.scrollTop / (h.scrollHeight - h.clientHeight) * 100) + '%'; tt.classList.toggle('show', h.scrollTop > 700); }, { passive: true });
function initEffects() {
  const rv = new IntersectionObserver(es => es.forEach(e => { if (e.isIntersecting) { e.target.classList.add('in'); rv.unobserve(e.target); } }), { threshold: .08 });
  document.querySelectorAll('main section, .cal-item, .pen, .src a').forEach(el => { el.classList.add('reveal'); rv.observe(el); });
}

loadContent().then(init).catch(() => {
  $('sectors').innerHTML = `<div class="note red" style="grid-column:1/-1"><b>Couldn't load the guide content.</b> Start the site with <code>node server.js</code> and open <a href="http://localhost:3000">http://localhost:3000</a>, or serve this folder over HTTP.</div>`;
});
