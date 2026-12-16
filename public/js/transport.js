let transVehicles = [];

async function init_transport() {
  await loadFleet();
  await loadTrips();
  await loadFuel();
}

function switchTransTab(btn, tabId) {
  const tabs = btn.parentElement.querySelectorAll('.dept-tab');
  tabs.forEach(t => t.classList.remove('active'));
  btn.classList.add('active');
  const panels = document.querySelectorAll('.portal[data-dept="Transport"] .proc-tab-panel');
  panels.forEach(p => p.style.display = 'none');
  document.getElementById(tabId).style.display = 'block';
}

// FLEET
async function loadFleet() {
  try {
    const res = await fetch('/api/transport/fleet', { headers: { Authorization: 'Bearer ' + token() } });
    if (!res.ok) return;
    transVehicles = await res.json();
    
    // Populate dropdowns
    const options = transVehicles.map(v => `<option value="${v.id}">${v.regNumber} (${v.type})</option>`).join('');
    document.getElementById('trans-t-vehicle').innerHTML = options;
    document.getElementById('trans-f-vehicle').innerHTML = options;

    renderFleetList();
  } catch (e) { console.error(e); }
}

function renderFleetList() {
  const el = document.getElementById('trans-fleet-list');
  if (transVehicles.length === 0) {
    el.innerHTML = '<div class="empty-state">No vehicles registered</div>';
    return;
  }
  el.innerHTML = '<table class="data-table"><thead><tr><th>Reg</th><th>Type</th><th>Odometer</th><th>Status</th><th>Action</th></tr></thead><tbody>' +
    transVehicles.map(v => {
      const badgeColor = v.status === 'available' ? 'success' : v.status === 'dispatched' ? 'warning' : 'critical';
      let actionBtn = '';
      if (v.status !== 'maintenance' && v.status !== 'out_of_service') {
        actionBtn = `<button class="danger-btn" style="padding:4px 8px; font-size:11px;" onclick="flagVehicle(${v.id}, 'maintenance')">Flag Maintenance</button>`;
      } else {
        actionBtn = `<button class="success-btn" style="padding:4px 8px; font-size:11px;" onclick="flagVehicle(${v.id}, 'available')">Return to Fleet</button>`;
      }
      return `<tr>
        <td><strong>${escapeHtml(v.regNumber)}</strong></td>
        <td>${escapeHtml(v.type)}</td>
        <td>${v.odometer.toLocaleString()} km</td>
        <td><span class="badge badge-${badgeColor}">${v.status.replace('_', ' ').toUpperCase()}</span></td>
        <td>${actionBtn}</td>
      </tr>`;
    }).join('') + '</tbody></table>';
}

async function addVehicle() {
  const regNumber = document.getElementById('trans-v-reg').value.trim();
  const type = document.getElementById('trans-v-type').value;
  const odometer = document.getElementById('trans-v-odo').value;
  const msg = document.getElementById('trans-fleet-msg');

  if (!regNumber) { msg.innerHTML = '<span style="color:var(--error)">Reg required</span>'; return; }

  try {
    const res = await fetch('/api/transport/fleet', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + token() },
      body: JSON.stringify({ regNumber, type, odometer })
    });
    if (!res.ok) throw new Error('Failed to add vehicle');
    document.getElementById('trans-v-reg').value = '';
    document.getElementById('trans-v-odo').value = '';
    msg.innerHTML = '<span style="color:var(--success)">Vehicle added</span>';
    setTimeout(() => msg.innerHTML = '', 3000);
    await loadFleet();
  } catch (e) { msg.innerHTML = '<span style="color:var(--error)">' + e.message + '</span>'; }
}

async function flagVehicle(id, status) {
  try {
    await fetch('/api/transport/fleet/' + id, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + token() },
      body: JSON.stringify({ status })
    });
    await loadFleet();
  } catch (e) { console.error(e); }
}

// TRIPS
async function loadTrips() {
  try {
    const res = await fetch('/api/transport/trips', { headers: { Authorization: 'Bearer ' + token() } });
    if (!res.ok) return;
    const trips = await res.json();
    renderTripList(trips);
  } catch (e) { console.error(e); }
}

function renderTripList(trips) {
  const el = document.getElementById('trans-trips-list');
  if (trips.length === 0) { el.innerHTML = '<div class="empty-state">No trips recorded</div>'; return; }
  
  el.innerHTML = '<table class="data-table"><thead><tr><th>Vehicle</th><th>Destination</th><th>Type</th><th>Status</th><th>Action</th></tr></thead><tbody>' +
    trips.map(t => {
      let action = '';
      if (t.status === 'en_route') {
        action = `<button class="success-btn" style="padding:4px 8px; font-size:11px;" onclick="completeTrip(${t.id}, ${t.vehicleId})">Complete</button>`;
      }
      return `<tr>
        <td><strong>${escapeHtml(t.vehicle.regNumber)}</strong></td>
        <td>${escapeHtml(t.destination)}</td>
        <td>${escapeHtml(t.tripType)}</td>
        <td><span class="badge badge-${t.status === 'completed' ? 'success' : 'warning'}">${t.status.replace('_', ' ').toUpperCase()}</span></td>
        <td>${action}</td>
      </tr>`;
    }).join('') + '</tbody></table>';
}

async function dispatchTrip() {
  const vehicleId = document.getElementById('trans-t-vehicle').value;
  const tripType = document.getElementById('trans-t-type').value;
  const destination = document.getElementById('trans-t-dest').value.trim();
  const patientName = document.getElementById('trans-t-patient').value.trim();
  const msg = document.getElementById('trans-trip-msg');

  if (!destination) { msg.innerHTML = '<span style="color:var(--error)">Destination required</span>'; return; }

  try {
    const res = await fetch('/api/transport/trips', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + token() },
      body: JSON.stringify({ vehicleId, tripType, destination, patientName })
    });
    if (!res.ok) throw new Error('Failed to dispatch');
    document.getElementById('trans-t-dest').value = '';
    document.getElementById('trans-t-patient').value = '';
    msg.innerHTML = '<span style="color:var(--success)">Trip dispatched</span>';
    setTimeout(() => msg.innerHTML = '', 3000);
    await loadFleet();
    await loadTrips();
  } catch (e) { msg.innerHTML = '<span style="color:var(--error)">' + e.message + '</span>'; }
}

async function completeTrip(id, vehicleId) {
  const odometer = prompt("Enter vehicle's new odometer reading (km):");
  if (odometer === null) return;

  try {
    await fetch('/api/transport/trips/' + id + '/complete', {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + token() },
      body: JSON.stringify({ odometer })
    });
    await loadFleet();
    await loadTrips();
  } catch (e) { console.error(e); }
}

// FUEL
async function loadFuel() {
  try {
    const res = await fetch('/api/transport/fuel', { headers: { Authorization: 'Bearer ' + token() } });
    if (!res.ok) return;
    const fuel = await res.json();
    renderFuelList(fuel);
  } catch (e) { console.error(e); }
}

function renderFuelList(fuel) {
  const el = document.getElementById('trans-fuel-list');
  if (fuel.length === 0) { el.innerHTML = '<div class="empty-state">No fuel logs</div>'; return; }

  el.innerHTML = '<table class="data-table"><thead><tr><th>Vehicle</th><th>Liters</th><th>Cost</th><th>Odometer</th><th>Logged By</th></tr></thead><tbody>' +
    fuel.map(f => {
      return `<tr>
        <td><strong>${escapeHtml(f.vehicle.regNumber)}</strong></td>
        <td>${f.liters.toFixed(1)} L</td>
        <td>${f.currency} ${f.cost.toFixed(2)}</td>
        <td>${f.odometerAtFill.toLocaleString()} km</td>
        <td>${escapeHtml(f.loggedBy)}</td>
      </tr>`;
    }).join('') + '</tbody></table>';
}

async function logFuel() {
  const vehicleId = document.getElementById('trans-f-vehicle').value;
  const liters = document.getElementById('trans-f-liters').value;
  const cost = document.getElementById('trans-f-cost').value;
  const currency = document.getElementById('trans-f-currency').value;
  const odometerAtFill = document.getElementById('trans-f-odo').value;
  const msg = document.getElementById('trans-fuel-msg');

  if (!liters || !cost || !odometerAtFill) {
    msg.innerHTML = '<span style="color:var(--error)">Liters, cost, and odometer required</span>'; return;
  }

  try {
    const res = await fetch('/api/transport/fuel', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + token() },
      body: JSON.stringify({ vehicleId, liters, cost, currency, odometerAtFill })
    });
    if (!res.ok) throw new Error('Failed to log fuel');
    document.getElementById('trans-f-liters').value = '';
    document.getElementById('trans-f-cost').value = '';
    document.getElementById('trans-f-odo').value = '';
    msg.innerHTML = '<span style="color:var(--success)">Fuel logged</span>';
    setTimeout(() => msg.innerHTML = '', 3000);
    await loadFleet();
    await loadFuel();
  } catch (e) { msg.innerHTML = '<span style="color:var(--error)">' + e.message + '</span>'; }
}