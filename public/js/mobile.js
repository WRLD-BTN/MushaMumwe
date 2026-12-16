// Phone view for the live board: bundles the long page into five tabs.
// Does nothing on wider screens, so the laptop view is untouched.
(function () {
  var MQ = window.matchMedia('(max-width: 768px)');

  var ICONS = {
    home: '<path d="M3 11l9-8 9 8"/><path d="M5 10v10h14V10"/>',
    clinical: '<path d="M3 12h4l2-6 4 12 2-6h6"/>',
    admin: '<rect x="3" y="7" width="18" height="13" rx="2"/><path d="M9 7V5a2 2 0 0 1 2-2h2a2 2 0 0 1 2 2v2"/>',
    ops: '<rect x="3" y="3" width="7" height="7" rx="1"/><rect x="14" y="3" width="7" height="7" rx="1"/><rect x="3" y="14" width="7" height="7" rx="1"/><rect x="14" y="14" width="7" height="7" rx="1"/>',
    live: '<circle cx="12" cy="12" r="2"/><path d="M16.2 7.8a6 6 0 0 1 0 8.4"/><path d="M7.8 16.2a6 6 0 0 1 0-8.4"/>',
  };

  // Each tab is found by an element id that lives inside its sections.
  var TABS = [
    { id: 'home',     label: 'Home',     anchors: ['morningBriefCard', 'statPatients', 'countAdmitted', 'attentionList'] },
    { id: 'clinical', label: 'Clinical', anchors: ['clinicalAdmitted'] },
    { id: 'admin',    label: 'Admin',    anchors: ['finUsdNet', 'estTotal', 'discTotal'] },
    { id: 'ops',      label: 'Ops',      anchors: ['projTotal', 'invTotal', 'itTotalUsers', 'categoryView'] },
    { id: 'live',     label: 'Live',     anchors: ['activityFeed'] },
  ];

  // The top-level block (direct child of body) that contains el.
  function section(el) {
    while (el && el.parentElement !== document.body) el = el.parentElement;
    return el;
  }

  TABS.forEach(function (t) {
    t.anchors.forEach(function (id) {
      var el = document.getElementById(id);
      var s = el && section(el);
      if (s) s.setAttribute('data-mgroup', t.id);
    });
  });

  // The period selector is shared by the Clinical and Admin tabs.
  var firstPeriodBtn = document.querySelector('.range-btn-period');
  var periodSection = firstPeriodBtn && section(firstPeriodBtn);
  if (periodSection) periodSection.setAttribute('data-mgroup', 'period');

  // ---- tab bar (hidden until the phone layout is active) ----
  var nav = document.createElement('nav');
  nav.id = 'mTabs';
  nav.hidden = true;
  nav.setAttribute('aria-label', 'Board sections');
  nav.innerHTML = TABS.map(function (t) {
    return '<button type="button" data-tab="' + t.id + '">' +
      '<span class="m-ico"><svg viewBox="0 0 24 24" aria-hidden="true">' + ICONS[t.id] + '</svg></span>' +
      '<span>' + t.label + '</span>' +
      (t.id === 'home' ? '<i class="m-badge" id="mBadge"></i>' : '') +
      '</button>';
  }).join('');
  document.body.appendChild(nav);

  function current() {
    try {
      var saved = sessionStorage.getItem('mm_tab');
      if (saved && TABS.some(function (t) { return t.id === saved; })) return saved;
    } catch (e) { /* storage blocked */ }
    return 'home';
  }

  function setTab(id, scrollTop) {
    document.body.setAttribute('data-mtab', id);
    Array.prototype.forEach.call(nav.querySelectorAll('button'), function (b) {
      b.classList.toggle('active', b.getAttribute('data-tab') === id);
    });
    try { sessionStorage.setItem('mm_tab', id); } catch (e) { /* storage blocked */ }
    if (scrollTop !== false) window.scrollTo(0, 0);
  }

  nav.addEventListener('click', function (e) {
    var btn = e.target.closest ? e.target.closest('button[data-tab]') : null;
    if (btn) setTab(btn.getAttribute('data-tab'));
  });

  // Red badge on Home when there are alerts.
  var alertsEl = document.getElementById('statAlerts');
  var badge = document.getElementById('mBadge');
  function paintBadge() {
    if (!alertsEl || !badge) return;
    var n = parseInt(alertsEl.textContent, 10);
    badge.textContent = n > 99 ? '99+' : String(n || '');
    badge.classList.toggle('on', n > 0);
  }
  if (alertsEl && window.MutationObserver) {
    new MutationObserver(paintBadge).observe(alertsEl, { childList: true, characterData: true, subtree: true });
  }
  paintBadge();

  // Browser chrome colour on phones only.
  function paintChrome() {
    var meta = document.querySelector('meta[name="theme-color"]');
    if (!MQ.matches) { if (meta) meta.parentNode.removeChild(meta); return; }
    if (!meta) {
      meta = document.createElement('meta');
      meta.name = 'theme-color';
      document.head.appendChild(meta);
    }
    meta.content = document.documentElement.getAttribute('data-theme') === 'dark' ? '#022c22' : '#065f46';
  }
  if (window.MutationObserver) {
    new MutationObserver(paintChrome).observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme'] });
  }

  function apply() {
    if (MQ.matches) {
      nav.hidden = false;
      setTab(current(), false);
    } else {
      nav.hidden = true;
      document.body.removeAttribute('data-mtab');
    }
    paintChrome();
  }

  if (MQ.addEventListener) MQ.addEventListener('change', apply);
  else if (MQ.addListener) MQ.addListener(apply);
  apply();
})();
