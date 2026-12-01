#!/usr/bin/env node
/*
 * e-Tax Guide backend: zero dependencies, Node 18+.
 *   node server.js            → http://localhost:3000  (admin at /admin)
 * Env: PORT, ADMIN_PASSWORD (sets/overrides the admin password on start)
 *
 * Content lives in data/content.json. Every save keeps the previous version
 * in data/backups/ so it can be restored from the admin.
 */
const http = require('http');
const fs = require('fs');
const fsp = fs.promises;
const path = require('path');
const crypto = require('crypto');

const ROOT = __dirname;
const DATA = path.join(ROOT, 'data');
const CONTENT = path.join(DATA, 'content.json');
const BACKUPS = path.join(DATA, 'backups');
const AUTH = path.join(DATA, 'auth.json');
const PORT = +process.env.PORT || 3000;
const SESSION_HOURS = 12;
const MAX_BACKUPS = 50;
const MAX_BODY = 5 * 1024 * 1024;

fs.mkdirSync(BACKUPS, { recursive: true });

/* ---------- Password storage (scrypt) ---------- */
const hashPw = (pw, salt = crypto.randomBytes(16).toString('hex')) =>
  ({ salt, hash: crypto.scryptSync(pw, salt, 64).toString('hex') });
const checkPw = (pw, rec) => {
  const h = crypto.scryptSync(pw, rec.salt, 64);
  return crypto.timingSafeEqual(h, Buffer.from(rec.hash, 'hex'));
};
function initAuth() {
  if (process.env.ADMIN_PASSWORD) {
    fs.writeFileSync(AUTH, JSON.stringify(hashPw(process.env.ADMIN_PASSWORD)), { mode: 0o600 });
    console.log('Admin password set from ADMIN_PASSWORD.');
  } else if (!fs.existsSync(AUTH)) {
    const pw = crypto.randomBytes(9).toString('base64url');
    fs.writeFileSync(AUTH, JSON.stringify(hashPw(pw)), { mode: 0o600 });
    console.log('\n  First run: admin password created →  ' + pw + '\n  Change it in Admin → Settings.\n');
  }
}
initAuth();

/* ---------- Sessions & login throttling ---------- */
const sessions = new Map(); // token -> expiry
const attempts = new Map(); // ip -> {n, until}
const newSession = () => {
  const t = crypto.randomBytes(32).toString('hex');
  sessions.set(t, Date.now() + SESSION_HOURS * 3600e3);
  return t;
};
const cookies = req => Object.fromEntries((req.headers.cookie || '').split(';').map(c => c.trim().split('=').map(decodeURIComponent)).filter(p => p[0]));
function authed(req) {
  const t = cookies(req).etax_admin;
  const exp = t && sessions.get(t);
  if (!exp) return false;
  if (exp < Date.now()) { sessions.delete(t); return false; }
  return true;
}
const sessionCookie = (t, maxAge) =>
  `etax_admin=${t}; HttpOnly; SameSite=Strict; Path=/; Max-Age=${maxAge}`;

/* ---------- Helpers ---------- */
const send = (res, code, body, headers = {}) => {
  const isObj = typeof body === 'object' && !Buffer.isBuffer(body);
  res.writeHead(code, { 'Content-Type': isObj ? 'application/json; charset=utf-8' : 'text/plain; charset=utf-8', 'Cache-Control': 'no-store', ...headers });
  res.end(isObj ? JSON.stringify(body) : body);
};
const readBody = req => new Promise((resolve, reject) => {
  let size = 0; const chunks = [];
  req.on('data', c => { size += c.length; if (size > MAX_BODY) { reject(new Error('Body too large')); req.destroy(); } else chunks.push(c); });
  req.on('end', () => { try { resolve(JSON.parse(Buffer.concat(chunks).toString('utf8') || '{}')); } catch { reject(new Error('Invalid JSON')); } });
  req.on('error', reject);
});
async function writeAtomic(file, data) {
  const tmp = file + '.' + process.pid + '.tmp';
  await fsp.writeFile(tmp, data);
  await fsp.rename(tmp, file);
}

/* Minimal structural validation so a bad save can't break the public site */
function validate(c) {
  const errs = [];
  const arr = (k) => Array.isArray(c[k]) || errs.push(`"${k}" must be a list`);
  if (!c || typeof c !== 'object') return ['Content must be an object'];
  ['site', 'rates', 'snippets'].forEach(k => (c[k] && typeof c[k] === 'object') || errs.push(`"${k}" is missing`));
  ['taxes', 'noteGroups', 'majors', 'calendar', 'penalties', 'sources'].forEach(arr);
  if (errs.length) return errs;
  const ids = new Set();
  c.taxes.forEach((t, i) => {
    if (!t.id || !/^[A-Z0-9_]+$/.test(t.id)) errs.push(`Tax #${i + 1}: code must be capital letters/numbers`);
    if (ids.has(t.id)) errs.push(`Tax code "${t.id}" is used twice`);
    ids.add(t.id);
    if (!t.name) errs.push(`Tax #${i + 1}: name is required`);
  });
  const codes = new Set(), groups = new Set(c.noteGroups.map(g => g.id));
  c.majors.forEach(M => (M.divisions || []).forEach(d => {
    if (!d.c) errs.push(`A division in "${M.n}" has no code`);
    if (codes.has(d.c)) errs.push(`ESIC division ${d.c} is listed twice`);
    codes.add(d.c);
    if (d.notes && !groups.has(d.notes)) errs.push(`Division ${d.c}: sector note group "${d.notes}" doesn't exist`);
  }));
  if (!Array.isArray(c.rates.payeBrackets) || !c.rates.payeBrackets.length) errs.push('PAYE brackets are required');
  const TYPES = ['rich', 'facts', 'steps', 'checklist', 'cards', 'callout', 'faq', 'penalties', 'sources'];
  (c.procedures || []).forEach(p => {
    if (p.status && !['soon', 'draft', 'live'].includes(p.status)) errs.push(`Procedure ${p.n}: unknown status "${p.status}"`);
    if (!p.page) { if (p.status === 'live' && p.module !== 'declaration') errs.push(`Procedure ${p.n} can't be live without a page`); return; }
    if (!Array.isArray(p.page.sections)) return errs.push(`Procedure ${p.n}: sections must be a list`);
    const sids = new Set();
    p.page.sections.forEach((s, i) => {
      if (!TYPES.includes(s.type)) errs.push(`Procedure ${p.n}, section ${i + 1}: unknown type "${s.type}"`);
      if (!s.id || sids.has(s.id)) errs.push(`Procedure ${p.n}, section ${i + 1}: id missing or duplicated`);
      sids.add(s.id);
      if (s.items && !Array.isArray(s.items)) errs.push(`Procedure ${p.n}, section "${s.title || i + 1}": items must be a list`);
    });
  });
  return errs;
}

async function backupCurrent() {
  if (!fs.existsSync(CONTENT)) return;
  const stamp = new Date().toISOString().replace(/[:.]/g, '-');
  await fsp.copyFile(CONTENT, path.join(BACKUPS, `content-${stamp}.json`));
  const files = (await fsp.readdir(BACKUPS)).filter(f => f.endsWith('.json')).sort();
  for (const f of files.slice(0, Math.max(0, files.length - MAX_BACKUPS))) await fsp.unlink(path.join(BACKUPS, f));
}

/* ---------- Static files (whitelist) ---------- */
const MIME = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.json': 'application/json; charset=utf-8', '.pdf': 'application/pdf', '.txt': 'text/plain; charset=utf-8', '.md': 'text/plain; charset=utf-8', '.png': 'image/png', '.jpg': 'image/jpeg', '.svg': 'image/svg+xml', '.ico': 'image/x-icon', '.webp': 'image/webp' };
const PUBLIC = [/^\/index\.html$/, /^\/admin\.html$/, /^\/data\/content\.json$/, /^\/resources\/.+/, /^\/assets\/.+/];
async function serveStatic(req, res, pathname) {
  if (pathname === '/') pathname = '/index.html';
  if (pathname === '/admin' || pathname === '/admin/') pathname = '/admin.html';
  if (!PUBLIC.some(r => r.test(pathname))) return send(res, 404, 'Not found');
  const file = path.normalize(path.join(ROOT, pathname));
  if (!file.startsWith(ROOT + path.sep)) return send(res, 403, 'Forbidden');
  try {
    const st = await fsp.stat(file);
    if (!st.isFile()) throw 0;
    res.writeHead(200, { 'Content-Type': MIME[path.extname(file).toLowerCase()] || 'application/octet-stream', 'Content-Length': st.size, 'Cache-Control': /\.(html|json|js|css)$/.test(pathname) ? 'no-cache' : 'public, max-age=3600', 'X-Content-Type-Options': 'nosniff' });
    fs.createReadStream(file).pipe(res);
  } catch { send(res, 404, 'Not found'); }
}

/* ---------- API ---------- */
async function api(req, res, pathname) {
  const m = req.method;
  const ip = req.socket.remoteAddress;

  if (pathname === '/api/content' && m === 'GET') {
    try { return send(res, 200, JSON.parse(await fsp.readFile(CONTENT, 'utf8'))); }
    catch { return send(res, 500, { error: 'Content file is missing or invalid' }); }
  }
  if (pathname === '/api/login' && m === 'POST') {
    const a = attempts.get(ip);
    if (a && a.until > Date.now()) return send(res, 429, { error: 'Too many attempts. Try again in a few minutes.' });
    const { password = '' } = await readBody(req);
    const rec = JSON.parse(await fsp.readFile(AUTH, 'utf8'));
    if (!checkPw(String(password), rec)) {
      const n = (a && a.until <= Date.now() ? 0 : (a?.n || 0)) + 1;
      attempts.set(ip, { n, until: n >= 5 ? Date.now() + 5 * 60e3 : 0 });
      return send(res, 401, { error: 'Wrong password' });
    }
    attempts.delete(ip);
    return send(res, 200, { ok: true }, { 'Set-Cookie': sessionCookie(newSession(), SESSION_HOURS * 3600) });
  }
  if (pathname === '/api/session' && m === 'GET') return send(res, 200, { authed: authed(req) });
  if (pathname === '/api/logout' && m === 'POST') {
    sessions.delete(cookies(req).etax_admin);
    return send(res, 200, { ok: true }, { 'Set-Cookie': sessionCookie('', 0) });
  }

  /* Everything below needs a session; JSON content-type blocks simple cross-site form posts */
  if (!authed(req)) return send(res, 401, { error: 'Please sign in' });
  if (m !== 'GET' && !(req.headers['content-type'] || '').includes('application/json')) return send(res, 415, { error: 'JSON required' });

  if (pathname === '/api/content' && m === 'PUT') {
    const body = await readBody(req);
    const errs = validate(body);
    if (errs.length) return send(res, 422, { error: 'Validation failed', details: errs });
    body.meta = { ...(body.meta || {}), updatedAt: new Date().toISOString() };
    await backupCurrent();
    await writeAtomic(CONTENT, JSON.stringify(body, null, 2));
    return send(res, 200, { ok: true, updatedAt: body.meta.updatedAt });
  }
  if (pathname === '/api/backups' && m === 'GET') {
    const files = (await fsp.readdir(BACKUPS)).filter(f => f.endsWith('.json')).sort().reverse();
    const list = await Promise.all(files.map(async f => ({ name: f, size: (await fsp.stat(path.join(BACKUPS, f))).size })));
    return send(res, 200, list);
  }
  const rb = pathname.match(/^\/api\/backups\/(content-[\w-]+\.json)(\/restore)?$/);
  if (rb) {
    const file = path.join(BACKUPS, rb[1]);
    if (!fs.existsSync(file)) return send(res, 404, { error: 'Backup not found' });
    if (m === 'GET' && !rb[2]) return send(res, 200, JSON.parse(await fsp.readFile(file, 'utf8')));
    if (m === 'POST' && rb[2]) {
      const data = JSON.parse(await fsp.readFile(file, 'utf8'));
      await backupCurrent();
      data.meta = { ...(data.meta || {}), updatedAt: new Date().toISOString() };
      await writeAtomic(CONTENT, JSON.stringify(data, null, 2));
      return send(res, 200, { ok: true });
    }
  }
  if (pathname === '/api/password' && m === 'POST') {
    const { current = '', next = '' } = await readBody(req);
    const rec = JSON.parse(await fsp.readFile(AUTH, 'utf8'));
    if (!checkPw(String(current), rec)) return send(res, 401, { error: 'Current password is wrong' });
    if (String(next).length < 8) return send(res, 422, { error: 'New password must be at least 8 characters' });
    await writeAtomic(AUTH, JSON.stringify(hashPw(String(next))));
    sessions.clear();
    return send(res, 200, { ok: true }, { 'Set-Cookie': sessionCookie(newSession(), SESSION_HOURS * 3600) });
  }
  return send(res, 404, { error: 'Not found' });
}

http.createServer(async (req, res) => {
  try {
    const { pathname } = new URL(req.url, 'http://x');
    if (pathname.startsWith('/api/')) return await api(req, res, decodeURIComponent(pathname));
    return await serveStatic(req, res, decodeURIComponent(pathname));
  } catch (e) {
    send(res, e.message === 'Invalid JSON' || e.message === 'Body too large' ? 400 : 500, { error: e.message || 'Server error' });
  }
}).listen(PORT, () => console.log(`e-Tax Guide  → http://localhost:${PORT}\nAdmin panel  → http://localhost:${PORT}/admin`));
