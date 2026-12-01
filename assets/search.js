/* Site-wide search (Ctrl+K), clickable "procedure N" cross-references,
   and a top menu that follows the current procedure. Loaded after site.js. */
(() => {
  const strip = h => String(h || '').replace(/<[^>]+>/g, ' ').replace(/&nbsp;/g, ' ').replace(/&amp;/g, '&').replace(/\{\{\w+\}\}/g, ' ').replace(/\s+/g, ' ').trim();
  const esc = s => String(s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));

  /* ---------------- Search index ---------------- */
  let INDEX = null;
  function buildIndex() {
    const out = [];
    const add = (n, title, sub, text, go, w = 0) => out.push({ n, w, title: strip(title), sub: strip(sub), text: strip(text), go, hay: (strip(title) + ' ' + strip(sub) + ' ' + strip(text)).toLowerCase() });
    procs().forEach(p => {
      const live = isLive(p);
      add(p.n, p.name, `Procedure ${p.n}${live ? '' : ' · coming soon'}`, p.desc, { n: p.n }, 6);
      if (p.module === 'declaration') {
        (C.taxes || []).filter(t => t.enabled !== false).forEach(t => add(4, t.name, 'Procedure 4 · Tax type (pick your sector in the guide to see it)', [t.am, t.sub, ...Object.values(t.content || {})].join(' '), { n: 4, el: 'guide' }));
        (C.calendar || []).forEach(x => add(4, x.title, 'Procedure 4 · Tax calendar · ' + x.when, x.text, { n: 4, el: 'calendar' }));
        (C.penalties || []).forEach(x => add(4, x.title, 'Procedure 4 · Penalties · ' + x.ref, x.text, { n: 4, el: 'penalties' }));
        add(4, 'Are you a federal taxpayer?', 'Procedure 4 · Eligibility', 'federal regional city revenue bureau sole proprietor company NGO', { n: 4, el: 'who' });
        add(4, 'Tax calculators', 'Procedure 4 · Tools', 'salary PAYE business income VAT rental late penalties interest calculator', { n: 4, el: 'calculators' });
        return;
      }
      if (!live || !p.page) return;
      (p.page.sections || []).forEach(s => {
        if (s.title || s.html) add(p.n, s.title || strip(s.html).slice(0, 80), `Procedure ${p.n} · ${p.name}`, [s.intro, s.html].join(' '), { n: p.n, sec: s.id }, 3);
        (s.items || []).forEach(it => add(p.n, it.title || it.q || `${it.value} ${it.label}`, `Procedure ${p.n} · ${s.nav || s.title || p.name}`, [it.text, it.a, it.label, it.ref, it.where, it.time, it.desc].join(' '), { n: p.n, sec: s.id, q: it.q }));
      });
    });
    return out;
  }
  function search(q) {
    const toks = q.toLowerCase().split(/\s+/).filter(Boolean);
    if (!toks.length) return [];
    return INDEX.filter(e => toks.every(t => e.hay.includes(t)))
      .map(e => ({ e, score: e.w + toks.reduce((a, t) => a + (e.title.toLowerCase().includes(t) ? 10 : 0) + (e.sub.toLowerCase().includes(t) ? 2 : 0) + 1, 0) - e.title.length / 200 }))
      .sort((a, b) => b.score - a.score).slice(0, 40).map(x => x.e);
  }
  function snippet(e, toks) {
    const t = e.text; if (!t) return '';
    const low = t.toLowerCase(); let i = -1;
    for (const k of toks) { i = low.indexOf(k); if (i >= 0) break; }
    const start = Math.max(0, i - 60), s = (start ? '…' : '') + t.slice(start, start + 170) + (t.length > start + 170 ? '…' : '');
    return mark(s, toks);
  }
  const mark = (s, toks) => toks.reduce((h, k) => h.replace(new RegExp('(' + k.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + ')', 'gi'), '<mark>$1</mark>'), esc(s));

  /* ---------------- Search UI ---------------- */
  let results = [], sel = 0;
  const box = () => document.getElementById('srch'), input = () => document.getElementById('srchQ'), list = () => document.getElementById('srchRes');
  const SUGGEST = ['register for VAT', 'refund', 'objection 21 days', 'TIN', 'instalments', 'tax clearance', 'penalty waiver', 'seizure', 'private ruling', 'records 5 years'];
  window.openSearch = () => {
    if (!C) return;
    INDEX = INDEX || buildIndex();
    box().hidden = false; document.body.style.overflow = 'hidden';
    input().value = ''; render(''); setTimeout(() => input().focus(), 30);
  };
  window.closeSearch = () => { box().hidden = true; document.body.style.overflow = ''; };
  function render(q) {
    const toks = q.toLowerCase().split(/\s+/).filter(Boolean);
    results = search(q); sel = 0;
    if (!q.trim()) { list().innerHTML = `<div class="srch-empty">Search every live procedure, tax type, deadline and penalty.</div><div class="srch-hint">${SUGGEST.map(s => `<button type="button" data-sugg="${esc(s)}">${esc(s)}</button>`).join('')}</div>`; return; }
    list().innerHTML = results.length ? results.map((e, i) => `<button type="button" role="option" class="sr ${i === 0 ? 'on' : ''}" data-i="${i}"><span class="sr-n">${e.n}</span><span><b>${mark(e.title, toks)}</b><small>${esc(e.sub)}</small>${e.text ? `<span class="sr-s">${snippet(e, toks)}</span>` : ''}</span></button>`).join('')
      : `<div class="srch-empty">No results for “${esc(q)}”. Try a shorter word, e.g. “refund” or “VAT”.</div>`;
  }
  function choose(i) {
    const q = input().value; if (q.trim()) { const fresh = search(q); if (fresh[i] !== results[i]) { results = fresh; } }
    const e = results[i]; if (!e) return;
    closeSearch();
    const g = e.go;
    if (curProc !== g.n) showProc(g.n);
    setTimeout(() => {
      let el = g.sec ? document.getElementById('ps_' + g.sec) : g.el ? document.getElementById(g.el) : document.getElementById('procs');
      if (!el) return;
      if (g.sec && el.hidden) setAud('');
      if (g.q) { const d = [...el.querySelectorAll('details')].find(x => strip(x.querySelector('summary').innerHTML) === strip(g.q)); if (d) { d.open = true; el = d; } }
      el.scrollIntoView({ behavior: 'smooth', block: 'start' });
      el.classList.remove('flash'); void el.offsetWidth; el.classList.add('flash');
    }, curProc === g.n ? 30 : 260);
  }
  document.addEventListener('input', e => { if (e.target.id === 'srchQ') render(e.target.value); });
  document.addEventListener('click', e => {
    const s = e.target.closest('[data-sugg]'); if (s) { input().value = s.dataset.sugg; render(s.dataset.sugg); input().focus(); return; }
    const r = e.target.closest('.sr'); if (r) choose(+r.dataset.i);
  });
  addEventListener('keydown', e => {
    const open = box() && !box().hidden;
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') { e.preventDefault(); open ? closeSearch() : openSearch(); return; }
    if (!open && e.key === '/' && !/input|textarea|select/i.test(document.activeElement.tagName)) { e.preventDefault(); openSearch(); return; }
    if (!open) return;
    if (e.key === 'Escape') closeSearch();
    else if (e.key === 'Enter') { e.preventDefault(); choose(sel); }
    else if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault(); if (!results.length) return;
      sel = (sel + (e.key === 'ArrowDown' ? 1 : -1) + results.length) % results.length;
      list().querySelectorAll('.sr').forEach((b, i) => b.classList.toggle('on', i === sel));
      list().querySelector('.sr.on').scrollIntoView({ block: 'nearest' });
    }
  });

  /* ---------------- Clickable "procedure N" references ---------------- */
  const TEST = /\bprocedures?\s+\d{1,2}\b/i;
  const RX = /\b(procedures?)(\s+)(\d{1,2})((?:\s*(?:,|and|or)\s*\d{1,2})*)\b/gi;
  const valid = d => procs().some(p => p.n === +d);
  const plink = (d, label) => valid(d) ? `<a href="?procedure=${d}" class="plink" data-proc="${d}" title="${esc(procs().find(p => p.n === +d).name)}">${label}</a>` : label;
  function linkProcs(root) {
    if (!root || !C) return;
    const w = document.createTreeWalker(root, NodeFilter.SHOW_TEXT, { acceptNode: n => n.parentElement.closest('a,button,summary,script,style,.ref,.art,.pref,.pill') ? NodeFilter.FILTER_REJECT : TEST.test(n.nodeValue) ? NodeFilter.FILTER_ACCEPT : NodeFilter.FILTER_SKIP });
    const nodes = []; while (w.nextNode()) nodes.push(w.currentNode);
    nodes.forEach(n => {
      const html = esc(n.nodeValue).replace(RX, (m, word, sp, first, rest) => rest
        ? `${word}${sp}${plink(first, first)}${rest.replace(/\d{1,2}/g, d => plink(d, d))}`
        : plink(first, `${word}${sp}${first}`));
      const t = document.createElement('template'); t.innerHTML = html; n.replaceWith(t.content);
    });
  }
  document.addEventListener('click', e => {
    const a = e.target.closest('a.plink'); if (!a) return;
    e.preventDefault(); showProc(+a.dataset.proc);
  });

  /* ---------------- Menu that follows the current procedure ---------------- */
  function updateNav() {
    const decl = curProc === declProc().n, P = procs(), i = P.findIndex(p => p.n === curProc);
    document.getElementById('navDecl').hidden = !decl;
    document.getElementById('navProc').hidden = decl;
    const prev = P[i - 1], next = P[i + 1];
    const np = document.getElementById('navPrev'), nn = document.getElementById('navNext');
    np.hidden = !prev; nn.hidden = !next;
    if (prev) { np.textContent = `‹ ${prev.n}. ${prev.name}`; np.title = prev.name; }
    if (next) { nn.textContent = `${next.n}. ${next.name} ›`; nn.title = next.name; }
  }
  document.addEventListener('click', e => {
    const a = e.target.closest('[data-nav]'); if (!a) return;
    e.preventDefault(); e.stopImmediatePropagation();
    document.getElementById('nav').classList.remove('show');
    const P = procs(), i = P.findIndex(p => p.n === curProc), k = a.dataset.nav;
    if (k === 'prev' && P[i - 1]) showProc(P[i - 1].n);
    else if (k === 'next' && P[i + 1]) showProc(P[i + 1].n);
    else if (k === 'print') window.print();
    else if (k === 'all') document.getElementById('procs').scrollIntoView({ behavior: 'smooth' });
  }, true);

  /* Hook into site.js render functions */
  const wrap = (name, after) => { const f = window[name]; window[name] = function (...a) { const r = f.apply(this, a); after(...a); return r; }; };
  wrap('showProc', () => { updateNav(); linkProcs(document.getElementById(curProc === declProc().n ? 'modDecl' : 'modProc')); linkProcs(document.getElementById('soon')); });
  wrap('buildResults', () => linkProcs(document.getElementById('p3')));
})();
