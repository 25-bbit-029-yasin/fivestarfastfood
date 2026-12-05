import crypto from 'node:crypto';

const TTL = 12 * 60 * 60; // seconds
function secret() {
  return process.env.FSW_SESSION_SECRET || process.env.SUPABASE_SERVICE_ROLE_KEY || 'fsw-dev-secret-change-me';
}
const b64 = (s) => Buffer.from(s).toString('base64url');

export function signToken(role) {
  const payload = b64(JSON.stringify({ r: role, e: Math.floor(Date.now() / 1000) + TTL }));
  const sig = crypto.createHmac('sha256', secret()).update(payload).digest('base64url');
  return payload + '.' + sig;
}
export function verifyToken(tok, role) {
  if (!tok || typeof tok !== 'string' || tok.indexOf('.') < 0) return false;
  const [payload, sig] = tok.split('.');
  const exp = crypto.createHmac('sha256', secret()).update(payload).digest('base64url');
  const a = Buffer.from(sig || '');
  const b = Buffer.from(exp);
  if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) return false;
  try {
    const p = JSON.parse(Buffer.from(payload, 'base64url').toString('utf8'));
    return p.r === role && p.e > Date.now() / 1000;
  } catch {
    return false;
  }
}

export function parseCookies(req) {
  const out = {};
  const h = req.headers.get('cookie') || '';
  h.split(';').forEach((part) => {
    const i = part.indexOf('=');
    if (i > 0) out[part.slice(0, i).trim()] = decodeURIComponent(part.slice(i + 1).trim());
  });
  return out;
}
export const cookieName = (role) => (role === 'admin' ? 'fsw_admin' : 'fsw_staff');
export function isRole(req, role) {
  return verifyToken(parseCookies(req)[cookieName(role)], role);
}
function isHttps(req) {
  try {
    return (req.headers.get('x-forwarded-proto') || new URL(req.url).protocol.replace(':', '')) === 'https';
  } catch {
    return false;
  }
}
export function setCookie(req, role) {
  return `${cookieName(role)}=${signToken(role)}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${TTL}${isHttps(req) ? '; Secure' : ''}`;
}
export function clearCookie(req, role) {
  return `${cookieName(role)}=; Path=/; HttpOnly; SameSite=Lax; Max-Age=0${isHttps(req) ? '; Secure' : ''}`;
}

export function hashPassword(pw) {
  const salt = crypto.randomBytes(16).toString('hex');
  return 'scrypt$' + salt + '$' + crypto.scryptSync(String(pw), salt, 64).toString('hex');
}
export function verifyPassword(pw, stored) {
  if (!stored || !stored.startsWith('scrypt$')) return false;
  const [, salt, hash] = stored.split('$');
  const h = crypto.scryptSync(String(pw), salt, 64);
  const e = Buffer.from(hash, 'hex');
  return e.length === h.length && crypto.timingSafeEqual(e, h);
}

// Simple per-instance login rate limit: 10 failures / 10 minutes per ip+role.
const fails = new Map();
export function rateLimited(key) {
  const now = Date.now();
  const arr = (fails.get(key) || []).filter((t) => now - t < 600000);
  fails.set(key, arr);
  return arr.length >= 10;
}
export function noteFail(key) {
  const arr = fails.get(key) || [];
  arr.push(Date.now());
  fails.set(key, arr);
}
export function clearFails(key) {
  fails.delete(key);
}
