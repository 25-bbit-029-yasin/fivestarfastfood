/* Five Star POS - WordPress API adapter.
   The POS screens (assets/pos/js/app.js) are the original POS code; this file only provides the same `API` object
   on top of the website's WordPress plugin (customer orders, shared settings, backups). */
const API = (() => {
  const B = window.FSW_POS || {};
  const ROLE = B.role === 'staff' ? 'staff' : 'admin';
  const BASE = ROLE === 'admin' ? '/api/admin/' : '/api/orders-staff/';
  const TOKEN_KEY = 'fivestar_session_token', USER_KEY = 'fivestar_user_info';
  try {
    sessionStorage.setItem(TOKEN_KEY, 'wp-session');
    sessionStorage.setItem(USER_KEY, JSON.stringify({ id: ROLE, username: ROLE, fullName: ROLE === 'admin' ? 'Admin' : 'Staff', role: 'admin' }));
  } catch (e) {}
  const getToken = () => 'wp-session';
  const setSession = () => {};
  const getCurrentUser = () => ({ id: ROLE, username: ROLE, fullName: ROLE === 'admin' ? 'Admin' : 'Staff', role: 'admin' });

  async function wp(path, opt) {
    opt = opt || {};
    const res = await fetch(path, Object.assign({ headers: { 'Content-Type': 'application/json' } }, opt));
    let d = {};
    try { d = await res.json(); } catch (e) {}
    if (res.status === 401) { window.dispatchEvent(new CustomEvent('session-expired')); throw new Error('Session expired. Please log in again.'); }
    if (!res.ok) throw new Error(d.error || ('Request failed (' + res.status + ')'));
    return d;
  }

  /* ---------- data helpers ---------- */
  let catalog = null, pub = null;
  async function loadPublic() {
    if (pub) return pub;
    pub = await wp('/api/public');
    catalog = {};
    (pub.products || []).forEach(p => { catalog[p.id] = { section: p.section, category: p.category }; });
    return pub;
  }
  let posSettings = null;
  async function loadPosSettings(force) {
    if (posSettings && !force) return posSettings;
    try { posSettings = (await wp(BASE + 'pos-settings')).settings || {}; } catch (e) { posSettings = {}; }
    if (Array.isArray(posSettings)) posSettings = {};
    return posSettings;
  }
  let ordersCache = null, ordersAt = 0;
  async function rawOrders(force) {
    if (!force && ordersCache && Date.now() - ordersAt < 1500) return ordersCache;
    const d = await wp(BASE + 'orders');
    ordersCache = (d.orders || []).slice().sort((a, b) => Date.parse(b.createdAt) - Date.parse(a.createdAt));
    ordersAt = Date.now();
    return ordersCache;
  }
  const num = (v) => Number(v) || 0;
  function toPos(o) {
    const items = (o.items || []).map((i, n) => ({
      id: (o.id + '-' + n), product_id: i.id, product_name: String(i.name || ''),
      size_name: i.size ? String(i.size).charAt(0).toUpperCase() + String(i.size).slice(1) : '',
      quantity: num(i.quantity) || 1, unit_price: num(i.price),
      item_subtotal: num(i.lineTotal) || num(i.price) * (num(i.quantity) || 1),
      section: i.section || '', category: i.category || ''
    }));
    const sub = items.reduce((a, i) => a + i.item_subtotal, 0);
    const total = num(o.total) || sub;
    const adv = o.paymentMethod === 'advance';
    const src = String(o.source || 'website').toLowerCase();
    return {
      id: o.id, order_number: o.id, order_source: src === 'whatsapp' ? 'website' : src,
      created_at: o.createdAt, status: o.status === 'received' ? 'pending' : (o.status || 'pending'),
      completed_at: o.completedAt || null, cancelled_at: o.cancelledAt || null, cancel_reason: o.cancelReason || '',
      order_type: 'delivery', customer_name: o.customer || 'Customer', customer_phone: o.phone || '', customer_address: o.address || '',
      cashier_name: 'Website', items: items, subtotal: sub, discount_amount: 0,
      delivery_charge: num(o.deliveryCharge), tax_amount: 0, grand_total: total + num(o.deliveryCharge),
      payment_method: (o.paymentMethod === 'advance') ? 'advance' : 'cod', payment_status: (o.paymentMethod === 'advance' || o.status === 'completed') ? 'paid' : 'unpaid',
      first_printed_at: o.firstPrintedAt || null, table_number: ''
    };
  }
  const dayKey = (iso) => { const d = new Date(iso); return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0'); };

  /* ---------- receipts (ported POS print code) ---------- */
  async function shopInfo(order) {
    const z = await loadPosSettings();
    const R = window.FSWReceipt;
    await loadPublic();
    let qrs = [];
    try { qrs = ((await wp(BASE + 'pos-qr?_=' + Date.now())).slots || []).filter(q => q.enabled && q.hasImage); } catch (e) { throw new Error('Could not load the payment QR codes: ' + e.message); }
    const lg = R.chooseLogo({ items: order.items.map(i => ({ id: i.product_id, section: i.section, category: i.category, type: '' })) }, catalog,
      { pos: B.themeUrl + '/assets/images/pos-logo.png', site: B.themeUrl + '/assets/images/five-star-logo.png' });
    return {
      name: z.shopName || 'Five Star Fast Food & Kashmiri Barfi',
      address: z.address || 'Main City Road, Commercial Market, Rawalakot / Kotli, AJK',
      phone: z.phone || '+92 345 2294636',
      footer: z.footer || 'Thank you for choosing Five Star! Freshly prepared with care.',
      header: z.header || '', currency: z.currency || 'Rs.', logo: lg.url, logoKind: lg.kind, paymentQr: qrs
    };
  }
  async function job(id, mode, paper) {
    const raw = (await rawOrders(true)).find(o => o.id === id);
    if (!raw) throw new Error('Order not found');
    const order = toPos(raw);
    const shop = await shopInfo(order);
    const j = window.FSWReceipt.buildPrintJob(order, { mode: mode, paperSize: paper || '80mm', shop: shop });
    j.logo = shop.logoKind;
    return j;
  }

  /* ---------- API ---------- */
  const A = {
    getToken, setSession, getCurrentUser,
    auth: {
      login: async () => ({ token: 'wp-session', user: getCurrentUser() }),
      loginHint: async () => ({ username: ROLE }),
      logout: async () => ({ success: true }),
      me: async () => ({ session: getCurrentUser() })
    },
    dashboard: {
      getStats: async () => {
        const all = (await rawOrders(true)).map(toPos);
        const today = dayKey(new Date().toISOString());
        const t = all.filter(o => dayKey(o.created_at) === today && o.status !== 'cancelled');
        const done = t.filter(o => o.status === 'completed' || true);
        const best = {}, pay = {};
        done.forEach(o => {
          o.items.forEach(i => { const k = i.product_name + '|' + i.size_name; const b = best[k] = best[k] || { product_name: i.product_name, size_name: i.size_name, total_quantity: 0, total_sales: 0 }; b.total_quantity += i.quantity; b.total_sales += i.item_subtotal; });
          const p = pay[o.payment_method] = pay[o.payment_method] || { payment_method: o.payment_method, order_count: 0, total_amount: 0 }; p.order_count++; p.total_amount += o.grand_total;
        });
        return {
          todaySummary: { totalRevenue: done.reduce((a, o) => a + o.grand_total, 0), totalOrders: done.length },
          bestSellers: Object.values(best).sort((a, b) => b.total_quantity - a.total_quantity).slice(0, 10),
          paymentBreakdown: Object.values(pay)
        };
      }
    },
    categories: { getAll: async () => ({ categories: [] }), create: async () => ({}), update: async () => ({}), delete: async () => ({}) },
    products: { getAll: async () => ({ products: [] }), create: async () => ({}), update: async () => ({}), delete: async () => ({}) },
    printView: {
      create: async () => ({ token: 'x' }), status: async () => ({ status: 'missing' }),
      silent: async () => ({ ok: false, error: '' })
    },
    orders: {
      getAll: async (params = {}) => {
        let list = (await rawOrders(true)).map(toPos);
        const counts = { pending: list.filter(o => o.status === 'pending').length, completed: list.filter(o => o.status === 'completed').length, cancelled: list.filter(o => o.status === 'cancelled').length };
        if (params.status) list = list.filter(o => o.status === params.status);
        if (params.source) list = list.filter(o => o.order_source === params.source);
        if (params.search) { const q = String(params.search).toLowerCase(); list = list.filter(o => (o.order_number + ' ' + o.customer_name + ' ' + o.customer_phone).toLowerCase().includes(q)); }
        return { orders: list.slice(0, Number(params.limit) || 100), counts };
      },
      getById: async (id) => { const o = (await rawOrders(true)).find(x => x.id === id); if (!o) throw new Error('Order not found'); return toPos(o); },
      create: async () => { throw new Error('Orders are placed by customers on the website.'); },
      updateStatus: async (id, status, reason = '') => {
        const r = await wp(BASE + 'orders/' + encodeURIComponent(id), { method: 'PUT', body: JSON.stringify({ status: status, reason: reason }) });
        ordersCache = null; window.dispatchEvent(new CustomEvent('fivestar:orders-changed')); return r;
      },
      setBilling: async (id, d) => { const r = await wp(BASE + 'orders/' + encodeURIComponent(id), { method: 'PUT', body: JSON.stringify(d) }); ordersCache = null; return r; },
      deleteCancelled: async (id) => {
        const r = await wp(BASE + 'orders/' + encodeURIComponent(id), { method: 'DELETE' });
        ordersCache = null; window.dispatchEvent(new CustomEvent('fivestar:orders-changed')); return r;
      },
      getReceiptHtml: async (id, paper) => ({ html: (await job(id, 'reprint', paper)).html }),
      printPreview: (id, mode, paper) => job(id, mode, paper),
      print: async (id, mode, paper) => {
        const j = await job(id, mode, paper);
        if (mode === 'first') { try { await wp(BASE + 'orders/' + encodeURIComponent(id), { method: 'PUT', body: JSON.stringify({ markPrinted: true }) }); ordersCache = null; } catch (e) {} }
        return j;
      }
    },
    shop: { updateStatus: (shopClosed, shopReopenAt) => wp('/api/admin/shop-status', { method: 'PUT', body: JSON.stringify({ shopClosed, shopReopenAt }) }) },
    customers: { getAll: async () => ({ customers: [] }), create: async () => ({}) },
    inventory: { getAll: async () => ({ inventory: [] }), adjust: async () => ({}), getMovements: async () => ({ movements: [] }) },
    suppliers: { getAll: async () => ({ suppliers: [] }), create: async () => ({}) },
    expenses: { getAll: async () => ({ expenses: [] }), create: async () => ({}), delete: async () => ({}) },
    paymentQr: { getAll: async () => { const r = await wp(BASE + 'pos-qr'); if (!Array.isArray(r.slots)) throw new Error('Payment QR is not available - update the plugin to V155.'); return r; }, save: (slot, data) => wp('/api/admin/pos-qr/' + slot, { method: 'PUT', body: JSON.stringify(data) }) },
    system: {
      changes: async () => { const l = await rawOrders(true); return { version: l.map(o => o.id + o.status + (o.firstPrintedAt ? 'p' : '')).join('|').length + ':' + l.length + ':' + (l[0] ? l[0].id + l[0].status : '') + ':' + l.filter(o => o.status === 'cancelled').length + ':' + l.filter(o => o.status === 'completed').length }; }
    },
    reports: {
      getFinancial: async () => ({ summary: {} }), getDaily: async () => ({}), getMonthly: async () => ({}), getYearly: async () => ({}),
      getPeriod: async (period) => {
        period = ['daily', 'monthly', 'yearly'].includes(period) ? period : 'monthly';
        const now = new Date();
        const startOf = { daily: new Date(now.getFullYear(), now.getMonth(), now.getDate()), monthly: new Date(now.getFullYear(), now.getMonth(), 1), yearly: new Date(now.getFullYear(), 0, 1) }[period];
        const rk = 'fsw_pos_period_' + period, gk = 'fsw_pos_graph_' + period;
        const stored = localStorage.getItem(rk), gstored = localStorage.getItem(gk);
        const periodStart = stored || startOf.toISOString();
        const done = (await rawOrders(true)).map(toPos).filter(o => o.status === 'completed');
        const inP = done.filter(o => new Date(o.created_at) >= new Date(periodStart));
        const pad = (v) => String(v).padStart(2, '0');
        const bk = (d) => period === 'daily' ? d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate()) : period === 'monthly' ? d.getFullYear() + '-' + pad(d.getMonth() + 1) : String(d.getFullYear());
        const keys = [];
        if (period === 'daily') for (let i = 29; i >= 0; i--) keys.push(bk(new Date(now.getFullYear(), now.getMonth(), now.getDate() - i)));
        else if (period === 'monthly') for (let i = 11; i >= 0; i--) keys.push(bk(new Date(now.getFullYear(), now.getMonth() - i, 1)));
        else for (let i = 4; i >= 0; i--) keys.push(String(now.getFullYear() - i));
        const acc = Object.fromEntries(keys.map(k => [k, { orders: 0, revenue: 0 }]));
        done.forEach(o => { if (gstored && new Date(o.created_at) < new Date(gstored)) return; const k = bk(new Date(o.created_at)); if (acc[k]) { acc[k].orders++; acc[k].revenue += o.grand_total; } });
        return { period, periodStart, isManualReset: !!stored, summary: { totalRevenue: inP.reduce((a, o) => a + o.grand_total, 0), totalOrders: inP.length }, series: keys.map(k => ({ label: k, orders: acc[k].orders, revenue: Math.round(acc[k].revenue * 100) / 100 })) };
      },
      resetPeriod: async (period) => { localStorage.setItem('fsw_pos_period_' + period, new Date().toISOString()); return {}; },
      resetGraph: async (period) => { localStorage.setItem('fsw_pos_graph_' + period, new Date().toISOString()); return { success: true }; },
      getMonthSummary: async () => ({}), resetMonth: async () => ({}), getMonthlySeries: async () => ([])
    },
    backup: {
      list: () => wp(BASE + 'pos-backups/list'),
      create: (data = {}) => wp(BASE + 'pos-backups/create', { method: 'POST', body: JSON.stringify(data) }),
      restore: (filePath) => wp(BASE + 'pos-backups/restore', { method: 'POST', body: JSON.stringify({ filePath }) }),
      delete: (filePaths) => wp(BASE + 'pos-backups/delete', { method: 'POST', body: JSON.stringify({ filePaths }) }),
      externalDrives: async () => ({ drives: [] }), externalCreate: async () => { throw new Error('External drives are not available on the website.'); },
      externalList: async () => ({ files: [] }), externalRestore: async () => { throw new Error('External drives are not available on the website.'); },
      recoverList: async () => ({ products: [] }), recoverApply: async () => ({ recovered: [], skipped: [] })
    },
    sync: { getStatus: async () => ({}), trigger: async () => ({}), retry: async () => ({}) },
    settings: {
      get: async () => {
        const z = await loadPosSettings(true);
        return { settings: { shop_name: z.shopName || '', shop_address: z.address || '', phone_number: z.phone || '', currency_symbol: z.currency || 'Rs.', default_paper_size: z.paperSize || '80mm', print_dialog_style: 'system', auto_lock_inactivity_minutes: '30000', receipt_header: z.header || '', receipt_footer: z.footer || '' } };
      },
      save: async (d) => {
        if (ROLE !== 'admin') throw new Error('Only the Admin can change business settings.');
        const r = await wp('/api/admin/pos-settings', { method: 'PUT', body: JSON.stringify({ shopName: d.shop_name, address: d.shop_address, phone: d.phone_number, currency: d.currency_symbol, paperSize: d.default_paper_size, header: d.receipt_header, footer: d.receipt_footer }) });
        posSettings = r.settings || posSettings; return { success: true };
      }
    },
    users: { getAll: async () => ({ users: [] }) },
    adminAccess: { verify: async () => ({ success: true }), change: async () => ({}) },
    adminLoginCredentials: { change: async () => ({}) },
    audit: { getLogs: async () => ({ logs: [] }) }
  };
  return A;
})();
