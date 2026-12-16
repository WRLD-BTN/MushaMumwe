let charts = {};
let currentData = null;

async function init_stats() {
  // 1. Load Local Chart.js
  if (typeof Chart === 'undefined') {
    await new Promise((resolve, reject) => {
      const script = document.createElement('script');
      script.src = '/vendor/chart.umd.js'; // Adjust path if different
      script.onload = resolve;
      script.onerror = reject;
      document.head.appendChild(script);
    });
  }

  // Chart.js Defaults
  Chart.defaults.color = '#94a3b8';
  Chart.defaults.font.family = "'Inter', sans-serif";
  Chart.defaults.plugins.legend.labels.usePointStyle = true;

  // 2. Setup Dates
  const today = new Date();
  const lastWeek = new Date();
  lastWeek.setDate(today.getDate() - 7);
  
  const fromInput = document.getElementById('statsFrom');
  const toInput = document.getElementById('statsTo');
  
  if (!fromInput.value) fromInput.value = lastWeek.toISOString().split('T')[0];
  if (!toInput.value) toInput.value = today.toISOString().split('T')[0];

  // 3. Fetch Data
  try {
    const res = await fetch(`/api/stats/charts?from=${fromInput.value}&to=${toInput.value}`, { 
      headers: { Authorization: 'Bearer ' + token() } 
    });
    if (!res.ok) throw new Error('Failed to load stats');
    
    currentData = await res.json();
    
    // 4. Apply RBAC (Hide tabs user isn't allowed to see)
    if (!currentData.allowed.operations) document.getElementById('tab-btn-operations').style.display = 'none';
    if (!currentData.allowed.finance && !currentData.allowed.security) document.getElementById('tab-btn-finance').style.display = 'none';

    // 5. Build KPI Strip
    buildKPIs(currentData);

    // 6. Render Default Visible Tab
    renderClinical(currentData.clinical);

  } catch (e) {
    console.error(e);
    alert('Error loading statistics: ' + e.message);
  }
}

function switchStatsTab(btn, tabId) {
  const tabs = btn.parentElement.querySelectorAll('.dept-tab');
  tabs.forEach(t => t.classList.remove('active'));
  btn.classList.add('active');
  
  const panels = document.querySelectorAll('.portal[data-dept="Statistics"] .proc-tab-panel');
  panels.forEach(p => p.style.display = 'none');
  document.getElementById(tabId).style.display = 'block';

  // Lazy render charts ONLY when tab is opened (fixes sizing bug)
  if (!currentData) return;
  if (tabId === 'tab-clinical') renderClinical(currentData.clinical);
  if (tabId === 'tab-operations') renderOperations(currentData.operations);
  if (tabId === 'tab-finance') renderFinance(currentData.finance, currentData.security, currentData.audit);
}

function buildKPIs(data) {
  const strip = document.getElementById('kpiStrip');
  let html = '';

  if (data.clinical) {
    const inCare = data.clinical.patients.filter(p => p.status === 'admitted' || p.status === 'treatment').reduce((s, p) => s + p.count, 0);
    html += `
      <div class="card" style="padding: 16px; border-left: 4px solid var(--primary);">
        <div class="muted" style="font-size: 11px; text-transform: uppercase; font-weight: 700;">Patients In Care</div>
        <div style="font-size: 28px; font-weight: 900;">${inCare}</div>
      </div>
    `;
  }
  if (data.finance) {
    html += `
      <div class="card" style="padding: 16px; border-left: 4px solid #10b981;">
        <div class="muted" style="font-size: 11px; text-transform: uppercase; font-weight: 700;">USD Net Flow</div>
        <div style="font-size: 28px; font-weight: 900; color: #10b981;">$${data.finance.usd.net.toLocaleString()}</div>
      </div>
    `;
    html += `
      <div class="card" style="padding: 16px; border-left: 4px solid #059669;">
        <div class="muted" style="font-size: 11px; text-transform: uppercase; font-weight: 700;">ZWG Net Flow</div>
        <div style="font-size: 28px; font-weight: 900; color: #059669;">Z$${data.finance.zwg.net.toLocaleString()}</div>
      </div>
    `;
  }
  strip.innerHTML = html;
}

// Destroy old chart to free memory before redrawing
function makeChart(id, config) {
  if (charts[id]) charts[id].destroy();
  charts[id] = new Chart(document.getElementById(id), config);
}

// ==========================================
// RENDER CLINICAL
// ==========================================
function renderClinical(data) {
  const colorMap = { admitted: '#eab308', treatment: '#10b981', discharged: '#059669', deceased: '#ef4444' };

  makeChart('chartPatients', {
    type: 'pie',
    data: {
      labels: data.patients.map(d => d.status.toUpperCase()),
      datasets: [{ data: data.patients.map(d => d.count), backgroundColor: data.patients.map(d => colorMap[d.status] || '#64748b'), borderWidth: 0 }]
    },
    options: { responsive: true, maintainAspectRatio: false, plugins: { legend: { position: 'bottom' } } }
  });

  makeChart('chartStaff', {
    type: 'bar',
    data: {
      labels: data.staff.map(d => d.dept),
      datasets: [{ label: 'Active Staff', data: data.staff.map(d => d.count), backgroundColor: '#10b981', borderRadius: 4 }]
    },
    options: { responsive: true, maintainAspectRatio: false, plugins: { legend: { display: false } }, scales: { y: { beginAtZero: true } } }
  });

  makeChart('chartFlow', {
    type: 'line',
    data: {
      labels: data.flow.labels,
      datasets: [
        { label: 'Admissions', data: data.flow.admissions, borderColor: '#eab308', backgroundColor: 'rgba(234, 179, 8, 0.1)', tension: 0.4, fill: true },
        { label: 'Discharges', data: data.flow.discharges, borderColor: '#10b981', backgroundColor: 'rgba(16, 185, 129, 0.1)', tension: 0.4, fill: true }
      ]
    },
    options: { responsive: true, maintainAspectRatio: false, interaction: { mode: 'index', intersect: false } }
  });

  makeChart('chartWards', {
    type: 'bar',
    data: {
      labels: data.wards.map(d => d.name),
      datasets: [
        { label: 'Occupied', data: data.wards.map(d => d.occupied), backgroundColor: '#3b82f6', borderRadius: 4 },
        { label: 'Capacity', data: data.wards.map(d => d.capacity), backgroundColor: 'rgba(255,255,255,0.1)', borderRadius: 4 }
      ]
    },
    options: { responsive: true, maintainAspectRatio: false, scales: { y: { beginAtZero: true } } }
  });
}

// ==========================================
// RENDER OPERATIONS
// ==========================================
function renderOperations(data) {
  const colorMap = { good: '#10b981', damaged: '#eab308', lost: '#ef4444' };

  makeChart('chartLaundry', {
    type: 'doughnut',
    data: {
      labels: data.laundry.map(d => d.condition.toUpperCase()),
      datasets: [{ data: data.laundry.map(d => d.count), backgroundColor: data.laundry.map(d => colorMap[d.condition] || '#64748b'), borderWidth: 0, cutout: '65%' }]
    },
    options: { responsive: true, maintainAspectRatio: false, plugins: { legend: { position: 'right' } } }
  });

  makeChart('chartFleet', {
    type: 'bar',
    data: {
      labels: data.fleet.map(d => d.status.replace('_', ' ').toUpperCase()),
      datasets: [{ label: 'Vehicles', data: data.fleet.map(d => d.count), backgroundColor: '#8b5cf6', borderRadius: 4 }]
    },
    options: { responsive: true, maintainAspectRatio: false, plugins: { legend: { display: false } }, scales: { y: { beginAtZero: true, ticks: { stepSize: 1 } } } }
  });

  document.getElementById('mealsCount').textContent = data.meals.toLocaleString();
}

// ==========================================
// RENDER FINANCE & RISK
// ==========================================
function renderFinance(finance, security, audit) {
  // USD Chart
  makeChart('chartFinanceUSD', {
    type: 'doughnut',
    data: {
      labels: ['USD In', 'USD Out'],
      datasets: [{ data: [finance.usd.in, finance.usd.out], backgroundColor: ['#10b981', '#ef4444'], borderWidth: 0, cutout: '70%' }]
    },
    options: { responsive: true, maintainAspectRatio: false, plugins: { legend: { position: 'right' } } }
  });

  // ZWG Chart
  makeChart('chartFinanceZWG', {
    type: 'doughnut',
    data: {
      labels: ['ZWG In', 'ZWG Out'],
      datasets: [{ data: [finance.zwg.in, finance.zwg.out], backgroundColor: ['#059669', '#b91c1c'], borderWidth: 0, cutout: '70%' }]
    },
    options: { responsive: true, maintainAspectRatio: false, plugins: { legend: { position: 'right' } } }
  });

  // Security Polar
  if (security) {
    const COLORS = ['#3b82f6', '#8b5cf6', '#ec4899', '#f43f5e', '#f97316', '#eab308'];
    makeChart('chartSecurity', {
      type: 'polarArea',
      data: {
        labels: security.map(d => d.location),
        datasets: [{ data: security.map(d => d.count), backgroundColor: COLORS.map(c => c + 'B3'), borderColor: COLORS, borderWidth: 1 }]
      },
      options: { responsive: true, maintainAspectRatio: false, plugins: { legend: { position: 'right' } }, scales: { r: { ticks: { display: false } } } }
    });
  }

  // Audit Bar
  if (audit) {
    makeChart('chartAudit', {
      type: 'bar',
      data: {
        labels: audit.map(d => d.action.toUpperCase()),
        datasets: [{ label: 'Actions', data: audit.map(d => d.count), backgroundColor: '#eab308', borderRadius: 4 }]
      },
      options: { responsive: true, maintainAspectRatio: false, plugins: { legend: { display: false } }, scales: { y: { beginAtZero: true } } }
    });
  }
}

// ==========================================
// PRINT / EXPORT TO PDF
// ==========================================
function printChartsReport() {
  const from = document.getElementById('statsFrom').value;
  const to = document.getElementById('statsTo').value;
  const hospitalName = (systemSettings.hospitalName || 'Hospital').toUpperCase();
  
  let html = `
    <div style="font-family: Arial, sans-serif; padding: 20px; color: #000;">
      <div style="text-align: center; border-bottom: 2px solid #000; padding-bottom: 10px; margin-bottom: 20px;">
        <h1 style="margin: 0; font-size: 24px;">${hospitalName}</h1>
        <h2 style="margin: 5px 0 0 0; font-size: 18px; font-weight: normal;">Hospital Analytics Report</h2>
        <p style="margin: 10px 0 0 0; font-size: 12px;">Period: ${from} to ${to}</p>
      </div>
      <div style="display: flex; flex-wrap: wrap; gap: 20px; justify-content: center;">
  `;

  // Loop through all canvases and convert to images
  document.querySelectorAll('canvas').forEach(canvas => {
    if (canvas.offsetParent !== null) { // Only export visible charts
      const imgData = canvas.toDataURL('image/png');
      html += `
        <div style="width: 45%; min-width: 300px; margin-bottom: 30px; text-align: center; page-break-inside: avoid;">
          <img src="${imgData}" style="width: 100%; max-width: 500px; border: 1px solid #ddd; border-radius: 8px;">
        </div>
      `;
    }
  });

  html += `</div></div>`;

  const printWindow = window.open('', '_blank');
  printWindow.document.write(html);
  printWindow.document.close();
  setTimeout(() => { printWindow.print(); }, 500);
}