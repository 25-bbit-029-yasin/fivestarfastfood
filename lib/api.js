// Five Star API: a line-by-line port of the WordPress plugin routes (five-star-wordpress.php v1.5.9).
import crypto from 'node:crypto';
import { getDb } from './db/index.js';
import { ensureSeed } from './seed.js';
import { isRole, setCookie, clearCookie, hashPassword, verifyPassword, rateLimited, noteFail, clearFails } from './auth.js';

const CANCEL_SECONDS = 1200;
const PIZZA = ['pizza', 'pizza-all', 'regular-pizza', 'special-pizza', 'stuffed-pizza', 'cold-pizza', 'pizza-pop', 'pop-pizza'];
const FRIES = ['fries', 'french-fries', 'frenchfry', 'frenchfries'];
const EXT_OK = ['jpg', 'jpeg', 'png', 'webp', 'gif', 'mp4', 'webm', 'mov', 'm4v', 'mp3', 'wav', 'ogg', 'm4a', 'aac'];
const MIME = { jpg: 'image/jpeg', jpeg: 'image/jpeg', png: 'image/png', webp: 'image/webp', gif: 'image/gif', mp4: 'video/mp4', webm: 'video/webm', mov: 'video/quicktime', m4v: 'video/x-m4v', mp3: 'audio/mpeg', wav: 'audio/wav', ogg: 'audio/ogg', m4a: 'audio/mp4', aac: 'audio/aac' };

class HttpError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}
const fail = (status, message) => {
  throw new HttpError(status, message);
};

export const json = (data, status = 200, headers = {}) =>
  new Response(JSON.stringify(data), {
    status,
    headers: { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store, no-cache, must-revalidate, max-age=0', ...headers },
  });

// ---------- PHP-compatible helpers ----------
const truthy = (v) => !(v === undefined || v === null || v === false || v === 0 || v === '' || v === '0' || (Array.isArray(v) && v.length === 0));
const isset = (o, k) => o != null && o[k] !== undefined && o[k] !== null;
const has = (o, k) => o != null && Object.prototype.hasOwnProperty.call(o, k);
const num = (v) => {
  const n = parseFloat(v);
  return Number.isFinite(n) ? n : 0;
};
const clean = (v, n = 3000) => {
  let s = '';
  if (typeof v === 'string') s = v;
  else if (typeof v === 'number') s = String(v);
  else if (v === true) s = '1';
  return Array.from(s.trim()).slice(0, n).join('');
};
const isObj = (v) => v && typeof v === 'object' && !Array.isArray(v);
const iso = () => new Date().toISOString();
const phpRound = (x) => (x < 0 ? -Math.round(-x) : Math.round(x));
const randId = (n = 12) => {
  const chars = 'abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789';
  const bytes = crypto.randomBytes(n);
  let s = '';
  for (let i = 0; i < n; i++) s += chars[bytes[i] % chars.length];
  return s;
};

function productCategory(p) {
  let c = p.publicCategory || '';
  if (!c || c === 'category' || c === 'all') c = p.category || '';
  return String(c).toLowerCase();
}
function productSizePrice(p, size) {
  const cat = productCategory(p);
  if (PIZZA.includes(cat)) {
    const v = p.pizzaPrices || {};
    if (!['small', 'medium', 'large'].includes(size)) return 0;
    let price = num(v[size]);
    if (size === 'medium' && price <= 0) price = num(p.price);
    return price;
  }
  if (cat === 'pasta' || FRIES.includes(cat)) {
    if (!['half', 'full'].includes(size)) return 0;
    const v = p.sizePrices || {};
    let full = num(v.full);
    if (full <= 0) full = num(p.price);
    let half = num(v.half);
    if (half <= 0) half = Math.round((full * 0.6) / 10) * 10;
    return size === 'full' ? full : half;
  }
  return 0;
}
function karachiDay() {
  const p = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Karachi', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date());
  return p.replace(/-/g, '');
}
async function nextOrderNumber(db) {
  const pre = 'FS-' + karachiDay() + '-';
  const last = await db.lastOrderIdWithPrefix(pre);
  const max = last ? parseInt(last.slice(pre.length), 10) || 0 : 0;
  return pre + String(max + 1).padStart(4, '0');
}

async function readBody(req) {
  const ct = (req.headers.get('content-type') || '').toLowerCase();
  if (ct.includes('multipart/form-data') || ct.includes('application/x-www-form-urlencoded')) {
    try {
      const fd = await req.formData();
      const o = { _files: {} };
      for (const [k, v] of fd.entries()) {
        if (typeof v === 'string') o[k] = v;
        else o._files[k] = v;
      }
      return o;
    } catch {
      return { _files: {} };
    }
  }
  try {
    const t = await req.text();
    const j = t ? JSON.parse(t) : {};
    return isObj(j) ? j : {};
  } catch {
    return {};
  }
}

async function collect(db) {
  return {
    settings: await db.getKV('settings', {}),
    products: await db.listItems('products'),
    deals: await db.listItems('deals'),
    orders: await db.listOrders(50000),
    posSettings: await db.getKV('posSettings', null),
    posQr: await db.getKV('posQr', null),
  };
}
async function applyData(db, d) {
  if (isObj(d.settings)) await db.setKV('settings', d.settings);
  await db.replaceItems('products', (d.products || []).filter((x) => x && x.id));
  await db.replaceItems('deals', (d.deals || []).filter((x) => x && x.id));
  const seen = new Set();
  const orders = (d.orders || []).filter((o) => o && o.id && !seen.has(o.id) && seen.add(o.id));
  await db.replaceOrders(orders);
  if (d.posSettings !== undefined) await db.setKV('posSettings', d.posSettings || {});
  if (d.posQr !== undefined) await db.setKV('posQr', d.posQr || {});
}

const BK_RE = /^FiveStar_Backup_[0-9A-Za-z_-]+$/;
function backupId() {
  const t = new Date().toISOString().replace('T', '_').replace(/:/g, '-').slice(0, 19);
  return 'FiveStar_Backup_' + t + '_' + crypto.randomBytes(8).toString('hex');
}
const stem = (v) => String(v || '').split(/[\\/]/).pop().replace(/\.json$/i, '');

function clientIp(req) {
  return (req.headers.get('x-forwarded-for') || '').split(',')[0].trim() || 'ip';
}

// ---------- router ----------
export async function handleApi(req, route, searchParams) {
  try {
    return await dispatch(req, route, searchParams);
  } catch (e) {
    if (e instanceof HttpError) return json({ error: e.message }, e.status);
    console.error('API error', e);
    const msg = e && e.message ? e.message : 'unknown';
    let hint = '';
    if (/schema cache|does not exist|relation .* not exist|Could not find the table/i.test(msg)) hint = ' — Supabase mein supabase/schema.sql run nahi hui (SQL Editor mein poori file Run karo).';
    else if (/Invalid API key|JWT|apikey/i.test(msg)) hint = ' — SUPABASE_SERVICE_ROLE_KEY galat hai (anon key nahi, service_role key daalo).';
    else if (/fetch failed|ENOTFOUND|Invalid URL/i.test(msg)) hint = ' — SUPABASE_URL galat hai (https://xxxx.supabase.co hona chahiye).';
    return json({ error: 'Database error: ' + msg + hint }, 500);
  }
}

async function dispatch(req, route, sp) {
  let method = req.method.toUpperCase();
  const ov = (sp.get('fsw_method') || '').toUpperCase();
  if (method === 'POST' && ['PUT', 'DELETE', 'PATCH'].includes(ov)) method = ov;
  const path = '/' + String(route || '').replace(/^\/+|\/+$/g, '');
  let db;
  try {
    db = getDb();
  } catch (e) {
    if (method === 'GET' && path === '/diag') {
      return json({ env: { SUPABASE_URL: !!(process.env.SUPABASE_URL || process.env.NEXT_PUBLIC_SUPABASE_URL), SUPABASE_SERVICE_ROLE_KEY: !!process.env.SUPABASE_SERVICE_ROLE_KEY, FSW_SESSION_SECRET: !!process.env.FSW_SESSION_SECRET }, problem: e.message });
    }
    throw e;
  }
  if (!(method === 'GET' && path === '/diag')) await ensureSeed(db);

  const admin = isRole(req, 'admin');
  const staff = isRole(req, 'staff');
  const needAdmin = () => {
    if (!admin) fail(401, 'Please log in as admin first.');
  };
  const needStaff = () => {
    if (!admin && !staff) fail(401, 'Please log in to the Orders staff page.');
  };

  // file serving (only used by the memory test database)
  let m;
  if (method === 'GET' && (m = path.match(/^\/file\/(.+)$/))) {
    const f = db.getFileMeta ? await db.getFileMeta(m[1]) : null;
    if (!f) return json({ error: 'Not found' }, 404);
    return new Response(f.buf, { headers: { 'Content-Type': f.contentType || 'application/octet-stream' } });
  }

  if (method === 'GET' && path === '/diag') {
    // Setup checker: open /api/diag in the browser. Shows only yes/no + error text, never secret values.
    const out = {
      env: {
        SUPABASE_URL: !!(process.env.SUPABASE_URL || process.env.NEXT_PUBLIC_SUPABASE_URL),
        SUPABASE_SERVICE_ROLE_KEY: !!process.env.SUPABASE_SERVICE_ROLE_KEY,
        SUPABASE_BUCKET: process.env.SUPABASE_BUCKET || '(default: uploads)',
        FSW_SESSION_SECRET: !!process.env.FSW_SESSION_SECRET,
      },
      db: db.kind,
      tables: {},
    };
    for (const t of ['products', 'deals']) {
      try { out.tables[t] = await db.countItems(t); } catch (e) { out.tables[t] = 'ERROR: ' + e.message; }
    }
    try {
      await db.putFile('chunks/_diag.txt', Buffer.from('ok'), 'text/plain');
      await db.removeFiles(['chunks/_diag.txt']);
      out.storage = 'ok';
    } catch (e) { out.storage = 'ERROR: ' + e.message; }
    try {
      const st = await db.getKV('settings', {});
      out.ad = { adEnabled: st.adEnabled === true, hasAdImage: !!st.adImage, adImage: st.adImage ? String(st.adImage).slice(0, 120) : '' };
    } catch (e) { out.ad = 'ERROR: ' + e.message; }
    for (const [k, fn] of [['orders', () => db.listOrders(1)], ['app_users', () => db.getUser('admin')], ['app_settings', () => db.getKV('settings', null)], ['backups', () => db.listBackups()]]) {
      try { await fn(); out.tables[k] = 'ok'; } catch (e) { out.tables[k] = 'ERROR: ' + e.message; }
    }
    return json(out);
  }
  if (method === 'GET' && path === '/ping') {
    return json({ ok: true, plugin: 'next-1.0.0', db: db.kind, products: await db.countItems('products'), deals: await db.countItems('deals') });
  }
  if (method === 'GET' && path === '/order-alerts') {
    const settings = await db.getKV('settings', {});
    const list = await db.listOrders(30);
    const x = list.find((o) => String(o.source || 'website').toLowerCase() !== 'whatsapp');
    return json({ latest: x ? { id: x.id, createdAt: x.createdAt || '', status: x.status || '' } : null, open: !settings.shopClosed });
  }
  if (method === 'GET' && path === '/admin/account') {
    needAdmin();
    const u = await db.getUser('admin');
    return json({ username: (u && u.username) || 'admin', recoveryCode: (u && u.recoveryCode) || '' });
  }
  if (method === 'GET' && path === '/public') {
    const act = (x) => x.active !== false;
    return json({ settings: await db.getKV('settings', {}), products: (await db.listItems('products')).filter(act), deals: (await db.listItems('deals')).filter(act) });
  }
  if (method === 'GET' && path === '/admin/me') return json({ admin });
  if (method === 'GET' && path === '/orders-staff/me') return json({ staff });

  const b = method === 'GET' || method === 'DELETE' ? await readBody(req).catch(() => ({})) : await readBody(req);

  // ----- auth -----
  if (method === 'POST' && path === '/admin/login') {
    const key = 'admin:' + clientIp(req);
    if (rateLimited(key)) fail(429, 'Too many attempts. Please wait a few minutes and try again.');
    const u = clean(b.username, 100);
    const p = String(b.password ?? '');
    const c = await db.getUser('admin');
    if (!c || u !== c.username || !verifyPassword(p, c.passwordHash)) {
      noteFail(key);
      fail(401, 'Incorrect username or password.');
    }
    clearFails(key);
    return json({ ok: true }, 200, { 'Set-Cookie': setCookie(req, 'admin') });
  }
  if (method === 'POST' && path === '/admin/logout') return json({ ok: true }, 200, { 'Set-Cookie': clearCookie(req, 'admin') });
  if (method === 'POST' && path === '/admin/account') {
    needAdmin();
    const c = await db.getUser('admin');
    if (!c || !verifyPassword(String(b.currentPassword ?? ''), c.passwordHash)) fail(401, 'Current password is incorrect.');
    const u = clean(b.username, 100);
    const p = String(b.password ?? '');
    const r = String(b.recoveryCode ?? '').trim();
    if (!u || p.length < 8 || r.length < 6) fail(400, 'Enter a username, password of at least 8 characters, and recovery code of at least 6 characters.');
    await db.saveUser('admin', { username: u, passwordHash: hashPassword(p), recoveryCode: r });
    return json({ ok: true });
  }
  if (method === 'POST' && path === '/admin/forgot-password') {
    const c = await db.getUser('admin');
    if (!c || clean(b.username, 100) !== c.username || String(b.recoveryCode ?? '').trim() !== c.recoveryCode) fail(400, 'Username or recovery code is incorrect, or recovery has not been configured.');
    const p = String(b.newPassword ?? '');
    if (p.length < 8) fail(400, 'New password must be at least 8 characters.');
    await db.saveUser('admin', { ...c, passwordHash: hashPassword(p) });
    return json({ ok: true });
  }
  if (method === 'POST' && path === '/orders-staff/login') {
    const key = 'staff:' + clientIp(req);
    if (rateLimited(key)) fail(429, 'Too many attempts. Please wait a few minutes and try again.');
    const c = await db.getUser('staff');
    if (c && c.passwordHash && clean(b.username, 100) === c.username && verifyPassword(String(b.password ?? ''), c.passwordHash)) {
      clearFails(key);
      return json({ ok: true }, 200, { 'Set-Cookie': setCookie(req, 'staff') });
    }
    noteFail(key);
    fail(401, 'Incorrect Orders staff username or password.');
  }
  if (method === 'POST' && path === '/orders-staff/logout') return json({ ok: true }, 200, { 'Set-Cookie': clearCookie(req, 'staff') });
  if (method === 'POST' && path === '/orders-staff/forgot-password') {
    const c = await db.getUser('staff');
    if (!c || !c.recoveryCode || clean(b.username, 100) !== c.username || String(b.recoveryCode ?? '').trim() !== c.recoveryCode) fail(400, 'Username or recovery code is incorrect, or recovery has not been configured.');
    const p = String(b.newPassword ?? '');
    if (p.length < 8) fail(400, 'New password must be at least 8 characters.');
    await db.saveUser('staff', { ...c, passwordHash: hashPassword(p) });
    return json({ ok: true });
  }
  if (method === 'POST' && path === '/orders-staff/change-password') {
    if (!staff) fail(401, 'Please log in to change the staff password.');
    const c = await db.getUser('staff');
    if (!c || !verifyPassword(String(b.currentPassword ?? ''), c.passwordHash)) fail(401, 'Current password is incorrect.');
    const p = String(b.newPassword ?? '');
    if (p.length < 8 || p !== String(b.confirmPassword ?? '')) fail(400, 'New password and confirmation do not match, or password is too short.');
    await db.saveUser('staff', { ...c, passwordHash: hashPassword(p) });
    return json({ ok: true });
  }
  if (method === 'GET' && path === '/admin/orders-staff-account') {
    needAdmin();
    const c = (await db.getUser('staff')) || { username: 'shop', recoveryCode: '' };
    return json({ username: c.username || 'shop', recoveryCode: c.recoveryCode || '', resetNotice: (await db.getKV('staffPasswordResetNotice', null)) || null });
  }
  if (method === 'POST' && path === '/admin/orders-staff-account/dismiss-notice') {
    needAdmin();
    await db.setKV('staffPasswordResetNotice', '');
    return json({ ok: true });
  }
  if (method === 'POST' && path === '/admin/orders-staff-account') {
    needAdmin();
    const u = clean(b.username, 100);
    const p = String(b.password ?? '');
    const r = String(b.recoveryCode ?? '').trim();
    if (!u || r.length < 6 || (p && p.length < 8)) fail(400, 'Enter a username, password of at least 8 characters, and recovery code of at least 6 characters.');
    const old = (await db.getUser('staff')) || {};
    await db.saveUser('staff', { username: u, passwordHash: p ? hashPassword(p) : old.passwordHash || '', recoveryCode: r });
    return json({ ok: true });
  }

  // ----- POS backups -----
  if ((m = path.match(/^\/(?:admin|orders-staff)\/pos-backups(?:\/(list|create|restore|delete))?$/))) {
    needStaff();
    const act = m[1] || 'list';
    const snap = async (desc) => {
      const id = backupId();
      await db.insertBackup({ id, description: desc, data: { version: 'next-1.0.0', description: desc, createdAt: iso(), data: await collect(db) } });
      return id + '.json';
    };
    if (act === 'list' && method === 'GET') {
      const rows = await db.listBackups();
      return json({
        files: rows.map((r) => ({ filename: r.id + '.json', path: r.id + '.json', source: 'Website Server', sizeBytes: r.sizeBytes, valid: true, createdAt: r.createdAt })),
        storage: [],
      });
    }
    if (act === 'create' && method === 'POST') {
      const fn = await snap(clean(b.description ?? 'Manual backup', 200));
      return json({ filename: fn, path: fn });
    }
    if (act === 'restore' && method === 'POST') {
      if (!admin) fail(403, 'Only the Admin can restore a backup.');
      const id = stem(b.filePath);
      if (!BK_RE.test(id)) fail(404, 'Backup file not found.');
      const bk = await db.getBackup(id);
      if (!bk) fail(404, 'Backup file not found.');
      const j = bk.data;
      if (!j || !j.data || !Array.isArray(j.data.products) || !Array.isArray(j.data.orders)) fail(400, 'This backup file is invalid.');
      const safe = await snap('Safety backup before restore');
      await applyData(db, j.data);
      return json({ restoredFrom: id + '.json', safetyBackup: safe });
    }
    if (act === 'delete' && method === 'POST') {
      if (!admin) fail(403, 'Only the Admin can delete backups.');
      const del = [];
      const failed = [];
      const list = Array.isArray(b.filePaths) ? b.filePaths : [];
      for (const fp of list) {
        const id = stem(fp);
        if (BK_RE.test(id) && (await db.deleteBackup(id))) del.push(id + '.json');
        else failed.push(id + '.json');
      }
      return json({ deleted: del, failed });
    }
  }

  // ----- POS settings / QR -----
  if (method === 'GET' && (path === '/admin/pos-settings' || path === '/orders-staff/pos-settings')) {
    needStaff();
    return json({ settings: (await db.getKV('posSettings', null)) || {} });
  }
  if (method === 'PUT' && path === '/admin/pos-settings') {
    needAdmin();
    const o = {};
    const lens = { shopName: 120, address: 240, phone: 60, currency: 12, paperSize: 8, header: 300, footer: 500 };
    for (const k of Object.keys(lens)) if (has(b, k)) o[k] = Array.from(String(b[k] ?? '').trim()).slice(0, lens[k]).join('');
    if (o.paperSize !== undefined && !['58mm', '80mm', 'A4'].includes(o.paperSize)) o.paperSize = '80mm';
    const merged = { ...((await db.getKV('posSettings', null)) || {}), ...o };
    await db.setKV('posSettings', merged);
    return json({ settings: merged });
  }
  if ((m = path.match(/^\/(?:admin|orders-staff)\/pos-qr(?:\/([123]))?$/))) {
    needStaff();
    const sl = (await db.getKV('posQr', null)) || {};
    const all = () =>
      [1, 2, 3].map((n) => {
        const q = sl[n] || {};
        return { slot: n, enabled: !!q.enabled, bankName: q.bankName || '', accountTitle: q.accountTitle || '', accountNumber: q.accountNumber || '', image: q.image || '', hasImage: !!q.image };
      });
    if (method === 'GET' && !m[1]) return json({ slots: all() });
    if (method === 'PUT' && m[1]) {
      needAdmin();
      const n = parseInt(m[1], 10);
      const q = sl[n] || {};
      if (has(b, 'enabled')) q.enabled = truthy(b.enabled);
      for (const [k, len] of [['bankName', 60], ['accountTitle', 80], ['accountNumber', 60]]) if (has(b, k)) q[k] = Array.from(String(b[k] ?? '').trim()).slice(0, len).join('');
      if (has(b, 'image')) {
        if (b.image === null || b.image === '') q.image = '';
        else {
          const s = String(b.image);
          if (!/^data:image\/(png|jpeg|webp|gif);base64,[A-Za-z0-9+/=]+$/.test(s) || s.length > 2200000) fail(400, 'The QR image must be a PNG, JPG, WEBP or GIF picture (max 1.5 MB).');
          q.image = s;
        }
      }
      sl[n] = q;
      await db.setKV('posQr', sl);
      return json({ slot: all()[n - 1] });
    }
  }

  // ----- uploads -----
  if (method === 'POST' && path === '/admin/upload-chunk') {
    needAdmin();
    const id = String(b.uploadId ?? '').toLowerCase().replace(/[^a-f0-9]/g, '');
    const i = parseInt(b.index ?? 0, 10) || 0;
    const tot = parseInt(b.total ?? 1, 10) || 1;
    const name = safeName(b.name ?? 'file');
    const chunk = b._files && b._files.chunk;
    if (!id || !chunk) fail(400, 'Bad chunk.');
    const ext = (name.split('.').pop() || '').toLowerCase();
    if (!EXT_OK.includes(ext)) fail(400, 'This file type is not allowed.');
    const buf = Buffer.from(await chunk.arrayBuffer());
    await db.putFile(`chunks/${id}/${i}`, buf, 'application/octet-stream');
    if (i + 1 < tot) return json({ ok: true, index: i });
    const parts = [];
    for (let k = 0; k < tot; k++) {
      const p = await db.getFile(`chunks/${id}/${k}`);
      if (!p) fail(400, 'Upload is incomplete (missing part ' + k + '). Please try again.');
      parts.push(p);
    }
    const url = await db.putFile(`uploads/${Date.now()}-${randId(6)}-${name}`, Buffer.concat(parts), MIME[ext] || 'application/octet-stream');
    await db.removeFiles(Array.from({ length: tot }, (_, k) => `chunks/${id}/${k}`));
    return json({ url });
  }
  if (method === 'POST' && path === '/admin/upload') {
    needAdmin();
    const f = b._files && b._files.file;
    if (!f) fail(400, 'Choose a file.');
    const name = safeName(f.name || 'file');
    const ext = (name.split('.').pop() || '').toLowerCase();
    if (!EXT_OK.includes(ext)) fail(400, 'This file type is not allowed.');
    const url = await db.putFile(`uploads/${Date.now()}-${randId(6)}-${name}`, Buffer.from(await f.arrayBuffer()), MIME[ext] || f.type || 'application/octet-stream');
    return json({ url });
  }
  if (method === 'POST' && path === '/admin/tone-upload') {
    needAdmin();
    const f = b._files && b._files.tone;
    if (!f) fail(400, 'Choose an audio file.');
    const mime = f.type || '';
    if (!mime.startsWith('audio/')) fail(400, 'Please choose an audio file (MP3, WAV, OGG, M4A).');
    if (f.size > 8 * 1024 * 1024) fail(400, 'Audio file exceeds 8 MB.');
    return json({ dataUrl: 'data:' + mime + ';base64,' + Buffer.from(await f.arrayBuffer()).toString('base64') });
  }

  // ----- backup / restore (JSON) -----
  if (method === 'GET' && (path === '/admin/backup' || path === '/orders-staff/backup')) {
    needStaff();
    return json({ backup: await collect(db), createdAt: iso(), version: 'next-1.0.0' });
  }
  if (method === 'POST' && path === '/admin/restore') {
    needAdmin();
    const bk = b.backup;
    if (!isObj(bk) || !Array.isArray(bk.products) || !Array.isArray(bk.orders)) fail(400, 'Invalid backup file.');
    await applyData(db, bk);
    return json({ ok: true, products: bk.products.length, orders: bk.orders.length });
  }

  // ----- orders list / shop status / settings -----
  if (method === 'GET' && (path === '/admin/orders' || path === '/orders-staff/orders')) {
    needStaff();
    return json({ orders: await db.listOrders(20000) });
  }
  if (method === 'PUT' && (path === '/admin/shop-status' || path === '/orders-staff/shop-status')) {
    needStaff();
    const s = await db.getKV('settings', {});
    s.shopClosed = truthy(b.shopClosed);
    s.shopReopenAt = clean(b.shopReopenAt ?? '', 100);
    await db.setKV('settings', s);
    return json({ shopClosed: s.shopClosed, shopReopenAt: s.shopReopenAt });
  }
  if (method === 'PUT' && path === '/admin/settings') {
    needAdmin();
    const s = await db.getKV('settings', {});
    for (const k of ['restaurantName', 'phone', 'email', 'whatsapp', 'address', 'hours', 'about', 'aboutImage', 'mapUrl', 'aboutEyebrow', 'aboutHeadline', 'aboutSubtitle', 'aboutWelcome', 'aboutSecondHeadline', 'aboutExtraText', 'adImage', 'callNumbers', 'aboutImages', 'aboutSections', 'videos', 'adEnabled']) if (has(b, k)) s[k] = b[k];
    if (isset(b, 'callNumbers') && Array.isArray(b.callNumbers)) {
      const f = b.callNumbers.map((x) => clean(x, 40)).filter((x) => /[0-9]{6,}/.test(x)).slice(0, 20);
      s.callNumbers = [...new Set(f)];
      s.phone = s.callNumbers[0] || '';
    }
    await db.setKV('settings', s);
    return json({ settings: s });
  }

  // ----- public: place order / status -----
  if (method === 'POST' && path === '/orders') return placeOrder(db, b);
  if (method === 'GET' && (m = path.match(/^\/orders\/([^/]+)\/status$/))) {
    const o = await db.getOrder(decodeURIComponent(m[1]));
    if (!o) fail(404, 'Order not found.');
    const r = {};
    for (const k of ['id', 'status', 'createdAt', 'cancelledAt', 'cancelledBy', 'cancelReason', 'completedAt']) if (k in o) r[k] = o[k];
    r.cancelDeadline = new Date(new Date(o.createdAt).getTime() + CANCEL_SECONDS * 1000).toISOString();
    r.serverTime = iso();
    return json({ order: r });
  }
  if (method === 'POST' && /^\/orders\/([^/]+)\/cancel$/.test(path)) fail(403, 'Orders cannot be cancelled once they are placed. Please call the shop if you need help.');

  // ----- products / deals -----
  if ((m = path.match(/^\/admin\/(products|deals)(?:\/([^/]+))?$/))) {
    needAdmin();
    return productsRoute(db, method, m[1], m[2] ? decodeURIComponent(m[2]) : null, b);
  }

  // ----- single order update -----
  if ((m = path.match(/^\/(?:admin|orders-staff)\/orders\/([^/]+)$/))) {
    needStaff();
    const o = await db.getOrder(decodeURIComponent(m[1]));
    if (!o) fail(404, 'Order not found.');
    const write = ['PATCH', 'PUT', 'POST'].includes(method);
    if (write && (truthy(b.markPrinted) || has(b, 'deliveryCharge') || truthy(b.paymentMethod)) && !truthy(b.status)) {
      if (truthy(b.markPrinted) && !truthy(o.firstPrintedAt)) o.firstPrintedAt = iso();
      if (has(b, 'deliveryCharge')) o.deliveryCharge = Math.max(0, Math.min(100000, Math.round(num(b.deliveryCharge) * 100) / 100));
      if (truthy(b.paymentMethod) && ['cod', 'advance'].includes(b.paymentMethod)) o.paymentMethod = b.paymentMethod;
      await db.saveOrder(o);
      return json({ order: o });
    }
    if (write) {
      let s = b.status ?? b.action ?? '';
      if (s === 'complete') s = 'completed';
      if (s === 'cancel') s = 'cancelled';
      if (!['received', 'pending', 'cancelled', 'completed'].includes(s)) fail(400, 'Invalid order status.');
      o.status = s;
      if (s === 'cancelled') {
        o.cancelledAt = iso();
        o.cancelledBy = 'admin';
        o.cancelReason = clean(b.reason ?? 'No reason provided', 500);
      }
      if (s === 'completed') o.completedAt = iso();
      o.updatedAt = iso();
      o.updatedBy = admin ? 'admin' : 'staff';
      if (s === 'received') {
        o.cancelledAt = null;
        o.cancelledBy = null;
        o.cancelReason = '';
      }
      await db.saveOrder(o);
      return json({ order: o });
    }
    if (method === 'DELETE') {
      if ((o.status || '') !== 'cancelled' || (o.cancelledBy || '') !== 'customer') fail(400, 'Only customer-cancelled orders can be permanently removed here.');
      await db.deleteOrder(o.id);
      return json({ ok: true });
    }
  }

  return json({ error: 'Endpoint not implemented: ' + method + ' ' + path }, 404);
}

function safeName(n) {
  const s = String(n || 'file').split(/[\\/]/).pop().replace(/[^A-Za-z0-9._-]+/g, '-').replace(/^[-.]+/, '');
  return s || 'file';
}

async function placeOrder(db, b) {
  const settings = await db.getKV('settings', {});
  if (settings.shopClosed) fail(403, 'Shop is closed. ' + (settings.shopReopenAt ? 'Expected to reopen: ' + settings.shopReopenAt + '.' : 'Please check back later.'));
  if (!Array.isArray(b.items) || !b.items.length) fail(400, 'Order is empty.');
  const ph = String(b.phone ?? '').replace(/[\s-]+/g, '');
  if (!/^(\+92\d{10}|03\d{9})$/.test(ph)) fail(400, 'Mobile number must start with 03 and be exactly 11 digits (or +92 followed by 10 digits).');
  const cid = String(b.clientId ?? '').replace(/[^A-Za-z0-9_-]/g, '');
  if (cid !== '') {
    const x = await db.findOrderByClientId(cid);
    if (x) return json({ ok: true, order: { id: x.id, total: x.total } });
  }
  const products = await db.listItems('products');
  const deals = await db.listItems('deals');
  const items = [];
  for (const i of b.items) {
    if (!isObj(i)) fail(400, 'An item in this order is unavailable.');
    const isDeal = i.type === 'deal';
    const list = isDeal ? deals : products;
    const p = list.find((x) => String(x.id) === String(i.id ?? '') && x.active !== false);
    if (!p) fail(400, 'An item in this order is unavailable.');
    const q = Math.max(0.5, Math.min(50, Math.round(num(i.quantity ?? 1) * 2) / 2));
    let price = num(p.price);
    let name = p.name;
    const cat = productCategory(p);
    const isPizza = PIZZA.includes(cat);
    const halfFull = cat === 'pasta' || FRIES.includes(cat);
    if (!isDeal && truthy(i.size)) {
      if (!isPizza && !halfFull) fail(400, 'This item does not support size selection.');
      const size = clean(i.size, 12);
      price = productSizePrice(p, size);
      if (price <= 0) fail(400, 'This item size price is unavailable. Please refresh the menu.');
      const typeName = cat === 'pasta' ? 'Pasta' : isPizza ? 'Pizza' : 'Fries';
      name += ' — ' + size.charAt(0).toUpperCase() + size.slice(1) + ' ' + typeName;
    } else if (!isDeal && (isPizza || halfFull)) fail(400, 'Please select a size for ' + p.name + '.');
    const line = { id: p.id, type: isDeal ? 'deal' : 'product', section: isDeal ? 'deal' : p.section || '', category: isDeal ? 'deal' : cat, name, price, quantity: q, lineTotal: phpRound(price * q) };
    if (truthy(i.size)) line.size = clean(i.size, 12);
    items.push(line);
  }
  const source = clean(b.source ?? 'website', 30) || 'website';
  const o = {
    clientId: cid,
    id: '',
    createdAt: iso(),
    customer: clean(b.customer ?? '', 120),
    phone: clean(ph, 30),
    address: clean(b.address ?? '', 500),
    notes: clean(b.notes ?? '', 1000),
    paymentMethod: 'cod',
    source,
    items,
    total: items.reduce((a, x) => a + x.lineTotal, 0),
    status: 'received',
  };
  if (source.toLowerCase() === 'whatsapp') {
    o.id = await nextOrderNumber(db);
    return json({ ok: true, saved: false, order: { id: o.id, total: o.total } });
  }
  for (let t = 0; t < 6; t++) {
    o.id = await nextOrderNumber(db);
    try {
      await db.insertOrder(o);
      return json({ ok: true, order: { id: o.id, total: o.total } });
    } catch (e) {
      if (e.code !== 'DUP') throw e;
    }
  }
  fail(500, 'Could not save the order. Please try again.');
}

async function productsRoute(db, method, type, id, b) {
  const isProd = type === 'products';
  const key = isProd ? 'product' : 'deal';
  const pz = (v) => ({ small: Math.max(0, num(v && v.small)), medium: Math.max(0, num(v && v.medium)), large: Math.max(0, num(v && v.large)) });
  const sz = (v) => ({ half: Math.max(0, num(v && v.half)), full: Math.max(0, num(v && v.full)) });
  if (method === 'POST' && !id) {
    const name = clean(b.name ?? '', 120);
    if (!name) fail(400, 'Name is required.');
    const x = {
      id: (isProd ? 'p' : 'd') + randId(12),
      name,
      price: Math.max(0, num(b.price)),
      description: clean(b.description ?? '', 1000),
      image: clean(b.image ?? '', 500),
      active: !isset(b, 'active') || truthy(b.active),
    };
    if (isProd) {
      Object.assign(x, {
        category: clean(b.category ?? 'burger', 40),
        publicCategory: clean(b.publicCategory ?? 'category', 40),
        showInSectionAll: b.showInSectionAll ?? true,
        showInCategory: b.showInCategory ?? true,
        displayLocations: b.displayLocations ?? [],
        section: ['fastfood', 'sweets', 'drinks'].includes(b.section ?? 'fastfood') ? b.section ?? 'fastfood' : 'fastfood',
        featured: b.featured ?? true,
        pizzaPrices: pz(b.pizzaPrices),
        sizePrices: sz(b.sizePrices),
      });
      if (x.pizzaPrices.medium > 0) x.price = x.pizzaPrices.medium;
    } else {
      Object.assign(x, { section: b.section ?? 'all', category: b.category ?? 'all', featured: b.featured ?? true, productIds: b.productIds ?? [] });
    }
    await db.putItem(type, x, { front: true });
    return json({ [key]: x });
  }
  if (!id) return json({ error: 'Endpoint not implemented' }, 404);
  const cur = await db.getItem(type, id);
  if (!cur) fail(404, 'Item not found.');
  if (method === 'PUT') {
    for (const k of ['name', 'category', 'publicCategory', 'section', 'description', 'image']) if (isset(b, k)) cur[k] = clean(b[k], 1000);
    for (const k of ['price', 'active', 'featured', 'showInSectionAll', 'showInCategory', 'displayLocations', 'productIds']) if (has(b, k)) cur[k] = b[k];
    if (isProd) {
      if (isObj(b.pizzaPrices)) {
        cur.pizzaPrices = pz(b.pizzaPrices);
        if (cur.pizzaPrices.medium > 0) cur.price = cur.pizzaPrices.medium;
      }
      if (isObj(b.sizePrices)) cur.sizePrices = sz(b.sizePrices);
    }
    await db.putItem(type, cur);
    return json({ [key]: cur });
  }
  if (method === 'DELETE') {
    await db.deleteItem(type, id);
    return json({ ok: true });
  }
  return json({ error: 'Endpoint not implemented' }, 404);
}
