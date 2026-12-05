// Logic tests (no Next.js / Supabase needed): run with `npm test`.
import assert from 'node:assert/strict';
import { createMemoryDb } from '../lib/db/memory.js';
import { setDbForTests } from '../lib/db/index.js';
import { resetSeedFlag } from '../lib/seed.js';
import { handleApi } from '../lib/api.js';
import { panelResponse, posResponse, storefrontResponse } from '../lib/respond.js';

process.env.FSW_SESSION_SECRET = 'test-secret';
setDbForTests(createMemoryDb());
resetSeedFlag();

let pass = 0;
const jar = { admin: '', staff: '' };
async function call(method, path, { body, role, form, headers = {} } = {}) {
  const url = new URL('http://localhost/api/' + path);
  const h = new Headers(headers);
  if (role && jar[role]) h.set('cookie', jar[role]);
  let init = { method, headers: h };
  if (form) init.body = form;
  else if (body !== undefined) {
    h.set('content-type', 'application/json');
    init.body = JSON.stringify(body);
  }
  const req = new Request(url, init);
  const route = url.pathname.replace(/^\/api\//, '');
  const res = await handleApi(req, route, url.searchParams);
  const sc = res.headers.get('set-cookie');
  const text = await res.text();
  let data;
  try { data = JSON.parse(text); } catch { data = text; }
  return { status: res.status, data, setCookie: sc };
}
const ok = (name, cond) => { assert.ok(cond, name); pass++; console.log('  ok -', name); };

// --- public + seed
let r = await call('GET', 'public');
ok('public returns seeded menu', r.status === 200 && r.data.products.length > 10 && r.data.settings.restaurantName);
ok('assets rewritten to /assets/', !JSON.stringify(r.data).includes('@@/'));
r = await call('GET', 'ping'); ok('ping', r.data.ok && r.data.db === 'memory');

// --- auth independence
r = await call('GET', 'admin/orders'); ok('orders need login (401)', r.status === 401);
r = await call('POST', 'admin/login', { body: { username: 'admin', password: 'wrong' } }); ok('wrong admin password 401', r.status === 401);
r = await call('POST', 'admin/login', { body: { username: 'admin', password: 'Admin@FiveStar2026!' } });
ok('admin login ok + cookie', r.status === 200 && /fsw_admin=/.test(r.setCookie) && /HttpOnly/.test(r.setCookie));
jar.admin = r.setCookie.split(';')[0];
r = await call('GET', 'admin/me', { role: 'admin' }); ok('admin/me true', r.data.admin === true);
r = await call('GET', 'orders-staff/me', { role: 'admin' }); ok('admin cookie is not staff', r.data.staff === false);
r = await call('GET', 'admin/orders', { role: 'admin' }); ok('admin can list orders', r.status === 200 && Array.isArray(r.data.orders));
r = await call('POST', 'orders-staff/login', { body: { username: 'shop', password: 'Staff@FiveStar2026!' } });
ok('staff login ok', r.status === 200); jar.staff = r.setCookie.split(';')[0];
r = await call('GET', 'admin/account', { role: 'staff' }); ok('staff cannot read admin account', r.status === 401);
r = await call('PUT', 'admin/settings', { role: 'staff', body: { phone: '1' } }); ok('staff cannot edit settings', r.status === 401);

// --- panel pages clear cookie each open
const preq = new Request('http://localhost/fivestar-kashmiri-secure', { headers: { cookie: jar.admin } });
const pr = panelResponse(preq, 'admin');
ok('panel clears admin cookie', /fsw_admin=;/.test(pr.headers.get('set-cookie')) && /Max-Age=0/.test(pr.headers.get('set-cookie')));
const rl = panelResponse(new Request('http://localhost/fivestar-kashmiri-secure', { headers: { cookie: jar.admin, 'cache-control': 'max-age=0' } }), 'admin');
ok('refresh keeps session (no cookie clear)', !rl.headers.get('set-cookie'));
ok('panel html has login ui', (await pr.text()).length > 5000);
ok('pos denied without cookie', posResponse(new Request('http://localhost/?fsw_pos=admin'), 'admin').status === 403);
ok('pos ok with cookie', posResponse(new Request('http://localhost/?fsw_pos=admin', { headers: { cookie: jar.admin } }), 'admin').status === 200);
ok('pos staff denied with admin cookie', posResponse(new Request('http://localhost/?fsw_pos=staff', { headers: { cookie: jar.admin } }), 'staff').status === 403);
ok('storefront html', (await storefrontResponse().text()).includes('page-home'));

// --- products CRUD
r = await call('POST', 'admin/products', { role: 'admin', body: { name: 'Test Pizza', category: 'pizza', section: 'fastfood', pizzaPrices: { small: 500, medium: 900, large: 1300 } } });
ok('create product', r.status === 200 && /^p[A-Za-z0-9]{12}$/.test(r.data.product.id) && r.data.product.price === 900);
const pid = r.data.product.id;
r = await call('GET', 'public'); ok('new product first', r.data.products[0].id === pid);
r = await call('POST', 'admin/products/' + pid + '?fsw_method=PUT', { role: 'admin', body: { name: 'Test Pizza 2', active: false } });
ok('update via method override', r.data.product.name === 'Test Pizza 2' && r.data.product.active === false);
r = await call('GET', 'public'); ok('inactive hidden from public', !r.data.products.some((p) => p.id === pid));
r = await call('POST', 'admin/products/' + pid + '?fsw_method=PUT', { role: 'admin', body: { active: true } });
const burger = (await call('GET', 'public')).data.products.find((p) => p.category === 'burger');

// --- orders
r = await call('POST', 'orders', { body: { items: [{ id: burger.id, quantity: 2 }], phone: '0345 2294636', customer: 'Ali', address: 'x', clientId: 'abc123' } });
ok('order placed with FS number', r.status === 200 && /^FS-\d{8}-0001$/.test(r.data.order.id) && r.data.order.total === Math.round(burger.price * 2));
const oid = r.data.order.id;
r = await call('POST', 'orders', { body: { items: [{ id: burger.id, quantity: 2 }], phone: '03452294636', clientId: 'abc123' } });
ok('clientId dedupe returns same order', r.data.order.id === oid);
r = await call('POST', 'orders', { body: { items: [{ id: burger.id, quantity: 1 }], phone: '03452294636' } });
ok('second order gets 0002', /-0002$/.test(r.data.order.id));
r = await call('POST', 'orders', { body: { items: [{ id: burger.id }], phone: '12345' } }); ok('bad phone rejected', r.status === 400);
r = await call('POST', 'orders', { body: { items: [{ id: burger.id }], phone: '+923452294636' } }); ok('+92 phone accepted', r.status === 200);
r = await call('POST', 'orders', { body: { items: [{ id: pid, quantity: 1 }], phone: '03452294636' } }); ok('pizza needs size', r.status === 400 && /size/i.test(r.data.error));
r = await call('POST', 'orders', { body: { items: [{ id: pid, quantity: 1, size: 'large' }], phone: '03452294636' } });
ok('pizza large price 1300', r.status === 200 && r.data.order.total === 1300);
r = await call('POST', 'orders', { body: { items: [{ id: 'nope' }], phone: '03452294636' } }); ok('unknown item 400', r.status === 400);
r = await call('POST', 'orders', { body: { items: [{ id: burger.id }], phone: '03452294636', source: 'whatsapp' } });
ok('whatsapp not saved', r.data.saved === false);
r = await call('POST', 'orders/' + oid + '/cancel', { body: {} }); ok('customer cancel always 403', r.status === 403);
r = await call('GET', 'orders/' + oid + '/status'); ok('public status w/ deadline', r.data.order.status === 'received' && !!r.data.order.cancelDeadline && !!r.data.order.serverTime);
r = await call('GET', 'order-alerts'); ok('order-alerts latest', !!r.data.latest && r.data.open === true);

// --- order updates
r = await call('PUT', 'orders-staff/orders/' + oid, { role: 'staff', body: { markPrinted: true, deliveryCharge: 150, paymentMethod: 'advance' } });
ok('billing branch', r.data.order.deliveryCharge === 150 && r.data.order.paymentMethod === 'advance' && !!r.data.order.firstPrintedAt);
r = await call('PUT', 'orders-staff/orders/' + oid, { role: 'staff', body: { status: 'completed' } });
ok('complete by staff', r.data.order.status === 'completed' && r.data.order.updatedBy === 'staff' && !!r.data.order.completedAt);
r = await call('PUT', 'admin/orders/' + oid, { role: 'admin', body: { action: 'cancel', reason: 'test' } });
ok('cancel by admin', r.data.order.status === 'cancelled' && r.data.order.cancelledBy === 'admin' && r.data.order.cancelReason === 'test');
r = await call('DELETE', 'admin/orders/' + oid, { role: 'admin' }); ok('delete only customer-cancelled', r.status === 400);
r = await call('PUT', 'admin/orders/' + oid, { role: 'admin', body: { status: 'bogus' } }); ok('invalid status', r.status === 400);

// --- shop closed
r = await call('PUT', 'orders-staff/shop-status', { role: 'staff', body: { shopClosed: true, shopReopenAt: 'tomorrow' } }); ok('shop-status', r.data.shopClosed === true);
r = await call('POST', 'orders', { body: { items: [{ id: burger.id }], phone: '03452294636' } }); ok('closed shop 403', r.status === 403 && /tomorrow/.test(r.data.error));
await call('PUT', 'orders-staff/shop-status', { role: 'staff', body: { shopClosed: false } });

// --- settings
r = await call('PUT', 'admin/settings', { role: 'admin', body: { callNumbers: ['0345-2294636', 'abc', '03001234567', '03001234567'] } });
ok('callNumbers cleaned, phone=first', r.data.settings.callNumbers.length === 2 && r.data.settings.phone === '0345-2294636');

// --- POS settings + QR
r = await call('PUT', 'admin/pos-settings', { role: 'admin', body: { shopName: 'Five Star', paperSize: 'bad' } }); ok('pos-settings paper fallback', r.data.settings.paperSize === '80mm');
r = await call('GET', 'orders-staff/pos-settings', { role: 'staff' }); ok('staff reads pos-settings', r.data.settings.shopName === 'Five Star');
const png = 'data:image/png;base64,iVBORw0KGgo=';
r = await call('PUT', 'admin/pos-qr/2', { role: 'admin', body: { enabled: true, bankName: 'HBL', image: png } }); ok('qr slot saved', r.data.slot.slot === 2 && r.data.slot.hasImage && r.data.slot.enabled);
r = await call('PUT', 'admin/pos-qr/2', { role: 'staff', body: { enabled: false } }); ok('staff cannot write qr', r.status === 401);
r = await call('PUT', 'admin/pos-qr/1', { role: 'admin', body: { image: 'data:text/html;base64,AAA' } }); ok('bad qr rejected', r.status === 400);
r = await call('GET', 'orders-staff/pos-qr', { role: 'staff' }); ok('staff reads 3 slots', r.data.slots.length === 3 && r.data.slots[1].bankName === 'HBL');

// --- backups
r = await call('POST', 'admin/pos-backups/create', { role: 'staff', body: { description: 'one' } }); ok('staff creates backup', /^FiveStar_Backup_.*\.json$/.test(r.data.filename));
const bf = r.data.filename;
r = await call('GET', 'admin/pos-backups', { role: 'staff' }); ok('list backups', r.data.files.length === 1 && r.data.files[0].valid && Array.isArray(r.data.storage));
await call('POST', 'admin/orders/' + 'x', { role: 'admin', body: {} });
r = await call('DELETE', 'admin/products/' + pid, { role: 'admin' }); ok('delete product', r.data.ok);
r = await call('POST', 'admin/pos-backups/restore', { role: 'staff', body: { filePath: bf } }); ok('staff cannot restore', r.status === 403);
r = await call('POST', 'admin/pos-backups/restore', { role: 'admin', body: { filePath: bf } }); ok('restore ok + safety', r.status === 200 && !!r.data.safetyBackup);
r = await call('GET', 'public'); ok('restore brought product back', r.data.products.some((p) => p.id === pid));
r = await call('GET', 'admin/orders', { role: 'admin' }); ok('orders survive restore', r.data.orders.length >= 4);
r = await call('POST', 'admin/pos-backups/delete', { role: 'admin', body: { filePaths: [bf, '../../etc/passwd'] } }); ok('delete backup', r.data.deleted.length === 1 && r.data.failed.length === 1);
r = await call('GET', 'admin/backup', { role: 'admin' });
const bk = r.data.backup; ok('json backup', bk.products.length && bk.orders.length && bk.posQr && bk.posSettings);
r = await call('POST', 'admin/restore', { role: 'admin', body: { backup: { products: [], orders: [] } } }); ok('restore json empty ok', r.data.ok);
r = await call('POST', 'admin/restore', { role: 'admin', body: { backup: bk } }); ok('restore json full', r.data.products === bk.products.length);
r = await call('POST', 'admin/restore', { role: 'admin', body: { backup: { x: 1 } } }); ok('restore invalid', r.status === 400);

// --- uploads
let fd = new FormData(); fd.append('file', new File([new Uint8Array(2000)], 'pic one.png', { type: 'image/png' }));
r = await call('POST', 'admin/upload', { role: 'admin', form: fd }); ok('upload small', r.status === 200 && /uploads\/.*pic-one\.png/.test(r.data.url));
fd = new FormData(); fd.append('file', new File(['x'], 'evil.php')); r = await call('POST', 'admin/upload', { role: 'admin', form: fd }); ok('upload bad ext', r.status === 400);
const id = 'abcdef0123456789abcdef01', total = 3, data = Buffer.alloc(3 * 1000, 7);
for (let i = 0; i < total; i++) {
  fd = new FormData(); fd.append('uploadId', id); fd.append('index', String(i)); fd.append('total', String(total)); fd.append('name', 'clip.mp4');
  fd.append('chunk', new Blob([data.subarray(i * 1000, (i + 1) * 1000)]), 'chunk.bin');
  r = await call('POST', 'admin/upload-chunk', { role: 'admin', form: fd });
  ok('chunk ' + i, r.status === 200 && (i < total - 1 ? r.data.ok : !!r.data.url));
}
const fileUrl = r.data.url; const got = await call('GET', fileUrl.replace(/^\/api\//, ''));
ok('assembled file served', got.status === 200);
fd = new FormData(); fd.append('tone', new File([new Uint8Array(10)], 't.mp3', { type: 'audio/mpeg' }));
r = await call('POST', 'admin/tone-upload', { role: 'admin', form: fd }); ok('tone upload dataUrl', /^data:audio\/mpeg;base64,/.test(r.data.dataUrl));

// --- password changes & logout
r = await call('POST', 'admin/account', { role: 'admin', body: { currentPassword: 'bad', username: 'boss', password: 'NewPass123', recoveryCode: 'abcdef' } }); ok('admin change needs current pw', r.status === 401);
r = await call('POST', 'admin/account', { role: 'admin', body: { currentPassword: 'Admin@FiveStar2026!', username: 'boss', password: 'NewPass123', recoveryCode: 'abcdef' } }); ok('admin account changed', r.data.ok);
r = await call('POST', 'admin/login', { body: { username: 'boss', password: 'NewPass123' } }); ok('login with new creds', r.status === 200);
r = await call('POST', 'admin/forgot-password', { body: { username: 'boss', recoveryCode: 'abcdef', newPassword: 'Another1234' } }); ok('admin forgot password', r.data.ok);
r = await call('POST', 'orders-staff/change-password', { role: 'staff', body: { currentPassword: 'Staff@FiveStar2026!', newPassword: 'StaffNew123', confirmPassword: 'StaffNew123' } }); ok('staff change pw', r.data.ok);
r = await call('POST', 'orders-staff/login', { body: { username: 'shop', password: 'StaffNew123' } }); ok('staff new pw works', r.status === 200);
r = await call('POST', 'admin/orders-staff-account', { role: 'admin', body: { username: 'shop2', recoveryCode: 'recover1' } }); ok('admin edits staff acct keeps pw', r.data.ok);
r = await call('POST', 'orders-staff/login', { body: { username: 'shop2', password: 'StaffNew123' } }); ok('staff pw kept', r.status === 200);
r = await call('POST', 'admin/logout', { role: 'admin' }); ok('logout clears cookie', /Max-Age=0/.test(r.setCookie));
r = await call('GET', 'nothing/here'); ok('unknown 404', r.status === 404);

console.log(`\nALL ${pass} CHECKS PASSED`);
