// Core shared module. Auth, routing, socket, modals, helpers, settings.

const socket = io({
  auth: {
    token: localStorage.getItem('token')
  }
});
let currentUser = null;
let currentDeptKey = null;
let currentDeptName = null;
let systemSettings = {
  hospitalName: 'Sally Mugabe Central Hospital',
  hospitalSubtitle: 'Department Dashboard',
  contactPhone: '',
  contactAddress: '',
};

function token() { return localStorage.getItem('token'); }

const DEPT_MAP = {
  'Statistics': { key: 'stats', fragment: 'portals/stats.html', script: 'js/stats.js', url: '/stats' },
  'Transport' : { key: 'transport', fragment: 'portals/transport.html', script: 'js/transport.js', url: '/transport' },
  'Biomedical Equipment': { key: 'biomedical', fragment: 'portals/biomedical.html', script: 'js/biomedical.js', url: '/biomedical' },
  'Health Information': { key: 'healthinfo', fragment: 'portals/healthinfo.html', script: 'js/healthinfo.js', url: '/healthinfo' },
  'School of Nursing':   { key: 'schools', fragment: 'portals/schools.html', script: 'js/schools.js', url: '/son' },
  'School of Midwifery': { key: 'schools', fragment: 'portals/schools.html', script: 'js/schools.js', url: '/som' },
  Mortuary: { key: 'mortuary', fragment: 'portals/mortuary.html', script: 'js/mortuary.js', url: '/mortuary' },
  Laundry: { key: 'laundry', fragment: 'portals/laundry.html', script: 'js/laundry.js', url: '/laundry' },
  Catering: { key: 'catering', fragment: 'portals/catering.html', script: 'js/catering.js', url: '/catering' },
  Radiography: { key: 'radiography', fragment: 'portals/radiography.html', script: 'js/radiography.js', url: '/radiography' },
  Security:    { key: 'security', fragment: 'portals/security.html',    script: 'js/security.js',    url: '/security' },
  Medical: { key: 'medical', fragment: 'portals/medical.html', script: 'js/medical.js', url: '/medical' },
  Nurses:      { key: 'nurses',   fragment: 'portals/nurses.html',      script: 'js/nurses.js',      url: '/nurses' },
  IT:          { key: 'it',       fragment: 'portals/it.html',          script: 'js/it.js',          url: '/it' },
  Procurement: { key: 'proc',     fragment: 'portals/procurement.html', script: 'js/procurement.js', url: '/procurement' },
  Stores:      { key: 'stores',   fragment: 'portals/stores.html',      script: 'js/stores.js',      url: '/stores' },
  HR:          { key: 'hr',       fragment: 'portals/hr.html',          script: 'js/hr.js',          url: '/hr' },
  Accounts:    { key: 'accounts', fragment: 'portals/accounts.html',    script: 'js/accounts.js',    url: '/accounts' },
  SuperAdmin:  { key: 'super',    fragment: 'portals/superadmin.html',  script: 'js/superadmin.js',  url: '/admin' },
};

const URL_TO_DEPT = {
  '/dashboard': null,
  '/portal': null,
  '/login': null,
  '/stats': 'Statistics',
  '/transport': 'Transport',
  '/healthinfo': 'Health Information',
  '/biomedical': 'Biomedical Equipment',
  '/son': 'School of Nursing',
  '/som': 'School of Midwifery',
  '/mortuary': 'Mortuary',
  '/laundry': 'Laundry',
  '/catering': 'Catering',
  '/radiography': 'Radiography',
  '/security': 'Security',
  '/medical': 'Medical',
  '/nurses': 'Nurses',
  '/it': 'IT',
  '/procurement': 'Procurement',
  '/stores': 'Stores',
  '/hr': 'HR',
  '/accounts': 'Accounts',
  '/admin': 'SuperAdmin',
};

// ============================================================
// SYSTEM SETTINGS
// ============================================================
async function loadSystemSettings() {
  try {
    const res = await fetch('/api/settings/public');
    if (!res.ok) return;
    const data = await res.json();
    systemSettings = {
      hospitalName: data.hospitalName || 'Sally Mugabe Central Hospital',
      hospitalSubtitle: data.hospitalSubtitle || 'Department Dashboard',
      contactPhone: data.contactPhone || '',
      contactAddress: data.contactAddress || '',
    };
    applySettingsToShell();
  } catch (e) {
    console.error('Failed to load settings:', e);
  }
}

function applySettingsToShell() {
  const title = document.getElementById('appTitle');
  const subtitle = document.getElementById('appSubtitle');
  if (title) title.textContent = systemSettings.hospitalName;
  if (subtitle) subtitle.textContent = systemSettings.hospitalSubtitle;
  document.title = systemSettings.hospitalName + ' - Dashboard';
}

// ============================================================
// URL SYNC
// ============================================================
function setURL(path, replace = false) {
  try {
    if (replace) {
      window.history.replaceState({}, '', path);
    } else {
      window.history.pushState({}, '', path);
    }
  } catch (e) {
    console.warn('Could not update URL:', e);
  }
}

function getDeptFromURL() {
  const path = window.location.pathname;
  return URL_TO_DEPT[path] || null;
}

// ============================================================
// NAVIGATION
// ============================================================
function goToDashboard() {
  window.location.href = '/portal';
}

// ============================================================
// AUTH
// ============================================================
async function login() {
  const dept = document.getElementById('department').value;
  const username = document.getElementById('username').value.trim();
  const password = document.getElementById('password').value;

  // Allow login without a department selected ONLY if they are the Super Admin
  const isSuperAdminAttempt = username.toLowerCase() === 'admin' || !dept;

  if (!username || !password) {
    return showLoginError('Username and password required');
  }

  if (!isSuperAdminAttempt && !dept) {
    return showLoginError('Please select a department');
  }

  try {
    const res = await fetch('/api/auth/login', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ username, password, department: dept }),
    });
    const data = await res.json();
    if (!res.ok) throw new Error(data.error || 'Login failed');

    localStorage.setItem('token', data.token);
    currentUser = data.user;
    currentDeptName = data.user.department;
    currentDeptKey = DEPT_MAP[currentDeptName]?.key;

    await loadPortal(currentDeptName);
  } catch (e) {
    showLoginError(e.message);
  }
}

function updateLoginButton() {
  const dept = document.getElementById('department').value;
  const username = document.getElementById('username').value.trim();
  const btn = document.getElementById('loginBtn');
  
  // Enable button if a department is selected OR if the username is "Admin"
  if (btn) {
    btn.disabled = !dept && username.toLowerCase() !== 'admin';
  }
}

function showLoginError(msg) {
  const el = document.getElementById('loginError');
  el.textContent = msg;
  el.style.display = 'block';
}

let _portalLoadInFlight = false;

async function loadPortal(deptName) {
  if (_portalLoadInFlight) return;
  _portalLoadInFlight = true;

  const dept = DEPT_MAP[deptName];
  if (!dept) {
    _portalLoadInFlight = false;
    return showLoginError('Unknown department. Portal not yet implemented.');
  }

  try {
    const htmlRes = await fetch(dept.fragment, { cache: 'no-store' });
    if (!htmlRes.ok) throw new Error('Could not load ' + dept.fragment);
    const html = await htmlRes.text();
    
    const container = document.getElementById('portalContainer');
    container.innerHTML = ''; 
    container.innerHTML = html;

    await loadScript(dept.script);
    await loadScript('js/projects.js');

    document.getElementById('login').style.display = 'none';

    const userWrap = document.getElementById('headerUser');
    userWrap.style.display = 'inline-flex';
    document.getElementById('headerUserLabel').textContent =
      currentUser.fullName + ' (' + currentDeptName + ')';

    const btnOwnPwd = document.getElementById('btnOwnPwd');
    const btnBackHome = document.getElementById('btnBackHome');
    const btnDashboard = document.getElementById('btnDashboard');

    if (currentDeptName === 'SuperAdmin') {
      btnOwnPwd.style.display = 'none';
      btnBackHome.style.display = 'inline-block';
      if (btnDashboard) btnDashboard.style.display = 'none';
    } else {
      btnOwnPwd.style.display = 'inline-block';
      btnBackHome.style.display = 'none';
      if (btnDashboard) btnDashboard.style.display = 'inline-block';
    }

    setURL(dept.url);

    const initFn = window['init_' + dept.key];
    if (typeof initFn === 'function') await initFn();

    if (typeof window.init_projects === 'function') {
      await window.init_projects();
    }
  } catch (e) {
    showLoginError(e.message);
  } finally {
    _portalLoadInFlight = false;
  }
}

function loadScript(src) {
  return new Promise((resolve, reject) => {
    if (document.querySelector('script[src="' + src + '"]')) return resolve();
    const s = document.createElement('script');
    s.src = src;
    s.onload = resolve;
    s.onerror = () => reject(new Error('Failed to load ' + src));
    document.body.appendChild(s);
  });
}

function logout() {
  localStorage.removeItem('token');
  window.location.href = '/dashboard';
}

// ============================================================
// SUPER ADMIN
// ============================================================
async function openPortalAsSuperAdmin(deptName) {
  currentDeptName = deptName;
  currentDeptKey = DEPT_MAP[deptName]?.key;

  await loadPortal(deptName);

  document.getElementById('headerUserLabel').textContent =
    'Super Admin (acting as ' + deptName + ')';
}

function backToSuperAdminHome() {
  window.location.href = '/portal';
}

// ============================================================
// OWN PASSWORD MODAL
// ============================================================
function openOwnPasswordModal() {
  if (currentDeptName === 'SuperAdmin') {
    alert('Super Admin password is managed in server configuration.');
    return;
  }
  document.getElementById('ownPwdModal').classList.add('active');
  document.getElementById('modalBackdrop').classList.add('active');
  document.getElementById('ownCurrentPwd').value = '';
  document.getElementById('ownNewPwd').value = '';
  document.getElementById('ownPwdMessage').innerHTML = '';
}

function closeOwnPasswordModal() {
  document.getElementById('ownPwdModal').classList.remove('active');
  document.getElementById('modalBackdrop').classList.remove('active');
}

function closeAllModals() {
  document.querySelectorAll('.modal').forEach(m => m.classList.remove('active'));
  document.getElementById('modalBackdrop').classList.remove('active');
}

async function changeOwnPassword() {
  const currentPassword = document.getElementById('ownCurrentPwd').value;
  const newPassword = document.getElementById('ownNewPwd').value;
  const msg = document.getElementById('ownPwdMessage');

  if (!currentPassword || !newPassword) {
    msg.innerHTML = '<div class="error">Both fields required</div>';
    return;
  }
  if (newPassword.length < 6) {
    msg.innerHTML = '<div class="error">Minimum 6 characters</div>';
    return;
  }

  try {
    const res = await fetch('/api/auth/change-password', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + token() },
      body: JSON.stringify({ currentPassword, newPassword }),
    });
    const data = await res.json();
    if (!res.ok) throw new Error(data.error || 'Failed');
    msg.innerHTML = '<div class="success">Password updated</div>';
    setTimeout(closeOwnPasswordModal, 1200);
  } catch (e) {
    msg.innerHTML = '<div class="error">' + e.message + '</div>';
  }
}

// ============================================================
// SYSTEM SETTINGS MODAL
// ============================================================
async function openSettingsModal() {
  if (currentDeptName !== 'SuperAdmin') return;

  document.getElementById('settingsModal').classList.add('active');
  document.getElementById('modalBackdrop').classList.add('active');
  document.getElementById('settingsMessage').innerHTML = '';

  try {
    const res = await fetch('/api/settings/admin', {
      headers: { Authorization: 'Bearer ' + token() },
    });
    if (!res.ok) throw new Error('Failed to load settings');
    const data = await res.json();

    document.getElementById('settingsHospitalName').value = data.hospital_name || '';
    document.getElementById('settingsSubtitle').value = data.hospital_subtitle || '';
    document.getElementById('settingsPhone').value = data.contact_phone || '';
    document.getElementById('settingsAddress').value = data.contact_address || '';
  } catch (e) {
    document.getElementById('settingsMessage').innerHTML = '<div class="error">' + e.message + '</div>';
  }
}

function closeSettingsModal() {
  document.getElementById('settingsModal').classList.remove('active');
  document.getElementById('modalBackdrop').classList.remove('active');
}

async function saveSystemSettings() {
  const msg = document.getElementById('settingsMessage');
  const payload = {
    hospital_name: document.getElementById('settingsHospitalName').value.trim(),
    hospital_subtitle: document.getElementById('settingsSubtitle').value.trim(),
    contact_phone: document.getElementById('settingsPhone').value.trim(),
    contact_address: document.getElementById('settingsAddress').value.trim(),
  };

  if (!payload.hospital_name) {
    msg.innerHTML = '<div class="error">Hospital name is required</div>';
    return;
  }

  try {
    const res = await fetch('/api/settings/admin', {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + token() },
      body: JSON.stringify(payload),
    });
    const data = await res.json();
    if (!res.ok) throw new Error(data.error || 'Failed');

    systemSettings.hospitalName = payload.hospital_name;
    systemSettings.hospitalSubtitle = payload.hospital_subtitle;
    systemSettings.contactPhone = payload.contact_phone;
    systemSettings.contactAddress = payload.contact_address;
    applySettingsToShell();

    msg.innerHTML = '<div class="success">Settings saved</div>';
    setTimeout(closeSettingsModal, 1000);
  } catch (e) {
    msg.innerHTML = '<div class="error">' + e.message + '</div>';
  }
}

// ============================================================
// SHARED HELPERS
// ============================================================
function statusBadge(status) {
  const map = {
    pending: 'badge-pending',
    approved: 'badge-approved',
    rejected: 'badge-rejected',
    awaiting_quotation: 'badge-awaiting_quotation',
    ordered: 'badge-ordered',
    received: 'badge-received',
    in_storage: 'badge-received',
  };
  const cls = map[status] || 'badge-pending';
  return '<span class="badge ' + cls + '">' + String(status).toUpperCase().replace('_', ' ') + '</span>';
}

function escapeHtml(s) {
  return String(s == null ? '' : s).replace(/[&<>"']/g, c =>
    ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}

function fmtDate(d) {
  if (!d) return '-';
  return new Date(d).toLocaleDateString('en-GB');
}

function fmtDateTime(d) {
  if (!d) return '-';
  return new Date(d).toLocaleString('en-GB');
}

function toInputDate(d) {
  const dt = d instanceof Date ? d : new Date(d);
  const yyyy = dt.getFullYear();
  const mm = String(dt.getMonth() + 1).padStart(2, '0');
  const dd = String(dt.getDate()).padStart(2, '0');
  return yyyy + '-' + mm + '-' + dd;
}

// ============================================================
// PRINT HELPERS
// ============================================================
function printContent(html) {
  const area = document.getElementById('printArea');
  if (!area) { console.error('printArea element not found'); return; }
  area.innerHTML = html;
  setTimeout(() => {
    window.print();
    window.addEventListener('afterprint', function clear() {
      window.removeEventListener('afterprint', clear);
      area.innerHTML = '';
    });
  }, 200);
}

// ============================================================
// SOCKET DISPATCH
// ============================================================
function _dispatch(event, handler) {
  socket.on(event, (p) => {
    if (!token()) return;
    handler(p);
  });
}
_dispatch('biomedical:updated', (p) => window.onBiomedicalUpdated?.(p));
_dispatch('healthinfo:updated', (p) => window.onHealthInfoUpdated?.(p));
_dispatch('schools:updated', (p) => window.onSchoolsUpdated?.(p));
_dispatch('mortuary:updated', (p) => window.onMortuaryUpdated?.(p));
_dispatch('laundry:updated', (p) => window.onLaundryUpdated?.(p));
_dispatch('catering:updated', (p) => window.onCateringUpdated?.(p));
_dispatch('radiography:updated', (p) => window.onRadiographyUpdated?.(p));
_dispatch('patient:updated',       (p) => window.onPatientUpdated?.(p));
_dispatch('patient:created',       (p) => window.onPatientCreated?.(p));
_dispatch('order:updated',         (p) => window.onOrderUpdated?.(p));
_dispatch('order:created',         (p) => window.onOrderCreated?.(p));
_dispatch('inventory:updated',     (p) => window.onInventoryUpdated?.(p));
_dispatch('employee:updated',      (p) => window.onEmployeeUpdated?.(p));
_dispatch('establishment:updated', (p) => window.onEstablishmentUpdated?.(p));
_dispatch('disciplinary:created',  (p) => window.onDisciplinaryUpdated?.(p));
_dispatch('disciplinary:updated',  (p) => window.onDisciplinaryUpdated?.(p));
_dispatch('project:created',       (p) => window.onProjectUpdated?.(p));
_dispatch('project:updated',       (p) => window.onProjectUpdated?.(p));
_dispatch('project:deleted',       (p) => window.onProjectUpdated?.(p));

// ============================================================
// AUTO-LOGIN FROM URL
// ============================================================
async function tryAutoLogin() {
  const t = token();
  if (!t) return false;

  try {
    const res = await fetch('/api/auth/me', {
      headers: { Authorization: 'Bearer ' + t },
    });
    if (!res.ok) return false;
    const user = await res.json();
    currentUser = user;
    currentDeptName = user.department;
    currentDeptKey = DEPT_MAP[currentDeptName]?.key;
    return true;
  } catch (e) {
    return false;
  }
}

// ============================================================
// INIT
// ============================================================
document.addEventListener('DOMContentLoaded', async () => {
  loadSystemSettings();
  updateLoginButton();

  const pwd = document.getElementById('password');
  if (pwd) {
    pwd.addEventListener('keydown', (e) => {
      if (e.key === 'Enter') {
        e.preventDefault();
        login();
      }
    });
  }

  const urlDept = getDeptFromURL();
  if (urlDept) {
    const ok = await tryAutoLogin();
    if (ok) {
      const targetDept = (urlDept === currentUser.department || currentUser.department === 'SuperAdmin')
        ? urlDept
        : currentUser.department;
      await loadPortal(targetDept);
    }
  }
});

// ============================================================
// PWA INSTALLATION
// ============================================================
let deferredPrompt;

window.addEventListener('beforeinstallprompt', (e) => {
  e.preventDefault();
  deferredPrompt = e;
});

async function installApp() {
  if (deferredPrompt) {
    deferredPrompt.prompt();
    const { outcome } = await deferredPrompt.userChoice;
    console.log(`User response to the install prompt: ${outcome}`);
    deferredPrompt = null;
  } else {
    document.getElementById('installModal').classList.add('active');
  }
}

// ============================================================
// GLOBAL AUTO-WRAPPER FOR TABLES (CAP AT 9 ROWS)
// ============================================================
function applySmartTableScroll() {
  document.querySelectorAll('table.data-table').forEach(table => {
    if (table.parentElement.classList.contains('smart-table-wrap')) return;

    const wrapper = document.createElement('div');
    wrapper.className = 'smart-table-wrap';
    wrapper.style.maxHeight = '300px';
    wrapper.style.overflowY = 'auto';
    wrapper.style.position = 'relative';
    wrapper.style.border = '1.5px solid var(--border-soft)';
    wrapper.style.borderRadius = 'var(--radius-sm)';
    wrapper.style.marginBottom = '12px';

    table.parentNode.insertBefore(wrapper, table);
    wrapper.appendChild(table);

    const thead = table.querySelector('thead');
    if (thead) {
      thead.style.position = 'sticky';
      thead.style.top = '0';
      thead.style.zIndex = '10';
      thead.querySelectorAll('th').forEach(th => {
        th.style.background = 'var(--surface-alt)';
        th.style.boxShadow = '0 1px 0 var(--border)';
      });
    }
  });
}

const observer = new MutationObserver(() => {
  applySmartTableScroll();
});
observer.observe(document.body, { childList: true, subtree: true });

// ============================================================
// GLOBAL THEME TOGGLE
// ============================================================
function applyTheme(theme) {
  document.documentElement.setAttribute('data-theme', theme);
  localStorage.setItem('mushamumwe_theme', theme);
  
  const btn = document.getElementById('themeToggleBtn');
  if (btn) {
    btn.textContent = theme === 'light' ? '🌙 Dark' : '☀️ Light';
  }
}

function toggleTheme() {
  const current = document.documentElement.getAttribute('data-theme') || 'light';
  const next = current === 'light' ? 'dark' : 'light';
  applyTheme(next);
}

(function initTheme() {
  const saved = localStorage.getItem('mushamumwe_theme') || 'light';
  applyTheme(saved);
})();

let _idleTimer;
function _resetIdleTimer() {
  clearTimeout(_idleTimer);
  if (!localStorage.getItem('token')) return;
  _idleTimer = setTimeout(() => {
    if (localStorage.getItem('token')) {
      localStorage.removeItem('token');
      alert('Session expired due to inactivity. Please log in again.');
      window.location.href = '/login';
    }
  }, 30 * 60 * 1000);
}
['mousemove', 'keydown', 'click', 'scroll', 'touchstart'].forEach(evt =>
  document.addEventListener(evt, _resetIdleTimer, { passive: true })
);
_resetIdleTimer();
