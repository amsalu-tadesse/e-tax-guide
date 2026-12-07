/* Generic renderer for procedure pages (procedures 1–13 except the custom #4).
   A page is a list of sections edited in the admin. Section types:
   rich, facts, steps, checklist, cards, callout, faq, penalties, sources.
   Items (and whole sections) can target audiences via `for: [ids]`; empty = everyone. */
let PROC = null, PAUD = '', pnavIO = null;
const audKey = n => 'etax-aud-' + n;
const chkKey = (n, s) => `etax-chk-${n}-${s}`;
const forAttr = f => (f && f.length ? ` data-for="${f.join(' ')}"` : '');
const refTag = r => (r ? `<span class="ref">${r}</span>` : '');

function renderProcPage(p, draft) {
  PROC = p;
  const pg = p.page, secs = pg.sections || [], auds = pg.audiences || [];
  PAUD = localStorage.getItem(audKey(p.n)) || '';
  if (!auds.some(a => a.id === PAUD)) PAUD = '';
  $('modProc').innerHTML = `
  ${draft ? '<div class="pdraft">👁 <b>Draft preview.</b> The public can’t see this page until it is set to <b>Live</b> in the admin.</div>' : ''}
  <div class="hero phero">
    <div class="wrap">
      <span class="pill">Procedure ${p.n} of ${procs().length} · ${draft ? 'Draft' : '● Live'}</span>
      <h1>${p.ic} ${p.name}</h1>
      ${p.am ? `<p class="pam">${p.am}</p>` : ''}
      <p>${pg.lead || p.desc}</p>
      ${auds.length ? `<div class="paud" role="radiogroup" aria-label="Show what applies to me"><span>I am a:</span>${[{ id: '', label: 'Show everything', ic: '✨' }, ...auds].map(a => `<button type="button" role="radio" data-aud="${a.id}" aria-checked="${a.id === PAUD}" class="${a.id === PAUD ? 'on' : ''}" onclick="setAud('${a.id}')">${a.ic || ''} ${a.label}</button>`).join('')}</div>` : ''}
    </div>
  </div>
  <div class="wrap pmain">
    <nav class="pnav" id="pnav" aria-label="Sections">${secs.filter(s => s.title).map(s => `<a href="#ps_${s.id}" data-sec="${s.id}"${forAttr(s.for)}><span></span>${s.nav || s.title}</a>`).join('')}
      <button type="button" class="btn btn-ghost" onclick="window.print()">🖨 Print / Save PDF</button></nav>
    <div class="pbody">${secs.map(secHtml).join('')}
      <div class="note" id="paudNote" hidden></div>
    </div>
  </div>`;
  secs.filter(s => s.type === 'checklist').forEach(s => loadChk(s.id));
  applyAud();
  spyNav();
}

function secHtml(s) {
  const it = s.items || [];
  const head = s.title ? `${s.eyebrow ? `<span class="eyebrow">${s.eyebrow}</span>` : ''}<h2>${s.title}</h2>${s.intro ? `<div class="lead">${s.intro}</div>` : ''}` : '';
  let body = '';
  switch (s.type) {
    case 'rich': body = `<div class="prich">${s.html || ''}</div>`; break;
    case 'facts': body = `<div class="dash pfacts">${it.map(x => `<div class="tile"${forAttr(x.for)}><b>${x.value}</b><span>${x.label}</span>${refTag(x.ref)}</div>`).join('')}</div>`; break;
    case 'steps': body = `<ol class="psteps">${it.map(x => `<li${forAttr(x.for)}><span class="pst-n"></span><div class="pst-b"><h4>${x.title}</h4>${x.text ? `<div class="pst-t">${x.text}</div>` : ''}<div class="pst-m">${x.where ? `<span>📍 ${x.where}</span>` : ''}${x.time ? `<span>⏱ ${x.time}</span>` : ''}${refTag(x.ref)}</div></div></li>`).join('')}</ol>`; break;
    case 'checklist': body = `<div class="pchk-h"><span class="pchk-c" id="chkc_${s.id}"></span><button type="button" class="linkbtn" onclick="resetChk('${s.id}')">Reset</button></div>
      <div class="checks pchk">${it.map((x, j) => `<label class="check"${forAttr(x.for)}><input type="checkbox" data-chk="${s.id}" data-j="${j}" onchange="saveChk('${s.id}')"><span>${x.title}${x.text ? `<small>${x.text}</small>` : ''}${x.ref ? `<small class="pref">${x.ref}</small>` : ''}</span></label>`).join('')}</div>`; break;
    case 'cards': body = `<div class="pcards">${it.map(x => `<div class="pcard ${x.tone || ''}"${forAttr(x.for)}>${x.ic ? `<div class="pc-ic">${x.ic}</div>` : ''}<h4>${x.title}</h4>${x.text ? `<div class="pc-t">${x.text}</div>` : ''}${refTag(x.ref)}</div>`).join('')}</div>`; break;
    case 'callout': body = `<div class="note ${s.tone && s.tone !== 'info' ? s.tone : ''}" style="margin:0">${s.html || ''}</div>`; break;
    case 'faq': body = `<div class="pfaq">${it.map(x => `<details${forAttr(x.for)}><summary>${x.q}</summary><div>${x.a || ''}</div></details>`).join('')}</div>`; break;
    case 'penalties': body = `<div class="pen-grid">${it.map(x => `<div class="pen"${forAttr(x.for)}><h4>${x.title}</h4><p>${x.text || ''}</p><div class="art">${x.ref || ''}</div></div>`).join('')}</div>`; break;
    case 'sources': body = `<div class="src">${it.map(x => `<a href="${x.url}" target="_blank"${/^https?:/.test(x.url) ? ' rel="noopener"' : ''}${forAttr(x.for)}><span class="ic">${x.ic || '📘'}</span><span><b>${x.title}</b><small>${x.desc || ''}</small></span></a>`).join('')}</div>`; break;
  }
  const cls = s.type === 'callout' && !s.title ? 'psec pbare' : 'panel psec';
  return `<section class="${cls}" id="ps_${s.id}" data-sec="${s.id}"${forAttr(s.for)}>${head}${body}</section>`;
}

/* Audience filter: hide items and sections not meant for the chosen audience */
function setAud(id) {
  PAUD = id;
  localStorage.setItem(audKey(PROC.n), id);
  document.querySelectorAll('.paud button').forEach(b => { const on = b.dataset.aud === id; b.classList.toggle('on', on); b.setAttribute('aria-checked', on); });
  applyAud();
}
function applyAud() {
  document.querySelectorAll('#modProc [data-for]').forEach(el => { el.hidden = !!PAUD && !el.dataset.for.split(' ').includes(PAUD); });
  const a = (PROC.page.audiences || []).find(x => x.id === PAUD), n = $('paudNote');
  if (n) { n.hidden = !a; if (a) n.innerHTML = `Showing what applies to: <b>${a.ic || ''} ${a.label}</b>. <button type="button" class="linkbtn" onclick="setAud('')">Show everything</button>`; }
  (PROC.page.sections || []).filter(s => s.type === 'checklist').forEach(s => countChk(s.id));
}

/* Checklists remember ticks on this device */
function loadChk(id) {
  const on = JSON.parse(localStorage.getItem(chkKey(PROC.n, id)) || '[]');
  document.querySelectorAll(`[data-chk="${id}"]`).forEach(i => { i.checked = on.includes(+i.dataset.j); });
}
function saveChk(id) {
  const on = [...document.querySelectorAll(`[data-chk="${id}"]:checked`)].map(i => +i.dataset.j);
  localStorage.setItem(chkKey(PROC.n, id), JSON.stringify(on));
  countChk(id);
}
function resetChk(id) { localStorage.removeItem(chkKey(PROC.n, id)); loadChk(id); countChk(id); }
function countChk(id) {
  const all = [...document.querySelectorAll(`[data-chk="${id}"]`)].filter(i => !i.closest('[hidden]'));
  const done = all.filter(i => i.checked).length, el = $('chkc_' + id);
  if (el) el.innerHTML = done === all.length && all.length ? `✅ All ${all.length} ready` : `${done} of ${all.length} ready`;
}

/* Highlight the section in view */
function spyNav() {
  if (pnavIO) pnavIO.disconnect();
  const links = [...document.querySelectorAll('#pnav a')];
  pnavIO = new IntersectionObserver(es => es.forEach(e => { if (e.isIntersecting) links.forEach(a => a.classList.toggle('on', a.dataset.sec === e.target.dataset.sec)); }), { rootMargin: '-35% 0px -60% 0px' });
  document.querySelectorAll('#modProc .psec').forEach(s => pnavIO.observe(s));
}
