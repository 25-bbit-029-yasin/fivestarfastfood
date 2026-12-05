import { isRole, clearCookie } from './auth.js';
import { storefrontHtml, adminHtml, staffHtml, posHtml } from './pages.js';

const HTML = 'text/html; charset=utf-8';
const NOSTORE = 'no-store, no-cache, must-revalidate, max-age=0';

export function storefrontResponse() {
  return new Response(storefrontHtml, { headers: { 'Content-Type': HTML, 'Cache-Control': 'public, max-age=0, must-revalidate' } });
}
// Admin / staff panel: always asks for the password (the page clears its own session cookie each time it is opened).
export function panelResponse(req, role) {
  const h = new Headers({ 'Content-Type': HTML, 'Cache-Control': NOSTORE, 'X-Robots-Tag': 'noindex, nofollow, noarchive' });
  // A browser refresh (F5 / reload button) sends "Cache-Control: max-age=0" or "no-cache": keep the session then.
  // Opening the panel link/URL freshly sends neither, so the password is asked again.
  const cc = (req.headers.get('cache-control') || '').toLowerCase();
  const isReload = /max-age=0|no-cache/.test(cc) || (req.headers.get('pragma') || '').toLowerCase() === 'no-cache';
  if (!isReload) h.append('Set-Cookie', clearCookie(req, role));
  return new Response(role === 'admin' ? adminHtml : staffHtml, { headers: h });
}
export function posResponse(req, roleParam) {
  const role = roleParam === 'staff' ? 'staff' : 'admin';
  const h = { 'Cache-Control': NOSTORE, 'X-Robots-Tag': 'noindex, nofollow, noarchive', 'X-Frame-Options': 'SAMEORIGIN', 'Content-Type': HTML };
  if (!isRole(req, role)) {
    return new Response('<!doctype html><meta charset="utf-8"><body style="font-family:system-ui;padding:30px"><h2>Please log in first.</h2><p>Your session has ended. Close this window and log in again.</p>', { status: 403, headers: h });
  }
  return new Response(posHtml(role), { headers: h });
}
