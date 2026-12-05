// Five Star Fast Food and Kashmiri Barfi - Master Application Orchestrator

const App = (() => {
  let currentUser = API.getCurrentUser();
  let currentView = 'orders';
  let cart = [];
  let activeCategory = 'all';
  let activeSubCategory = 'all'; // inner navbar tab of Drinks / Pizza
  let orderType = 'dine_in';      // 'dine_in' | 'delivery'
  let deliveryPayment = 'advance'; // 'advance' | 'unpaid'
  let isSubmittingOrder = false;
  let searchTerm = '';
  let paymentMethod = 'cash';
  let discountVal = 0;
  let deliveryCharge = 0;   // optional, only used for Delivery orders (0 = free)
  let discountType = 'fixed';
  let taxEnabled = false;
  let taxRate = 0;
  let currency = 'Rs.';
  let inactivityTimer = null;
  let inactivityMinutes = 15;
  let isLocked = false;
  let ordersActiveTab = 'pending'; // 'pending', 'completed', 'cancelled'

  function init() {
    setupSessionListener();

    if (!currentUser || !API.getToken()) {
      renderLogin();
    } else {
      loadSettings().then(() => {
        renderAppShell();
        navigateTo('orders');
      });
    }
  }

  // Browser POS only: true when the browser window was opened with ?directprint=1
  // (Chrome/Edge flag --kiosk-printing), the only supported way for a web page to print without a dialog.
  const kioskPrintBrowser = (() => {
    const fromUrl = /[?&]directprint=1/.test(location.search);
    try { if (fromUrl) sessionStorage.setItem('fivestar_kiosk_print', '1'); return sessionStorage.getItem('fivestar_kiosk_print') === '1'; }
    catch (e) { return fromUrl; }
  })();
  let printDialogStyle = 'system';   // Settings > Print Dialog: 'system' (Windows dialog) | 'edge' (Edge/Chrome dialog with preview)
  async function loadSettings() {
    try {
      const res = await API.settings.get();
      if (res && res.settings) {
        if (res.settings.currency_symbol) currency = res.settings.currency_symbol;
        printDialogStyle = res.settings.print_dialog_style === 'edge' ? 'edge' : 'system';
        if (res.settings.tax_enabled) taxEnabled = res.settings.tax_enabled === '1';
        if (res.settings.tax_rate) taxRate = Number(res.settings.tax_rate) || 0;
        if (res.settings.auto_lock_inactivity_minutes) {
          inactivityMinutes = Number(res.settings.auto_lock_inactivity_minutes) || 15;
        }
      }
    } catch {
      // ignore
    }
  }

  function setupSessionListener() {
    window.addEventListener('session-expired', () => {
      try { window.parent.postMessage({ fswPos: 'expired' }, '*'); } catch (e) {}
    });
  }

  function setupInactivityWatchdog() {
    const resetTimer = () => {
      if (isLocked || !currentUser) return;
      if (inactivityTimer) clearTimeout(inactivityTimer);
      inactivityTimer = setTimeout(() => {
        lockApplication();
      }, inactivityMinutes * 60 * 1000);
    };

    ['mousemove', 'mousedown', 'keydown', 'touchstart'].forEach((event) => {
      window.addEventListener(event, resetTimer, { passive: true });
    });
    resetTimer();
  }

  function lockApplication() {
    isLocked = true;
    renderLockModal();
  }

  // In-app confirmation dialog. Replaces the native window.confirm(): in Electron/Chromium on Windows a
  // native confirm() leaves the page without keyboard focus, so afterwards the search bar and every input
  // looked "dead" until the user clicked outside the window. This dialog never leaves the page.
  let appConfirmOpen = null;   // only ONE confirmation can be on screen; repeated clicks never stack a second one
  function appConfirm(message, okText = 'Yes, continue') {
    if (appConfirmOpen) return appConfirmOpen;
    appConfirmOpen = new Promise((resolve) => {
      const ov = document.createElement('div');
      ov.className = 'modal-overlay app-confirm-overlay';
      ov.style.zIndex = '3000';
      ov.innerHTML = `
        <div class="modal-content" style="max-width:460px;padding:20px;" role="dialog" aria-modal="true">
          <div style="white-space:pre-wrap;font-size:14px;line-height:1.5;margin-bottom:16px;">${escapeHtml(String(message))}</div>
          <div style="display:flex;gap:8px;justify-content:flex-end;">
            <button type="button" class="btn btn-secondary" data-r="0">Cancel</button>
            <button type="button" class="btn btn-primary" data-r="1">${escapeHtml(okText)}</button>
          </div>
        </div>`;
      let finished = false;
      const done = (v) => {
        if (finished) return;
        finished = true;
        document.removeEventListener('keydown', onKey, true);
        ov.remove();
        appConfirmOpen = null;
        resolve(v);
      };
      const onKey = (e) => {
        if (e.key === 'Escape') { e.preventDefault(); done(false); }
        else if (e.key === 'Enter') { e.preventDefault(); done(true); }
      };
      // pointerdown (not only click) so the very first press always works, even if the window was just activated
      const onPress = (e) => {
        const b = e.target.closest('button[data-r]');
        if (b) { e.preventDefault(); done(b.getAttribute('data-r') === '1'); }
        else if (e.target === ov) done(false);
      };
      ov.addEventListener('pointerdown', onPress);
      ov.addEventListener('click', onPress);
      document.addEventListener('keydown', onKey, true);
      document.body.appendChild(ov);
      const okBtn = ov.querySelector('button[data-r="1"]');
      if (okBtn) okBtn.focus();
    });
    return appConfirmOpen;
  }

  function showToast(message, type = 'info') {
    const container = document.getElementById('toast-container');
    if (!container) return;
    const toast = document.createElement('div');
    toast.className = `toast ${type}`;
    toast.textContent = message;
    container.appendChild(toast);
    setTimeout(() => {
      toast.style.opacity = '0';
      setTimeout(() => toast.remove(), 200);
    }, 3200);
  }

  // -------------------------------------------------------------
  // LOGIN SCREEN & FORGOT PASSWORD (SECTION 5 & 6)
  // -------------------------------------------------------------
  function renderLogin(errorMessage = '', typedUsername = '') {
    const app = document.getElementById('app');
    app.innerHTML = `
      <div style="display:flex;align-items:center;justify-content:center;height:100vh;width:100vw;background:linear-gradient(135deg, #0f172a 0%, #1e293b 100%);">
        <div style="background:#fff;border-radius:16px;padding:36px;width:390px;box-shadow:0 20px 25px -5px rgba(0,0,0,0.5);">
          <div style="text-align:center;margin-bottom:20px;">
            <img src="${(window.FSW_POS&&window.FSW_POS.imgUrl)||'/images/'}five-star-logo.png" alt="Five Star Logo" style="max-height:65px;object-fit:contain;margin-bottom:8px;" onerror="this.style.display='none'">
            <h1 style="font-size:20px;font-weight:900;color:#0f172a;line-height:1.2;">FIVE STAR</h1>
            <h2 style="font-size:12px;font-weight:700;color:#d97706;letter-spacing:0.8px;">FAST FOOD & KASHMIRI BARFI</h2>
            <p style="font-size:11.5px;color:#64748b;margin-top:4px;">POS & Restaurant Management System</p>
          </div>

          ${errorMessage ? `<div style="background:#fee2e2;color:#b91c1c;padding:10px;border-radius:6px;font-size:12px;margin-bottom:14px;text-align:center;font-weight:700;">${errorMessage}</div>` : ''}

          <form id="login-form">
            <div class="form-group">
              <label class="form-label">Username</label>
              <input type="text" id="login-username" class="form-input" placeholder="Username" value="${escapeHtml(typedUsername)}" autocomplete="username" required autofocus>
            </div>

            <div class="form-group">
              <label class="form-label">Password</label>
              <div style="position:relative;">
                <input type="password" id="login-password" class="form-input" placeholder="Enter password" autocomplete="current-password" required>
                <button type="button" id="toggle-password" style="position:absolute;right:8px;top:50%;transform:translateY(-50%);background:none;border:none;cursor:pointer;color:#64748b;font-size:12px;font-weight:700;">Show</button>
              </div>
            </div>

            <button type="submit" class="btn btn-primary" style="width:100%;padding:12px;font-size:14px;">Sign In to POS →</button>
          </form>

        </div>
      </div>
    `;

    const toggleBtn = document.getElementById('toggle-password');
    const passInput = document.getElementById('login-password');

    // Always show the LATEST saved admin username (read from the database, never hardcoded)
    if (!typedUsername) {
      API.auth.loginHint().then((hint) => {
        const field = document.getElementById('login-username');
        if (field && !field.value && hint && hint.username) field.value = hint.username;
      }).catch(() => { /* server unreachable: leave the field empty */ });
    }
    toggleBtn.addEventListener('click', () => {
      if (passInput.type === 'password') {
        passInput.type = 'text';
        toggleBtn.textContent = 'Hide';
      } else {
        passInput.type = 'password';
        toggleBtn.textContent = 'Show';
      }
    });

    document.getElementById('login-form').addEventListener('submit', async (e) => {
      e.preventDefault();
      const username = document.getElementById('login-username').value.trim();
      const password = passInput.value;

      try {
        const res = await API.auth.login(username, password);
        API.setSession(res.token, res.user);
        currentUser = res.user;
        isLocked = false;
        await loadSettings();
        renderAppShell();
        navigateTo('pos');
        showToast(`Welcome back, ${currentUser.fullName}!`, 'success');
      } catch (err) {
        renderLogin(err.message, username);
      }
    });

  }

  // Lock Screen Modal
  function renderLockModal() {
    let existing = document.getElementById('lock-overlay');
    if (existing) existing.remove();

    const overlay = document.createElement('div');
    overlay.id = 'lock-overlay';
    overlay.className = 'modal-overlay';
    overlay.style.background = 'rgba(15, 23, 42, 0.96)';
    overlay.innerHTML = `
      <div style="background:#fff;border-radius:14px;padding:28px;width:340px;text-align:center;">
        <div style="font-size:36px;margin-bottom:8px;">🔒</div>
        <h3 style="font-size:17px;font-weight:800;color:#0f172a;">Application Locked</h3>
        <p style="font-size:12px;color:#64748b;margin-bottom:16px;">Locked due to inactivity. Enter password to unlock.</p>
        <div style="font-size:13px;font-weight:700;margin-bottom:12px;color:#334155;">User: ${currentUser ? currentUser.fullName : 'Counter Staff'}</div>
        <form id="unlock-form">
          <input type="password" id="unlock-pass" class="form-input" placeholder="Enter password" required autofocus style="margin-bottom:12px;">
          <button type="submit" class="btn btn-primary" style="width:100%;padding:10px;">Unlock</button>
        </form>
        <button id="lock-logout" class="btn btn-outline" style="width:100%;margin-top:8px;font-size:12px;">Switch User / Logout</button>
      </div>
    `;

    document.body.appendChild(overlay);

    document.getElementById('unlock-form').addEventListener('submit', async (e) => {
      e.preventDefault();
      const pass = document.getElementById('unlock-pass').value;
      try {
        const res = await API.auth.login(currentUser.username, pass);
        API.setSession(res.token, res.user);
        isLocked = false;
        overlay.remove();
        showToast('Application Unlocked', 'success');
      } catch (err) {
        showToast(err.message, 'error');
      }
    });

    document.getElementById('lock-logout').addEventListener('click', () => {
      overlay.remove();
      handleLogout();
    });
  }

  // -------------------------------------------------------------
  // APP SHELL
  // -------------------------------------------------------------
  // ---- Live refresh: data saved from the OTHER interface (desktop <-> browser on this PC) appears automatically ----
  let liveVersion = null, liveTimer = null, liveBusy = false;
  function startLiveRefresh() {
    if (liveTimer) return;
    liveTimer = setInterval(liveRefreshTick, 4000);
  }
  function safeToRefresh() {
    if (document.querySelector('.modal-overlay')) return false;                     // never disturb an open form/dialog
    const a = document.activeElement;
    if (a && /^(INPUT|TEXTAREA|SELECT)$/.test(a.tagName) && a.closest('#content-body') && currentView !== 'pos') return false;
    return true;
  }
  async function liveRefreshTick() {
    const content = document.getElementById('content-body');
    if (liveBusy || document.hidden || !content || !currentUser) return;
    liveBusy = true;
    try {
      const { version } = await API.system.changes();
      if (liveVersion === null) { liveVersion = version; return; }
      if (version === liveVersion || !safeToRefresh()) return;                      // not safe now: retry on the next tick
      liveVersion = version;
      if (currentView === 'pos') {
        const [catsRes, prodsRes] = await Promise.all([API.categories.getAll(), API.products.getAll({ availableOnly: 'true' })]);
        catalogCategories = catsRes.categories || [];
        catalogProducts = prodsRes.products || [];
        renderPosCategories();
        renderPosProducts();                                                         // the cart is not touched
      } else if (currentView === 'orders') {
        const refresh = document.getElementById('btn-refresh-orders');
        if (refresh) refresh.click();
      } else if (currentView === 'dashboard') renderDashboard(content);
      else if (currentView === 'products') renderProducts(content);
      else if (currentView === 'categories') renderCategories(content);
      else if (currentView === 'reports') renderReports(content);
    } catch (e) { /* offline / session ended: try again later */ } finally { liveBusy = false; }
  }

  function renderAppShell() {
    const app = document.getElementById('app');
    const isAdmin = currentUser && currentUser.role === 'admin';

    app.innerHTML = `
      <aside class="sidebar">
        <div class="brand-header">
          <img class="brand-logo-img" src="${(window.FSW_POS&&window.FSW_POS.imgUrl)||'/images/'}five-star-logo.png" alt="Five Star Logo" onerror="this.style.display='none'">
          <div class="brand-copy">
            <div class="brand-name">FIVE STAR</div>
            <div class="brand-sub">FAST FOOD & KASHMIRI BARFI</div>
          </div>
          <button id="btn-sidebar-collapse" class="sidebar-collapse-btn" type="button" title="Hide Sidebar" aria-label="Hide Sidebar">×</button>
          <button id="btn-sidebar-expand" class="sidebar-expand-btn" type="button" aria-label="Toggle Sidebar">
            <span class="sidebar-expand-glyph" aria-hidden="true">☰</span>
          </button>
        </div>

        <ul class="nav-list">
          <li class="nav-item ${currentView === 'dashboard' ? 'active' : ''}" data-view="dashboard">
            <span class="nav-icon">📊</span>
            <span>Dashboard</span>
          </li>
          <li class="nav-item ${currentView === 'orders' ? 'active' : ''}" data-view="orders">
            <span class="nav-icon">🧾</span>
            <span>Orders & Bills</span>
          </li>
          <li class="nav-item ${currentView === 'reports' ? 'active' : ''}" data-view="reports">
            <span class="nav-icon">📈</span>
            <span>Reports & Analytics</span>
          </li>
          <li class="nav-item ${currentView === 'backup' ? 'active' : ''}" data-view="backup">
            <span class="nav-icon">💾</span>
            <span>Backup & Restore</span>
          </li>
          <li class="nav-item ${currentView === 'settings' ? 'active' : ''}" data-view="settings">
            <span class="nav-icon">⚙️</span>
            <span>Business Settings</span>
          </li>
        </ul>

        <div class="sidebar-footer">
          <div class="user-badge">
            <div class="user-avatar">${(currentUser.fullName || 'U').charAt(0).toUpperCase()}</div>
            <div class="user-info">
              <span class="user-name">${currentUser.fullName || currentUser.username}</span>
              <span class="user-role">${currentUser.role}</span>
            </div>
          </div>
          <button id="btn-logout" title="Logout" style="background:none;border:none;color:#94a3b8;cursor:pointer;font-size:16px;">🚪</button>
        </div>
      </aside>

      <main class="main-area">
        <header class="topbar">
          <div class="topbar-left">
            <h2 id="view-title" class="view-title">Point of Sale</h2>
          </div>
          <div class="topbar-right">
            <div id="sync-pill" class="status-pill online">
              <span class="status-dot"></span>
              <span id="sync-pill-text">Offline Ready</span>
            </div>
            <div id="live-clock" class="clock-display">00:00:00</div>
            <button id="btn-quick-lock" class="btn-lock" title="Close" style="display:none"></button>
          </div>
        </header>

        <section id="content-body" class="content-body">
        </section>
      </main>
    `;
    liveVersion = null;
    startLiveRefresh();

    document.querySelectorAll('.nav-item').forEach((item) => {
      item.addEventListener('click', () => {
        const targetView = item.getAttribute('data-view');
        navigateTo(targetView);
      });
    });

    document.getElementById('btn-logout').addEventListener('click', handleLogout);
    

    // Save and restore the user's sidebar visibility preference.
    const sidebarPreferenceKey = 'fiveStarPos.navbarHidden';
    const applySidebarPreference = (hidden) => {
      document.body.classList.toggle('sidebar-collapsed', hidden);
      try { localStorage.setItem(sidebarPreferenceKey, hidden ? 'true' : 'false'); } catch (_) {}
    };
    let sidebarInitiallyHidden = false;
    try { sidebarInitiallyHidden = localStorage.getItem(sidebarPreferenceKey) === 'true'; } catch (_) {}
    document.body.classList.toggle('sidebar-collapsed', sidebarInitiallyHidden);
    document.getElementById('btn-sidebar-collapse').addEventListener('click', () => applySidebarPreference(true));
    document.getElementById('btn-sidebar-expand').addEventListener('click', () => applySidebarPreference(false));

    setInterval(() => {
      const clockEl = document.getElementById('live-clock');
      if (clockEl) clockEl.textContent = new Date().toLocaleTimeString('en-PK');
    }, 1000);
  }

  // In-app dialog for the order cancellation reason. Electron does not support window.prompt(),
  // so the Cancel button used to throw before any request was sent. Resolves to the reason text,
  // or null if the user backs out.
  function requestCancelReason(orderNum) {
    return new Promise((resolve) => {
      const overlay = document.createElement('div');
      overlay.style.cssText = 'position:fixed;inset:0;background:rgba(15,23,42,.62);display:flex;align-items:center;justify-content:center;z-index:10050;padding:18px;';
      overlay.innerHTML = `
        <form style="width:min(440px,100%);background:#fff;border-radius:14px;padding:22px;box-shadow:0 20px 60px rgba(0,0,0,.25);">
          <h3 style="margin:0 0 8px;font-size:18px;color:#0f172a;">Cancel order ${escapeHtmlText(orderNum)}?</h3>
          <p style="margin:0 0 12px;color:#64748b;font-size:13px;">Enter a reason for cancelling this order.</p>
          <input type="text" class="form-input" value="Customer requested cancellation" style="width:100%;margin-bottom:14px;">
          <div style="display:flex;justify-content:flex-end;gap:8px;">
            <button type="button" class="btn btn-outline" data-act="back">Keep Order</button>
            <button type="submit" class="btn btn-danger">Cancel Order</button>
          </div>
        </form>`;
      document.body.appendChild(overlay);
      const form = overlay.querySelector('form');
      const input = overlay.querySelector('input');
      const close = (value) => { overlay.remove(); resolve(value); };
      overlay.querySelector('[data-act="back"]').addEventListener('click', () => close(null));
      overlay.addEventListener('click', (e) => { if (e.target === overlay) close(null); });
      form.addEventListener('submit', (e) => {
        e.preventDefault();
        close(input.value.trim() || 'Customer requested cancellation');
      });
      input.focus();
      input.select();
    });
  }

  function escapeHtmlText(value) {
    return String(value ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  }

  const SHARED_PASSWORD_PAGES = new Set([]);

  async function requestSharedPagePassword(targetView) {
    return new Promise((resolve) => {
      const overlay = document.createElement('div');
      overlay.style.cssText = 'position:fixed;inset:0;background:rgba(15,23,42,.62);display:flex;align-items:center;justify-content:center;z-index:10050;padding:18px;';
      overlay.innerHTML = `
        <form id="shared-page-password-form" style="width:min(420px,100%);background:#fff;border-radius:14px;padding:22px;box-shadow:0 20px 60px rgba(0,0,0,.25);">
          <h3 style="margin:0 0 8px;font-size:18px;color:#0f172a;">Admin Password Required</h3>
          <p style="margin:0 0 16px;color:#64748b;font-size:13px;">Enter the shared admin password to open ${targetView === 'settings' ? 'Business Settings' : targetView === 'users' ? 'User Accounts' : targetView === 'reports' ? 'Reports & Analysis' : targetView === 'categories' ? 'Categories' : targetView === 'backup' ? 'Backup & Restore' : 'Products & Sizes'}.</p>
          <input id="shared-page-password" type="password" class="form-input" autocomplete="current-password" placeholder="Enter admin password" required style="width:100%;margin-bottom:10px;">
          <div id="shared-page-password-error" style="min-height:18px;color:#dc2626;font-size:12px;margin-bottom:10px;"></div>
          <div style="display:flex;justify-content:flex-end;gap:8px;">
            <button type="button" id="shared-page-cancel" class="btn btn-outline">Cancel</button>
            <button type="submit" class="btn btn-primary">Unlock Page</button>
          </div>
        </form>`;
      document.body.appendChild(overlay);
      const form = overlay.querySelector('#shared-page-password-form');
      const input = overlay.querySelector('#shared-page-password');
      const error = overlay.querySelector('#shared-page-password-error');
      const close = (result) => { overlay.remove(); resolve(result); };
      overlay.querySelector('#shared-page-cancel').addEventListener('click', () => close(false));
      overlay.addEventListener('click', (event) => { if (event.target === overlay) close(false); });
      form.addEventListener('submit', async (event) => {
        event.preventDefault();
        const submit = form.querySelector('button[type="submit"]');
        submit.disabled = true;
        try {
          await API.adminAccess.verify(input.value);
          close(true);
        } catch (err) {
          error.textContent = err.message || 'Incorrect password.';
          input.value = '';
          input.focus();
          submit.disabled = false;
        }
      });
      input.focus();
    });
  }

  async function navigateTo(viewName) {
    if (SHARED_PASSWORD_PAGES.has(viewName)) {
      const allowed = await requestSharedPagePassword(viewName);
      if (!allowed) return;
    }
    if (viewName !== 'dashboard') dashboardRenderVersion++;
    // Stop any pending dashboard refresh before switching views. A late API
    // response must never replace the content of the page the user navigated to.
    const contentBody = document.getElementById('content-body');
    if (contentBody && currentView === 'dashboard' && viewName !== 'dashboard' && contentBody._dashboardCleanup) {
      contentBody._dashboardCleanup();
    }

    // These management screens are intentionally hidden from navigation.
    // Keep their underlying data/services intact for existing POS workflows.
    if (['customers', 'inventory', 'expenses'].includes(viewName)) viewName = 'pos';
    currentView = viewName;

    document.querySelectorAll('.nav-item').forEach((item) => {
      if (item.getAttribute('data-view') === viewName) {
        item.classList.add('active');
      } else {
        item.classList.remove('active');
      }
    });

    const titleEl = document.getElementById('view-title');
    const titles = {
      pos: 'Point of Sale & Billing',
      dashboard: 'Executive Dashboard',
      orders: 'Order Management & History',
      products: 'Products & Variations Management',
      categories: 'Menu Categories',
      customers: 'Customer Directory',
      inventory: 'Inventory & Stock Management',
      expenses: 'Expense Management',
      reports: 'Reports & Analysis',
      users: 'User Accounts',
      backup: 'Automatic Backup & Safe Restore',
      sync: 'Cloud Synchronization Center',
      settings: 'Business Profile & Security Settings'
    };
    if (titleEl) titleEl.textContent = titles[viewName] || 'Five Star POS';

    const content = document.getElementById('content-body');
    if (!content) return;

    if (viewName === 'pos') renderPOS(content);
    else if (viewName === 'dashboard') renderDashboard(content);
    else if (viewName === 'orders') renderOrders(content);
    else if (viewName === 'products') renderProducts(content);
    else if (viewName === 'categories') renderCategories(content);
    else if (viewName === 'customers') renderCustomers(content);
    else if (viewName === 'inventory') renderInventory(content);
    else if (viewName === 'expenses') renderExpenses(content);
    else if (viewName === 'reports') renderReports(content);
    else if (viewName === 'users') renderUsers(content);
    else if (viewName === 'backup') renderBackup(content);
    else if (viewName === 'sync') renderSync(content);
    else if (viewName === 'settings') renderSettings(content);
  }

  async function handleLogout() {
    try {
      await API.auth.logout();
    } catch {
      // ignore
    }
    try { window.parent.postMessage({ fswPos: 'close' }, '*'); } catch (e) {}
    showToast('Closed');
  }

  // -------------------------------------------------------------
  // POS / BILLING MODULE (SECTIONS 3, 8 & 9)
  // -------------------------------------------------------------
  let catalogProducts = [];
  let catalogCategories = [];

  async function renderPOS(container) {
    container.innerHTML = `
      <div class="pos-layout">
        <!-- Left Catalog -->
        <div class="pos-catalog">
          <div class="pos-search-bar">
            <input type="text" id="pos-search" class="search-input" placeholder="🔍 Search burgers, pizzas, Kashmiri barfi, sweets, shawarma...">
            <button id="pos-clear-search" class="btn btn-secondary btn-sm">Clear</button>
          </div>

          <div id="pos-cats-bar" class="pos-categories">
            <button class="cat-pill active" data-cat="all">⭐ All Items</button>
          </div>

          <!-- Inner navbar of a category that has sub-categories (Drinks / Pizza) -->
          <div id="pos-subnav" class="pos-subnav" style="display:none;"></div>

          <div id="pos-product-grid" class="product-grid">
            <div style="padding:20px;color:#64748b;">Loading products...</div>
          </div>
        </div>

        <!-- Right Cart -->
        <div class="pos-cart">
          <div class="cart-header">
            <div class="cart-header-title">
              <span>🛒 Active Cart</span>
              <span id="cart-item-count" class="badge" style="background:#e2e8f0;padding:2px 8px;border-radius:12px;font-size:11px;">0 items</span>
            </div>
            <!-- Clear All with Confirmation (Section 9) -->
            <button id="btn-clear-cart" class="btn btn-outline btn-sm" style="color:#b91c1c;border-color:#fca5a5;">
              Clear All
            </button>
          </div>

          <div id="cart-items-container" class="cart-items">
          </div>

          <div class="cart-summary">
            <div class="summary-row">
              <span id="lbl-subtotal">Subtotal:</span>
              <span id="summary-subtotal">${currency} 0.00</span>
            </div>

            <div class="summary-row" style="align-items:center;">
              <span>Discount:</span>
              <div style="display:flex;gap:4px;align-items:center;">
                <input type="number" id="cart-discount-input" min="0" value="${discountVal}" style="width:70px;padding:3px 6px;border:1px solid #cbd5e1;border-radius:4px;text-align:right;">
                <select id="cart-discount-type" style="padding:3px;border:1px solid #cbd5e1;border-radius:4px;font-size:12px;">
                  <option value="fixed" ${discountType === 'fixed' ? 'selected' : ''}>${currency}</option>
                  <option value="percent" ${discountType === 'percent' ? 'selected' : ''}>%</option>
                </select>
              </div>
            </div>

            <div class="summary-row" id="row-delivery-charge" style="display:none;">
              <span>Delivery Charges:</span>
              <span id="summary-delivery">${currency} 0.00</span>
            </div>
            <div class="summary-row" id="row-after-delivery" style="display:none;font-weight:700;">
              <span>Subtotal After Delivery:</span>
              <span id="summary-after-delivery">${currency} 0.00</span>
            </div>

            ${taxEnabled ? `
              <div class="summary-row">
                <span>Tax (${taxRate}%):</span>
                <span id="summary-tax">${currency} 0.00</span>
              </div>
            ` : ''}

            <div class="summary-row grand-total">
              <span>Payable Total:</span>
              <span id="summary-grand">${currency} 0.00</span>
            </div>

            <!-- Order type: Dine-In (table number) or Delivery (address + advance / unpaid) -->
            <div class="order-type-toggle" id="order-type-toggle">
              <button type="button" class="ot-btn ${orderType === 'dine_in' ? 'active' : ''}" data-type="dine_in">🍽️ Dine-In</button>
              <button type="button" class="ot-btn ${orderType === 'delivery' ? 'active' : ''}" data-type="delivery">🛵 Delivery</button>
            </div>

            <div class="order-fields">
              <div id="field-table" class="of-col">
                <label class="of-label">Table No. *</label>
                <input type="text" id="pos-table-number" class="form-input of-input" placeholder="e.g. 5" maxlength="12">
              </div>
              <div class="of-col of-grow">
                <label class="of-label"><span id="lbl-cust-name">Customer Name</span></label>
                <input type="text" id="pos-customer-name" class="form-input of-input" placeholder="Walk-in Customer">
              </div>
              <div class="of-col of-grow">
                <label class="of-label"><span id="lbl-cust-phone">Phone</span></label>
                <input type="tel" id="pos-customer-phone" class="form-input of-input" placeholder="03001234567" inputmode="numeric" maxlength="11" autocomplete="off">
                <div id="phone-error" class="phone-error" style="display:none;"></div>
              </div>
            </div>

            <div id="delivery-fields" style="display:none;">
              <label class="of-label">Delivery Address *</label>
              <textarea id="pos-customer-address" class="form-input of-input" rows="2" placeholder="House / street / area / landmark" style="resize:none;width:100%;"></textarea>
              <label class="of-label" style="margin-top:6px;">Delivery Charges (optional)</label>
              <input type="number" id="pos-delivery-charge" class="form-input of-input" min="0" step="1" value="${deliveryCharge ? deliveryCharge : ''}" placeholder="0" inputmode="decimal" style="width:100%;">
              <div class="of-label" style="margin-top:6px;">Delivery Payment</div>
              <div class="delivery-pay">
                <button type="button" class="dp-btn ${deliveryPayment === 'advance' ? 'active' : ''}" data-dpay="advance">✅ Advance Payment<small>Paid already</small></button>
                <button type="button" class="dp-btn ${deliveryPayment === 'unpaid' ? 'active unpaid' : ''}" data-dpay="unpaid">💵 Cash / Unpaid<small>Pay on delivery</small></button>
              </div>
            </div>

            <div id="dinein-payment">
              <div style="font-size:12px;font-weight:700;color:#334155;margin-top:6px;">Payment Method:</div>
              <div class="payment-methods">
                <button class="pay-btn ${paymentMethod === 'cash' ? 'active' : ''}" data-pay="cash">💵 Cash</button>
                <button class="pay-btn ${paymentMethod === 'card' ? 'active' : ''}" data-pay="card">💳 Card</button>
                <button class="pay-btn ${paymentMethod === 'online' ? 'active' : ''}" data-pay="online">📱 Online</button>
                <button class="pay-btn ${paymentMethod === 'credit' ? 'active' : ''}" data-pay="credit">📝 Credit</button>
              </div>

              <div style="display:flex;gap:8px;align-items:center;margin-bottom:8px;">
                <div style="flex:1;">
                  <label style="font-size:11px;font-weight:700;color:#64748b;display:block;">Cash Received</label>
                  <input type="number" id="pos-cash-received" class="form-input" style="padding:6px;font-weight:700;font-size:14px;" placeholder="Amount">
                </div>
                <div style="flex:1;background:#f1f5f9;padding:6px 10px;border-radius:6px;text-align:right;">
                  <span style="font-size:11px;color:#64748b;display:block;">Change Return</span>
                  <span id="pos-change-return" style="font-size:15px;font-weight:800;color:#16a34a;">${currency} 0.00</span>
                </div>
              </div>
            </div>

            <button id="btn-complete-order" class="checkout-btn">
              <span>⚡ Complete & Print Bill</span>
            </button>
          </div>
        </div>
      </div>
    `;

    try {
      const [catsRes, prodsRes] = await Promise.all([
        API.categories.getAll(),
        API.products.getAll({ availableOnly: 'true' })
      ]);
      catalogCategories = catsRes.categories || [];
      catalogProducts = prodsRes.products || [];

      renderPosCategories();
      renderPosProducts();
      updateCartDisplay();
    } catch (err) {
      document.getElementById('pos-product-grid').innerHTML = `<div style="color:red;padding:20px;">Error loading products: ${err.message}</div>`;
    }

    document.getElementById('pos-search').addEventListener('input', (e) => {
      searchTerm = e.target.value.toLowerCase().trim();
      renderPosProducts();
    });

    document.getElementById('pos-clear-search').addEventListener('click', () => {
      document.getElementById('pos-search').value = '';
      searchTerm = '';
      renderPosProducts();
    });

    // Clear All with explicit explanation (Section 9 Requirement)
    document.getElementById('btn-clear-cart').addEventListener('click', async () => {
      if (cart.length === 0 || appConfirmOpen) return;
      const confirmClear = await appConfirm(
        "Are you sure you want to clear all items from the active cart?\n\n(Important: This will only reset the active cart. Completed orders, past sales history, and printed bills will NOT be deleted)."
      );
      if (confirmClear) {
        cart = [];
        updateCartDisplay();
        showToast('Active cart cleared', 'info');
      }
    });

    document.querySelectorAll('.pay-btn').forEach((btn) => {
      btn.addEventListener('click', () => {
        document.querySelectorAll('.pay-btn').forEach((b) => b.classList.remove('active'));
        btn.classList.add('active');
        paymentMethod = btn.getAttribute('data-pay');
      });
    });

    const delivInput = document.getElementById('pos-delivery-charge');
    if (delivInput) delivInput.addEventListener('input', (e) => {
      deliveryCharge = Math.max(0, Number(e.target.value) || 0);   // empty = 0
      updateCartDisplay();
    });

    document.getElementById('cart-discount-input').addEventListener('input', (e) => {
      discountVal = Number(e.target.value) || 0;
      updateCartDisplay();
    });

    document.getElementById('cart-discount-type').addEventListener('change', (e) => {
      discountType = e.target.value;
      updateCartDisplay();
    });

    // Strict Pakistani mobile number: digits only, max 11, must start with 03
    const phoneInput = document.getElementById('pos-customer-phone');
    const showPhoneError = (msg) => {
      const el = document.getElementById('phone-error');
      if (!el) return;
      el.textContent = msg || '';
      el.style.display = msg ? 'block' : 'none';
      phoneInput.classList.toggle('input-invalid', !!msg);
    };
    const sanitizePhone = () => {
      const clean = phoneInput.value.replace(/\D/g, '').slice(0, 11);
      if (clean !== phoneInput.value) phoneInput.value = clean;
      // Live hint only for a wrong prefix; the full rule is enforced when printing
      if (clean.length >= 1 && !PK_MOBILE_PREFIX.startsWith(clean.slice(0, 2))) showPhoneError(PK_PHONE_ERROR);
      else showPhoneError('');
    };
    phoneInput.addEventListener('input', sanitizePhone);
    phoneInput.addEventListener('keydown', (e) => {
      if (e.ctrlKey || e.metaKey || e.altKey || e.key.length > 1) return; // navigation / shortcuts
      if (!/^[0-9]$/.test(e.key)) e.preventDefault(); // block letters, spaces, symbols
    });
    phoneInput.addEventListener('paste', (e) => {
      e.preventDefault();
      const text = (e.clipboardData || window.clipboardData).getData('text').replace(/\D/g, '');
      const start = phoneInput.selectionStart, end = phoneInput.selectionEnd;
      phoneInput.value = (phoneInput.value.slice(0, start) + text + phoneInput.value.slice(end)).slice(0, 11);
      sanitizePhone();
    });

    document.getElementById('pos-cash-received').addEventListener('input', calculateChange);
    document.getElementById('btn-complete-order').addEventListener('click', handleCompleteOrder);

    document.querySelectorAll('.ot-btn').forEach((btn) => {
      btn.addEventListener('click', () => {
        orderType = btn.getAttribute('data-type');
        applyOrderTypeUi();
      });
    });
    document.querySelectorAll('.dp-btn').forEach((btn) => {
      btn.addEventListener('click', () => {
        deliveryPayment = btn.getAttribute('data-dpay');
        applyOrderTypeUi();
      });
    });
    applyOrderTypeUi();
  }

  // Show / hide the Dine-In and Delivery fields
  function applyOrderTypeUi() {
    const delivery = orderType === 'delivery';
    document.querySelectorAll('.ot-btn').forEach((b) => b.classList.toggle('active', b.getAttribute('data-type') === orderType));
    document.querySelectorAll('.dp-btn').forEach((b) => {
      const on = b.getAttribute('data-dpay') === deliveryPayment;
      b.classList.toggle('active', on);
      b.classList.toggle('unpaid', on && deliveryPayment === 'unpaid');
    });
    const show = (id, on) => { const el = document.getElementById(id); if (el) el.style.display = on ? '' : 'none'; };
    show('field-table', !delivery);
    show('delivery-fields', delivery);
    show('dinein-payment', !delivery);
    const nameLbl = document.getElementById('lbl-cust-name');
    const phoneLbl = document.getElementById('lbl-cust-phone');
    if (nameLbl) nameLbl.textContent = delivery ? 'Customer Name *' : 'Customer Name';
    if (phoneLbl) phoneLbl.textContent = 'Phone * (03xxxxxxxxx)';
    updateCartDisplay();   // delivery rows / totals follow the order type
  }

  // Tabs = active top-level categories in display_order. Child categories (e.g. Cold Pack,
  // Juices under Drinks) are groups shown inside their parent's tab, not separate tabs.
  function getPosTabs() {
    return catalogCategories
      .filter((c) => Number(c.is_active) !== 0 && !c.parent_id)
      .sort((a, b) => (a.display_order - b.display_order) || String(a.name).localeCompare(String(b.name)));
  }

  function getChildCategories(parentId) {
    return catalogCategories
      .filter((c) => Number(c.is_active) !== 0 && c.parent_id === parentId)
      .sort((a, b) => (a.display_order - b.display_order) || String(a.name).localeCompare(String(b.name)));
  }

  function renderPosCategories() {
    const bar = document.getElementById('pos-cats-bar');
    if (!bar) return;

    const tabs = getPosTabs();
    // If the selected tab no longer exists (e.g. category hidden/deleted), fall back to All Items
    if (activeCategory !== 'all' && !tabs.some((c) => c.id === activeCategory)) activeCategory = 'all';

    bar.innerHTML = '';
    const allPill = document.createElement('button');
    allPill.className = `cat-pill ${activeCategory === 'all' ? 'active' : ''}`;
    allPill.setAttribute('data-cat', 'all');
    allPill.textContent = '⭐ All Items';
    bar.appendChild(allPill);

    for (const cat of tabs) {
      const pill = document.createElement('button');
      pill.className = `cat-pill ${activeCategory === cat.id ? 'active' : ''}`;
      pill.textContent = `${cat.icon || '•'} ${cat.name}`;
      pill.setAttribute('data-cat', cat.id);
      bar.appendChild(pill);
    }

    bar.querySelectorAll('.cat-pill').forEach((pill) => {
      pill.addEventListener('click', () => {
        activeCategory = pill.getAttribute('data-cat');
        activeSubCategory = 'all'; // "All" is always the default inner tab
        bar.querySelectorAll('.cat-pill').forEach((p) => p.classList.remove('active'));
        pill.classList.add('active');
        renderPosSubNav();
        renderPosProducts();
      });
    });
    renderPosSubNav();
  }

  // Inner navbar of a category that has sub-categories:
  //   Drinks -> All | Drinks | Tin Pack | Juice      Pizza -> All | Regular | Special | Stuffed
  function renderPosSubNav() {
    const nav = document.getElementById('pos-subnav');
    if (!nav) return;
    const parent = activeCategory === 'all' ? null : catalogCategories.find((c) => c.id === activeCategory);
    const children = parent ? getChildCategories(parent.id) : [];
    if (!parent || children.length === 0) {
      nav.style.display = 'none';
      nav.innerHTML = '';
      activeSubCategory = 'all';
      return;
    }
    if (activeSubCategory !== 'all' && !children.some((c) => c.id === activeSubCategory)) activeSubCategory = 'all';

    nav.style.display = 'flex';
    nav.innerHTML = `
      <button type="button" class="subnav-back" title="Back to all items">‹ Back</button>
      <div class="subnav-title">${escapeHtml(parent.icon || '')} ${escapeHtml(parent.name)}</div>
      <div class="subnav-tabs">
        <button type="button" class="subnav-tab ${activeSubCategory === 'all' ? 'active' : ''}" data-sub="all">All</button>
        ${children.map((c) => `<button type="button" class="subnav-tab ${activeSubCategory === c.id ? 'active' : ''}" data-sub="${c.id}">${escapeHtml(c.name)}</button>`).join('')}
      </div>`;

    nav.querySelector('.subnav-back').addEventListener('click', () => {
      activeCategory = 'all';
      activeSubCategory = 'all';
      renderPosCategories();
      renderPosProducts();
    });
    nav.querySelectorAll('.subnav-tab').forEach((tab) => {
      tab.addEventListener('click', () => {
        activeSubCategory = tab.getAttribute('data-sub');
        nav.querySelectorAll('.subnav-tab').forEach((t) => t.classList.toggle('active', t === tab));
        renderPosProducts();
      });
    });
  }

  function buildPosProductCard(prod) {
    const card = document.createElement('div');
    card.className = 'product-card';

    const hasVariants = prod.variants && prod.variants.length > 0;
    let badgeText = '+ Add';
    if (prod.pricing_type === 'pizza_sizes') badgeText = '🍕 Pizza Sizes';
    else if (prod.pricing_type === 'half_full') badgeText = 'Half / Full';
    else if (prod.pricing_type === 'weight_based') badgeText = '⚖️ By Weight';
    else if (hasVariants) badgeText = `${prod.variants.length} Sizes`;

    const displayPrice = hasVariants
      ? `${currency} ${Number(prod.variants[0].price).toFixed(0)}`
      : `${currency} ${Number(prod.base_price).toFixed(0)}`;

    card.innerHTML = `
      <div>
        <div class="card-title">${escapeHtml(prod.name)}</div>
        <div class="card-desc">${escapeHtml(prod.description || '')}</div>
      </div>
      <div class="card-footer">
        <span class="card-price">${displayPrice}</span>
        <span class="variants-badge" style="${!hasVariants ? 'background:#dcfce7;color:#15803d;' : ''}">${badgeText}</span>
      </div>
    `;

    // Variation logic (Section 3 rule: Sandwich & Normal products add directly to cart!)
    card.addEventListener('click', () => {
      if (hasVariants) {
        openVariationSelectorModal(prod);
      } else {
        addToCart(prod, null, prod.base_price, '');
      }
    });
    return card;
  }

  function renderPosProducts() {
    const grid = document.getElementById('pos-product-grid');
    if (!grid) return;

    const matchesSearch = (p) => !searchTerm
      || p.name.toLowerCase().includes(searchTerm)
      || (p.description && p.description.toLowerCase().includes(searchTerm));

    // Category order used to keep "All Items" in the same order as the tabs
    const orderIndex = {};
    getPosTabs().forEach((tab, i) => {
      orderIndex[tab.id] = i * 100;
      getChildCategories(tab.id).forEach((child, j) => { orderIndex[child.id] = i * 100 + j + 1; });
    });
    const rank = (p) => (orderIndex[p.category_id] !== undefined ? orderIndex[p.category_id] : 99999);
    const byRankThenName = (a, b) => (rank(a) - rank(b)) || String(a.name).localeCompare(String(b.name));

    grid.innerHTML = '';

    if (activeCategory === 'all') {
      const list = catalogProducts.filter(matchesSearch).sort(byRankThenName);
      if (list.length === 0) {
        grid.innerHTML = '<div style="padding:40px;text-align:center;color:#94a3b8;grid-column:1/-1;">No products found.</div>';
        return;
      }
      list.forEach((prod) => grid.appendChild(buildPosProductCard(prod)));
      return;
    }

    const children = getChildCategories(activeCategory);
    const inCat = (catId) => catalogProducts.filter((p) => p.category_id === catId && matchesSearch(p));

    if (children.length === 0) {
      const own = inCat(activeCategory);
      if (own.length === 0) {
        grid.innerHTML = '<div style="padding:40px;text-align:center;color:#94a3b8;grid-column:1/-1;">No products found in this category.</div>';
        return;
      }
      own.sort((a, b) => String(a.name).localeCompare(String(b.name)))
        .forEach((prod) => grid.appendChild(buildPosProductCard(prod)));
      return;
    }

    // Category with sub-categories (Drinks / Pizza): the inner navbar chooses what is shown.
    //   All        -> every product of every sub-category (plus anything filed directly in the parent)
    //   <sub-cat>  -> only that sub-category's products
    let list;
    if (activeSubCategory === 'all') {
      list = inCat(activeCategory);
      children.forEach((child) => { list = list.concat(inCat(child.id)); });
      // keep sub-category order, then name
      const subRank = {};
      subRank[activeCategory] = 0;
      children.forEach((child, i) => { subRank[child.id] = i + 1; });
      list.sort((a, b) => ((subRank[a.category_id] || 0) - (subRank[b.category_id] || 0)) || String(a.name).localeCompare(String(b.name)));
    } else {
      list = inCat(activeSubCategory).sort((a, b) => String(a.name).localeCompare(String(b.name)));
    }

    if (list.length === 0) {
      grid.innerHTML = '<div style="padding:40px;text-align:center;color:#94a3b8;grid-column:1/-1;">No products found in this section.</div>';
      return;
    }
    list.forEach((prod) => grid.appendChild(buildPosProductCard(prod)));
    grid.scrollTop = 0;
  }

  // Interactive Size & Weight Selector Modal
  function openVariationSelectorModal(product) {
    const modal = document.createElement('div');
    modal.className = 'modal-overlay';

    let promptTitle = 'Select Size';
    if (product.pricing_type === 'pizza_sizes') promptTitle = 'Select Pizza Size';
    else if (product.pricing_type === 'half_full') promptTitle = 'Select Half / Full';
    else if (product.pricing_type === 'weight_based') promptTitle = 'Select Weight / Package';

    modal.innerHTML = `
      <div class="modal-content" style="max-width:440px;">
        <div class="modal-header">
          <h3 class="modal-title">${promptTitle}: ${product.name}</h3>
          <button class="modal-close">&times;</button>
        </div>
        <div class="modal-body">
          <div style="font-size:12.5px;color:#64748b;margin-bottom:12px;">Choose size or weight option:</div>
          <div style="display:flex;flex-direction:column;gap:8px;">
            ${product.variants.map((v) => `
              <button class="btn btn-outline select-variant-btn" data-variant-id="${v.id}" data-size="${v.size_name}" data-price="${v.price}" style="display:flex;justify-content:space-between;padding:12px 16px;font-size:14px;">
                <span style="font-weight:700;">${v.size_name}</span>
                <span style="color:var(--primary);font-weight:900;">${currency} ${Number(v.price).toFixed(0)}</span>
              </button>
            `).join('')}
          </div>
        </div>
      </div>
    `;

    document.body.appendChild(modal);

    modal.querySelector('.modal-close').addEventListener('click', () => modal.remove());
    modal.querySelectorAll('.select-variant-btn').forEach((btn) => {
      btn.addEventListener('click', () => {
        const variantId = btn.getAttribute('data-variant-id');
        const sizeName = btn.getAttribute('data-size');
        const price = Number(btn.getAttribute('data-price'));
        addToCart(product, variantId, price, sizeName);
        modal.remove();
      });
    });
  }

  function addToCart(product, variantId, unitPrice, sizeName) {
    const cartItemId = variantId ? `${product.id}_${variantId}` : product.id;
    const existing = cart.find((item) => item.cartItemId === cartItemId);

    if (existing) {
      existing.quantity += 1;
    } else {
      cart.push({
        cartItemId,
        product_id: product.id,
        variant_id: variantId,
        product_name: product.name,
        size_name: sizeName,
        unit_price: unitPrice,
        quantity: 1
      });
    }

    updateCartDisplay();
  }

  // Cart Display with Individual Trash Button (Section 9 Requirement)
  function updateCartDisplay() {
    const container = document.getElementById('cart-items-container');
    const countBadge = document.getElementById('cart-item-count');
    if (!container) return;

    let totalItems = 0;
    let subtotal = 0;

    if (cart.length === 0) {
      container.innerHTML = '<div style="padding:40px 20px;text-align:center;color:#94a3b8;font-size:13px;">Active cart is empty.<br>Click items on the left to add.</div>';
    } else {
      container.innerHTML = '';
      cart.forEach((item, index) => {
        totalItems += item.quantity;
        const itemTotal = item.unit_price * item.quantity;
        subtotal += itemTotal;

        const row = document.createElement('div');
        row.className = 'cart-item';
        row.innerHTML = `
          <div class="cart-item-info">
            <div class="cart-item-name">${item.product_name}</div>
            ${item.size_name ? `<div class="cart-item-size">Variation: ${item.size_name}</div>` : ''}
            <div class="cart-item-unit">${currency} ${Number(item.unit_price).toFixed(0)} each</div>
          </div>
          <div class="cart-item-controls">
            <button class="qty-btn btn-minus" data-idx="${index}">-</button>
            <span class="qty-val">${item.quantity}</span>
            <button class="qty-btn btn-plus" data-idx="${index}">+</button>
          </div>
          <div class="cart-item-total">${currency} ${Number(itemTotal).toFixed(0)}</div>
          <!-- Individual Trash/Dustbin Icon (Section 9) -->
          <button class="trash-btn btn-trash-item" data-idx="${index}" data-name="${item.product_name}" title="Remove item">
            🗑️
          </button>
        `;
        container.appendChild(row);
      });

      container.querySelectorAll('.btn-minus').forEach((btn) => {
        btn.addEventListener('click', async () => {
          const idx = Number(btn.getAttribute('data-idx'));
          if (cart[idx].quantity > 1) {
            cart[idx].quantity -= 1;
          } else {
            // Confirm removing single item
            if (await appConfirm(`Remove "${cart[idx].product_name}" from cart?`)) {
              cart.splice(idx, 1);
            }
          }
          updateCartDisplay();
        });
      });

      container.querySelectorAll('.btn-plus').forEach((btn) => {
        btn.addEventListener('click', () => {
          const idx = Number(btn.getAttribute('data-idx'));
          cart[idx].quantity += 1;
          updateCartDisplay();
        });
      });

      // Individual trash click with confirmation
      container.querySelectorAll('.btn-trash-item').forEach((btn) => {
        btn.addEventListener('click', async () => {
          const idx = Number(btn.getAttribute('data-idx'));
          const name = btn.getAttribute('data-name');
          if (await appConfirm(`Remove "${name}" from cart? (All other items will remain)`)) {
            cart.splice(idx, 1);
            updateCartDisplay();
            showToast(`Removed "${name}" from cart`, 'info');
          }
        });
      });
    }

    if (countBadge) countBadge.textContent = `${totalItems} items`;

    const { discountAmount, delivery, afterDelivery, taxAmount, grandTotal } = computeTotals(subtotal);
    const isDeliv = orderType === 'delivery';
    const rowD = document.getElementById('row-delivery-charge');
    const rowA = document.getElementById('row-after-delivery');
    if (rowD) rowD.style.display = isDeliv ? '' : 'none';
    if (rowA) rowA.style.display = isDeliv ? '' : 'none';
    const lblSub = document.getElementById('lbl-subtotal');
    if (lblSub) lblSub.textContent = isDeliv ? 'Products Subtotal:' : 'Subtotal:';
    const delEl = document.getElementById('summary-delivery');
    const aftEl = document.getElementById('summary-after-delivery');
    if (delEl) delEl.textContent = `${currency} ${delivery.toFixed(2)}`;
    if (aftEl) aftEl.textContent = `${currency} ${afterDelivery.toFixed(2)}`;

    const subEl = document.getElementById('summary-subtotal');
    const grandEl = document.getElementById('summary-grand');
    const taxEl = document.getElementById('summary-tax');

    if (subEl) subEl.textContent = `${currency} ${subtotal.toFixed(2)}`;
    if (grandEl) grandEl.textContent = `${currency} ${grandTotal.toFixed(2)}`;
    if (taxEl) taxEl.textContent = `${currency} ${taxAmount.toFixed(2)}`;

    calculateChange();
  }

  // Products subtotal -> discount (products only) -> + delivery charges (Delivery orders only) -> tax -> payable total.
  // Mirrors calculateOrderTotals() on the server, so what the cashier sees is exactly what is saved and printed.
  function currentDeliveryCharge() {
    if (orderType !== 'delivery') return 0;
    const n = Number(deliveryCharge);
    return Number.isFinite(n) && n > 0 ? Math.round(n * 100) / 100 : 0;
  }
  function computeTotals(subtotal) {
    const discountAmount = discountType === 'percent'
      ? (subtotal * Math.min(100, Math.max(0, discountVal))) / 100
      : Math.min(subtotal, Math.max(0, discountVal));
    const delivery = currentDeliveryCharge();
    const afterDelivery = Math.max(0, subtotal - discountAmount) + delivery;
    const taxAmount = taxEnabled ? (afterDelivery * taxRate) / 100 : 0;
    const grandTotal = Math.round((afterDelivery + taxAmount) * 100) / 100;
    return { discountAmount, delivery, afterDelivery, taxAmount, grandTotal };
  }

  function calculateChange() {
    const cashInput = document.getElementById('pos-cash-received');
    const changeEl = document.getElementById('pos-change-return');
    if (!cashInput || !changeEl) return;

    let subtotal = 0;
    for (const item of cart) subtotal += item.unit_price * item.quantity;
    const grand = computeTotals(subtotal).grandTotal;

    const received = Number(cashInput.value) || 0;
    const change = Math.max(0, received - grand);
    changeEl.textContent = `${currency} ${change.toFixed(2)}`;
  }

  const PK_MOBILE_PREFIX = '03';
  const PK_PHONE_ERROR = 'Please enter a valid Pakistani mobile number starting with 03 and containing exactly 11 digits.';
  const isValidPkMobile = (v) => /^03\d{9}$/.test(v);

  async function handleCompleteOrder() {
    if (isSubmittingOrder) return; // ignore double clicks - never create the same order twice
    if (cart.length === 0) {
      showToast('Please add at least one item to cart', 'error');
      return;
    }

    const val = (id) => { const el = document.getElementById(id); return el ? el.value.trim() : ''; };
    const delivery = orderType === 'delivery';
    const tableNumber = val('pos-table-number');
    const customerPhone = val('pos-customer-phone');
    const customerAddress = val('pos-customer-address');
    const typedName = val('pos-customer-name');

    // Phone must be valid BEFORE the order is saved or anything is sent to the printer
    if (!isValidPkMobile(customerPhone)) {
      showToast(PK_PHONE_ERROR, 'error');
      const pe = document.getElementById('phone-error');
      if (pe) { pe.textContent = PK_PHONE_ERROR; pe.style.display = 'block'; }
      const el = document.getElementById('pos-customer-phone');
      if (el) { el.classList.add('input-invalid'); el.focus(); }
      return;
    }

    if (!delivery && !tableNumber) {
      showToast('Please enter the Table Number for this Dine-In order', 'error');
      const el = document.getElementById('pos-table-number'); if (el) el.focus();
      return;
    }
    if (delivery) {
      const missing = !typedName ? ['pos-customer-name', 'Customer name'] : !customerPhone ? ['pos-customer-phone', 'Phone number'] : !customerAddress ? ['pos-customer-address', 'Delivery address'] : null;
      if (missing) {
        showToast(`${missing[1]} is required for Delivery orders`, 'error');
        const el = document.getElementById(missing[0]); if (el) el.focus();
        return;
      }
    }

    let subtotal = 0;
    for (const item of cart) subtotal += item.unit_price * item.quantity;
    const grand = computeTotals(subtotal).grandTotal;

    const cashInput = document.getElementById('pos-cash-received');
    let received = Number(cashInput ? cashInput.value : 0);
    if (!received) received = grand;

    const customerName = typedName || 'Walk-in Customer';

    const payload = {
      items: cart,
      customerName,
      customerPhone,
      customerAddress: delivery ? customerAddress : '',
      orderType,
      tableNumber: delivery ? '' : tableNumber,
      discountVal,
      discountType,
      taxRatePercent: taxEnabled ? taxRate : 0,
      deliveryCharge: delivery ? currentDeliveryCharge() : 0,
      paymentMethod: delivery ? (deliveryPayment === 'advance' ? 'advance' : 'cod') : paymentMethod,
      amountReceived: delivery ? (deliveryPayment === 'advance' ? grand : 0) : received,
      orderSource: 'pos',
      status: 'completed'
    };

    const btn = document.getElementById('btn-complete-order');
    isSubmittingOrder = true;
    if (btn) btn.disabled = true;
    try {
      const order = await API.orders.create(payload);
      showToast(`Order ${order.order_number} Completed!`, 'success');

      cart = [];
      discountVal = 0;
      deliveryCharge = 0;
      ['pos-cash-received', 'pos-customer-name', 'pos-customer-phone', 'pos-customer-address', 'pos-table-number', 'pos-delivery-charge'].forEach((id) => {
        const el = document.getElementById(id); if (el) el.value = '';
      });
      updateCartDisplay();

      openPrintReceiptModal(order, { mode: 'first' });
    } catch (err) {
      showToast(`Order Failed: ${err.message}`, 'error');
    } finally {
      isSubmittingOrder = false;
      if (btn) btn.disabled = false;
    }
  }

  // -------------------------------------------------------------
  // ORDERS MANAGEMENT & SEPARATION (SECTION 9)
  // -------------------------------------------------------------
  async function renderOrders(container) {
    container.innerHTML = `
      <div>
        <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:14px;">
          <div>
            <h3 style="font-size:16px;font-weight:800;">Order Management</h3>
            <p style="font-size:12px;color:#64748b;">Separated views for Active Cart, Pending Orders, Completed Orders, and Cancelled Orders.</p>
          </div>
          <button id="btn-refresh-orders" class="btn btn-secondary btn-sm">🔄 Refresh Orders</button>
        </div>

        <!-- 4 Distinct Sections / Tabs (Section 9) -->
        <div class="order-tabs">
          <button class="order-tab ${ordersActiveTab === 'pending' ? 'active' : ''}" data-tab="pending">
            <span>⏳ Pending Orders</span>
            <span id="tab-cnt-pending" class="tab-badge">0</span>
          </button>
          <button class="order-tab ${ordersActiveTab === 'completed' ? 'active' : ''}" data-tab="completed">
            <span>✅ Completed Orders</span>
            <span id="tab-cnt-completed" class="tab-badge">0</span>
          </button>
          <button class="order-tab ${ordersActiveTab === 'cancelled' ? 'active' : ''}" data-tab="cancelled">
            <span>❌ Cancelled Orders</span>
            <span id="tab-cnt-cancelled" class="tab-badge">0</span>
          </button>
        </div>

        <div style="display:flex;gap:10px;align-items:center;margin-bottom:14px;">
          <input type="text" id="order-search" class="form-input" placeholder="Search Order #, Cashier, Customer..." style="width:260px;">
          <select id="order-source-filter" class="form-select" style="width:140px;">
            <option value="">All Sources</option>
            <option value="pos">POS Counter</option>
            <option value="website">Online Website</option>
          </select>
        </div>

        <div id="orders-table-container">
          <div style="padding:20px;color:#64748b;">Loading orders...</div>
        </div>
      </div>
    `;

    document.querySelectorAll('.order-tab').forEach((tab) => {
      tab.addEventListener('click', () => {
        ordersActiveTab = tab.getAttribute('data-tab');
        document.querySelectorAll('.order-tab').forEach((t) => t.classList.remove('active'));
        tab.classList.add('active');
        loadTable();
      });
    });

    async function loadTable() {
      const search = document.getElementById('order-search').value.trim();
      const source = document.getElementById('order-source-filter').value;
      const statusParam = ordersActiveTab === 'pending' ? 'received,pending' : ordersActiveTab;

      try {
        const res = await API.orders.getAll({ search, source, status: ordersActiveTab === 'pending' ? '' : ordersActiveTab, limit: 100 });
        let orders = res.orders || [];

        if (ordersActiveTab === 'pending') {
          orders = orders.filter((o) => o.status === 'received' || o.status === 'pending');
        }

        // Update badge counts
        if (res.counts) {
          const pEl = document.getElementById('tab-cnt-pending');
          const cEl = document.getElementById('tab-cnt-completed');
          const xEl = document.getElementById('tab-cnt-cancelled');
          if (pEl) pEl.textContent = res.counts.pending || 0;
          if (cEl) cEl.textContent = res.counts.completed || 0;
          if (xEl) xEl.textContent = res.counts.cancelled || 0;
        }

        const tableContainer = document.getElementById('orders-table-container');
        if (orders.length === 0) {
          tableContainer.innerHTML = `<div style="background:#fff;padding:40px;text-align:center;color:#94a3b8;border-radius:8px;">No ${ordersActiveTab} orders found.</div>`;
          return;
        }

        const dateGroups = new Map();
        orders.forEach(order => { const key = localOrderDateKey(order.created_at); if (!dateGroups.has(key)) dateGroups.set(key, []); dateGroups.get(key).push(order); });
        const groupedOrderRows = [...dateGroups.keys()].sort((a,b) => b.localeCompare(a)).map(key =>
          `<tr><td colspan="9" style="background:#f8fafc;font-weight:800;color:#334155;padding:10px 12px;">${localOrderDateLabel(key)} <span style="font-weight:500;color:#64748b;">(${dateGroups.get(key).length} orders)</span></td></tr>` +
          dateGroups.get(key).map((o) => `
                <tr>
                  <td style="font-weight:800;color:var(--primary);">${o.order_number}</td>
                  <td>
                    <span class="badge" style="background:${o.order_source === 'website' ? '#dbeafe;color:#1e40af;' : '#f1f5f9;color:#334155;'}font-size:10.5px;">
                      ${(o.order_source || 'POS').toUpperCase()}
                    </span>
                  </td>
                  <td>${new Date(o.created_at).toLocaleString('en-PK')}</td>
                  <td>
                    <div style="font-weight:700;">${escapeHtml(o.customer_name || o.cashier_name)}</div>
                    ${o.customer_phone ? `<div style="font-size:11px;color:#64748b;">${escapeHtml(o.customer_phone)}</div>` : ''}
                    <div style="margin-top:2px;">
                      <span class="badge" style="background:${o.order_type === 'delivery' ? '#ede9fe;color:#5b21b6' : '#e0f2fe;color:#075985'};font-size:10px;">${o.order_type === 'delivery' ? '🛵 DELIVERY' : '🍽️ DINE-IN' + (o.table_number ? ' · TABLE ' + escapeHtml(o.table_number) : '')}</span>
                    </div>
                  </td>
                  <td><span class="badge" style="background:#f1f5f9;text-transform:uppercase;font-size:11px;">${o.payment_method}</span></td>
                  <td style="text-align:right;">${currency} ${Number(o.subtotal).toFixed(2)}${o.order_type === 'delivery' ? `<div style="font-size:10px;color:#5b21b6;">+ Delivery ${currency} ${Number(o.delivery_charge || 0).toFixed(2)}</div>` : ''}</td>
                  <td style="text-align:right;font-weight:800;">${currency} ${Number(o.grand_total).toFixed(2)}</td>
                  <td style="text-align:center;">
                    <span class="badge" style="background:${o.status === 'completed' ? '#dcfce7;color:#15803d' : o.status === 'cancelled' ? '#fee2e2;color:#b91c1c' : '#fef3c7;color:#b45309'};font-size:11px;">
                      ${o.status.toUpperCase()}
                    </span>
                  </td>
                  <td style="text-align:center;">
                    <button class="btn btn-outline btn-sm btn-reprint" data-id="${o.id}" title="Reprint the customer receipt">🖨️ Bill</button>
                    ${o.status !== 'completed' && o.status !== 'cancelled' ? `
                      <button class="btn btn-success btn-sm btn-mark-done" data-id="${o.id}">✓ Complete</button>
                    ` : ''}
                    ${o.status !== 'cancelled' ? `
                      <!-- Individual Cancel / Trash (Section 9) -->
                      <button class="btn btn-danger btn-sm btn-cancel-single" data-id="${o.id}" data-num="${o.order_number}" title="Cancel this order">
                        🗑️ Cancel
                      </button>
                    ` : `
                      <button class="btn btn-outline btn-sm btn-delete-cancelled" data-id="${o.id}" data-num="${o.order_number}" style="color:#b91c1c;" title="Remove cancelled record">
                        🗑️ Delete
                      </button>
                    `}
                  </td>
                </tr>
              `).join('')
        ).join('');
        tableContainer.innerHTML = `
          <table class="data-table">
            <thead>
              <tr>
                <th>Order #</th>
                <th>Source</th>
                <th>Date & Time</th>
                <th>Customer / Cashier</th>
                <th>Payment</th>
                <th style="text-align:right;">Subtotal</th>
                <th style="text-align:right;">Grand Total</th>
                <th style="text-align:center;">Status</th>
                <th style="text-align:center;">Actions</th>
              </tr>
            </thead>
            <tbody>${groupedOrderRows}</tbody>
          </table>
        `;

        tableContainer.querySelectorAll('.btn-reprint').forEach((btn) => {
          btn.addEventListener('click', async () => {
            const orderId = btn.getAttribute('data-id');
            const fullOrder = await API.orders.getById(orderId);
            // Existing order -> customer receipt ONLY (never the kitchen slip, never two delivery copies)
            openPrintReceiptModal(fullOrder, { mode: 'reprint' });
          });
        });

        tableContainer.querySelectorAll('.btn-mark-done').forEach((btn) => {
          btn.addEventListener('click', async () => {
            const orderId = btn.getAttribute('data-id');
            try {
              await API.orders.updateStatus(orderId, 'completed');
              showToast('Order completed', 'success');
              loadTable();
            } catch (err) {
              showToast(err.message, 'error');
            }
          });
        });

        // Individual Cancel with Reason & Inventory Restoration (Section 9)
        tableContainer.querySelectorAll('.btn-cancel-single').forEach((btn) => {
          btn.addEventListener('click', async () => {
            const orderId = btn.getAttribute('data-id');
            const orderNum = btn.getAttribute('data-num');
            const reason = await requestCancelReason(orderNum);
            if (reason) {
              btn.disabled = true;
              try {
                await API.orders.updateStatus(orderId, 'cancelled', reason);
                showToast(`Order ${orderNum} cancelled`, 'info');
                await loadTable();
              } catch (err) {
                btn.disabled = false;
                showToast(err.message, 'error');
              }
            }
          });
        });

        tableContainer.querySelectorAll('.btn-delete-cancelled').forEach((btn) => {
          btn.addEventListener('click', async () => {
            const orderId = btn.getAttribute('data-id');
            const orderNum = btn.getAttribute('data-num');
            if (await appConfirm(`Permanently remove record for cancelled order ${orderNum}?`)) {
              try {
                await API.orders.deleteCancelled(orderId);
                showToast(`Removed cancelled order ${orderNum}`, 'info');
                loadTable();
              } catch (err) {
                showToast(err.message, 'error');
              }
            }
          });
        });
      } catch (err) {
        document.getElementById('orders-table-container').innerHTML = `<div style="color:red;padding:20px;">Failed to load orders: ${err.message}</div>`;
      }
    }

    loadTable();
    document.getElementById('order-search').addEventListener('input', loadTable);
    document.getElementById('order-source-filter').addEventListener('change', loadTable);
    document.getElementById('btn-refresh-orders').addEventListener('click', loadTable);
  }

  // -------------------------------------------------------------
  // GUIDED 5-STEP ADD PRODUCT INTERFACE (SECTION 4)
  // -------------------------------------------------------------
  async function renderProducts(container) {
    container.innerHTML = `
      <div>
        <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:14px;">
          <div>
            <h3 style="font-size:16px;font-weight:800;">Products & Variations Management</h3>
            <p style="font-size:12px;color:#64748b;">Integrated with website categories, pizza sizes, half/full, and weight-based items.</p>
          </div>
          <button id="btn-add-product" class="btn btn-primary">+ Add New Product (5-Step Wizard)</button>
        </div>
        <div style="display:flex;gap:10px;margin-bottom:12px;">
          <input type="text" id="prod-mgr-search" class="form-input" placeholder="Search products..." style="width:260px;">
          <select id="prod-section-filter" class="form-select" style="width:160px;">
            <option value="">All Sections</option>
            <option value="fastfood">Fast Food</option>
            <option value="sweets">Sweets & Shakes</option>
            <option value="drinks">Drinks</option>
            <option value="deals">Deals</option>
          </select>
        </div>
        <div id="products-table-container">
          <div style="padding:20px;color:#64748b;">Loading products catalog...</div>
        </div>
      </div>
    `;

    async function loadTable() {
      const search = document.getElementById('prod-mgr-search').value.trim();
      const section = document.getElementById('prod-section-filter').value;
      try {
        const res = await API.products.getAll({ search, section });
        const products = res.products || [];

        const tableContainer = document.getElementById('products-table-container');
        tableContainer.innerHTML = `
          <table class="data-table">
            <thead>
              <tr>
                <th>Product Name</th>
                <th>Category</th>
                <th>Pricing Type</th>
                <th>Variations & Prices</th>
                <th style="text-align:right;">Base Price</th>
                <th style="text-align:center;">Actions</th>
              </tr>
            </thead>
            <tbody>
              ${products.map((p) => `
                <tr>
                  <td>
                    <div style="font-weight:800;">${p.name}</div>
                    <div style="font-size:11px;color:#64748b;">${p.description || ''}</div>
                  </td>
                  <td><span class="badge" style="background:#f1f5f9;">${p.parent_category_name ? escapeHtml(p.parent_category_name) + ' › ' : ''}${escapeHtml(p.category_name)}</span></td>
                  <td><span class="badge" style="background:#fef3c7;color:#b45309;text-transform:uppercase;font-size:10.5px;">${p.pricing_type}</span></td>
                  <td>
                    ${p.variants && p.variants.length > 0 ? `
                      <div style="display:flex;flex-wrap:wrap;gap:4px;">
                        ${p.variants.map((v) => `
                          <span style="font-size:11px;background:#e2e8f0;padding:2px 6px;border-radius:4px;">
                            ${v.size_name}: <b>${currency} ${v.price}</b>
                          </span>
                        `).join('')}
                      </div>
                    ` : '<span style="color:#94a3b8;font-size:12px;">Standard Single Price</span>'}
                  </td>
                  <td style="text-align:right;font-weight:800;">${currency} ${Number(p.base_price).toFixed(2)}</td>
                  <td style="text-align:center;">
                    <button class="btn btn-outline btn-sm btn-edit-prod" data-id="${p.id}">Edit</button>
                    <button class="btn btn-danger btn-sm btn-delete-prod" data-id="${p.id}" data-name="${p.name}">Delete</button>
                  </td>
                </tr>
              `).join('')}
            </tbody>
          </table>
        `;

        tableContainer.querySelectorAll('.btn-edit-prod').forEach((btn) => {
          btn.addEventListener('click', () => {
            const prod = products.find((x) => x.id === btn.getAttribute('data-id'));
            openGuidedProductModal(prod);
          });
        });

        tableContainer.querySelectorAll('.btn-delete-prod').forEach((btn) => {
          btn.addEventListener('click', async () => {
            const id = btn.getAttribute('data-id');
            const name = btn.getAttribute('data-name');
            if (await appConfirm(`Are you sure you want to delete "${name}"?`)) {
              try {
                await API.products.delete(id);
                showToast(`Product "${name}" deleted`, 'success');
                loadTable();
              } catch (err) {
                showToast(err.message, 'error');
              }
            }
          });
        });
      } catch (err) {
        document.getElementById('products-table-container').innerHTML = `<div style="color:red;padding:20px;">Failed to load products: ${err.message}</div>`;
      }
    }

    loadTable();
    document.getElementById('prod-mgr-search').addEventListener('input', loadTable);
    document.getElementById('prod-section-filter').addEventListener('change', loadTable);
    document.getElementById('btn-add-product').addEventListener('click', () => openGuidedProductModal(null));
  }

  function escapeHtml(s) {
    return String(s || '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  }

  // Product Adding & Pricing form.
  // - Categories come straight from the database (Categories page), so any category added later works.
  // - "Pricing / Size Type" decides which size fields are shown, so pizza sizes, Half/Full, weight
  //   and single-price items can all be entered in ANY category.
  // - The footer with the Save button is pinned (see .modal-content > form in styles.css) and is
  //   never hidden by long size sections.
  async function openGuidedProductModal(product = null) {
    const isEdit = !!product;
    const catsRes = await API.categories.getAll();
    const allDbCategories = (catsRes.categories || []).filter((c) => Number(c.is_active) !== 0 || (product && c.id === product.category_id));

    const catLabel = (c) => {
      const parent = c.parent_id ? allDbCategories.find((x) => x.id === c.parent_id) : null;
      return parent ? `${parent.name} › ${c.name}` : c.name;
    };

    // Default pricing type suggested by a category (user can always change it)
    function suggestPricingType(cat) {
      const slug = String((cat && cat.slug) || '').toLowerCase();
      const name = String((cat && cat.name) || '').toLowerCase();
      if (slug.includes('pizza') || name.includes('pizza')) return 'pizza_sizes';
      if (slug === 'pasta' || slug === 'fries' || slug.includes('french') || name.includes('pasta') || name === 'fries') return 'half_full';
      if (slug === 'sweet') return 'weight_based';
      return 'normal';
    }

    const modal = document.createElement('div');
    modal.className = 'modal-overlay';
    modal.innerHTML = `
      <div class="modal-content" style="max-width:640px;width:95%;">
        <div class="modal-header">
          <h3 class="modal-title">${isEdit ? 'Edit Product' : 'Add Product'}</h3>
          <button type="button" class="modal-close">&times;</button>
        </div>

        <form id="website-product-form">
          <div class="modal-body">
            <div class="form-group" style="margin-bottom:12px;">
              <label class="form-label" style="font-weight:700;">Product name *</label>
              <input type="text" id="prod-name" class="form-input" value="${product ? escapeHtml(product.name) : ''}" placeholder="e.g. Kashmiri Barfi, Special Pizza, Club Sandwich" required>
            </div>

            <div style="display:grid;grid-template-columns:1fr 1fr;gap:12px;margin-bottom:12px;">
              <div class="form-group">
                <label class="form-label" style="font-weight:700;">Section</label>
                <select id="prod-section" class="form-select">
                  <option value="fastfood">Fast Food</option>
                  <option value="sweets">Sweet & Shakes</option>
                  <option value="drinks">Drinks</option>
                  <option value="deals">Deals</option>
                </select>
              </div>

              <div class="form-group">
                <label class="form-label" style="font-weight:700;">Product category *</label>
                <select id="prod-category" class="form-select" required></select>
              </div>
            </div>

            <div style="display:grid;grid-template-columns:1fr 1fr;gap:12px;margin-bottom:12px;">
              <div class="form-group">
                <label class="form-label" style="font-weight:700;">Pricing / Size type</label>
                <select id="prod-pricing-type" class="form-select">
                  <option value="normal">Single price (no sizes)</option>
                  <option value="pizza_sizes">Pizza sizes (Small / Medium / Large)</option>
                  <option value="half_full">Half / Full</option>
                  <option value="weight_based">Weight based (per KG)</option>
                  ${product && product.pricing_type === 'custom' ? '<option value="custom">Custom sizes (keep existing)</option>' : ''}
                </select>
              </div>
              <div class="form-group">
                <label class="form-label" style="font-weight:700;">Base Price (${currency}) <span id="base-price-star">*</span></label>
                <input type="number" id="prod-price" class="form-input" value="${product ? (product.base_price || '') : ''}" placeholder="e.g. 550" min="0" step="0.01">
              </div>
            </div>

            <!-- Pizza Size Prices -->
            <fieldset id="pizzaPriceSection" style="border:1px solid #fed7aa;background:#fffaf5;padding:12px;border-radius:8px;margin-bottom:12px;display:none;">
              <legend style="font-size:12px;font-weight:800;color:#c2410c;padding:0 6px;">Pizza size prices (PKR)</legend>
              <p style="font-size:11px;color:#7c2d12;margin:2px 0 8px;">
                Set separate rates for Small, Medium, and Large. Medium also serves as the main/base price.
              </p>
              <div style="display:grid;grid-template-columns:1fr 1fr 1fr;gap:8px;">
                <div>
                  <label class="form-label" style="font-size:11px;">Small</label>
                  <input type="number" id="pizzaSmallPrice" class="form-input" placeholder="e.g. 700" min="0" step="1">
                </div>
                <div>
                  <label class="form-label" style="font-size:11px;">Medium (Base)</label>
                  <input type="number" id="pizzaMediumPrice" class="form-input" placeholder="e.g. 1100" min="0" step="1">
                </div>
                <div>
                  <label class="form-label" style="font-size:11px;">Large</label>
                  <input type="number" id="pizzaLargePrice" class="form-input" placeholder="e.g. 1600" min="0" step="1">
                </div>
              </div>
            </fieldset>

            <!-- Half / Full Prices -->
            <fieldset id="halfFullPriceSection" style="border:1px solid #bbf7d0;background:#f0fdf4;padding:12px;border-radius:8px;margin-bottom:12px;display:none;">
              <legend style="font-size:12px;font-weight:800;color:#15803d;padding:0 6px;">Half / Full Size Prices (PKR)</legend>
              <p style="font-size:11px;color:#166534;margin:2px 0 8px;">
                Set Half and Full rates. If Half price is left empty, a 60% fallback calculation is used.
              </p>
              <div style="display:grid;grid-template-columns:1fr 1fr;gap:10px;">
                <div>
                  <label class="form-label" style="font-size:11px;">Full Price</label>
                  <input type="number" id="fullPrice" class="form-input" placeholder="e.g. 550" min="0" step="1">
                </div>
                <div>
                  <label class="form-label" style="font-size:11px;">Half Price (Optional 60% auto)</label>
                  <input type="number" id="halfPrice" class="form-input" placeholder="e.g. 330" min="0" step="1">
                </div>
              </div>
            </fieldset>

            <!-- Weight-based Rates -->
            <fieldset id="sweetPriceSection" style="border:1px solid #ddd6fe;background:#f5f3ff;padding:12px;border-radius:8px;margin-bottom:12px;display:none;">
              <legend style="font-size:12px;font-weight:800;color:#6d28d9;padding:0 6px;">Weight-based rates (PKR)</legend>
              <p style="font-size:11px;color:#5b21b6;margin:2px 0 8px;">
                Set rate per 1 KG. The system calculates the 250g, 500g and 1kg packs automatically.
              </p>
              <div>
                <label class="form-label" style="font-size:11px;">Rate per 1 KG</label>
                <input type="number" id="sweetKgPrice" class="form-input" placeholder="e.g. 800" min="0" step="1">
              </div>
            </fieldset>

            <div class="form-group" style="margin-bottom:12px;">
              <label class="form-label">Description</label>
              <textarea id="prod-desc" class="form-textarea" rows="2" placeholder="Ingredients, taste profile, or special details">${product ? escapeHtml(product.description || '') : ''}</textarea>
            </div>

          </div>

          <div class="modal-footer" style="position:sticky;bottom:0;">
            <button type="button" class="btn btn-secondary modal-close-btn">Cancel</button>
            <button type="submit" id="btn-save-product" class="btn btn-primary" style="min-width:120px;font-weight:800;">💾 Save</button>
          </div>
        </form>
      </div>
    `;

    document.body.appendChild(modal);

    const sectionEl = modal.querySelector('#prod-section');
    const catEl = modal.querySelector('#prod-category');
    const typeEl = modal.querySelector('#prod-pricing-type');
    const pizzaSection = modal.querySelector('#pizzaPriceSection');
    const halfFullSection = modal.querySelector('#halfFullPriceSection');
    const sweetSection = modal.querySelector('#sweetPriceSection');
    const basePriceInput = modal.querySelector('#prod-price');
    const baseStar = modal.querySelector('#base-price-star');

    function syncSizeSections() {
      const t = typeEl.value;
      pizzaSection.style.display = t === 'pizza_sizes' ? 'block' : 'none';
      halfFullSection.style.display = t === 'half_full' ? 'block' : 'none';
      sweetSection.style.display = t === 'weight_based' ? 'block' : 'none';
      // Base price is only the main price for single-price products; sized types use their own fields
      baseStar.style.display = t === 'normal' ? 'inline' : 'none';
    }

    // Parent categories that have sub-categories (Drinks, Pizza) are containers only:
    // a product must be filed under one of the sub-categories (parent > child structure).
    function fillCategories(selectedId) {
      const sec = sectionEl.value;
      const inSection = allDbCategories.filter((c) => c.section === sec);
      const hasKids = (c) => inSection.some((x) => x.parent_id === c.id);
      const byOrder = (a, b) => (a.display_order - b.display_order) || String(a.name).localeCompare(String(b.name));
      const option = (c, label) => `<option value="${c.id}">${escapeHtml(label)}</option>`;
      let html = '';
      for (const top of inSection.filter((c) => !c.parent_id).sort(byOrder)) {
        if (hasKids(top)) {
          const kids = inSection.filter((x) => x.parent_id === top.id).sort(byOrder);
          html += `<optgroup label="${escapeHtml(top.name)}">${kids.map((k) => option(k, `${top.name} › ${k.name}`)).join('')}</optgroup>`;
          // legacy product still filed directly in the parent: keep it editable
          if (selectedId === top.id) html += option(top, top.name);
        } else {
          html += option(top, top.name);
        }
      }
      // sub-categories whose parent is missing / in another section
      for (const c of inSection.filter((x) => x.parent_id && !inSection.some((y) => y.id === x.parent_id))) html += option(c, catLabel(c));
      catEl.innerHTML = html || '<option value="">(no categories in this section)</option>';
      if (selectedId && catEl.querySelector(`option[value="${selectedId}"]`)) catEl.value = selectedId;
    }

    // Initial section / category
    const currentCat = product ? allDbCategories.find((c) => c.id === product.category_id) : null;
    sectionEl.value = currentCat ? currentCat.section : (product && product.section) || 'fastfood';
    fillCategories(currentCat ? currentCat.id : null);

    // Initial pricing type
    typeEl.value = product && product.pricing_type
      ? product.pricing_type
      : suggestPricingType(allDbCategories.find((c) => c.id === catEl.value));
    syncSizeSections();

    let typeTouched = isEdit; // do not override an existing product's saved type
    typeEl.addEventListener('change', () => { typeTouched = true; syncSizeSections(); });
    sectionEl.addEventListener('change', () => {
      fillCategories(null);
      if (!typeTouched) {
        typeEl.value = suggestPricingType(allDbCategories.find((c) => c.id === catEl.value));
        syncSizeSections();
      }
    });
    catEl.addEventListener('change', () => {
      if (!typeTouched) {
        typeEl.value = suggestPricingType(allDbCategories.find((c) => c.id === catEl.value));
        syncSizeSections();
      }
    });

    // Pre-populate size fields when editing
    if (product) {
      if (product.pricing_type === 'pizza_sizes' && product.variants) {
        const find = (word) => product.variants.find((v) => v.size_name && v.size_name.toLowerCase().includes(word));
        const sm = find('small'), med = find('medium'), lg = find('large');
        if (sm) modal.querySelector('#pizzaSmallPrice').value = sm.price;
        if (med) modal.querySelector('#pizzaMediumPrice').value = med.price;
        if (lg) modal.querySelector('#pizzaLargePrice').value = lg.price;
      } else if (product.pricing_type === 'half_full' && product.variants) {
        const h = product.variants.find((v) => v.size_name && v.size_name.toLowerCase().includes('half'));
        const f = product.variants.find((v) => v.size_name && v.size_name.toLowerCase().includes('full'));
        if (h) modal.querySelector('#halfPrice').value = h.price;
        if (f) modal.querySelector('#fullPrice').value = f.price;
      } else if (product.pricing_type === 'weight_based') {
        modal.querySelector('#sweetKgPrice').value = product.base_price;
      }
    }

    const closeModal = () => modal.remove();
    modal.querySelector('.modal-close').addEventListener('click', closeModal);
    modal.querySelector('.modal-close-btn').addEventListener('click', closeModal);

    modal.querySelector('#website-product-form').addEventListener('submit', async (e) => {
      e.preventDefault();

      const pricingType = typeEl.value;
      const categoryId = catEl.value;
      const chosenCat = allDbCategories.find((c) => c.id === categoryId);
      if (!categoryId || !chosenCat) {
        showToast('Please choose a category for this product', 'error');
        return;
      }

      let basePrice = Number(basePriceInput.value) || 0;
      let pizzaSmall = 0, pizzaMedium = 0, pizzaLarge = 0;
      let halfPrice = 0, fullPrice = 0;
      let pricePerUnit = 0;

      if (pricingType === 'pizza_sizes') {
        pizzaSmall = Number(modal.querySelector('#pizzaSmallPrice').value) || 0;
        pizzaMedium = Number(modal.querySelector('#pizzaMediumPrice').value) || basePrice;
        pizzaLarge = Number(modal.querySelector('#pizzaLargePrice').value) || 0;
        basePrice = pizzaMedium;
      } else if (pricingType === 'half_full') {
        fullPrice = Number(modal.querySelector('#fullPrice').value) || basePrice;
        halfPrice = Number(modal.querySelector('#halfPrice').value) || 0;
        basePrice = fullPrice;
      } else if (pricingType === 'weight_based') {
        pricePerUnit = Number(modal.querySelector('#sweetKgPrice').value) || basePrice;
        basePrice = pricePerUnit;
      } else if (pricingType === 'custom' && product) {
        basePrice = basePrice || Number(product.base_price) || 0;
      }

      if (!(basePrice > 0) && pricingType !== 'custom') {
        const where = { pizza_sizes: 'the Medium price', half_full: 'the Full price', weight_based: 'the Rate per 1 KG', normal: 'the Base Price' }[pricingType];
        showToast(`Please enter ${where}`, 'error');
        return;
      }

      const payload = {
        categoryId,
        section: chosenCat.section,
        name: modal.querySelector('#prod-name').value.trim(),
        description: modal.querySelector('#prod-desc').value.trim(),
        basePrice,
        // Stock and cost price are not entered here anymore: new products get the defaults, existing values are kept.
        costPrice: product ? (Number(product.cost_price) || 0) : 0,
        pricingType,
        pizzaSmall,
        pizzaMedium,
        pizzaLarge,
        halfPrice,
        fullPrice,
        pricePerUnit,
        weightUnit: 'kg'
      };
      // "Enable Product" was removed: availability of an existing product is left untouched
      // (new products are created available).
      if (pricingType === 'custom' && product) {
        payload.variants = (product.variants || []).map((v) => ({ size_name: v.size_name, price: v.price, cost_price: v.cost_price }));
      }

      if (!payload.name) {
        showToast('Please enter a product name', 'error');
        return;
      }

      const saveBtn = modal.querySelector('#btn-save-product');
      saveBtn.disabled = true;
      try {
        if (isEdit) {
          await API.products.update(product.id, payload);
          showToast(`Product "${payload.name}" saved`, 'success');
        } else {
          await API.products.create(payload);
          showToast(`Product "${payload.name}" added to menu catalog`, 'success');
        }
        modal.remove();
        renderProducts(document.getElementById('content-body'));
      } catch (err) {
        saveBtn.disabled = false;
        showToast(err.message, 'error');
      }
    });
  }

  // -------------------------------------------------------------
  // RECEIPT PRINT MODAL
  // -------------------------------------------------------------
  //
  // Printing rules (enforced by the server, mirrored here):
  //   mode 'first'   - a brand-new order, right after it is saved
  //                    Dine-In : Kitchen Order Slip + Customer Paid Receipt
  //                    Delivery: Kitchen Delivery Slip + Customer Copy 1 + Customer Copy 2
  //                    All receipts are sent to the one printer in ONE print operation.
  //   mode 'reprint' - an existing order (Orders section): customer receipt ONLY, as often as needed.
  async function openPrintReceiptModal(order, opts = {}) {
    let currentPaper = '80mm';
    const fromNewOrder = (opts.mode === 'first' || order.order_source === 'website') && !order.first_printed_at;
    let mode = fromNewOrder ? 'first' : 'reprint';
    let printing = false;
    let lastJob = null;

    const modal = document.createElement('div');
    modal.className = 'modal-overlay';
    modal.innerHTML = `
      <div class="modal-content" style="max-width:560px;width:95%;">
        <div class="modal-header">
          <div style="display:flex;align-items:center;gap:8px;flex-wrap:wrap;">
            <h3 class="modal-title">Print: ${escapeHtml(order.order_number)}</h3>
            <span class="badge" style="background:#dcfce7;color:#166534;font-size:11px;font-weight:bold;">Saved to Database</span>
            <span class="badge" style="background:${order.order_type === 'delivery' ? '#ede9fe;color:#5b21b6' : '#e0f2fe;color:#075985'};font-size:11px;font-weight:bold;">${order.order_type === 'delivery' ? '🛵 DELIVERY' : '🍽️ DINE-IN'}</span>
          </div>
          <button class="modal-close">&times;</button>
        </div>

        <div id="print-plan" style="padding:8px 18px;border-bottom:1px solid #e2e8f0;background:#fffbeb;font-size:12.5px;color:#78350f;font-weight:600;"></div>

        ${fromNewOrder ? `<div id="billing-row" style="padding:10px 18px;border-bottom:1px solid #e2e8f0;background:#fff;display:flex;gap:14px;flex-wrap:wrap;align-items:flex-end;">
          <div style="flex:1;min-width:150px;">
            <label style="display:block;font-size:12px;font-weight:700;color:#475569;margin-bottom:3px;">Delivery Charges (leave empty = Free)</label>
            <input type="number" id="bill-delivery" min="0" step="1" inputmode="numeric" placeholder="0 = Free delivery" value="${Number(order.delivery_charge) > 0 ? Number(order.delivery_charge) : ''}" style="width:100%;padding:7px 9px;border:1px solid #cbd5e1;border-radius:6px;font-size:14px;">
          </div>
          <div style="flex:1;min-width:170px;">
            <label style="display:block;font-size:12px;font-weight:700;color:#475569;margin-bottom:3px;">Payment</label>
            <div style="display:flex;gap:6px;">
              <button type="button" class="btn btn-outline btn-sm bill-pay ${order.payment_method === 'advance' ? '' : 'btn-primary'}" data-pay="cod">COD</button>
              <button type="button" class="btn btn-outline btn-sm bill-pay ${order.payment_method === 'advance' ? 'btn-primary' : ''}" data-pay="advance">Advance</button>
            </div>
          </div>
        </div>` : ''}

        <div style="padding:8px 18px;border-bottom:1px solid #e2e8f0;display:flex;justify-content:space-between;align-items:center;background:#f8fafc;">
          <div style="font-size:12px;font-weight:700;color:#475569;">Paper Format:</div>
          <div style="display:flex;gap:6px;">
            <button class="btn btn-outline btn-sm paper-toggle" data-size="58mm">58mm Thermal</button>
            <button class="btn btn-outline btn-sm paper-toggle btn-primary" data-size="80mm">80mm Thermal</button>
            <button class="btn btn-outline btn-sm paper-toggle" data-size="A4">A4 Full Page</button>
          </div>
        </div>

        <div id="direct-print-row" style="padding:8px 18px;border-bottom:1px solid #e2e8f0;background:#f8fafc;">
          <label style="display:flex;align-items:center;gap:8px;font-size:13px;font-weight:700;color:#334155;cursor:pointer;">
            <input type="checkbox" id="chk-direct-print" checked>
            Direct Print (Skip Chrome Print Dialog)
          </label>
          <div id="direct-print-status" style="font-size:11px;margin-top:3px;"></div>
        </div>

        <div class="modal-body" style="background:#f1f5f9;display:flex;justify-content:center;padding:12px;">
          <iframe id="receipt-iframe" style="background:#fff;border:1px solid #cbd5e1;border-radius:4px;box-shadow:0 4px 6px -1px rgba(0,0,0,0.1);height:430px;width:100%;transition:all 0.2s;"></iframe>
        </div>

        <div class="modal-footer" style="justify-content:space-between;">
          <div>
            <button id="btn-print-kitchen-again" class="btn btn-outline btn-sm" style="display:none;" title="Manual - only if the kitchen slip did not come out">Kitchen slip didn't print?</button>
          </div>
          <div style="display:flex;gap:8px;">
            <button class="btn btn-secondary modal-close-btn">Close</button>
            <button id="btn-print-action" class="btn btn-primary" style="display:flex;align-items:center;gap:6px;"></button>
          </div>
        </div>
      </div>
    `;

    document.body.appendChild(modal);

    const iframe = modal.querySelector('#receipt-iframe');
    const printBtn = modal.querySelector('#btn-print-action');
    const planEl = modal.querySelector('#print-plan');
    const kitchenAgainBtn = modal.querySelector('#btn-print-kitchen-again');

    function setFrameHtml(html) {
      return new Promise((resolve) => {
        iframe.onload = () => resolve();
        iframe.srcdoc = html;
      });
    }

    async function waitForImages() {
      const doc = iframe.contentDocument;
      if (!doc) return;
      await Promise.all(Array.from(doc.images).map((img) => (img.complete ? null : new Promise((r) => { img.onload = img.onerror = r; }))));
    }

    function describe(job) {
      const names = job.receipts.map((r) => `${r.sequence}. ${r.label}`).join('  →  ');
      if (job.mode === 'first') return `🖨️ One click prints ${job.receiptCount} receipts in order: ${names}`;
      if (job.mode === 'kitchen') return `🖨️ ${names}`;
      return `🖨️ Reprint - customer receipt only (no kitchen slip). ${names}`;
    }

    function refreshButtons(job) {
      if (job.mode === 'first') printBtn.innerHTML = `<span>🖨️ Print ${job.receiptCount} Receipts</span>`;
      else printBtn.innerHTML = '<span>🖨️ Print Customer Receipt</span>';
      kitchenAgainBtn.style.display = fromNewOrder && mode === 'reprint' ? '' : 'none';
    }

    // Delivery charges + payment type chosen at first print (saved on the order, so reprints keep them).
    let billPay = order.payment_method === 'advance' ? 'advance' : 'cod';
    let billTimer = null, billDirty = false;
    async function saveBilling() {
      if (!fromNewOrder || !billDirty) return;
      billDirty = false;
      const dv = modal.querySelector('#bill-delivery');
      const amount = Math.max(0, Number(dv && dv.value) || 0);
      await API.orders.setBilling(order.id, { deliveryCharge: amount, paymentMethod: billPay });
      order.delivery_charge = amount; order.payment_method = billPay;
    }
    function billingChanged() {
      billDirty = true;
      clearTimeout(billTimer);
      billTimer = setTimeout(async () => { try { await saveBilling(); await loadPreview(); } catch (e) { showToast(e.message, 'error'); } }, 450);
    }
    async function loadPreview() {
      try {
        const job = await API.orders.printPreview(order.id, mode, currentPaper);
        lastJob = job;
        planEl.textContent = describe(job);
        refreshButtons(job);
        iframe.style.maxWidth = currentPaper === '58mm' ? '300px' : currentPaper === '80mm' ? '380px' : '100%';
        await setFrameHtml(job.html);
      } catch (err) {
        iframe.srcdoc = `<p style="color:red;padding:20px;">Error generating receipt: ${escapeHtml(err.message)}</p>`;
      }
    }

    // ---- Desktop app (Electron): real printing through webContents.print ----
    const native = window.posPrint && window.posPrint.available ? window.posPrint : null;
    const directChk = modal.querySelector('#chk-direct-print');
    let browserDirectNoticeShown = false;
    const statusEl = modal.querySelector('#direct-print-status');
    function paintDirectStatus() {
      if (native) {
        statusEl.style.color = '#166534';
        statusEl.textContent = '\u2713 Desktop print engine ready - checked = prints immediately, no dialog.';
      } else if (kioskPrintBrowser) {
        statusEl.style.color = '#166534';
        statusEl.textContent = directChk.checked
          ? '\u2713 Direct Print: this browser window prints straight to the Windows default printer (no dialog).'
          : 'Print Dialog: this window was started for silent printing, so the dialog stays hidden. For the dialog open the POS in a normal browser tab.';
      } else {
        statusEl.style.color = directChk.checked ? '#166534' : '#b45309';
        statusEl.textContent = directChk.checked
          ? '\u2713 Direct Print: the receipt print starts right away from this page.'
          : 'Print Dialog: the browser\'s own print dialog (Chrome / Edge) will open.';
      }
    }
    // Direct Print is checked by default (desktop and browser); unchecked = visible print dialog.
    directChk.addEventListener('change', paintDirectStatus);
    paintDirectStatus();

    // Settings > Print Dialog = "Edge / Chrome dialog with preview": the receipt opens in the PC's Edge/Chrome,
    // which shows the normal print dialog with a real preview. The POS print screen closes only after the user
    // confirms the receipt was printed. Falls back to the Windows system dialog if no Edge/Chrome is installed.
    async function printWithEdgeDialog(html, systemDialog) {
      const { token } = await API.printView.create(html);
      const opened = await native.openBrowser(`${location.origin}/print-view/${token}`, systemDialog);
      if (!opened || !opened.ok) return native.printDialog(html, currentPaper);
      const startedAt = Date.now();
      try {
        for (;;) {
          await new Promise((r) => setTimeout(r, 700));
          if (!document.body.contains(modal)) return { ok: false, cancelled: true };
          const { status } = await API.printView.status(token);
          if (status === 'printed') return { ok: true };
          if (status === 'cancelled' || status === 'missing') return { ok: false, cancelled: true };
          const { alive } = await native.browserAlive(opened.id);
          if (!alive) {
            const last = await API.printView.status(token);
            return last.status === 'printed' ? { ok: true } : { ok: false, cancelled: true };
          }
          if (Date.now() - startedAt > 20 * 60 * 1000) return { ok: false, cancelled: true };
        }
      } finally { native.closeBrowser(opened.id); }
    }

    async function runNativePrint(requestMode) {
      // 1. Receipts to print. Nothing is recorded on the server yet, so a cancelled / failed print can be retried
      //    with the full set (kitchen slip included).
      let html;
      if (requestMode === 'kitchen') {
        html = (await API.orders.print(order.id, 'kitchen', currentPaper)).html;   // manual kitchen reprint: no side effects
      } else {
        html = (await API.orders.printPreview(order.id, requestMode === 'first' ? 'first' : 'reprint', currentPaper)).html;
      }
      // 2. Print: direct (default printer, no dialog) or the Windows system print dialog.
      let result;
      try {
        result = directChk && directChk.checked
          ? await native.printDirect(html, currentPaper)
          : (await printWithEdgeDialog(html, printDialogStyle !== 'edge'));
      } catch (err) {
        const msg = String(err && err.message || err).replace(/^Error invoking remote method '[^']*': (Error: )?/, '');
        showToast(`Print failed: ${msg}`, 'error');   // modal stays open for a retry
        return;
      }
      if (result && result.noPrinter) {
        // Windows cannot open its print dialog when no printer is installed at all.
        if (await appConfirm('No printer is connected or installed on this PC, so the print dialog cannot open.\n\nSave the receipt as a PDF file instead?', 'Save as PDF')) {
          try {
            const r = await native.savePdf(html, currentPaper, order.order_number);
            if (r && r.ok) showToast('Receipt saved as PDF: ' + r.file, 'success');
          } catch (e) { showToast('Could not save the PDF: ' + e.message, 'error'); }
        }
        return;   // nothing was printed: the print screen stays open
      }
      if (!result || !result.ok) {
        showToast('Printing was cancelled - nothing was printed.', 'info');   // not a success: modal stays open
        return;
      }
      // 3. Printed successfully: record it once on the server (keeps the "kitchen slip only once" rule), then close.
      if (requestMode !== 'kitchen') {
        try { await API.orders.print(order.id, requestMode, currentPaper); } catch (e) { /* receipt is already printed */ }
      }
      if (requestMode === 'first') order.first_printed_at = new Date().toISOString();
      showToast('Printed successfully', 'success');
      modal.remove();
    }

    // One print operation for the whole job. Locked so an accidental double click can never print twice.
    async function runPrint(requestMode) {
      if (printing) return;
      printing = true;
      clearTimeout(billTimer);
      try { await saveBilling(); } catch (e) { printing = false; showToast('Could not save delivery/payment: ' + e.message, 'error'); return; }
      printBtn.disabled = true;
      kitchenAgainBtn.disabled = true;
      try {
        if (native) {
          try { await runNativePrint(requestMode); }
          catch (err) { showToast(`Print failed: ${err.message}`, 'error'); }
          finally { printing = false; printBtn.disabled = false; kitchenAgainBtn.disabled = false; }
          return;
        }
        // Browser POS (no Electron): the browser's own printing - never window.posPrint.
        const job = await API.orders.print(order.id, requestMode, currentPaper);
        if (job.duplicateBlocked) {
          showToast('This order was already printed - only the customer receipt was sent (kitchen slip not repeated).', 'info');
        }
        // Direct Print (checked): the receipts go straight to the browser's print function - no extra screen.
        // (Start Chrome/Edge with --kiosk-printing, or open the panel with ?directprint=1, to skip the browser's own dialog too.)
        await setFrameHtml(job.html);
        await waitForImages();
        iframe.contentWindow.focus();
        iframe.contentWindow.print();

        if (directChk.checked) {
          // Direct Print: the receipt has been sent to the printer - the print screen goes away by itself (like the POS app).
          if (requestMode === 'first') order.first_printed_at = new Date().toISOString();
          showToast('Sent to printer', 'success');
          modal.remove();
          window.dispatchEvent(new CustomEvent('fivestar:orders-changed'));
          return;
        }

        // From now on this order only ever reprints the customer receipt
        if (requestMode === 'first') { order.first_printed_at = new Date().toISOString(); }
        mode = 'reprint';
        setTimeout(async () => {
          if (document.body.contains(modal)) await loadPreview();
        }, 1500);
      } catch (err) {
        showToast(`Print failed: ${err.message}`, 'error');
      } finally {
        if (!native) setTimeout(() => {
          printing = false;
          printBtn.disabled = false;
          kitchenAgainBtn.disabled = false;
        }, 2500);
      }
    }

    await loadPreview();
    const billDel = modal.querySelector('#bill-delivery');
    if (billDel) billDel.addEventListener('input', billingChanged);
    modal.querySelectorAll('.bill-pay').forEach((btn) => btn.addEventListener('click', () => {
      billPay = btn.getAttribute('data-pay');
      paintBillPay();
      billingChanged();
    }));
    function paintBillPay() {
      modal.querySelectorAll('.bill-pay').forEach((b) => {
        const on = b.getAttribute('data-pay') === billPay;
        b.style.background = on ? '#be185d' : '#fff'; b.style.color = on ? '#fff' : '#334155'; b.style.borderColor = on ? '#be185d' : '#cbd5e1';
      });
    }
    paintBillPay();

    modal.querySelectorAll('.paper-toggle').forEach((btn) => {
      btn.addEventListener('click', async () => {
        modal.querySelectorAll('.paper-toggle').forEach((b) => b.classList.remove('btn-primary'));
        btn.classList.add('btn-primary');
        currentPaper = btn.getAttribute('data-size');
        await loadPreview();
      });
    });

    const closeModal = () => modal.remove();
    modal.querySelector('.modal-close').addEventListener('click', closeModal);
    modal.querySelector('.modal-close-btn').addEventListener('click', closeModal);

    printBtn.addEventListener('click', () => runPrint(mode === 'first' ? 'first' : 'reprint'));

    kitchenAgainBtn.addEventListener('click', async () => {
      if (await appConfirm('Print the Kitchen slip again?\n\nOnly do this if the first kitchen slip did not come out of the printer.')) {
        runPrint('kitchen');
      }
    });
  }

  // -------------------------------------------------------------
  // DASHBOARD MODULE
  // -------------------------------------------------------------
  let dashboardRenderVersion = 0;
  function localOrderDateKey(value) {
    const d = new Date(value);
    return `${d.getFullYear()}-${String(d.getMonth()+1).padStart(2,'0')}-${String(d.getDate()).padStart(2,'0')}`;
  }
  function localOrderDateLabel(key) {
    const now = new Date(), today = localOrderDateKey(now);
    const yesterday = localOrderDateKey(new Date(now.getFullYear(), now.getMonth(), now.getDate() - 1));
    if (key === today) return 'Today';
    if (key === yesterday) return 'Yesterday';
    return new Date(`${key}T00:00:00`).toLocaleDateString('en-PK', {day:'numeric',month:'long',year:'numeric'});
  }

  let orderDateMidnightTimer = null;
  function scheduleLocalOrderDateRefresh() {
    if (orderDateMidnightTimer) clearTimeout(orderDateMidnightTimer);
    const now = new Date();
    const nextMidnight = new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1, 0, 0, 0, 0);
    orderDateMidnightTimer = setTimeout(() => {
      if (currentView === 'dashboard') renderDashboard(document.getElementById('content-body'));
      else if (currentView === 'orders') {
        const refresh = document.getElementById('btn-refresh-orders');
        if (refresh) refresh.click();
      }
      scheduleLocalOrderDateRefresh();
    }, Math.max(1, nextMidnight.getTime() - now.getTime()));
  }
  scheduleLocalOrderDateRefresh();

  async function renderDashboard(container) {
    const renderVersion = ++dashboardRenderVersion;
    container.innerHTML = '<div style="padding:20px;color:#64748b;">Loading live metrics...</div>';

    try {
      const stats = await API.dashboard.getStats();
      // Ignore stale dashboard responses after the user navigates to another page.
      if (renderVersion !== dashboardRenderVersion || currentView !== 'dashboard' || container !== document.getElementById('content-body')) return;
      const s = stats.todaySummary || {};

      container.innerHTML = `
        <div>
          <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:16px;">
            <h3 style="font-size:16px;font-weight:800;">Executive Business Overview</h3>
            <span style="font-size:12px;color:#64748b;">Date: ${new Date().toLocaleDateString('en-PK')}</span>
          </div>

          <div class="stats-grid">
            <div class="stat-card">
              <div class="stat-icon" style="background:#dbeafe;color:#1e40af;">💰</div>
              <div class="stat-info">
                <span class="stat-label">TOTAL REVENUE</span>
                <span class="stat-val">${currency} ${Number(s.totalRevenue || 0).toLocaleString()}</span>
              </div>
            </div>

            <div class="stat-card">
              <div class="stat-icon" style="background:#dcfce7;color:#15803d;">🛍️</div>
              <div class="stat-info">
                <span class="stat-label">Total Orders</span>
                <span class="stat-val">${Number(s.totalOrders || 0)}</span>
              </div>
            </div>

          </div>

          <div style="display:grid;grid-template-columns:1fr 1fr;gap:16px;margin-top:16px;">
            <div style="background:#fff;border-radius:8px;padding:16px;border:1px solid #e2e8f0;">
              <h4 style="font-size:14px;font-weight:800;margin-bottom:12px;">⭐ Best Selling Items Today</h4>
              ${stats.bestSellers && stats.bestSellers.length > 0 ? `
                <table class="data-table">
                  <thead>
                    <tr>
                      <th>Product</th>
                      <th>Size</th>
                      <th style="text-align:center;">Qty</th>
                      <th style="text-align:right;">Sales</th>
                    </tr>
                  </thead>
                  <tbody>
                    ${stats.bestSellers.map((b) => `
                      <tr>
                        <td style="font-weight:700;">${b.product_name}</td>
                        <td>${b.size_name || 'Standard'}</td>
                        <td style="text-align:center;font-weight:bold;">${b.total_quantity}</td>
                        <td style="text-align:right;font-weight:bold;color:#16a34a;">${currency} ${Number(b.total_sales).toFixed(0)}</td>
                      </tr>
                    `).join('')}
                  </tbody>
                </table>
              ` : '<div style="color:#94a3b8;font-size:13px;padding:10px 0;">No sales recorded yet today.</div>'}
            </div>

            <div style="background:#fff;border-radius:8px;padding:16px;border:1px solid #e2e8f0;">
              <h4 style="font-size:14px;font-weight:800;margin-bottom:12px;">💳 Payment Breakdown</h4>
              ${stats.paymentBreakdown && stats.paymentBreakdown.length > 0 ? `
                <table class="data-table">
                  <thead>
                    <tr>
                      <th>Method</th>
                      <th style="text-align:center;">Orders</th>
                      <th style="text-align:right;">Total Amount</th>
                    </tr>
                  </thead>
                  <tbody>
                    ${stats.paymentBreakdown.map((p) => `
                      <tr>
                        <td style="font-weight:700;text-transform:uppercase;">${p.payment_method}</td>
                        <td style="text-align:center;">${p.order_count}</td>
                        <td style="text-align:right;font-weight:bold;">${currency} ${Number(p.total_amount).toFixed(2)}</td>
                      </tr>
                    `).join('')}
                  </tbody>
                </table>
              ` : '<div style="color:#94a3b8;font-size:13px;padding:10px 0;">No orders processed yet today.</div>'}
            </div>
          </div>
          <div style="background:#fff;border-radius:8px;padding:16px;border:1px solid #e2e8f0;margin-top:16px;">
            <h4 style="font-size:14px;font-weight:800;margin-bottom:12px;">📋 Orders</h4>
            <div id="dashboard-date-orders"><div style="color:#94a3b8;font-size:13px;">Loading orders...</div></div>
          </div>
        </div>
      `;
      const dashboardOrders = await API.orders.getAll({ limit: 1000 });
      if (renderVersion !== dashboardRenderVersion || currentView !== 'dashboard' || container !== document.getElementById('content-body')) return;
      const dashboardGroups = new Map();
      (dashboardOrders.orders || []).forEach(order => { const key = localOrderDateKey(order.created_at); if (!dashboardGroups.has(key)) dashboardGroups.set(key, []); dashboardGroups.get(key).push(order); });
      const dashboardOrdersEl = document.getElementById('dashboard-date-orders');
      if (dashboardOrdersEl) dashboardOrdersEl.innerHTML = [...dashboardGroups.keys()].sort((a,b) => b.localeCompare(a)).map(key => `
        <div style="margin-top:12px;"><div style="font-weight:800;font-size:13px;padding:8px 0;border-bottom:1px solid #e2e8f0;">${localOrderDateLabel(key)} <span style="font-weight:500;color:#64748b;">(${dashboardGroups.get(key).length})</span></div>
        <div style="overflow-x:auto;"><table class="data-table"><tbody>${dashboardGroups.get(key).map(o => `
          <tr><td style="font-weight:800;color:var(--primary);">${o.order_number}</td><td>${new Date(o.created_at).toLocaleTimeString('en-PK')}</td><td>${o.customer_name || o.cashier_name || 'Walk-in'}</td><td>${(o.status || '').toUpperCase()}</td><td style="text-align:right;font-weight:700;">${currency} ${Number(o.grand_total || 0).toFixed(2)}</td></tr>
        `).join('')}</tbody></table></div></div>`).join('') || '<div style="color:#94a3b8;font-size:13px;">No orders found.</div>';
    } catch (err) {
      if (renderVersion === dashboardRenderVersion && currentView === 'dashboard' && container === document.getElementById('content-body')) {
        container.innerHTML = `<div style="color:red;padding:20px;">Failed to load dashboard: ${err.message}</div>`;
      }
    }
  }

  // -------------------------------------------------------------
  // CATEGORIES MODULE
  // -------------------------------------------------------------
  async function renderCategories(container) {
    container.innerHTML = `
      <div>
        <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:16px;">
          <h3 style="font-size:16px;font-weight:800;">Menu Categories & Sections</h3>
          <button id="btn-add-cat" class="btn btn-primary">+ Add New Category</button>
        </div>
        <div id="cats-table-container">
          <div style="padding:20px;color:#64748b;">Loading categories...</div>
        </div>
      </div>
    `;

    async function loadTable() {
      try {
        const res = await API.categories.getAll();
        const allCats = res.categories || [];
        const tableContainer = document.getElementById('cats-table-container');

        // Same order as the POS tabs: top-level categories by display order, groups right under their parent
        const byOrder = (x, y) => (x.display_order - y.display_order) || String(x.name).localeCompare(String(y.name));
        const topLevel = allCats.filter((c) => !c.parent_id).sort(byOrder);
        const cats = [];
        for (const top of topLevel) {
          cats.push(top);
          allCats.filter((c) => c.parent_id === top.id).sort(byOrder).forEach((child) => cats.push(child));
        }
        // Any group whose parent is missing is still listed
        allCats.filter((c) => c.parent_id && !allCats.some((x) => x.id === c.parent_id)).forEach((c) => cats.push(c));

        tableContainer.innerHTML = `
          <table class="data-table">
            <thead>
              <tr>
                <th>Category Name</th>
                <th>Section</th>
                <th>Display Order</th>
                <th>POS Status</th>
                <th style="text-align:center;">Actions</th>
              </tr>
            </thead>
            <tbody>
              ${cats.map((c) => {
                const parent = c.parent_id ? allCats.find((x) => x.id === c.parent_id) : null;
                const active = Number(c.is_active) !== 0;
                return `
                <tr style="${active ? '' : 'opacity:0.55;'}">
                  <td style="font-weight:700;${parent ? 'padding-left:28px;' : ''}">
                    ${parent ? '↳ ' : ''}${c.icon || '•'} ${escapeHtml(c.name)}
                    ${parent ? `<span style="font-weight:500;color:#64748b;font-size:11px;">(sub-category of ${escapeHtml(parent.name)})</span>` : ''}
                  </td>
                  <td><span class="badge" style="background:#f1f5f9;text-transform:uppercase;">${c.section}</span></td>
                  <td>${c.display_order}</td>
                  <td>${active ? (parent ? 'Shown in ' + escapeHtml(parent.name) : 'Shown as tab') : 'Hidden'}</td>
                  <td style="text-align:center;">
                    <button class="btn btn-outline btn-sm btn-edit-cat" data-id="${c.id}" data-name="${escapeHtml(c.name)}" data-order="${c.display_order}" data-sec="${c.section}">Edit</button>
                    <button class="btn btn-outline btn-sm btn-toggle-cat" data-id="${c.id}" data-active="${active ? 1 : 0}">${active ? 'Hide' : 'Show'}</button>
                    <button class="btn btn-danger btn-sm btn-delete-cat" data-id="${c.id}" data-name="${escapeHtml(c.name)}">Delete</button>
                  </td>
                </tr>`;
              }).join('')}
            </tbody>
          </table>
        `;

        tableContainer.querySelectorAll('.btn-edit-cat').forEach((btn) => {
          btn.addEventListener('click', () => {
            openCategoryForm({ id: btn.getAttribute('data-id'), name: btn.getAttribute('data-name'), order: btn.getAttribute('data-order') });
          });
        });

        tableContainer.querySelectorAll('.btn-toggle-cat').forEach((btn) => {
          btn.addEventListener('click', () => {
            const id = btn.getAttribute('data-id');
            const nowActive = btn.getAttribute('data-active') === '1';
            API.categories.update(id, { isActive: nowActive ? 0 : 1 }).then(() => {
              showToast(nowActive ? 'Category hidden from POS tabs (products are kept)' : 'Category is shown on POS again', 'success');
              loadTable();
            }).catch((e) => showToast(e.message, 'error'));
          });
        });

        tableContainer.querySelectorAll('.btn-delete-cat').forEach((btn) => {
          btn.addEventListener('click', async () => {
            const id = btn.getAttribute('data-id');
            const name = btn.getAttribute('data-name');
            if (await appConfirm(`Delete category "${name}"?`)) {
              API.categories.delete(id).then(() => {
                showToast('Category deleted', 'success');
                loadTable();
              }).catch((e) => showToast(e.message, 'error'));
            }
          });
        });
      } catch (err) {
        document.getElementById('cats-table-container').innerHTML = `<div style="color:red;padding:20px;">Failed to load categories: ${err.message}</div>`;
      }
    }

    loadTable();

    // In-app form for adding / editing a category (Electron has no window.prompt()).
    async function openCategoryForm(edit) {
      let tops = [];
      if (!edit) {
        try { tops = ((await API.categories.getAll()).categories || []).filter((c) => !c.parent_id); } catch (e) { /* no parent list */ }
      }
      const modal = document.createElement('div');
      modal.className = 'modal-overlay';
      modal.innerHTML = `
        <div class="modal-content" style="max-width:460px;width:95%;">
          <form id="cat-form">
            <div class="modal-header"><h3 class="modal-title">${edit ? 'Edit Category' : 'Add New Category'}</h3><button type="button" class="modal-close">&times;</button></div>
            <div class="modal-body">
              <div class="form-group" style="margin-bottom:12px;">
                <label class="form-label">Category Name *</label>
                <input type="text" id="cat-name" class="form-input" required value="${edit ? escapeHtml(edit.name) : ''}">
              </div>
              ${edit ? '' : `
              <div class="form-group" style="margin-bottom:12px;">
                <label class="form-label">Inside another category? (optional)</label>
                <select id="cat-parent" class="form-select">
                  <option value="">No - make it its own POS tab</option>
                  ${tops.map((c) => `<option value="${c.id}">Sub-category of ${escapeHtml(c.name)}</option>`).join('')}
                </select>
              </div>
              <div class="form-group" id="cat-section-wrap" style="margin-bottom:12px;">
                <label class="form-label">Section</label>
                <select id="cat-section" class="form-select">
                  <option value="fastfood">Fast Food</option><option value="sweets">Sweets</option>
                  <option value="drinks">Drinks</option><option value="deals">Deals</option>
                </select>
              </div>`}
              <div class="form-group">
                <label class="form-label">Display Order (controls the POS tab order)</label>
                <input type="number" id="cat-order" class="form-input" value="${edit ? escapeHtml(String(edit.order || 0)) : '50'}">
              </div>
            </div>
            <div class="modal-footer">
              <button type="button" class="btn btn-secondary modal-close-btn">Cancel</button>
              <button type="submit" class="btn btn-primary" id="cat-save">${edit ? 'Save' : 'Create'}</button>
            </div>
          </form>
        </div>`;
      document.body.appendChild(modal);
      const close = () => modal.remove();
      modal.querySelector('.modal-close').addEventListener('click', close);
      modal.querySelector('.modal-close-btn').addEventListener('click', close);
      const parentEl = modal.querySelector('#cat-parent');
      if (parentEl) {
        const sync = () => { modal.querySelector('#cat-section-wrap').style.display = parentEl.value ? 'none' : 'block'; modal.querySelector('#cat-order').value = parentEl.value ? '10' : '50'; };
        parentEl.addEventListener('change', sync);
      }
      modal.querySelector('#cat-name').focus();
      modal.querySelector('#cat-form').addEventListener('submit', async (ev) => {
        ev.preventDefault();
        const name = modal.querySelector('#cat-name').value.trim();
        if (!name) { showToast('Please enter a category name', 'error'); return; }
        const displayOrder = Number(modal.querySelector('#cat-order').value) || 0;
        const saveBtn = modal.querySelector('#cat-save');
        saveBtn.disabled = true;
        try {
          if (edit) {
            await API.categories.update(edit.id, { name, displayOrder });
            showToast('Category updated', 'success');
          } else {
            const parentId = parentEl && parentEl.value ? parentEl.value : null;
            // A sub-category always uses its parent's section
            const section = parentId ? undefined : modal.querySelector('#cat-section').value;
            await API.categories.create({ name, section, displayOrder, parentId });
            showToast('Category created', 'success');
          }
          close();
          loadTable();
        } catch (e) {
          saveBtn.disabled = false;
          showToast(e.message, 'error');
        }
      });
    }

    document.getElementById('btn-add-cat').addEventListener('click', () => openCategoryForm(null));
  }

  // -------------------------------------------------------------
  // CUSTOMERS MODULE
  // -------------------------------------------------------------
  async function renderCustomers(container) {
    container.innerHTML = `
      <div>
        <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:16px;">
          <h3 style="font-size:16px;font-weight:800;">Customer Directory</h3>
          <button id="btn-add-customer" class="btn btn-primary">+ Add New Customer</button>
        </div>
        <div id="customers-table-container">
          <div style="padding:20px;color:#64748b;">Loading customers...</div>
        </div>
      </div>
    `;

    async function loadTable() {
      try {
        const res = await API.customers.getAll();
        const customers = res.customers || [];
        const tableContainer = document.getElementById('customers-table-container');

        tableContainer.innerHTML = `
          <table class="data-table">
            <thead>
              <tr>
                <th>Customer Name</th>
                <th>Phone Number</th>
                <th>Address</th>
                <th style="text-align:center;">Total Orders</th>
                <th style="text-align:right;">Credit Balance</th>
              </tr>
            </thead>
            <tbody>
              ${customers.map((c) => `
                <tr>
                  <td style="font-weight:700;">${c.name}</td>
                  <td>${c.phone || '-'}</td>
                  <td>${c.address || '-'}</td>
                  <td style="text-align:center;font-weight:bold;">${c.total_orders}</td>
                  <td style="text-align:right;font-weight:bold;color:${c.credit_balance > 0 ? '#dc2626' : '#16a34a'};">
                    ${currency} ${Number(c.credit_balance).toFixed(2)}
                  </td>
                </tr>
              `).join('')}
            </tbody>
          </table>
        `;
      } catch (err) {
        document.getElementById('customers-table-container').innerHTML = `<div style="color:red;padding:20px;">Failed to load customers: ${err.message}</div>`;
      }
    }

    loadTable();

    document.getElementById('btn-add-customer').addEventListener('click', () => {
      const name = prompt('Customer Name:');
      if (name) {
        const phone = prompt('Phone Number:');
        const address = prompt('Address:');
        API.customers.create({ name, phone, address }).then(() => {
          showToast('Customer created', 'success');
          loadTable();
        }).catch((e) => showToast(e.message, 'error'));
      }
    });
  }

  // -------------------------------------------------------------
  // INVENTORY MODULE
  // -------------------------------------------------------------
  async function renderInventory(container) {
    container.innerHTML = `
      <div>
        <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:16px;">
          <div style="display:flex;gap:10px;align-items:center;">
            <input type="text" id="inv-search" class="form-input" placeholder="Search inventory..." style="width:240px;">
            <label style="font-size:13px;display:flex;align-items:center;gap:6px;cursor:pointer;">
              <input type="checkbox" id="inv-low-stock-filter"> Low Stock Items Only
            </label>
          </div>
          <button id="btn-refresh-inv" class="btn btn-secondary btn-sm">🔄 Refresh</button>
        </div>
        <div id="inv-table-container">
          <div style="padding:20px;color:#64748b;">Loading stock...</div>
        </div>
      </div>
    `;

    async function loadTable() {
      const search = document.getElementById('inv-search').value.trim();
      const lowStockOnly = document.getElementById('inv-low-stock-filter').checked;

      try {
        const res = await API.inventory.getAll({ search, lowStockOnly });
        const items = res.inventory || [];
        const tableContainer = document.getElementById('inv-table-container');

        tableContainer.innerHTML = `
          <table class="data-table">
            <thead>
              <tr>
                <th>Product</th>
                <th>Category</th>
                <th style="text-align:center;">Current Stock</th>
                <th style="text-align:center;">Low Alert</th>
                <th style="text-align:center;">Status</th>
                <th style="text-align:center;">Adjust Stock</th>
              </tr>
            </thead>
            <tbody>
              ${items.map((item) => `
                <tr>
                  <td style="font-weight:700;">${item.name}</td>
                  <td>${item.category_name}</td>
                  <td style="text-align:center;font-weight:900;font-size:15px;color:${item.current_stock <= item.alert_low_stock ? '#dc2626' : '#15803d'};">
                    ${item.current_stock}
                  </td>
                  <td style="text-align:center;">${item.alert_low_stock}</td>
                  <td style="text-align:center;">
                    <span class="badge" style="background:${item.current_stock <= item.alert_low_stock ? '#fee2e2;color:#b91c1c' : '#dcfce7;color:#15803d'};font-size:11px;">
                      ${item.current_stock <= item.alert_low_stock ? 'LOW STOCK' : 'IN STOCK'}
                    </span>
                  </td>
                  <td style="text-align:center;">
                    <button class="btn btn-outline btn-sm btn-adj-stock" data-id="${item.id}" data-name="${item.name}" data-stock="${item.current_stock}">
                      ⚡ Adjust
                    </button>
                  </td>
                </tr>
              `).join('')}
            </tbody>
          </table>
        `;

        tableContainer.querySelectorAll('.btn-adj-stock').forEach((btn) => {
          btn.addEventListener('click', () => {
            const id = btn.getAttribute('data-id');
            const name = btn.getAttribute('data-name');
            const currentStock = Number(btn.getAttribute('data-stock'));
            const qtyStr = prompt(`Adjust Stock for "${name}" (Current: ${currentStock}). Enter +quantity to add or -quantity to deduct:`, '+10');
            if (qtyStr) {
              const qty = Number(qtyStr);
              if (!isNaN(qty)) {
                const reason = prompt('Reason for adjustment:', 'Stock refill / check');
                API.inventory.adjust({
                  productId: id,
                  quantityChange: qty,
                  movementType: qty > 0 ? 'purchase' : 'adjustment',
                  reason
                }).then(() => {
                  showToast('Stock adjusted successfully', 'success');
                  loadTable();
                }).catch((e) => showToast(e.message, 'error'));
              }
            }
          });
        });
      } catch (err) {
        document.getElementById('inv-table-container').innerHTML = `<div style="color:red;padding:20px;">Failed to load inventory: ${err.message}</div>`;
      }
    }

    loadTable();
    document.getElementById('inv-search').addEventListener('input', loadTable);
    document.getElementById('inv-low-stock-filter').addEventListener('change', loadTable);
    document.getElementById('btn-refresh-inv').addEventListener('click', loadTable);
  }

  // -------------------------------------------------------------
  // EXPENSES MODULE
  // -------------------------------------------------------------
  async function renderExpenses(container) {
    container.innerHTML = `
      <div>
        <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:16px;">
          <h3 style="font-size:16px;font-weight:800;">Expense Management</h3>
          <button id="btn-add-expense" class="btn btn-primary">+ Add New Expense</button>
        </div>
        <div id="expenses-table-container">
          <div style="padding:20px;color:#64748b;">Loading expenses...</div>
        </div>
      </div>
    `;

    async function loadTable() {
      try {
        const res = await API.expenses.getAll();
        const expenses = res.expenses || [];
        const tableContainer = document.getElementById('expenses-table-container');

        tableContainer.innerHTML = `
          <div style="background:#fff;padding:12px 16px;border-radius:8px;margin-bottom:12px;display:flex;justify-content:space-between;border:1px solid #e2e8f0;">
            <span style="font-weight:700;">Total Recorded Expenses:</span>
            <span style="font-weight:900;color:#dc2626;font-size:16px;">${currency} ${Number(res.totalAmount || 0).toLocaleString()}</span>
          </div>

          <table class="data-table">
            <thead>
              <tr>
                <th>Date</th>
                <th>Category</th>
                <th>Description</th>
                <th>Payment</th>
                <th style="text-align:right;">Amount</th>
                <th style="text-align:center;">Recorded By</th>
                <th style="text-align:center;">Actions</th>
              </tr>
            </thead>
            <tbody>
              ${expenses.map((e) => `
                <tr>
                  <td>${e.expense_date}</td>
                  <td><span class="badge" style="background:#fef3c7;color:#b45309;">${e.category}</span></td>
                  <td>${e.description}</td>
                  <td>${e.payment_method}</td>
                  <td style="text-align:right;font-weight:bold;color:#dc2626;">${currency} ${Number(e.amount).toFixed(2)}</td>
                  <td style="text-align:center;">${e.recorded_by}</td>
                  <td style="text-align:center;">
                    <button class="btn btn-danger btn-sm btn-delete-expense" data-id="${e.id}">Delete</button>
                  </td>
                </tr>
              `).join('')}
            </tbody>
          </table>
        `;

        tableContainer.querySelectorAll('.btn-delete-expense').forEach((btn) => {
          btn.addEventListener('click', async () => {
            const id = btn.getAttribute('data-id');
            if (await appConfirm('Delete this expense entry?')) {
              API.expenses.delete(id).then(() => {
                showToast('Expense deleted', 'success');
                loadTable();
              }).catch((e) => showToast(e.message, 'error'));
            }
          });
        });
      } catch (err) {
        document.getElementById('expenses-table-container').innerHTML = `<div style="color:red;padding:20px;">Failed to load expenses: ${err.message}</div>`;
      }
    }

    loadTable();

    document.getElementById('btn-add-expense').addEventListener('click', () => {
      const categories = ['Electricity', 'Rent', 'Salaries', 'Raw materials', 'Maintenance', 'Packaging', 'Other'];
      const cat = prompt(`Expense Category (${categories.join(', ')}):`, 'Raw materials');
      if (cat) {
        const desc = prompt('Description / Note:', 'Purchased packaging materials');
        const amount = prompt('Amount:');
        if (amount && Number(amount) > 0) {
          API.expenses.create({
            category: cat,
            description: desc,
            amount: Number(amount),
            paymentMethod: 'cash',
            expenseDate: new Date().toISOString().split('T')[0]
          }).then(() => {
            showToast('Expense recorded successfully', 'success');
            loadTable();
          }).catch((e) => showToast(e.message, 'error'));
        }
      }
    });
  }

  // -------------------------------------------------------------
  // REPORTS MODULE
  // -------------------------------------------------------------
  async function renderReports(container) {
    let period = 'monthly';
    const META = {
      daily: { tab: 'Daily', title: 'Daily Summary', sub: 'Today', graph: 'Daily Revenue & Orders (last 30 days)', reset: 'Reset Daily', msg: 'Reset daily totals? Total revenue and total orders will restart from now. No orders or sales are deleted.' },
      monthly: { tab: 'Monthly', title: 'Monthly Summary', sub: 'This month', graph: 'Monthly Revenue & Orders (last 12 months)', reset: 'Reset Month', msg: 'Reset the month? Total revenue and total orders will restart from now. No orders or sales are deleted.' },
      yearly: { tab: 'Yearly', title: 'Yearly Summary', sub: 'This year', graph: 'Yearly Revenue & Orders (last 5 years)', reset: 'Reset Year', msg: 'Reset the year? Total revenue and total orders will restart from now. No orders or sales are deleted.' }
    };
    container.innerHTML = `
      <div>
        <div style="display:flex;justify-content:space-between;align-items:center;gap:12px;flex-wrap:wrap;margin-bottom:16px;">
          <div>
            <h3 style="font-size:16px;font-weight:800;margin:0;">Reports & Analysis</h3>
            <p style="font-size:12px;color:#64748b;margin:4px 0 0;">Daily, monthly and yearly revenue and order performance.</p>
          </div>
          <div style="display:flex;gap:8px;align-items:center;flex-wrap:wrap;">
            <div id="rep-tabs" style="display:flex;gap:4px;background:#f1f5f9;padding:3px;border-radius:9px;">
              ${Object.keys(META).map((k) => `<button type="button" class="btn btn-sm rep-tab" data-period="${k}" style="border:0;">${META[k].tab}</button>`).join('')}
            </div>
            <button type="button" id="btn-reset-period" class="btn btn-secondary"></button>
            <button type="button" id="btn-reset-graph" class="btn btn-secondary" title="Clear the graphs and start them fresh from now. No orders are deleted.">↻ Reset Graph</button>
          </div>
        </div>
        <div id="report-results-container">
          <div style="padding:20px;color:#64748b;">Loading report...</div>
        </div>
      </div>`;

    const fmtMoney = (n) => `${currency} ${Number(n || 0).toLocaleString('en-PK', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
    const labelOf = (k, p) => {
      if (p === 'yearly') return k;
      if (p === 'daily') return String(Number(k.split('-')[2]));
      const [y, mo] = k.split('-').map(Number);
      return new Date(Date.UTC(y, mo - 1, 1)).toLocaleString('en-US', { month: 'short', year: '2-digit', timeZone: 'UTC' });
    };

    function barChart(series, key, color, light, label, fmt, p) {
      const max = Math.max(...series.map((x) => Number(x[key]) || 0), 0);
      const showVals = series.length <= 12;
      const bars = series.map((x) => {
        const v = Number(x[key]) || 0;
        const h = max > 0 ? Math.max(v > 0 ? 6 : 0, Math.round((v / max) * 140)) : 0;
        return `<div style="flex:1;min-width:0;display:flex;flex-direction:column;align-items:center;justify-content:flex-end;height:100%;">
          <div style="font-size:9px;color:#64748b;margin-bottom:3px;white-space:nowrap;">${showVals && v > 0 ? fmt(v) : ''}</div>
          <div title="${x.label}: ${fmt(v)}" style="width:70%;max-width:34px;height:${h}px;background:linear-gradient(180deg,${light},${color});border-radius:6px 6px 0 0;"></div>
        </div>`;
      }).join('');
      const labels = series.map((x) => `<div style="flex:1;min-width:0;text-align:center;font-size:${p === 'daily' ? 8 : 9}px;color:#64748b;margin-top:5px;overflow:hidden;white-space:nowrap;">${labelOf(x.label, p)}</div>`).join('');
      return `<div style="min-width:0;">
        <strong style="font-size:12px;color:#0f172a;">${label}</strong>
        <div style="height:185px;display:flex;gap:3px;align-items:stretch;border-bottom:1px solid #cbd5e1;border-left:1px solid #cbd5e1;padding:8px 6px 0;margin-top:8px;">${bars}</div>
        <div style="display:flex;gap:3px;padding:0 6px;">${labels}</div>
      </div>`;
    }

    function paintChrome() {
      container.querySelectorAll('.rep-tab').forEach((b) => {
        const on = b.dataset.period === period;
        b.style.background = on ? '#fff' : 'transparent';
        b.style.fontWeight = on ? '800' : '600';
        b.style.boxShadow = on ? '0 1px 3px rgba(15,23,42,.15)' : 'none';
      });
      document.getElementById('btn-reset-period').textContent = '↻ ' + META[period].reset;
    }

    async function loadReport() {
      const results = document.getElementById('report-results-container');
      if (!results) return;
      const p = period;
      paintChrome();
      try {
        const res = await API.reports.getPeriod(p);
        if (currentView !== 'reports' || !document.getElementById('report-results-container') || p !== period) return;
        const m = META[p];
        const totalRevenue = Number((res.summary || {}).totalRevenue || 0);
        const totalOrders = Number((res.summary || {}).totalOrders || 0);
        const since = new Date(res.periodStart).toLocaleString('en-GB', { day: '2-digit', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' });
        const series = res.series || [];
        results.innerHTML = `
          <div style="background:#fff;border:1px solid #e2e8f0;border-radius:12px;padding:18px;margin-bottom:16px;box-shadow:0 4px 14px rgba(15,23,42,.04);">
            <div style="display:flex;align-items:center;justify-content:space-between;gap:10px;margin-bottom:14px;flex-wrap:wrap;">
              <h4 style="font-size:14px;font-weight:800;margin:0;color:#0f172a;">${m.title}</h4>
              <span style="font-size:11px;color:#64748b;background:#f1f5f9;padding:5px 9px;border-radius:20px;">Since ${since}</span>
            </div>
            <div style="display:grid;grid-template-columns:repeat(auto-fit,minmax(210px,1fr));gap:12px;">
              <div style="border:1px solid #dbeafe;background:linear-gradient(135deg,#eff6ff,#fff);border-radius:10px;padding:15px;">
                <div style="font-size:11px;color:#1d4ed8;font-weight:800;text-transform:uppercase;letter-spacing:.05em;">Total Revenue</div>
                <div id="rep-month-revenue" style="font-size:25px;font-weight:900;color:#1e40af;margin-top:7px;">${fmtMoney(totalRevenue)}</div>
                <div style="font-size:11px;color:#64748b;margin-top:4px;">${m.sub}</div>
              </div>
              <div style="border:1px solid #bbf7d0;background:linear-gradient(135deg,#f0fdf4,#fff);border-radius:10px;padding:15px;">
                <div style="font-size:11px;color:#15803d;font-weight:800;text-transform:uppercase;letter-spacing:.05em;">Total Orders</div>
                <div id="rep-month-orders" style="font-size:25px;font-weight:900;color:#166534;margin-top:7px;">${totalOrders.toLocaleString('en-PK')}</div>
                <div style="font-size:11px;color:#64748b;margin-top:4px;">${m.sub}</div>
              </div>
            </div>
          </div>
          <div style="background:#fff;border:1px solid #e2e8f0;border-radius:12px;padding:18px;box-shadow:0 4px 14px rgba(15,23,42,.04);">
            <h4 style="font-size:14px;font-weight:800;margin:0 0 4px;color:#0f172a;">${m.graph}</h4>
            <p style="font-size:11px;color:#64748b;margin:0 0 12px;">Each graph uses its own scale. Use Reset Graph to start the graphs fresh.</p>
            <div style="display:grid;grid-template-columns:repeat(auto-fit,minmax(300px,1fr));gap:22px;">
              ${barChart(series, 'revenue', '#2563eb', '#60a5fa', `Revenue (${currency})`, (v) => Math.round(v).toLocaleString('en-PK'), p)}
              ${barChart(series, 'orders', '#16a34a', '#4ade80', 'Orders (count)', (v) => String(v), p)}
            </div>
          </div>`;
      } catch (err) {
        const r = document.getElementById('report-results-container');
        if (r && currentView === 'reports') r.innerHTML = `<div style="color:#b91c1c;padding:20px;">Error generating report: ${escapeHtml(err.message)}</div>`;
      }
    }

    container.querySelectorAll('.rep-tab').forEach((b) => b.addEventListener('click', () => { period = b.dataset.period; loadReport(); }));
    document.getElementById('btn-reset-period').addEventListener('click', async () => {
      const ok = await appConfirm(META[period].msg, 'Yes, reset');
      if (!ok) return;
      try {
        await API.reports.resetPeriod(period);
        await loadReport();
      } catch (err) {
        alert('Reset failed: ' + err.message);
      }
    });
    document.getElementById('btn-reset-graph').addEventListener('click', async () => {
      const ok = await appConfirm('Reset the graphs? Bars will restart from now (old bars are cleared from the graph). No orders or sales are deleted.', 'Yes, reset');
      if (!ok) return;
      try {
        await API.reports.resetGraph(period);
        await loadReport();
      } catch (err) {
        alert('Reset failed: ' + err.message);
      }
    });
    loadReport();
  }

  // -------------------------------------------------------------
  // BACKUP & RESTORE MODULE
  // -------------------------------------------------------------
  // Recover individual deleted products from an older backup (current database is NOT replaced)
  async function openRecoverProductsModal(file) {
    const modal = document.createElement('div');
    modal.className = 'modal-overlay';
    modal.innerHTML = `
      <div class="modal-content" style="max-width:640px;width:95%;">
        <div class="modal-header"><h3 class="modal-title">♻️ Recover Products from ${escapeHtml(file.filename)}</h3><button class="modal-close">&times;</button></div>
        <div class="modal-body" id="recover-body" style="max-height:60vh;overflow:auto;">Reading backup...</div>
        <div class="modal-footer" style="justify-content:space-between;">
          <span style="font-size:12px;color:#64748b;">Only products missing from the current database are listed. Nothing existing is overwritten.</span>
          <div style="display:flex;gap:8px;"><button class="btn btn-secondary modal-close-btn">Close</button><button id="btn-do-recover" class="btn btn-primary" disabled>Recover Selected</button></div>
        </div>
      </div>`;
    document.body.appendChild(modal);
    const close = () => modal.remove();
    modal.querySelector('.modal-close').onclick = close;
    modal.querySelector('.modal-close-btn').onclick = close;
    const body = modal.querySelector('#recover-body');
    const doBtn = modal.querySelector('#btn-do-recover');
    try {
      const { products } = await API.backup.recoverList(file.path);
      if (!products.length) { body.innerHTML = '<div style="padding:20px;text-align:center;color:#64748b;">No deleted products found: every product in this backup already exists.</div>'; return; }
      body.innerHTML = `<table class="data-table"><thead><tr><th></th><th>Product</th><th>Category</th><th>Sizes</th><th>Price</th></tr></thead><tbody>
        ${products.map((p) => `<tr>
          <td><input type="checkbox" class="rec-item" value="${p.id}"></td>
          <td style="font-weight:700;">${escapeHtml(p.name)}${p.nameConflict ? ' <span class="badge" style="background:#fef3c7;color:#b45309;" title="A product with this name already exists under a different ID">same name exists</span>' : ''}</td>
          <td>${escapeHtml((p.parent_category_name ? p.parent_category_name + ' › ' : '') + (p.category_name || '—'))}</td>
          <td>${p.variant_count}</td><td>${p.pricing_type === 'normal' ? Number(p.base_price).toFixed(0) : 'by size'}</td></tr>`).join('')}
        </tbody></table>`;
      const sync = () => { doBtn.disabled = !body.querySelector('.rec-item:checked'); };
      body.querySelectorAll('.rec-item').forEach((c) => c.addEventListener('change', sync));
      doBtn.onclick = async () => {
        const ids = [...body.querySelectorAll('.rec-item:checked')].map((c) => c.value);
        if (!await appConfirm(`Recover ${ids.length} product(s)? A safety backup of the current database is created first. Existing records are not changed.`)) return;
        doBtn.disabled = true;
        try {
          const r = await API.backup.recoverApply(file.path, ids);
          showToast(`Recovered ${r.recovered.length} product(s)${r.skipped.length ? `, skipped ${r.skipped.length}` : ''}`, r.recovered.length ? 'success' : 'info');
          alert(`Recovered: ${r.recovered.map((x) => x.name).join(', ') || 'none'}\n${r.skipped.length ? 'Skipped: ' + r.skipped.map((x) => (x.name || x.id) + ' (' + x.reason + ')').join('; ') : ''}`);
          close();
        } catch (e) { showToast(`Recovery failed: ${e.message}`, 'error'); doBtn.disabled = false; }
      };
    } catch (e) { body.innerHTML = `<div style="color:#b91c1c;padding:16px;">${escapeHtml(e.message)}</div>`; }
  }

  async function renderBackup(container) {
    container.innerHTML = `
      <div>
        <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:16px;gap:12px;flex-wrap:wrap;">
          <div>
            <h3 style="font-size:16px;font-weight:800;">Automatic Backup & Safe Restore</h3>
            <p style="font-size:12px;color:#64748b;">Manage backup files, monitor available storage, and restore saved snapshots. <b style="color:#0f766e;">[Version: USB-backup update 26-Nov]</b></p>
          </div>
          <button id="btn-create-backup-now" class="btn btn-primary">💾 Create Instant Backup Snapshot</button>
        </div>

        <div style="background:#eff6ff;border:1px solid #bfdbfe;border-radius:8px;padding:14px;margin-bottom:16px;font-size:12.5px;color:#1e40af;line-height:1.4;">
          <b>🛡️ Data Protection:</b> Backups are saved on the website server (private folder). Restoring creates a safety snapshot before replacing the current database.
        </div>

        <section id="backup-storage-panel" style="display:none;background:#fff;border:1px solid #e2e8f0;border-radius:10px;padding:16px;margin-bottom:16px;">
          <div style="font-size:15px;font-weight:800;color:#0f172a;margin-bottom:12px;">Storage Usage</div>
          <div id="backup-storage-content" style="color:#64748b;font-size:12px;">Checking storage...</div>
        </section>

        <section id="external-backup-panel" style="display:none;background:#fff;border:1px solid #e2e8f0;border-radius:10px;padding:16px;margin-bottom:16px;">
          <div style="display:flex;justify-content:space-between;align-items:center;gap:10px;flex-wrap:wrap;margin-bottom:8px;">
            <div style="font-size:15px;font-weight:800;color:#0f172a;">🔌 External Drive Backup</div>
            <button id="btn-scan-drives" class="btn btn-outline btn-sm">🔄 Scan for Drives</button>
          </div>
          <p style="font-size:12px;color:#64748b;margin:0 0 12px;">Connect a USB pen drive or external hard drive, select it below, then click Backup Now. You can restore from any Five Star backup found on the drive.</p>
          <div id="external-drive-list" style="margin-bottom:10px;color:#64748b;font-size:12.5px;">Click "Scan for Drives" to detect connected drives.</div>
          <div id="external-drive-actions" style="display:none;margin-bottom:12px;flex-wrap:wrap;gap:10px;align-items:center;">
            <button id="btn-backup-external-now" class="btn btn-primary btn-sm">💾 Backup to Pendrive</button>
            <button id="btn-backup-both" class="btn btn-primary btn-sm" style="background:#0f766e;">💾 Backup to PC + Pendrive (Both)</button>
            
            <label style="display:flex;align-items:center;gap:6px;font-size:12.5px;color:#334155;">
              <input type="checkbox" id="chk-auto-backup-close"> Automatically back up to this drive when the POS closes
            </label>
          </div>
          <div id="external-backups-list"></div>
        </section>

        <div id="backups-list-container">
          <div style="padding:20px;color:#64748b;">Loading available backups...</div>
        </div>
      </div>
    `;

    let currentFiles = [];

    const formatBytes = (bytes) => {
      if (!Number.isFinite(Number(bytes))) return 'Unavailable';
      const value = Number(bytes);
      if (value < 1024) return `${value} B`;
      const units = ['KB', 'MB', 'GB', 'TB'];
      let size = value / 1024;
      let unit = 0;
      while (size >= 1024 && unit < units.length - 1) { size /= 1024; unit++; }
      return `${size.toFixed(1)} ${units[unit]}`;
    };

    let pcStorage = [];
    let driveStorage = [];
    function refreshStorage() { renderStorage(pcStorage.concat(driveStorage)); }

    function renderStorage(storage = []) {
      const target = document.getElementById('backup-storage-content');
      if (!target) return;
      if (!storage.length) {
        target.innerHTML = '<div>Storage information is not available on this system.</div>';
        return;
      }
      target.innerHTML = storage.map((item) => {
        if (!Number.isFinite(Number(item.usedPercent))) {
          return `<div style="padding:10px 0;border-bottom:1px solid #f1f5f9;"><b>${item.location}</b><div style="color:#b45309;margin-top:4px;">Storage information unavailable${item.error ? `: ${item.error}` : ''}</div></div>`;
        }
        const percent = Math.round(item.usedPercent * 10) / 10;
        const isCritical = percent >= 90;
        const isWarning = percent >= 80;
        const barColor = isCritical ? '#dc2626' : (isWarning ? '#d97706' : '#16a34a');
        const warning = isCritical
          ? '<div style="color:#b91c1c;font-weight:700;margin-top:7px;">⚠️ Critical: storage is almost full (90% or more used).</div>'
          : (isWarning ? '<div style="color:#b45309;font-weight:700;margin-top:7px;">⚠️ Warning: storage is getting full (80% or more used).</div>' : '');
        return `<div style="padding:10px 0;border-bottom:1px solid #f1f5f9;">
          <div style="display:flex;justify-content:space-between;gap:12px;flex-wrap:wrap;"><b style="color:#0f172a;">${item.location}</b><b style="color:${barColor};">${percent}% used</b></div>
          <div style="height:10px;background:#e2e8f0;border-radius:99px;overflow:hidden;margin:8px 0;"><div style="height:100%;width:${Math.max(0, Math.min(100, percent))}%;background:${barColor};border-radius:99px;"></div></div>
          <div style="font-size:12px;color:#64748b;">Used: ${formatBytes(item.usedBytes)} · Free: ${formatBytes(item.freeBytes)} · Total: ${formatBytes(item.totalBytes)}</div>
          ${warning}
        </div>`;
      }).join('');
    }

    async function loadBackups() {
      try {
        const res = await API.backup.list();
        currentFiles = res.files || [];
        pcStorage = res.storage || [];
        refreshStorage();
        const tableContainer = document.getElementById('backups-list-container');
        if (!tableContainer) return;

        if (currentFiles.length === 0) {
          tableContainer.innerHTML = '<div style="background:#fff;padding:30px;text-align:center;color:#94a3b8;border-radius:8px;border:1px solid #e2e8f0;">No backup files found yet. Click Create Instant Backup to generate one.</div>';
          return;
        }

        tableContainer.innerHTML = `
          <div style="display:flex;justify-content:space-between;align-items:center;gap:10px;flex-wrap:wrap;margin-bottom:10px;">
            <label style="display:flex;align-items:center;gap:7px;font-size:13px;color:#334155;"><input type="checkbox" id="backup-select-all"> Select all backups</label>
            <button id="btn-delete-selected-backups" class="btn btn-danger btn-sm" disabled>🗑️ Delete Selected</button>
          </div>
          <table class="data-table">
            <thead>
              <tr>
                <th style="width:38px;">Select</th>
                <th>Backup File</th>
                <th>Storage Location</th>
                <th>File Size</th>
                <th>Status</th>
                <th>Created At</th>
                <th style="text-align:center;">Action</th>
              </tr>
            </thead>
            <tbody>
              ${currentFiles.map((f, index) => `
                <tr>
                  <td><input type="checkbox" class="backup-select-item" data-index="${index}" aria-label="Select ${f.filename}"></td>
                  <td style="font-weight:700;color:#0f172a;">📦 ${f.filename}</td>
                  <td><span class="badge" style="background:#f1f5f9;">${f.source}</span></td>
                  <td>${formatBytes(f.sizeBytes)}</td>
                  <td>${f.valid === false ? `<span class="badge" style="background:#fee2e2;color:#b91c1c;" title="${escapeHtml(f.validationError || '')}">✗ INVALID</span>` : `<span class="badge" style="background:#dcfce7;color:#166534;">✓ Valid${f.counts ? ' · ' + f.counts.products + ' products' : ''}</span>`}</td>
                  <td>${new Date(f.createdAt).toLocaleString('en-PK')}</td>
                  <td style="text-align:center;white-space:nowrap;">
                    <button class="btn btn-danger btn-sm btn-restore-backup" data-index="${index}" ${f.valid === false ? 'disabled' : ''}>⚠️ Restore Database</button>
                    <button class="btn btn-outline btn-sm btn-recover-products" data-index="${index}" ${f.valid === false ? 'disabled' : ''} title="Bring back deleted products without replacing current data">♻️ Recover Products</button>
                  </td>
                </tr>
              `).join('')}
            </tbody>
          </table>
        `;

        const selectAll = document.getElementById('backup-select-all');
        const deleteButton = document.getElementById('btn-delete-selected-backups');
        const itemChecks = [...tableContainer.querySelectorAll('.backup-select-item')];
        const updateDeleteState = () => {
          const selectedCount = itemChecks.filter((checkbox) => checkbox.checked).length;
          deleteButton.disabled = selectedCount === 0;
          deleteButton.textContent = selectedCount === currentFiles.length && selectedCount > 0
            ? '🗑️ Delete All Selected' : `🗑️ Delete Selected (${selectedCount})`;
          selectAll.checked = selectedCount === currentFiles.length && selectedCount > 0;
          selectAll.indeterminate = selectedCount > 0 && selectedCount < currentFiles.length;
        };
        selectAll.addEventListener('change', () => {
          itemChecks.forEach((checkbox) => { checkbox.checked = selectAll.checked; });
          updateDeleteState();
        });
        itemChecks.forEach((checkbox) => checkbox.addEventListener('change', updateDeleteState));

        deleteButton.addEventListener('click', async () => {
          const selectedIndexes = itemChecks.filter((checkbox) => checkbox.checked)
            .map((checkbox) => Number(checkbox.dataset.index));
          const selectedFiles = selectedIndexes.map((index) => currentFiles[index]).filter(Boolean);
          if (!selectedFiles.length) return;
          const isAll = selectedFiles.length === currentFiles.length;
          const message = isAll
            ? `You selected ALL ${selectedFiles.length} backup files. This cannot be undone.\n\nAre you sure you want to delete the selected backup files?`
            : `Delete ${selectedFiles.length} selected backup file(s)? This cannot be undone.\n\nAre you sure you want to delete the selected backup file(s)?`;
          if (!await appConfirm(message)) return;
          try {
            deleteButton.disabled = true;
            const result = await API.backup.delete(selectedFiles.map((file) => file.path));
            if (result.failed && result.failed.length) {
              showToast(`${result.deleted.length} backup(s) deleted; ${result.failed.length} could not be deleted.`, 'error');
            } else {
              showToast(`${result.deleted.length} backup file(s) deleted. Storage usage updated.`, 'success');
            }
            await loadBackups();
          } catch (err) {
            showToast(`Backup deletion failed: ${err.message}`, 'error');
            deleteButton.disabled = false;
          }
        });

        tableContainer.querySelectorAll('.btn-recover-products').forEach((btn) => {
          btn.addEventListener('click', () => { const file = currentFiles[Number(btn.dataset.index)]; if (file) openRecoverProductsModal(file); });
        });
        tableContainer.querySelectorAll('.btn-restore-backup').forEach((btn) => {
          btn.addEventListener('click', async () => {
            const file = currentFiles[Number(btn.dataset.index)];
            if (!file) return;
            const confirmMsg = `WARNING: Restoring will overwrite the current database with "${file.filename}".\n\nA safety backup of your existing data will be created automatically before restoring.\n\nType RESTORE to proceed:`;
            const confirmation = prompt(confirmMsg);
            if (confirmation === 'RESTORE') {
              try {
                showToast('Restoring database snapshot...', 'info');
                const result = await API.backup.restore(file.path);
                alert(`Database restored successfully from ${result.restoredFrom}!\n\nPre-restore safety backup saved as: ${result.safetyBackup}`);
                window.location.reload();
              } catch (err) {
                showToast(`Restore failed: ${err.message}`, 'error');
              }
            }
          });
        });
      } catch (err) {
        const tableContainer = document.getElementById('backups-list-container');
        if (tableContainer) tableContainer.innerHTML = `<div style="color:red;padding:20px;">Failed to list backups: ${err.message}</div>`;
      }
    }

    loadBackups();

    document.getElementById('btn-create-backup-now').addEventListener('click', async () => {
      try {
        showToast('Creating backup snapshot...', 'info');
        const res = await API.backup.create({ description: 'Manual user backup' });
        showToast(`Backup ${res.filename} created successfully!`, 'success');
        await loadBackups();
      } catch (err) {
        showToast(err.message, 'error');
      }
    });

    // -----------------------------------------------------------
    // EXTERNAL DRIVE BACKUP (USB pen drive / external hard drive)
    // -----------------------------------------------------------
    let selectedDrivePath = null;
    let lastDriveKey = null;

    async function scanDrives() {
      const listEl = document.getElementById('external-drive-list');
      const actionsEl = document.getElementById('external-drive-actions');
      listEl.textContent = 'Scanning for connected drives...';
      actionsEl.style.display = 'none';
      document.getElementById('btn-backup-external-now').disabled = true;
      document.getElementById('btn-backup-both').disabled = true;
      driveStorage = []; refreshStorage();
      selectedDrivePath = null;
      document.getElementById('external-backups-list').innerHTML = '';

      try {
        const res = await API.backup.externalDrives();
        lastDriveKey = (res.drives || []).map((d) => d.path).sort().join('|');
        if (!res.supported) {
          listEl.innerHTML = `<div style="color:#b45309;">${res.message}</div>`;
          return;
        }
        if (!res.drives.length) {
          listEl.innerHTML = `<div style="color:#b45309;">🔌 No USB / external drive detected. Insert your pendrive - the backup button will appear automatically.</div>`;
          return;
        }
        listEl.innerHTML = `
          <select id="external-drive-select" style="padding:8px;border:1px solid #cbd5e1;border-radius:6px;font-size:13px;width:100%;max-width:420px;">
            ${res.drives.map((d) => `<option value="${d.path}">${d.path} ${d.label ? '- ' + d.label : ''} (${d.writable ? 'writable' : 'NOT writable'})</option>`).join('')}
          </select>
        `;
        const select = document.getElementById('external-drive-select');
        const onSelect = async () => {
          selectedDrivePath = select.value;
          const drive = res.drives.find((d) => d.path === selectedDrivePath);
          actionsEl.style.display = 'flex';
          document.getElementById('btn-backup-external-now').disabled = !(drive && drive.writable);
          document.getElementById('btn-backup-both').disabled = !(drive && drive.writable);
          // show the pendrive's storage next to the PC storage
          driveStorage = res.drives.filter((d) => d.totalBytes).map((d) => {
            const used = d.totalBytes - (d.freeBytes || 0);
            return { location: `🔌 Pendrive ${d.path} ${d.label || ''}`, totalBytes: d.totalBytes, freeBytes: d.freeBytes || 0, usedBytes: used, usedPercent: (used / d.totalBytes) * 100 };
          });
          refreshStorage();
          if (drive && !drive.writable) {
            showToast('Selected drive is connected but not writable. Check permissions or try a different drive.', 'error');
          }
          await loadExternalBackups();
        };
        select.addEventListener('change', onSelect);
        await onSelect();
      } catch (err) {
        listEl.innerHTML = `<div style="color:red;">Failed to scan drives: ${err.message}</div>`;
      }
    }

    async function loadExternalBackups() {
      const container = document.getElementById('external-backups-list');
      if (!selectedDrivePath) { container.innerHTML = ''; return; }
      container.innerHTML = '<div style="color:#64748b;font-size:12.5px;">Checking drive and listing backups...</div>';
      try {
        const res = await API.backup.externalList(selectedDrivePath);
        if (!res.connected) {
          container.innerHTML = '<div style="color:#b91c1c;font-weight:700;">⚠️ Drive disconnected. Reconnect it and scan again.</div>';
          return;
        }
        if (!res.files.length) {
          container.innerHTML = '<div style="color:#64748b;font-size:12.5px;padding:10px 0;">No Five Star backups found on this drive yet.</div>';
          return;
        }
        container.innerHTML = `
          <table class="data-table">
            <thead><tr><th>Backup File</th><th>Size</th><th>Status</th><th>Date &amp; Time</th><th style="text-align:center;">Action</th></tr></thead>
            <tbody>
              ${res.files.map((f, i) => `
                <tr>
                  <td style="font-weight:700;color:#0f172a;">📦 ${f.filename}</td>
                  <td>${formatBytes(f.sizeBytes)}</td>
                  <td>${f.valid === false ? `<span class="badge" style="background:#fee2e2;color:#b91c1c;" title="${escapeHtml(f.validationError || '')}">✗ INVALID</span>` : `<span class="badge" style="background:#dcfce7;color:#166534;">✓ Valid${f.counts ? ' · ' + f.counts.products + ' products' : ''}</span>`}</td>
                  <td>${new Date(f.createdAt).toLocaleString('en-PK')}</td>
                  <td style="text-align:center;white-space:nowrap;"><button class="btn btn-danger btn-sm btn-restore-external" data-index="${i}" ${f.valid === false ? 'disabled' : ''}>⚠️ Restore from External Drive</button>
                    <button class="btn btn-outline btn-sm btn-recover-external" data-index="${i}" ${f.valid === false ? 'disabled' : ''}>♻️ Recover Products</button></td>
                </tr>
              `).join('')}
            </tbody>
          </table>
        `;
        container.querySelectorAll('.btn-recover-external').forEach((btn) => {
          btn.addEventListener('click', () => { const file = res.files[Number(btn.dataset.index)]; if (file) openRecoverProductsModal(file); });
        });
        container.querySelectorAll('.btn-restore-external').forEach((btn) => {
          btn.addEventListener('click', async () => {
            const file = res.files[Number(btn.dataset.index)];
            if (!file) return;
            const confirmMsg = `WARNING: Restoring will overwrite the current database with "${file.filename}" from the external drive.\n\nA safety backup of your existing data will be created automatically before restoring.\n\nType RESTORE to proceed:`;
            const confirmation = prompt(confirmMsg);
            if (confirmation === 'RESTORE') {
              try {
                showToast('Restoring database from external drive...', 'info');
                const result = await API.backup.externalRestore(file.path);
                alert(`Database restored successfully from ${result.restoredFrom}!\n\nPre-restore safety backup saved as: ${result.safetyBackup}`);
                window.location.reload();
              } catch (err) {
                showToast(`Restore failed: ${err.message}`, 'error');
              }
            }
          });
        });
      } catch (err) {
        container.innerHTML = `<div style="color:red;">${err.message}</div>`;
      }
    }

    document.getElementById('btn-scan-drives').addEventListener('click', scanDrives);
    document.getElementById('btn-backup-external-now').disabled = true;
    document.getElementById('btn-backup-both').disabled = true;
    scanDrives(); // detect drives as soon as the Backup page opens

    // Watch for a USB drive being inserted / removed while this page is open:
    // the "Create Backup on External Drive" button appears when a drive is detected.
    const driveWatcher = setInterval(async () => {
      if (!document.getElementById('btn-scan-drives')) { clearInterval(driveWatcher); return; } // left this page
      try {
        const res = await API.backup.externalDrives();
        const key = (res.drives || []).map((d) => d.path).sort().join('|');
        if (lastDriveKey !== null && key !== lastDriveKey) await scanDrives();
      } catch { /* keep watching */ }
    }, 3000);

    async function backupToPendrive() {
      let res = await API.backup.externalCreate({ drivePath: selectedDrivePath, overwrite: false });
      if (res.conflict) {
        if (!await appConfirm(`${res.message}\n\nOverwrite the existing backup on the drive?`)) return null;
        res = await API.backup.externalCreate({ drivePath: selectedDrivePath, overwrite: true });
      }
      if (!res.success) throw new Error(res.message || 'Backup to external drive failed.');
      return res;
    }

    document.getElementById('btn-backup-external-now').addEventListener('click', async () => {
      if (!selectedDrivePath) return;
      try {
        showToast('Backing up to pendrive...', 'info');
        const res = await backupToPendrive();
        if (!res) { showToast('Backup cancelled.', 'info'); return; }
        showToast(`Backup ${res.filename} saved to ${selectedDrivePath} (verified)`, 'success');
        await loadExternalBackups();
      } catch (err) {
        showToast(`Pendrive backup failed: ${err.message}`, 'error');
      }
    });

    // Both: PC (Local + Documents) AND pendrive
    document.getElementById('btn-backup-both').addEventListener('click', async () => {
      if (!selectedDrivePath) return;
      try {
        showToast('Backing up to PC and pendrive...', 'info');
        const pc = await API.backup.create({ description: 'Manual backup (PC + pendrive)' });
        const usb = await backupToPendrive();
        showToast(usb ? `Saved on PC (${pc.filename}) and pendrive ${selectedDrivePath}` : `Saved on PC (${pc.filename}); pendrive backup cancelled`, usb ? 'success' : 'info');
        await loadBackups();
        await loadExternalBackups();
      } catch (err) {
        showToast(`Backup failed: ${err.message}`, 'error');
      }
    });

    // Persist "auto backup on close" preference against the selected drive path
    const autoBackupBox = document.getElementById('chk-auto-backup-close');
    (async () => {
      try {
        const settingsRes = await API.settings.get();
        const settings = settingsRes.settings || {};
        if (settings.auto_backup_on_close_enabled === '1' && settings.auto_backup_external_drive_path) {
          autoBackupBox.checked = true;
        }
      } catch { /* ignore */ }
    })();
    autoBackupBox.addEventListener('change', async () => {
      if (!selectedDrivePath && autoBackupBox.checked) {
        showToast('Select a drive first.', 'error');
        autoBackupBox.checked = false;
        return;
      }
      try {
        await API.settings.save({
          auto_backup_on_close_enabled: autoBackupBox.checked ? '1' : '0',
          auto_backup_external_drive_path: autoBackupBox.checked ? selectedDrivePath : ''
        });
        showToast(autoBackupBox.checked ? 'Auto-backup on close enabled for this drive.' : 'Auto-backup on close disabled.', 'success');
      } catch (err) {
        showToast(err.message, 'error');
      }
    });
  }

  // -------------------------------------------------------------
  // SYNC MODULE
  // -------------------------------------------------------------
  async function renderSync(container) {
    container.innerHTML = '<div style="padding:20px;color:#64748b;">Loading synchronization status...</div>';

    try {
      const status = await API.sync.getStatus();

      container.innerHTML = `
        <div>
          <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:16px;">
            <div>
              <h3 style="font-size:16px;font-weight:800;">Cloud Synchronization Center</h3>
              <p style="font-size:12px;color:#64748b;">Offline-First Architecture with Idempotent Transaction Queue & Auto-Retry.</p>
            </div>
            <div style="display:flex;gap:8px;">
              <button id="btn-trigger-sync" class="btn btn-primary">🔄 Sync Now</button>
              <button id="btn-retry-failed" class="btn btn-secondary">Retry Failed</button>
            </div>
          </div>

          <div class="stats-grid">
            <div class="stat-card">
              <div class="stat-icon" style="background:#e0f2fe;color:#0284c7;">☁️</div>
              <div class="stat-info">
                <span class="stat-label">Cloud Sync Status</span>
                <span class="stat-val" style="font-size:16px;text-transform:capitalize;">${status.cloud_status}</span>
              </div>
            </div>

            <div class="stat-card">
              <div class="stat-icon" style="background:#fef3c7;color:#b45309;">⏳</div>
              <div class="stat-info">
                <span class="stat-label">Pending Queue</span>
                <span class="stat-val">${status.pendingCount} records</span>
              </div>
            </div>

            <div class="stat-card">
              <div class="stat-icon" style="background:#fee2e2;color:#b91c1c;">⚠️</div>
              <div class="stat-info">
                <span class="stat-label">Failed Queue</span>
                <span class="stat-val">${status.failedCount} records</span>
              </div>
            </div>

            <div class="stat-card">
              <div class="stat-icon" style="background:#dcfce7;color:#15803d;">✅</div>
              <div class="stat-info">
                <span class="stat-label">Completed Synchronizations</span>
                <span class="stat-val">${status.completedCount}</span>
              </div>
            </div>
          </div>
        </div>
      `;

      document.getElementById('btn-trigger-sync').addEventListener('click', async () => {
        try {
          showToast('Processing sync queue...', 'info');
          const res = await API.sync.trigger();
          showToast(`Sync completed: ${res.status || 'Finished'}`, 'success');
          renderSync(container);
        } catch (e) {
          showToast(e.message, 'error');
        }
      });

      document.getElementById('btn-retry-failed').addEventListener('click', async () => {
        try {
          await API.sync.retry();
          showToast('Failed queue reset and retrying...', 'info');
          renderSync(container);
        } catch (e) {
          showToast(e.message, 'error');
        }
      });
    } catch (err) {
      container.innerHTML = `<div style="color:red;padding:20px;">Failed to load sync status: ${err.message}</div>`;
    }
  }

  // -------------------------------------------------------------
  // USER MANAGEMENT MODULE
  // -------------------------------------------------------------
  async function renderUsers(container) {
    const currentAdminName = (currentUser && currentUser.username) ? currentUser.username : '';
    container.innerHTML = `
      <div style="max-width:720px;">
        <div style="margin-bottom:16px;">
          <h3 style="font-size:16px;font-weight:800;margin:0 0 5px;">User Accounts</h3>
          <p style="font-size:12px;color:#64748b;margin:0;">Update the separate App Login credentials and Shared Admin password.</p>
        </div>
        <div style="background:#fff;border:1px solid #e2e8f0;border-radius:10px;padding:18px;margin-bottom:16px;">
          <h4 style="font-size:14px;font-weight:800;margin:0 0 5px;">Change App Login Username & Password</h4>
          <p style="font-size:12px;color:#64748b;margin:0 0 12px;">These credentials are used only when signing in to the POS app.</p>
          <form id="app-login-credentials-form">
            <div class="form-group"><label class="form-label">Current Admin Username</label><input class="form-input" value="${escapeHtml(currentAdminName)}" disabled></div>
            <div class="form-group"><label class="form-label">Current App Login Password</label><input id="app-login-current-password" class="form-input" type="password" autocomplete="current-password" required></div>
            <div class="form-group"><label class="form-label">New Admin Username</label><input id="app-login-new-username" class="form-input" value="${escapeHtml(currentAdminName)}" minlength="3" maxlength="32" required></div>
            <div class="form-group"><label class="form-label">New App Login Password (at least 8 characters)</label><input id="app-login-new-password" class="form-input" type="password" minlength="8" autocomplete="new-password" required></div>
            <div class="form-group"><label class="form-label">Confirm New App Login Password</label><input id="app-login-confirm-password" class="form-input" type="password" minlength="8" autocomplete="new-password" required></div>
            <button class="btn btn-primary" type="submit">Update App Login Credentials</button>
          </form>
        </div>
        <div style="background:#fff;border:1px solid #e2e8f0;border-radius:10px;padding:18px;">
          <h4 style="font-size:14px;font-weight:800;margin:0 0 5px;">Change Shared Admin Password</h4>
          <p style="font-size:12px;color:#64748b;margin:0 0 12px;">This password is only for Products & Sizes, Categories, User Accounts and Business Settings. It has no username.</p>
          <form id="shared-admin-password-form">
            <div class="form-group"><label class="form-label">Old Shared Password</label><input id="shared-old-password" class="form-input" type="password" autocomplete="current-password" required></div>
            <div class="form-group"><label class="form-label">New Shared Password (at least 8 characters)</label><input id="shared-new-password" class="form-input" type="password" minlength="8" autocomplete="new-password" required></div>
            <div class="form-group"><label class="form-label">Confirm New Shared Password</label><input id="shared-confirm-password" class="form-input" type="password" minlength="8" autocomplete="new-password" required></div>
            <button class="btn btn-primary" type="submit">Update Shared Admin Password</button>
          </form>
        </div>
      </div>`;

    document.getElementById('app-login-credentials-form').addEventListener('submit', async (event) => {
      event.preventDefault();
      const currentPassword = document.getElementById('app-login-current-password').value;
      const newUsername = document.getElementById('app-login-new-username').value.trim();
      const newPassword = document.getElementById('app-login-new-password').value;
      const confirmPassword = document.getElementById('app-login-confirm-password').value;
      if (newPassword !== confirmPassword) return showToast('New App Login password and confirmation do not match.', 'error');
      try {
        const result = await API.adminLoginCredentials.change(currentPassword, newUsername, newPassword);
        currentUser.username = result.username;
        API.setSession(API.getToken(), currentUser);
        document.getElementById('app-login-credentials-form').reset();
        document.getElementById('app-login-new-username').value = result.username;
        showToast('App Login username and password updated successfully.', 'success');
      } catch (err) {
        showToast(err.message || 'Could not update App Login credentials.', 'error');
      }
    });

    document.getElementById('shared-admin-password-form').addEventListener('submit', async (event) => {
      event.preventDefault();
      const oldPassword = document.getElementById('shared-old-password').value;
      const newPassword = document.getElementById('shared-new-password').value;
      const confirmPassword = document.getElementById('shared-confirm-password').value;
      if (newPassword !== confirmPassword) return showToast('New Shared Password and confirmation do not match.', 'error');
      try {
        await API.adminAccess.change(oldPassword, newPassword);
        document.getElementById('shared-admin-password-form').reset();
        showToast('Shared admin password updated successfully.', 'success');
      } catch (err) {
        showToast(err.message || 'Could not update Shared Admin password.', 'error');
      }
    });
  }

  // -------------------------------------------------------------
  // SETTINGS & PASSWORD CHANGE (SECTION 6 & 7)
  // -------------------------------------------------------------
  // ---- Settings > Payment QR Codes & Bank Details (3 slots, printed on the customer slip) ----
  function qrFileToDataUrl(file) {
    return new Promise((resolve, reject) => {
      if (!file || !/^image\/(png|jpeg|webp|gif)$/.test(file.type)) return reject(new Error('Please choose a PNG, JPG, WEBP or GIF picture.'));
      if (file.size > 8 * 1024 * 1024) return reject(new Error('That picture is too large (maximum 8 MB).'));
      const reader = new FileReader();
      reader.onerror = () => reject(new Error('Could not read the picture.'));
      reader.onload = () => {
        const img = new Image();
        img.onerror = () => reject(new Error('That file is not a valid picture.'));
        img.onload = () => {
          // Keep the picture exactly as is (never stretched); only shrink very large images, on a white background.
          for (const max of [900, 700, 500]) {
            const scale = Math.min(1, max / Math.max(img.naturalWidth, img.naturalHeight));
            const c = document.createElement('canvas');
            c.width = Math.max(1, Math.round(img.naturalWidth * scale));
            c.height = Math.max(1, Math.round(img.naturalHeight * scale));
            const ctx = c.getContext('2d');
            ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, c.width, c.height);
            ctx.imageSmoothingEnabled = scale < 1;
            ctx.drawImage(img, 0, 0, c.width, c.height);
            const url = c.toDataURL('image/png');
            if (url.length * 0.75 <= 1.4 * 1024 * 1024) return resolve(url);
          }
          reject(new Error('The picture is too detailed to store. Please use a smaller QR image.'));
        };
        img.src = reader.result;
      };
      reader.readAsDataURL(file);
    });
  }

  async function renderPaymentQrSettings(host) {
    let slots;
    try { slots = (await API.paymentQr.getAll()).slots; }
    catch (err) { host.innerHTML = `<div style="color:#b91c1c;padding:12px;">Could not load payment QR settings: ${escapeHtml(err.message)}</div>`; return; }

    host.innerHTML = `
      <div style="background:#fff;border-radius:8px;padding:20px;border:1px solid #e2e8f0;margin-top:16px;">
        <h4 style="font-size:14px;font-weight:800;margin:0 0 4px;color:#0f172a;">💳 Payment QR Codes &amp; Bank Details</h4>
        <p style="font-size:12px;color:#64748b;margin:0 0 14px;">Up to three payment QR codes are printed at the bottom of the customer slip. Only enabled slots that have a QR image are printed; with none enabled the slip stays as it is.</p>
        <div style="display:grid;grid-template-columns:repeat(auto-fit,minmax(210px,1fr));gap:12px;">
          ${slots.map((q) => `
          <div class="qr-slot" data-slot="${q.slot}" style="border:1px solid #e2e8f0;border-radius:8px;padding:12px;background:#f8fafc;">
            <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:8px;">
              <strong style="font-size:13px;">QR Code ${q.slot}</strong>
              <label style="font-size:12px;font-weight:700;display:flex;gap:5px;align-items:center;cursor:pointer;"><input type="checkbox" class="qr-enabled" ${q.enabled ? 'checked' : ''}> Enabled</label>
            </div>
            <div class="qr-preview" style="height:150px;display:flex;align-items:center;justify-content:center;background:#fff;border:1px dashed #cbd5e1;border-radius:6px;margin-bottom:8px;overflow:hidden;">
              ${q.hasImage ? `<img src="${escapeHtml(q.image)}" alt="QR ${q.slot}" style="max-width:100%;max-height:100%;object-fit:contain;image-rendering:pixelated;">` : '<span style="font-size:12px;color:#94a3b8;">No QR image</span>'}
            </div>
            <input type="file" class="qr-file" accept="image/png,image/jpeg,image/webp,image/gif" style="display:none;">
            <div style="display:flex;gap:6px;margin-bottom:8px;">
              <button type="button" class="btn btn-outline btn-sm qr-upload" style="flex:1;">${q.hasImage ? 'Replace Image' : 'Upload Image'}</button>
              <button type="button" class="btn btn-outline btn-sm qr-remove" ${q.hasImage ? '' : 'disabled'}>Remove Image</button>
            </div>
            <div class="form-group" style="margin-bottom:6px;"><label class="form-label" style="font-size:11px;">Bank Name</label><input type="text" class="form-input qr-bank" maxlength="60" value="${escapeHtml(q.bankName)}"></div>
            <div class="form-group" style="margin-bottom:6px;"><label class="form-label" style="font-size:11px;">Account Title</label><input type="text" class="form-input qr-title" maxlength="80" value="${escapeHtml(q.accountTitle)}"></div>
            <div class="form-group" style="margin-bottom:8px;"><label class="form-label" style="font-size:11px;">Account Number</label><input type="text" class="form-input qr-account" maxlength="60" value="${escapeHtml(q.accountNumber)}"></div>
            <button type="button" class="btn btn-primary btn-sm qr-save" style="width:100%;">Save QR ${q.slot}</button>
            <div class="qr-status" style="font-size:11px;margin-top:5px;min-height:14px;"></div>
          </div>`).join('')}
        </div>
      </div>`;

    host.querySelectorAll('.qr-slot').forEach((card) => {
      const slot = Number(card.dataset.slot);
      const status = card.querySelector('.qr-status');
      const preview = card.querySelector('.qr-preview');
      const uploadBtn = card.querySelector('.qr-upload');
      const removeBtn = card.querySelector('.qr-remove');
      const fileInput = card.querySelector('.qr-file');
      let pending;               // undefined = keep stored image, data URL = new image, null = removed
      const say = (msg, color) => { status.style.color = color || '#64748b'; status.textContent = msg; };
      const showImage = (url) => {
        preview.innerHTML = url ? `<img src="${escapeHtml(url)}" alt="QR ${slot}" style="max-width:100%;max-height:100%;object-fit:contain;image-rendering:pixelated;">` : '<span style="font-size:12px;color:#94a3b8;">No QR image</span>';
        uploadBtn.textContent = url ? 'Replace Image' : 'Upload Image';
        removeBtn.disabled = !url;
      };
      uploadBtn.addEventListener('click', () => fileInput.click());
      fileInput.addEventListener('change', async () => {
        const f = fileInput.files && fileInput.files[0];
        fileInput.value = '';
        if (!f) return;
        try { pending = await qrFileToDataUrl(f); showImage(pending); say('New image selected - click Save to keep it.', '#b45309'); }
        catch (err) { say(err.message, '#b91c1c'); }
      });
      removeBtn.addEventListener('click', async () => {
        if (!(await appConfirm(`Remove the QR image of slot ${slot}? It will no longer print on slips.`, 'Remove'))) return;
        pending = null; showImage(null); say('Image removed - click Save to confirm.', '#b45309');
      });
      card.querySelector('.qr-save').addEventListener('click', async () => {
        const data = {
          enabled: card.querySelector('.qr-enabled').checked,
          bankName: card.querySelector('.qr-bank').value,
          accountTitle: card.querySelector('.qr-title').value,
          accountNumber: card.querySelector('.qr-account').value
        };
        if (pending !== undefined) data.image = pending;
        try {
          const r = await API.paymentQr.save(slot, data);
          pending = undefined;
          showImage(r.slot.image);
          if (data.enabled && !r.slot.hasImage) say('Saved, but this slot will not print until a QR image is uploaded.', '#b45309');
          else say('Saved. New slips will use this immediately.', '#166534');
          showToast(`QR code ${slot} saved`, 'success');
        } catch (err) { say(err.message, '#b91c1c'); showToast(err.message, 'error'); }
      });
    });
  }

  async function renderSettings(container) {
    container.innerHTML = '<div style="padding:20px;color:#64748b;">Loading settings...</div>';

    try {
      const res = await API.settings.get();
      const s = res.settings || {};

      container.innerHTML = `
        <div style="max-width:720px;">
          <h3 style="font-size:16px;font-weight:800;margin-bottom:14px;">Business Settings & Security</h3>


          <!-- General Business Info -->
          <form id="settings-form" style="background:#fff;border-radius:8px;padding:20px;border:1px solid #e2e8f0;">
            <h4 style="font-size:14px;font-weight:800;margin-bottom:12px;color:#0f172a;">🏢 Business Profile & Receipt Configuration</h4>

            <div class="form-group">
              <label class="form-label">Business Name</label>
              <input type="text" id="set-shop-name" class="form-input" value="${s.shop_name || 'Five Star Fast Food & Kashmiri Barfi'}" required>
            </div>

            <div class="form-group">
              <label class="form-label">Shop Location / Address</label>
              <input type="text" id="set-shop-address" class="form-input" value="${s.shop_address || 'Main City Road, Commercial Market, Rawalakot / Kotli, AJK'}">
            </div>

            <div style="display:grid;grid-template-columns:1fr 1fr;gap:12px;">
              <div class="form-group">
                <label class="form-label">Phone & WhatsApp Number</label>
                <input type="text" id="set-phone" class="form-input" value="${s.phone_number || s.phone || '+92 345 2294636'}">
              </div>
              <div class="form-group">
                <label class="form-label">Currency Symbol</label>
                <input type="text" id="set-currency" class="form-input" value="${s.currency_symbol || 'Rs.'}">
              </div>
            </div>

            <div style="display:grid;grid-template-columns:1fr 1fr;gap:12px;">
              <div class="form-group">
                <label class="form-label">Default Paper Size</label>
                <select id="set-paper-size" class="form-select">
                  <option value="58mm" ${s.default_paper_size === '58mm' ? 'selected' : ''}>58mm Thermal Receipt</option>
                  <option value="80mm" ${s.default_paper_size === '80mm' ? 'selected' : ''}>80mm Thermal Receipt (Standard)</option>
                  <option value="A4" ${s.default_paper_size === 'A4' ? 'selected' : ''}>A4 Full Invoice</option>
                </select>
              </div>
              </div>

            <div class="form-group">
              <label class="form-label">Receipt Header Greeting</label>
              <textarea id="set-header" class="form-textarea" rows="2">${s.receipt_header || '⭐ FIVE STAR ⭐\nFAST FOOD & KASHMIRI BARFI'}</textarea>
            </div>

            <div class="form-group">
              <label class="form-label">Receipt Footer Message</label>
              <textarea id="set-footer" class="form-textarea" rows="2">${s.receipt_footer || 'Thank you for choosing Five Star! Freshly prepared with care.'}</textarea>
            </div>

            <div style="margin-top:16px;text-align:right;">
              <button type="submit" class="btn btn-primary" style="padding:10px 20px;">Save Business Settings</button>
            </div>
          </form>
          <div id="payment-qr-settings"></div>
        </div>
      `;

      // Settings Form Submit
      renderPaymentQrSettings(document.getElementById('payment-qr-settings'));

      document.getElementById('settings-form').addEventListener('submit', async (e) => {
        e.preventDefault();
        const payload = {
          shop_name: document.getElementById('set-shop-name').value.trim(),
          shop_address: document.getElementById('set-shop-address').value.trim(),
          phone_number: document.getElementById('set-phone').value.trim(),
          currency_symbol: document.getElementById('set-currency').value.trim(),
          default_paper_size: document.getElementById('set-paper-size').value,
                    receipt_header: document.getElementById('set-header').value.trim(),
          receipt_footer: document.getElementById('set-footer').value.trim()
        };

        try {
          await API.settings.save(payload);
          await loadSettings();
          showToast('Settings saved successfully', 'success');
        } catch (err) {
          showToast(err.message, 'error');
        }
      });
    } catch (err) {
      container.innerHTML = `<div style="color:red;padding:20px;">Failed to load settings: ${err.message}</div>`;
    }
  }

  return {
    init,
    navigateTo
  };
})();

if (document.readyState === 'loading') {
  document.addEventListener('DOMContentLoaded', () => {
    App.init();
  });
} else {
  App.init();
}
