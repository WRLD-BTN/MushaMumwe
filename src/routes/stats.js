const express = require('express');
const prisma = require('../prismaClient');
const { requireAuth, normDept } = require('../auth');

const router = express.Router();

// Who may see which charts. Department names are matched case-insensitively.
// Edit these lists to change access. A user outside every list gets a 403.
const ACCESS = {
  clinical:   ['superadmin', 'it', 'medical', 'nurses', 'health information'],
  operations: ['superadmin', 'it', 'laundry', 'catering', 'transport', 'stores', 'procurement', 'biomedical equipment'],
  finance:    ['superadmin', 'accounts'],
  security:   ['superadmin', 'security'],
  audit:      ['superadmin'],
};

const MAX_DAYS = 366;

function ymd(d) {
  return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0');
}

// "YYYY-MM-DD" as a local date (new Date('YYYY-MM-DD') would be UTC midnight).
function parseDay(s, endOfDay) {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(s || ''));
  if (!m) return null;
  const d = new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]));
  if (isNaN(d.getTime())) return null;
  if (endOfDay) d.setHours(23, 59, 59, 999);
  return d;
}

const round2 = (n) => Math.round(n * 100) / 100;

// ------------------------------------------------------------
async function clinicalData(start, to, dateFilter) {
  const [patientStatus, staffDepts, admissions, discharges, wards] = await Promise.all([
    prisma.patient.groupBy({ by: ['status'], _count: true }),
    prisma.employee.groupBy({ by: ['department'], _count: true, where: { status: 'active' } }),
    prisma.patient.findMany({ where: { admissionDate: dateFilter }, select: { admissionDate: true } }),
    prisma.patient.findMany({ where: { dischargeDate: dateFilter }, select: { dischargeDate: true } }),
    prisma.ward.findMany({
      include: { _count: { select: { patients: { where: { status: { in: ['admitted', 'treatment'] } } } } } },
    }),
  ]);

  // one pass over the rows, then one pass over the days
  const adm = {};
  admissions.forEach(p => { const k = ymd(p.admissionDate); adm[k] = (adm[k] || 0) + 1; });
  const dis = {};
  discharges.forEach(p => { const k = ymd(p.dischargeDate); dis[k] = (dis[k] || 0) + 1; });

  const flow = { dates: [], labels: [], admissions: [], discharges: [] };
  for (let d = new Date(start); d <= to; d.setDate(d.getDate() + 1)) {
    const k = ymd(d);
    flow.dates.push(k);
    flow.labels.push(d.toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short' }));
    flow.admissions.push(adm[k] || 0);
    flow.discharges.push(dis[k] || 0);
  }

  return {
    patients: patientStatus.map(p => ({ status: p.status, count: p._count })),
    staff: staffDepts.sort((a, b) => b._count - a._count).slice(0, 8).map(s => ({ dept: s.department, count: s._count })),
    flow,
    wards: wards.map(w => ({ name: w.name, occupied: w._count.patients, capacity: w.capacity })),
  };
}

async function operationsData(dateFilter) {
  const [laundry, fleet, meals] = await Promise.all([
    prisma.linenMovement.groupBy({ by: ['condition'], _count: true, where: { createdAt: dateFilter } }),
    prisma.transportVehicle.groupBy({ by: ['status'], _count: true }),
    prisma.mealDelivery.aggregate({ where: { createdAt: dateFilter }, _sum: { quantity: true } }),
  ]);
  return {
    laundry: laundry.map(l => ({ condition: l.condition, count: l._count })),
    fleet: fleet.map(f => ({ status: f.status, count: f._count })),
    meals: meals._sum.quantity || 0,
  };
}

// Each currency is its own set of numbers. They are never added together.
async function financeData(dateFilter) {
  const rows = await prisma.cashFlow.findMany({
    where: { date: dateFilter },
    select: { type: true, currency: true, amount: true },
  });
  const blank = () => ({ in: 0, out: 0, net: 0, count: 0 });
  const f = { usd: blank(), zwg: blank() };
  rows.forEach(r => {
    const bucket = f[String(r.currency || '').toLowerCase()];
    if (!bucket) return;
    if (r.type === 'in') bucket.in += r.amount; else bucket.out += r.amount;
    bucket.count++;
  });
  Object.keys(f).forEach(k => {
    f[k].in = round2(f[k].in);
    f[k].out = round2(f[k].out);
    f[k].net = round2(f[k].in - f[k].out);
  });
  return f;
}

async function securityData(dateFilter) {
  const rows = await prisma.securityIncident.groupBy({
    by: ['location'], _count: true, where: { status: 'open', createdAt: dateFilter },
  });
  return rows.map(i => ({ location: i.location, count: i._count }));
}

async function auditData(dateFilter) {
  const rows = await prisma.auditLog.groupBy({ by: ['action'], _count: true, where: { timestamp: dateFilter } });
  return rows.map(a => ({ action: a.action, count: a._count }));
}

// ------------------------------------------------------------
router.get('/charts', requireAuth, async (req, res) => {
  try {
    const dept = normDept(req.user && req.user.department);
    const allowed = {};
    Object.keys(ACCESS).forEach(k => { allowed[k] = ACCESS[k].includes(dept); });
    if (!Object.values(allowed).some(Boolean)) {
      return res.status(403).json({ error: 'Not authorized for statistics' });
    }

    const to = req.query.to ? parseDay(req.query.to, true) : parseDay(ymd(new Date()), true);
    const from = req.query.from ? parseDay(req.query.from, false) : null;
    if (!to || (req.query.from && !from)) return res.status(400).json({ error: 'Invalid date' });

    const start = from || new Date(to.getFullYear(), to.getMonth(), to.getDate() - 6);
    if (start > to) return res.status(400).json({ error: 'The From date is after the To date' });
    const days = Math.round((to - start) / 86400000) + 1;
    if (days > MAX_DAYS) return res.status(400).json({ error: 'Date range too long (maximum ' + MAX_DAYS + ' days)' });

    const dateFilter = { gte: start, lte: to };
    const out = {
      range: { from: ymd(start), to: ymd(to) },
      allowed,
      clinical: null, operations: null, finance: null, security: null, audit: null,
    };

    // only the sections this user may see are queried at all
    const jobs = [];
    if (allowed.clinical)   jobs.push(clinicalData(start, to, dateFilter).then(v => { out.clinical = v; }));
    if (allowed.operations) jobs.push(operationsData(dateFilter).then(v => { out.operations = v; }));
    if (allowed.finance)    jobs.push(financeData(dateFilter).then(v => { out.finance = v; }));
    if (allowed.security)   jobs.push(securityData(dateFilter).then(v => { out.security = v; }));
    if (allowed.audit)      jobs.push(auditData(dateFilter).then(v => { out.audit = v; }));
    await Promise.all(jobs);

    res.json(out);
  } catch (e) { res.status(500).json({ error: e.message }); }
});

module.exports = router;
