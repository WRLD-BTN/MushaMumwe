// ============================================================
// Sally Mugabe Central Hospital - Live Board
// ============================================================

let allDepartments = [];
let currentCategory = null;
let currentPeriod = 'today';

// ============================================================
// THEME
// ============================================================
function initTheme() {
  const saved = localStorage.getItem("mushamumwe_theme") || "light";
  applyTheme(saved);
}

function toggleTheme() {
  const current = document.documentElement.getAttribute("data-theme") || "light";
  const next = current === "light" ? "dark" : "light";
  applyTheme(next);
  localStorage.setItem("mushamumwe_theme", next);
}

function applyTheme(theme) {
  document.documentElement.setAttribute("data-theme", theme);
  const icon = document.getElementById("themeIcon");
  const iconMobile = document.getElementById("themeIconMobile");
  if (icon) icon.textContent = theme === "light" ? "DARK" : "LIGHT";
  if (iconMobile) iconMobile.textContent = theme === "light" ? "DARK MODE" : "LIGHT MODE";
}

// ============================================================
// UTILITIES
// ============================================================
function escapeHtml(s) {
  return String(s == null ? "" : s).replace(/[&<>"']/g, c =>
    ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
}

function fmtTime(iso) {
  return new Date(iso).toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit" });
}

function tickClock() {
  const clock = document.getElementById("clock");
  if (clock) clock.textContent = new Date().toLocaleTimeString("en-GB");
}

function setLoading(ids, isLoading) {
  ids.forEach(id => {
    const el = document.getElementById(id);
    if (!el) return;
    if (isLoading) {
      el.style.transition = 'opacity 0.3s ease';
      el.style.opacity = '0.4';
    } else {
      el.style.opacity = '1';
    }
  });
}

// Sends the staff token when there is one. No token = public view.
function authHeaders() {
  const token = localStorage.getItem('token') || '';
  return token ? { Authorization: 'Bearer ' + token } : {};
}

function api(url) {
  return fetch(url, { headers: authHeaders() });
}

function lockCards(ids) {
  ids.forEach(id => {
    const el = document.getElementById(id);
    if (el) el.textContent = '—';
  });
}

// ============================================================
// PERIOD SELECTOR
// ============================================================
function setPeriod(period) {
  currentPeriod = period;

  document.querySelectorAll('.range-btn-period').forEach(btn => {
    const isActive = btn.dataset.period === period;
    btn.style.background = isActive ? 'var(--primary)' : 'var(--board-surface-2)';
    btn.style.color = isActive ? 'white' : 'var(--board-muted)';
    btn.style.borderColor = isActive ? 'var(--primary)' : 'var(--board-line)';
    btn.classList.toggle('active', isActive);
  });

  setLoading([
    'clinicalAdmitted', 'clinicalDischarged', 'clinicalDeceased',
    'finUsdNet', 'finZwgNet', 'finTxnCount',
    'estTotal', 'estTransfers', 'estRetirements', 'estResignations',
    'discTotal', 'discOpen', 'discInvestigation', 'discResolved', 'discDismissed', 'disc30d'
  ], true);

  refreshAll();
}

// ============================================================
// CONNECTION INFO
// ============================================================
function setConnectionInfo() {
  const host = window.location.host;
  const apiTarget = document.getElementById("apiTarget");
  const apiTargetMobile = document.getElementById("apiTargetMobile");
  if (apiTarget) apiTarget.textContent = host;
  if (apiTargetMobile) apiTargetMobile.textContent = host;
}

// ============================================================
// MORNING BRIEF (COLOURED)
// ============================================================
async function loadMorningBrief() {
  try {
    const res = await api("/api/dashboard/morning-brief");
    if (!res.ok) return;
    const data = await res.json();

    const card = document.getElementById("morningBriefCard");
    const text = document.getElementById("morningBriefText");
    const ts = document.getElementById("briefTimestamp");

    if (card) card.style.display = "block";

    if (ts && data.generatedAt) {
      const t = new Date(data.generatedAt);
      const hh = String(t.getHours()).padStart(2, '0');
      const mm = String(t.getMinutes()).padStart(2, '0');
      ts.textContent = hh + ":" + mm;
    }

    if (!text) return;

    if (typeof data === 'string' || !data.projects) {
      text.textContent = data.brief || "No operational alerts for today.";
      return;
    }

    let html = '';

    if (data.projects && data.projects.total > 0) {
      html += '<span class="brief-stat critical">' + data.projects.total + '</span> blocked projects ';
      if (data.projects.critical > 0) {
        html += '(<span class="brief-stat critical">' + data.projects.critical + '</span> critical, >14 days). ';
      } else {
        html += '. ';
      }
    } else {
      html += 'No blocked projects. ';
    }

    if (data.tenders && data.tenders.stalled > 0) {
      html += '<span class="brief-stat warning">' + data.tenders.stalled + '</span> stalled tenders. ';
    }

    if (data.deaths > 0) {
      html += '<span class="brief-stat critical">' + data.deaths + '</span> deaths this week. ';
    }

    if (data.icu && data.icu.occupancy >= 100) {
      html += 'ICU at <span class="brief-stat critical">' + data.icu.occupancy + '%</span> occupancy. ';
    } else if (data.icu && data.icu.occupancy > 0) {
      html += 'ICU at <span class="brief-stat success">' + data.icu.occupancy + '%</span> occupancy. ';
    }

    if (data.approvals && data.approvals > 0) {
      html += 'Procurement has <span class="brief-stat warning">' + data.approvals + '</span> approvals pending. ';
    }

    html += 'No departments offline.';

    text.innerHTML = html;

  } catch (e) {
    console.error("Failed to load morning brief:", e);
  }
}

// ============================================================
// LOAD SETTINGS
// ============================================================
async function loadBoardSettings() {
  try {
    const res = await fetch("/api/settings/public");
    if (!res.ok) return;
    const data = await res.json();
    const title = document.getElementById("boardTitle");
    if (title) title.textContent = (data.hospitalName || "Hospital").toUpperCase();
    document.title = (data.hospitalName || "Hospital") + " - Command Center";
  } catch (e) { console.error(e); }
}

// ============================================================
// DISTRIBUTION - all-time, never period-filtered
// ============================================================
async function loadDistribution() {
  try {
    const res = await fetch("/api/dashboard/distribution");
    if (!res.ok) return;
    const data = await res.json();

    const total = data.total || (data.admitted + data.treatment + data.discharged + data.deceased);
    const pct = (n) => total > 0 ? ((n / total) * 100).toFixed(0) + '%' : '0%';

    document.getElementById("countAdmitted").textContent = data.admitted;
    document.getElementById("countTreatment").textContent = data.treatment;
    document.getElementById("countDischarged").textContent = data.discharged;
    document.getElementById("countDeceased").textContent = data.deceased;
    document.getElementById("pctAdmitted").textContent = pct(data.admitted);
    document.getElementById("pctTreatment").textContent = pct(data.treatment);
    document.getElementById("pctDischarged").textContent = pct(data.discharged);
    document.getElementById("pctDeceased").textContent = pct(data.deceased);
  } catch (e) { console.error("Failed to load distribution:", e); }
}

// ============================================================
// TOP STATS
// ============================================================
async function loadStats() {
  try {
    const res = await fetch("/api/dashboard/stats?period=" + currentPeriod);
    if (!res.ok) return;
    const data = await res.json();

    document.getElementById("statPatients").textContent = data.patients.current;
    const pTrend = data.patients.trend;
    const pTrendEl = document.getElementById("statPatientsTrend");
    if (pTrend > 0) {
      pTrendEl.innerHTML = '<span style="color: #dc2626;">+ ' + pTrend + ' vs previous</span>';
    } else if (pTrend < 0) {
      pTrendEl.innerHTML = '<span style="color: #16a34a;">' + pTrend + ' vs previous</span>';
    } else {
      pTrendEl.innerHTML = '<span style="color: var(--board-muted);">stable</span>';
    }

    document.getElementById("statEmployees").textContent = data.employees.active;
    document.getElementById("statEmployeesTrend").innerHTML = '<span style="color: var(--board-muted);">currently active</span>';

    document.getElementById("statTenders").textContent = data.tenders.current;
    document.getElementById("statTendersTrend").innerHTML = '<span style="color: var(--board-muted);">awaiting action</span>';

    document.getElementById("statAlerts").textContent = data.alerts;
    const ab = data.alertBreakdown;
    document.getElementById("statAlertsBreakdown").textContent =
      'Files ' + ab.files +
      ' | Projects ' + ab.projects +
      ' | Tenders ' + ab.tenders +
      ' | Equipment ' + ab.equipment +
      ' | Incidents ' + ab.incidents +
      ' | No target ' + ab.no_target;

    document.getElementById("syncText").textContent = "SYNCED";
  } catch (e) {
    document.getElementById("syncText").textContent = "OFFLINE";
    console.error("Failed to load stats:", e);
  }
}

// ============================================================
// CLINICAL OUTCOMES
// ============================================================
async function loadClinicalOutcomes() {
  try {
    const res = await fetch("/api/dashboard/clinical-outcomes?period=" + currentPeriod);
    if (!res.ok) return;
    const data = await res.json();

    const setTrend = (id, trend, invertGood) => {
      const el = document.getElementById(id);
      if (!el) return;
      if (trend > 0) {
        const color = invertGood ? '#dc2626' : '#16a34a';
        el.innerHTML = '<span style="color: ' + color + ';">+ ' + trend + '</span>';
      } else if (trend < 0) {
        const color = invertGood ? '#16a34a' : '#dc2626';
        el.innerHTML = '<span style="color: ' + color + ';">' + trend + '</span>';
      } else {
        el.innerHTML = '<span style="color: var(--board-muted);">&mdash;</span>';
      }
    };

    document.getElementById("clinicalAdmitted").textContent = data.admitted.current;
    document.getElementById("clinicalDischarged").textContent = data.discharged.current;
    document.getElementById("clinicalDeceased").textContent = data.deceased.current;

    setTrend('trendAdmitted', data.admitted.trend, false);
    setTrend('trendDischarged', data.discharged.trend, false);
    setTrend('trendDeceased', data.deceased.trend, true);
  } catch (e) {
    console.error("Failed to load clinical outcomes:", e);
  } finally {
    setLoading(['clinicalAdmitted', 'clinicalDischarged', 'clinicalDeceased'], false);
  }
}

// ============================================================
// ATTENTION REQUIRED
// ============================================================
async function loadAttention() {
  try {
    const res = await fetch("/api/dashboard/alerts");
    if (!res.ok) return;
    const alerts = await res.json();

    const el = document.getElementById("attentionList");
    const items = [];

    if (alerts.files > 0) {
      items.push({
        severity: alerts.files > 2 ? 'critical' : 'warning',
        count: alerts.files,
        text: alerts.files + ' patient file' + (alerts.files > 1 ? 's' : '') + ' overdue >5 days',
        breakdown: 'alerts-files',
      });
    }

    if (alerts.projects > 0) {
      items.push({
        severity: 'warning',
        count: alerts.projects,
        text: alerts.projects + ' project' + (alerts.projects > 1 ? 's' : '') + ' need attention (blocked or stale)',
        breakdown: 'projects-attention',
      });
    }

    if (alerts.equipment > 0) {
      items.push({
        severity: 'critical',
        count: alerts.equipment,
        text: alerts.equipment + ' equipment out of order',
        breakdown: 'equipment-out-of-order',
      });
    }

    if (alerts.incidents > 0) {
      items.push({
        severity: 'critical',
        count: alerts.incidents,
        text: alerts.incidents + ' open security incident' + (alerts.incidents > 1 ? 's' : ''),
        breakdown: 'alerts-incidents',
      });
    }

    if (alerts.tenders > 0) {
      items.push({
        severity: 'warning',
        count: alerts.tenders,
        text: alerts.tenders + ' tender' + (alerts.tenders > 1 ? 's' : '') + ' stalled >14 days',
        breakdown: 'tenders-stalled',
      });
    }

    if (alerts.no_target > 0) {
      items.push({
        severity: 'warning',
        count: alerts.no_target,
        text: alerts.no_target + ' department' + (alerts.no_target > 1 ? 's have' : ' has') + ' no headcount target set',
        breakdown: 'departments-without-targets',
      });
    }

    window._attentionItems = items;

    if (items.length === 0) {
      el.innerHTML = '<p style="font-size: 14px; text-align: center; padding: 20px; color: #16a34a; font-weight: 700;">All systems normal</p>';
      return;
    }

    el.innerHTML = items.map((i, idx) => {
      return '<div class="attention-item ' + i.severity + '" data-item-index="' + idx + '" style="cursor: pointer;">' +
        '<span><span class="attention-dot ' + i.severity + '"></span>' + escapeHtml(i.text) + '</span>' +
        '<span class="attention-link">Drill down</span>' +
        '</div>';
    }).join('');

    el.querySelectorAll('[data-item-index]').forEach(row => {
      row.addEventListener('click', () => {
        const idx = parseInt(row.dataset.itemIndex);
        const item = items[idx];
        if (item && item.breakdown) {
          openBreakdown(item.breakdown, item.params || {});
        }
      });
    });
  } catch (e) {
    console.error("Failed to load attention:", e);
  }
}

// ============================================================
// ALERTS MODAL
// ============================================================
function openAlertsModal() {
  document.getElementById("alertsModal").classList.add("active");
  document.getElementById("alertsModalBackdrop").classList.add("active");

  const body = document.getElementById("alertsModalBody");
  const countEl = document.getElementById("alertsModalCount");
  const items = window._attentionItems || [];

  if (items.length === 0) {
    if (countEl) countEl.textContent = '';
    body.innerHTML = '<p class="muted" style="text-align:center; padding:20px;">No active alerts</p>';
    return;
  }

  const total = items.reduce((s, i) => s + (i.count || 0), 0);
  if (countEl) countEl.textContent = '(' + total + ' alerts)';

  const groups = [
    { key: 'critical', label: 'Critical' },
    { key: 'warning', label: 'Warning' },
  ];

  let html = '';
  groups.forEach(g => {
    const inGroup = items.map((i, idx) => ({ i, idx })).filter(x => x.i.severity === g.key);
    if (inGroup.length === 0) return;
    const groupTotal = inGroup.reduce((s, x) => s + (x.i.count || 0), 0);
    html += '<h4 style="font-size: 12px; font-weight: 800; text-transform: uppercase; letter-spacing: 0.6px; color: var(--board-muted); margin: 4px 0 8px 0;">' +
      g.label + ' (' + groupTotal + ')</h4>';
    html += inGroup.map(x => {
      return '<div class="breakdown-list-item ' + x.i.severity + '" data-item-index="' + x.idx + '" style="cursor:pointer;">' +
        '<span class="breakdown-list-label">' + escapeHtml(x.i.text) + '</span>' +
        '<span class="breakdown-list-value">View</span>' +
        '</div>';
    }).join('');
  });

  body.innerHTML = html;

  body.querySelectorAll('[data-item-index]').forEach(row => {
    row.addEventListener('click', () => {
      const idx = parseInt(row.dataset.itemIndex);
      const item = items[idx];
      closeAlertsModal();
      if (item && item.breakdown) {
        openBreakdown(item.breakdown, item.params || {});
      }
    });
  });
}

function closeAlertsModal() {
  document.getElementById("alertsModal").classList.remove("active");
  document.getElementById("alertsModalBackdrop").classList.remove("active");
}

// ============================================================
// SHARED MODAL RENDERERS
// ============================================================
function renderSummary(summary) {
  if (!summary || !summary.length) return '';
  const cols = Math.min(summary.length, 4);
  return '<div style="display: grid; grid-template-columns: repeat(' + cols + ', 1fr); gap: 8px; margin-bottom: 16px;">' +
    summary.map(s => {
      const color = s.kind === 'critical' ? '#dc2626'
        : s.kind === 'warning' ? '#ea580c'
        : s.kind === 'success' ? '#16a34a'
        : 'var(--board-text)';
      return '<div style="text-align: center; padding: 10px 8px; background: var(--board-surface-2); border: 1.5px solid var(--board-line); border-radius: 6px;">' +
        '<div style="font-size: 18px; font-weight: 900; color: ' + color + ';">' + escapeHtml(s.value) + '</div>' +
        '<div style="font-size: 10px; font-weight: 700; text-transform: uppercase; letter-spacing: 0.5px; color: var(--board-muted); margin-top: 4px;">' + escapeHtml(s.label) + '</div>' +
        '</div>';
    }).join('') +
    '</div>';
}

function renderListRows(rows) {
  return rows.map(r => {
    const cls = r.kind || '';
    const val = r.display !== undefined ? r.display : (r.value + (r.unit || ''));
    return '<div class="breakdown-list-item ' + cls + '">' +
      '<div class="breakdown-list-label">' + escapeHtml(r.label) + '</div>' +
      '<div class="breakdown-list-value">' + escapeHtml(val) + '</div>' +
      (r.extra ? '<div class="breakdown-list-meta">' + escapeHtml(r.extra) + '</div>' : '') +
      '</div>';
  }).join('');
}

function renderBarRows(rows, showPercent) {
  const maxValue = Math.max(...rows.map(r => r.value), 1);

  return rows.map(r => {
    let barColor = 'var(--primary)';
    let capacityNote = '';
    let barWidth = (r.value / maxValue) * 100;

    if (r.capacity !== undefined && r.capacity !== null && r.capacity > 0) {
      const used = r.inCare !== undefined ? r.inCare : r.value;
      barWidth = Math.min(100, (r.value / r.capacity) * 100);

      if (used > r.capacity) {
        barColor = '#dc2626';
        capacityNote = used + ' / ' + r.capacity + ' beds in use - OVER';
      } else if (used >= r.capacity * 0.8) {
        barColor = '#d97706';
        capacityNote = used + ' / ' + r.capacity + ' beds in use';
      } else {
        barColor = '#16a34a';
        capacityNote = used + ' / ' + r.capacity + ' beds in use';
      }
    } else {
      const status = r.kind || '';
      if (status === 'critical') barColor = '#dc2626';
      else if (status === 'warning') barColor = '#ea580c';
      else if (status === 'success') barColor = '#16a34a';
    }

    const pctText = showPercent
      ? '<span style="font-size: 11px; color: var(--board-muted); font-weight: 600; margin-left: 4px;">(' + r.percentage + '%)</span>'
      : '';

    const extraLine = r.extra
      ? '<span style="font-size: 11px; color: var(--board-muted); margin-left: 8px;">' + escapeHtml(r.extra) + '</span>'
      : '';

    return '<div style="margin-bottom: 14px;">' +
      '<div style="display: flex; justify-content: space-between; align-items: baseline; margin-bottom: 4px; gap: 8px;">' +
      '<span style="font-size: 13px; font-weight: 700; color: var(--board-text);">' + escapeHtml(r.label) + '</span>' +
      '<span style="font-size: 13px; font-weight: 700; color: var(--board-text); text-align: right;">' +
      r.value + pctText + extraLine +
      '</span>' +
      '</div>' +
      '<div style="height: 8px; background: var(--board-surface-2); border-radius: 4px; overflow: hidden;">' +
      '<div style="height: 100%; width: ' + barWidth + '%; background: ' + barColor + '; border-radius: 4px; transition: width 0.3s;"></div>' +
      '</div>' +
      (capacityNote ? '<div style="font-size: 11px; margin-top: 4px; color: ' + barColor + '; font-weight: 600;">' + capacityNote + '</div>' : '') +
      '</div>';
  }).join('');
}

function renderSection(section, fallbackShowPercent) {
  const showPercent = section.showPercent !== undefined ? section.showPercent : fallbackShowPercent;
  if (!section.rows || section.rows.length === 0) {
    return '<p class="muted" style="font-size: 12px; padding: 4px 0 12px 0;">No data</p>';
  }
  return section.view === 'list'
    ? renderListRows(section.rows)
    : renderBarRows(section.rows, showPercent);
}

// ============================================================
// DEATHS BREAKDOWN MODAL
// ============================================================
async function openDeathsModal() {
  const modal = document.getElementById("deathsModal");
  const backdrop = document.getElementById("deathsModalBackdrop");
  const body = document.getElementById("deathsModalBody");
  const count = document.getElementById("deathsModalCount");

  modal.classList.add("active");
  backdrop.classList.add("active");
  body.innerHTML = '<p class="muted" style="text-align:center; padding:16px;">Loading...</p>';

  try {
    const res = await api("/api/dashboard/deaths-breakdown?period=" + currentPeriod);
    if (!res.ok) throw new Error('Failed to load');
    const data = await res.json();

    count.textContent = '(' + data.total + ')';

    if (data.total === 0) {
      body.innerHTML = '<p class="muted" style="text-align:center; padding:20px;">No deaths recorded in this period</p>';
      return;
    }

    const delta = data.total - data.previousTotal;
    let html = renderSummary([
      { label: 'Deaths', value: data.total, kind: 'critical' },
      { label: 'Previous period', value: data.previousTotal },
      { label: 'Change', value: (delta > 0 ? '+' : '') + delta, kind: delta > 0 ? 'critical' : (delta < 0 ? 'success' : '') },
      { label: 'Mortality rate', value: data.mortalityRate + '%' },
    ]);

    if (data.byWard.length > 0) {
      html += '<div style="margin-bottom: 20px;">';
      html += '<h4 style="font-size: 12px; font-weight: 800; text-transform: uppercase; letter-spacing: 0.6px; color: var(--board-muted); margin-bottom: 10px;">By Ward</h4>';
      data.byWard.forEach(w => {
        const pct = ((w.count / data.total) * 100).toFixed(0);
        html += '<div style="display: flex; justify-content: space-between; padding: 8px 12px; background: var(--board-surface-2); border-radius: 4px; margin-bottom: 6px; font-size: 13px; font-weight: 600; color: var(--board-text);">' +
          '<span>' + escapeHtml(w.name) + '</span>' +
          '<span>' + w.count + ' (' + pct + '%)</span>' +
          '</div>';
      });
      html += '</div>';
    }

    if (data.byDiagnosis.length > 0) {
      html += '<div style="margin-bottom: 20px;">';
      html += '<h4 style="font-size: 12px; font-weight: 800; text-transform: uppercase; letter-spacing: 0.6px; color: var(--board-muted); margin-bottom: 10px;">By Cause</h4>';
      data.byDiagnosis.forEach(d => {
        const pct = ((d.count / data.total) * 100).toFixed(0);
        html += '<div style="display: flex; justify-content: space-between; padding: 8px 12px; background: var(--board-surface-2); border-radius: 4px; margin-bottom: 6px; font-size: 13px; font-weight: 600; color: var(--board-text);">' +
          '<span>' + escapeHtml(d.name) + '</span>' +
          '<span>' + d.count + ' (' + pct + '%)</span>' +
          '</div>';
      });
      html += '</div>';
    }

    html += '<div>';
    html += '<h4 style="font-size: 12px; font-weight: 800; text-transform: uppercase; letter-spacing: 0.6px; color: var(--board-muted); margin-bottom: 10px;">By Gender</h4>';
    html += '<div style="display: grid; grid-template-columns: repeat(3, 1fr); gap: 8px;">';
    ['Male', 'Female', 'Unknown'].forEach(g => {
      if (data.byGender[g] > 0) {
        html += '<div style="text-align: center; padding: 12px; background: var(--board-surface-2); border-radius: 4px;">' +
          '<div style="font-size: 20px; font-weight: 900; color: var(--board-text);">' + data.byGender[g] + '</div>' +
          '<div style="font-size: 10px; color: var(--board-muted); text-transform: uppercase; font-weight: 700; margin-top: 2px;">' + g + '</div>' +
          '</div>';
      }
    });
    html += '</div></div>';

    body.innerHTML = html;
  } catch (e) {
    body.innerHTML = '<p class="error" style="text-align:center; padding:16px;">Failed to load: ' + escapeHtml(e.message) + '</p>';
  }
}

function closeDeathsModal() {
  document.getElementById("deathsModal").classList.remove("active");
  document.getElementById("deathsModalBackdrop").classList.remove("active");
}

// ============================================================
// BREAKDOWN MODAL (Executive View)
// ============================================================
async function openBreakdown(type, params) {
  const modal = document.getElementById("breakdownModal");
  const backdrop = document.getElementById("breakdownModalBackdrop");
  const body = document.getElementById("breakdownModalBody");
  const titleEl = document.getElementById("breakdownModalTitle");
  const countEl = document.getElementById("breakdownModalCount");

  modal.classList.add("active");
  backdrop.classList.add("active");
  body.innerHTML = '<p class="muted" style="text-align:center; padding:20px;">Loading...</p>';
  titleEl.textContent = 'Loading...';
  countEl.textContent = '';

  const query = new URLSearchParams({ type });

  // If params.period is set, use it; otherwise use currentPeriod
  const periodForQuery = (params && params.period) ? params.period : currentPeriod;
  query.set('period', periodForQuery);

  if (params) {
    Object.entries(params).forEach(([k, v]) => {
      if (k === 'period') return;
      if (v !== undefined && v !== null && v !== '') query.set(k, v);
    });
  }

  try {
    const res = await api('/api/dashboard/breakdown?' + query.toString());

    if (res.status === 401) {
      titleEl.textContent = 'Staff Login Required';
      body.innerHTML = '<p class="muted" style="text-align:center; padding:24px;">This view is only available to logged-in staff.</p>' +
        '<p style="text-align:center;"><a href="/dashboard" style="font-size: 12px; font-weight: 700; color: var(--primary); text-decoration: none; padding: 6px 14px; background: var(--primary-light); border-radius: 999px;">Staff Login</a></p>';
      return;
    }

    if (!res.ok) throw new Error('Failed to load breakdown');
    const data = await res.json();

    titleEl.textContent = data.title;
    countEl.textContent = '(' + data.total + ' ' + data.unit + ')';

    const hasSections = data.sections && data.sections.length > 0;
    const empty = hasSections
      ? data.sections.every(s => !s.rows || s.rows.length === 0)
      : (!data.rows || data.rows.length === 0);

    let html = renderSummary(data.summary);

    if (empty) {
      body.innerHTML = html + '<p class="muted" style="text-align:center; padding:20px;">No data available</p>';
      return;
    }

    if (hasSections) {
      html += data.sections.map(s => {
        return '<h4 style="font-size: 12px; font-weight: 800; text-transform: uppercase; letter-spacing: 0.6px; color: var(--board-muted); margin: 8px 0 10px 0;">' + escapeHtml(s.title) + '</h4>' +
          renderSection(s, data.showPercent);
      }).join('');
    } else {
      html += renderSection({ view: data.view, rows: data.rows, showPercent: data.showPercent }, data.showPercent);
    }

    body.innerHTML = html;
  } catch (e) {
    titleEl.textContent = 'Error';
    body.innerHTML = '<p class="error" style="text-align:center; padding:20px;">' + escapeHtml(e.message) + '</p>';
  }
}

function closeBreakdownModal() {
  document.getElementById("breakdownModal").classList.remove("active");
  document.getElementById("breakdownModalBackdrop").classList.remove("active");
}

// ============================================================
// PROJECTS
// ============================================================
async function loadProjects() {
  try {
    const res = await fetch("/api/projects/summary-public");
    if (!res.ok) return;
    const s = await res.json();

    const ongoing = (s.byStatus && s.byStatus.ongoing) || 0;
    const pending = (s.byStatus && s.byStatus.pending) || 0;
    const completed = (s.byStatus && s.byStatus.completed) || 0;
    const total = ongoing + pending + completed;

    const set = (id, v) => { const el = document.getElementById(id); if (el) el.textContent = v; };
    set('projTotal', total);
    set('projOngoing', ongoing);
    set('projPending', pending);
    set('projCompleted', completed);
  } catch (e) { console.error("Failed to load projects:", e); }
}

// ============================================================
// FINANCE (staff only)
// ============================================================
async function loadFinance() {
  const ids = ['finUsdNet', 'finZwgNet', 'finTxnCount'];
  try {
    const res = await api('/api/dashboard/finance?period=' + currentPeriod);
    const loginLink = document.getElementById('financeLoginLink');

    if (res.status === 401) {
      lockCards(ids);
      if (loginLink) loginLink.style.display = 'inline-block';
      return;
    }
    if (!res.ok) return;
    const data = await res.json();

    const usdEl = document.getElementById('finUsdNet');
    const zwgEl = document.getElementById('finZwgNet');
    const txnEl = document.getElementById('finTxnCount');

    if (loginLink) loginLink.style.display = 'none';

    if (usdEl) usdEl.textContent = (data.usdNet < 0 ? '-$' : '$') + Math.abs(data.usdNet).toFixed(0);
    if (zwgEl) zwgEl.textContent = (data.zwgNet < 0 ? '-Z$' : 'Z$') + Math.abs(data.zwgNet).toFixed(0);
    if (txnEl) txnEl.textContent = data.totalTransactions;
  } catch (e) { console.error("Failed to load finance:", e); }
  finally { setLoading(ids, false); }
}

// ============================================================
// ESTABLISHMENT MOVEMENTS + HEADCOUNT (staff only)
// ============================================================
async function loadEstablishment() {
  const ids = ['estTotal', 'estTransfers', 'estRetirements', 'estResignations'];
  try {
    const res = await api('/api/dashboard/breakdown?type=movements-list&period=' + currentPeriod);
    if (res.status === 401) { lockCards(ids); return; }
    if (!res.ok) return;
    const data = await res.json();
    const c = data.counts || {};
    const set = (id, v) => { const el = document.getElementById(id); if (el) el.textContent = v; };
    set('estTotal', c.total || 0);
    set('estTransfers', c.transfer || 0);
    set('estRetirements', c.retirement || 0);
    set('estResignations', c.resignation || 0);
  } catch (e) { console.error("Failed to load establishment:", e); }
  finally { setLoading(ids, false); }
}

async function loadHeadcount() {
  const ids = ['estUnder', 'estOver', 'estNoTarget'];
  try {
    const res = await api("/api/dashboard/breakdown?type=headcount-by-dept");
    if (res.status === 401) { lockCards(ids); return; }
    if (!res.ok) return;
    const data = await res.json();
    const c = data.counts || {};

    const set = (id, v) => { const el = document.getElementById(id); if (el) el.textContent = v; };
    set('estUnder', c.below || 0);
    set('estOver', c.above || 0);
    set('estNoTarget', c.none || 0);
  } catch (e) { console.error("Failed to load headcount:", e); }
  finally { setLoading(ids, false); }
}

// ============================================================
// LABOUR RELATIONS (staff only)
// ============================================================
async function loadLabour() {
  const ids = ['discTotal', 'discOpen', 'discInvestigation', 'discResolved', 'discDismissed', 'disc30d'];
  try {
    const res = await api('/api/dashboard/breakdown?type=disciplinary-list&period=' + currentPeriod);
    if (res.status === 401) { lockCards(ids); return; }
    if (!res.ok) return;
    const data = await res.json();
    const c = data.counts || {};
    const set = (id, v) => { const el = document.getElementById(id); if (el) el.textContent = v; };
    set('discTotal', c.total || 0);
    set('discOpen', c.open || 0);
    set('discInvestigation', c.under_investigation || 0);
    set('discResolved', c.resolved || 0);
    set('discDismissed', c.dismissed || 0);
    set('disc30d', c.last30 || 0);
  } catch (e) { console.error("Failed to load labour:", e); }
  finally { setLoading(ids, false); }
}

// ============================================================
// INVENTORY (auth required - will show dashes if not logged in)
// ============================================================
async function loadInventory() {
  try {
    const res = await fetch("/api/inventory/summary", {
      headers: { Authorization: 'Bearer ' + (localStorage.getItem('token') || '') },
    });
    if (!res.ok) {
      const ids = ['invTotal', 'invCritical', 'invLow', 'invAdequate'];
      ids.forEach(id => { const el = document.getElementById(id); if (el) el.textContent = '—'; });
      return;
    }
    const s = await res.json();
    const set = (id, v) => { const el = document.getElementById(id); if (el) el.textContent = v; };
    set('invTotal', s.totalItems || 0);
    set('invCritical', s.critical || 0);
    set('invLow', s.low || 0);
    set('invAdequate', s.adequate || 0);
  } catch (e) { console.error("Failed to load inventory:", e); }
}

// ============================================================
// SYSTEM (auth required - will show dashes if not logged in)
// ============================================================
async function loadSystem() {
  try {
    const token = localStorage.getItem('token') || '';
    if (token) {
      const res = await fetch('/api/auth/system-status', { headers: { Authorization: 'Bearer ' + token } });
      if (res.ok) {
        const s = await res.json();
        const el = document.getElementById('itTotalUsers');
        if (el) el.textContent = s.totalUsers || 0;
      }
    }
  } catch (e) { /* silent */ }

  try {
    const token = localStorage.getItem('token') || '';
    if (token) {
      const res = await fetch('/api/audit?page=1&pageSize=1', { headers: { Authorization: 'Bearer ' + token } });
      if (res.ok) {
        const s = await res.json();
        const el = document.getElementById('auditRecent');
        if (el) el.textContent = s.total || 0;
      }
    }
  } catch (e) { /* silent */ }

  try {
    const res = await fetch('/api/dashboard/alerts');
    if (res.ok) {
      const a = await res.json();
      const el = document.getElementById('bioOutOfOrder');
      if (el) el.textContent = a.equipment || 0;
    }
  } catch (e) { /* silent */ }
}

// ============================================================
// DEPARTMENTS
// ============================================================
async function loadDepartments() {
  try {
    const res = await api("/api/dashboard/departments");
    if (!res.ok) return;
    allDepartments = await res.json();
  } catch (e) { console.error(e); }
}

function showDepartments(category) {
  currentCategory = category;
  document.getElementById("categoryView").style.display = "none";
  document.getElementById("departmentView").style.display = "block";
  document.getElementById("backToCategoriesBtn").style.display = "inline-block";

  const filtered = allDepartments.filter(d => d.category === category);
  const grid = document.getElementById("departmentGrid");

  grid.innerHTML = filtered.map(d => {
    const statusColor = d.status === 'critical' ? '#dc2626' : d.status === 'warning' ? '#ea580c' : '#16a34a';
    const statusLabel = d.status === 'critical' ? 'CRITICAL' : d.status === 'warning' ? 'WARNING' : 'HEALTHY';

    const statParts = [];
    Object.entries(d.stats).forEach(([k, v]) => {
      if (v !== null && v !== undefined) {
        const label = k.replace(/([A-Z])/g, ' $1').toLowerCase().trim();
        statParts.push('<strong>' + v + '</strong> ' + label);
      }
    });

    const statsHtml = statParts.length
      ? statParts.join(' &middot; ')
      : '<span style="color: var(--board-muted);">Staff login for details</span>';

    return '<div class="department-card ' + d.status + '">' +
      '<div>' +
      '<div style="display: flex; justify-content: space-between; align-items: start; margin-bottom: 10px;">' +
      '<h4 class="department-name">' + escapeHtml(d.name) + '</h4>' +
      '<span class="dept-status-pill" style="background: ' + statusColor + '15; color: ' + statusColor + ';">' + statusLabel + '</span>' +
      '</div>' +
      '<div class="department-stats">' + statsHtml + '</div>' +
      '</div>' +
      '<a href="/' + d.id + '" style="margin-top: 14px; padding: 10px; background: var(--primary); color: #fff; border-radius: 6px; text-align: center; text-decoration: none; font-size: 13px; font-weight: 700;">View Portal</a>' +
      '</div>';
  }).join('');
}

function showCategoryView() {
  currentCategory = null;
  document.getElementById("categoryView").style.display = "block";
  document.getElementById("departmentView").style.display = "none";
  document.getElementById("backToCategoriesBtn").style.display = "none";
}

// ============================================================
// ACTIVITY FEED
// ============================================================
async function loadActivity() {
  try {
    const res = await api("/api/dashboard/activity");
    if (!res.ok) return;
    const events = await res.json();
    renderActivity(events);
  } catch (e) { console.error(e); }
}

function renderActivity(events) {
  const el = document.getElementById("activityFeed");

  if (!events || events.length === 0) {
    el.innerHTML = '<p style="font-size: 13px; text-align: center; padding: 12px; color: var(--board-muted);">No recent activity</p>';
    return;
  }

  el.innerHTML = events.map(e => {
    const time = fmtTime(e.timestamp);
    return '<div class="activity-row">' +
      '<span class="activity-dot ' + e.severity + '"></span>' +
      '<span class="activity-time">' + time + '</span>' +
      '<span class="activity-msg">' + escapeHtml(e.message) + '</span>' +
      '<a href="/' + e.portal + '" class="activity-link">View</a>' +
      '</div>';
  }).join('');
}

// ============================================================
// REFRESH ALL
// ============================================================
function refreshAll() {
  loadMorningBrief();
  loadDistribution();
  loadStats();
  loadClinicalOutcomes();
  loadAttention();
  loadProjects();
  loadFinance();
  loadEstablishment();
  loadHeadcount();
  loadLabour();
  loadInventory();
  loadSystem();
  loadDepartments().then(() => {
    if (currentCategory) showDepartments(currentCategory);
  });
  loadActivity();
}

// ============================================================
// SOCKET
// ============================================================
const socket = io({
  transports: ["websocket", "polling"],
  reconnection: true,
  reconnectionAttempts: Infinity,
  reconnectionDelay: 1000,
});

socket.on("connect", () => {
  const syncEl = document.getElementById("syncText");
  if (syncEl) syncEl.textContent = "CONNECTED";
  setTimeout(refreshAll, 800);
});

socket.on("disconnect", () => {
  const syncEl = document.getElementById("syncText");
  if (syncEl) syncEl.textContent = "DISCONNECTED";
});

socket.on("reconnect_attempt", (attempt) => {
  const syncEl = document.getElementById("syncText");
  if (syncEl) syncEl.textContent = "RECONNECTING " + attempt;
});

socket.on("patient:updated", () => { loadDistribution(); loadStats(); loadClinicalOutcomes(); loadActivity(); });
socket.on("patient:created", () => { loadDistribution(); loadStats(); loadClinicalOutcomes(); loadActivity(); });
socket.on("order:updated", () => { loadStats(); loadActivity(); });
socket.on("order:created", () => { loadStats(); loadActivity(); });
socket.on("security:incident", () => { loadAttention(); loadActivity(); });
socket.on("radiography:updated", () => loadActivity());
socket.on("catering:updated", () => loadActivity());
socket.on("biomedical:updated", () => { loadAttention(); loadSystem(); loadActivity(); });
socket.on("healthinfo:updated", () => { loadAttention(); loadActivity(); });
socket.on("project:updated", () => { loadAttention(); loadProjects(); });
socket.on("project:created", () => { loadAttention(); loadProjects(); loadActivity(); });
socket.on("inventory:updated", () => loadInventory());
socket.on("employee:updated", () => { loadStats(); loadEstablishment(); loadHeadcount(); });
socket.on("establishment:updated", () => { loadEstablishment(); loadHeadcount(); });
socket.on("disciplinary:created", () => loadLabour());
socket.on("disciplinary:updated", () => loadLabour());

// ============================================================
// CARD WIRING
// Some cards need their own filter. Wired here so index.html stays untouched.
// ============================================================
function wireCards() {
  const wire = (id, type, params) => {
    const el = document.getElementById(id);
    if (el && el.parentElement) el.parentElement.onclick = () => openBreakdown(type, params);
  };
  wire('finUsdNet', 'cashflow-list', { currency: 'USD' });
  wire('finZwgNet', 'cashflow-list', { currency: 'ZWG' });
  wire('estUnder', 'headcount-by-dept', { group: 'below' });
  wire('estOver', 'headcount-by-dept', { group: 'above' });
  wire('disc30d', 'disciplinary-list', { period: 'last30' });
}

// ============================================================
// INIT
// ============================================================
initTheme();
loadBoardSettings();
setConnectionInfo();
wireCards();
tickClock();
setInterval(tickClock, 1000);

setInterval(() => {
  const syncEl = document.getElementById("syncText");
  if (!syncEl) return;
  const state = syncEl.textContent;
  if (state === "OFFLINE" || state === "DISCONNECTED" || state.startsWith("RECONNECTING")) {
    refreshAll();
  }
}, 60000);

document.addEventListener("visibilitychange", () => {
  if (!document.hidden) refreshAll();
});

document.addEventListener("keydown", (e) => {
  if (e.key === "Escape") {
    closeAlertsModal();
    closeDeathsModal();
    closeBreakdownModal();
    if (currentCategory) showCategoryView();
  }
});