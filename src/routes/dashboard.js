const express = require('express');
const prisma = require('../prismaClient');
const { requireAuth, requireDepartment } = require('../auth');

const router = express.Router();

// Require a valid token for ALL dashboard endpoints
router.use(requireAuth); 

function requireStaff(req, res, next) {
  if (!req.user) return res.status(401).json({ error: 'Staff login required', locked: true });
  next();
}

// ============================================================
// HELPER: Compute date range from query
// ============================================================
function getDateRange(period) {
  const now = new Date();
  const startOfToday = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  const startOfYesterday = new Date(startOfToday);
  startOfYesterday.setDate(startOfYesterday.getDate() - 1);

  let from, to, prevFrom, prevTo;

  switch (period) {
    case 'today':
      from = startOfToday;
      to = now;
      prevFrom = startOfYesterday;
      prevTo = startOfToday;
      break;
    case 'week':
      const weekStart = new Date(startOfToday);
      weekStart.setDate(weekStart.getDate() - now.getDay());
      const prevWeekStart = new Date(weekStart);
      prevWeekStart.setDate(prevWeekStart.getDate() - 7);
      from = weekStart;
      to = now;
      prevFrom = prevWeekStart;
      prevTo = weekStart;
      break;
    case 'month':
      const monthStart = new Date(now.getFullYear(), now.getMonth(), 1);
      const prevMonthStart = new Date(now.getFullYear(), now.getMonth() - 1, 1);
      from = monthStart;
      to = now;
      prevFrom = prevMonthStart;
      prevTo = monthStart;
      break;
    case 'last30':
      from = new Date(now.getTime() - 30 * 86400000);
      to = now;
      prevFrom = new Date(from.getTime() - 30 * 86400000);
      prevTo = from;
      break;
    default:
      from = startOfToday;
      to = now;
      prevFrom = startOfYesterday;
      prevTo = startOfToday;
  }

  return { from, to, prevFrom, prevTo };
}

function daysSince(date) {
  if (!date) return 0;
  return Math.floor((Date.now() - new Date(date).getTime()) / 86400000);
}

// ---- small helpers for modal data ----
function tally(list, keyFn) {
  const o = {};
  list.forEach(x => { const k = keyFn(x); o[k] = (o[k] || 0) + 1; });
  return o;
}

function toRows(obj) {
  return Object.entries(obj).map(([label, value]) => ({ label, value })).sort((a, b) => b.value - a.value);
}

function topWithOther(sortedRows, n) {
  if (sortedRows.length <= n) return sortedRows;
  const top = sortedRows.slice(0, n);
  const rest = sortedRows.slice(n).reduce((s, r) => s + r.value, 0);
  top.push({ label: 'Other', value: rest });
  return top;
}

function suppressRows(sortedRows, min) {
  if (min <= 1) return sortedRows;
  const keep = sortedRows.filter(r => r.value >= min);
  const otherTotal = sortedRows.filter(r => r.value < min).reduce((s, r) => s + r.value, 0);
  if (otherTotal > 0) keep.push({ label: 'Other (small groups)', value: otherTotal });
  return keep;
}

function suppressSmall(list, min) {
  if (min <= 1) return list;
  const keep = list.filter(r => r.count >= min);
  const otherTotal = list.filter(r => r.count < min).reduce((s, r) => s + r.count, 0);
  if (otherTotal > 0) keep.push({ name: 'Other (small groups)', count: otherTotal });
  return keep;
}

function avgStayDays(pts) {
  const valid = pts.filter(p => p.admissionDate && p.dischargeDate);
  if (!valid.length) return null;
  const sum = valid.reduce((s, p) => s + (new Date(p.dischargeDate) - new Date(p.admissionDate)) / 86400000, 0);
  return sum / valid.length;
}

function money(cur, n) {
  return (n < 0 ? '-' : '') + (cur === 'USD' ? '$' : 'Z$') + Math.round(Math.abs(n)).toLocaleString('en-US');
}

function projectRow(p) {
  const age = daysSince(p.updatedAt);
  const dept = p.department || 'Unknown';

  if (p.status === 'pending') {
    return {
      label: p.name, value: age, display: age + 'd blocked',
      extra: dept + ' | ' + (p.obstacleReason || 'No reason recorded'),
      kind: age > 14 ? 'critical' : 'warning',
    };
  }

  if (p.status === 'completed') {
    return { label: p.name, value: age, display: 'done ' + age + 'd ago', extra: dept, kind: 'success' };
  }

  let targetText = 'no target date';
  let overdue = false;
  if (p.targetDate) {
    const diff = Math.floor((new Date(p.targetDate).getTime() - Date.now()) / 86400000);
    if (diff < 0) { overdue = true; targetText = 'overdue by ' + Math.abs(diff) + 'd'; }
    else targetText = 'target in ' + diff + 'd';
  }
  return {
    label: p.name, value: age, display: 'updated ' + age + 'd ago',
    extra: dept + ' | ' + targetText,
    kind: overdue ? 'critical' : (age >= 7 ? 'warning' : ''),
  };
}

async function patientsInCareAt(time) {
  const [admittedBefore, dischargedBefore, deceasedBefore] = await Promise.all([
    prisma.patient.count({ where: { admissionDate: { lte: time } } }),
    prisma.patient.count({ where: { status: 'discharged', dischargeDate: { lte: time } } }),
    prisma.patient.count({ where: { status: 'deceased', updatedAt: { lte: time } } }),
  ]);
  return Math.max(0, admittedBefore - dischargedBefore - deceasedBefore);
}

// ============================================================
// DISTRIBUTION
// ============================================================
router.get('/distribution', async (req, res) => {
  try {
    const [admitted, treatment, discharged, deceased] = await Promise.all([
      prisma.patient.count({ where: { status: 'admitted' } }),
      prisma.patient.count({ where: { status: 'treatment' } }),
      prisma.patient.count({ where: { status: 'discharged' } }),
      prisma.patient.count({ where: { status: 'deceased' } }),
    ]);
    const total = admitted + treatment + discharged + deceased;
    res.json({ admitted, treatment, discharged, deceased, total });
  } catch (e) { res.status(500).json({ error: e.message }); }
});

// ============================================================
// MORNING BRIEF
// ============================================================
router.get('/morning-brief', async (req, res) => {
  try {
    const now = new Date();
    const staff = !!req.user;

    const alerts = await computeAlerts();

    const blockedProjects = await prisma.project.count({ where: { status: 'pending' } });
    const blockedList = await prisma.project.findMany({ where: { status: 'pending' }, select: { updatedAt: true } });
    const criticalProjects = blockedList.filter(p => daysSince(p.updatedAt) > 14).length;
    const totalProjects = await prisma.project.count();
    const pendingTenders = await prisma.orderRequest.count({ where: { status: 'pending' } });

    const sevenDaysAgo = new Date(Date.now() - 7 * 86400000);
    const deathsThisWeek = await prisma.statusLog.count({
      where: { newStatus: 'deceased', timestamp: { gte: sevenDaysAgo } }
    });

    const icuWard = await prisma.ward.findFirst({ where: { name: 'ICU' } });
    const icuOccupied = await prisma.patient.count({
      where: { ward: { name: 'ICU' }, status: { in: ['admitted', 'treatment'] } }
    });

    let brief = '';

    if (alerts.projects > 0) {
      brief += alerts.projects + ' projects require attention (' + blockedProjects + ' blocked). ';
    } else if (totalProjects > 0) {
      brief += 'All ' + totalProjects + ' projects are on track. ';
    }

    if (alerts.tenders > 0) {
      brief += alerts.tenders + ' stalled tenders (>14 days). ';
    }

    if (staff && pendingTenders > 0) {
      brief += 'Procurement has ' + pendingTenders + ' total approvals on your desk. ';
    }

    if (deathsThisWeek > 0) {
      brief += deathsThisWeek + ' deaths recorded this week. ';
    }

    if (icuWard && icuOccupied >= icuWard.capacity) {
      brief += 'ICU at 100% occupancy. ';
    } else if (icuWard && icuOccupied >= icuWard.capacity * 0.9) {
      brief += 'ICU at ' + Math.round((icuOccupied / icuWard.capacity) * 100) + '% occupancy. ';
    }

    if (staff && alerts.no_target > 0) {
      brief += alerts.no_target + ' departments have no headcount target set. ';
    }

    brief += 'No departments offline.';

    res.json({
      brief,
      generatedAt: now.toISOString(),
      projects: { total: blockedProjects, critical: criticalProjects },
      tenders: { stalled: alerts.tenders },
      deaths: deathsThisWeek,
      icu: icuWard && icuWard.capacity > 0
        ? { occupancy: Math.round((icuOccupied / icuWard.capacity) * 100) }
        : null,
      approvals: staff ? pendingTenders : 0,
    });
  } catch (e) {
    res.status(500).json({ error: e.message });
  }
});

// ============================================================
// TOP STATS
// ============================================================
router.get('/stats', async (req, res) => {
  try {
    const period = req.query.period || 'today';
    const { from, to, prevFrom, prevTo } = getDateRange(period);

    const patientsCurrent = await prisma.patient.count({
      where: { status: { in: ['admitted', 'treatment'] } }
    });
    const patientsPrevious = await patientsInCareAt(prevTo);
    const patientsTrend = patientsCurrent - patientsPrevious;

    const employeesActive = await prisma.employee.count({ where: { status: 'active' } });
    const pendingTenders = await prisma.orderRequest.count({ where: { status: 'pending' } });

    const [admitted, treatment, discharged, deceased] = await Promise.all([
      prisma.patient.count({ where: { status: 'admitted' } }),
      prisma.patient.count({ where: { status: 'treatment' } }),
      prisma.patient.count({ where: { status: 'discharged' } }),
      prisma.patient.count({ where: { status: 'deceased' } }),
    ]);

    const alerts = await computeAlerts();

    res.json({
      period,
      range: { from: from.toISOString(), to: to.toISOString() },
      patients: { current: patientsCurrent, previous: patientsPrevious, trend: patientsTrend },
      employees: { active: employeesActive },
      tenders: { current: pendingTenders },
      distribution: { admitted, treatment, discharged, deceased },
      distributionTotal: admitted + treatment + discharged + deceased,
      alerts: alerts.total,
      alertBreakdown: {
        files: alerts.files,
        projects: alerts.projects,
        tenders: alerts.tenders,
        equipment: alerts.equipment,
        incidents: alerts.incidents,
        no_target: alerts.no_target,
      }
    });
  } catch (e) {
    res.status(500).json({ error: e.message });
  }
});

// ============================================================
// CLINICAL OUTCOMES
// ============================================================
router.get('/clinical-outcomes', async (req, res) => {
  try {
    const period = req.query.period || 'today';
    const { from, to, prevFrom, prevTo } = getDateRange(period);

    const admitted = await prisma.patient.count({ where: { admissionDate: { gte: from, lte: to } } });
    const admittedPrev = await prisma.patient.count({ where: { admissionDate: { gte: prevFrom, lte: prevTo } } });
    const discharged = await prisma.patient.count({ where: { dischargeDate: { gte: from, lte: to } } });
    const dischargedPrev = await prisma.patient.count({ where: { dischargeDate: { gte: prevFrom, lte: prevTo } } });

    const deceasedLogs = await prisma.statusLog.findMany({
      where: { newStatus: 'deceased', timestamp: { gte: from, lte: to } },
      select: { patientId: true }
    });
    const deceased = deceasedLogs.length;

    const deceasedPrevLogs = await prisma.statusLog.findMany({
      where: { newStatus: 'deceased', timestamp: { gte: prevFrom, lte: prevTo } },
      select: { patientId: true }
    });
    const deceasedPrev = deceasedPrevLogs.length;

    res.json({
      period,
      range: { from: from.toISOString(), to: to.toISOString() },
      admitted: { current: admitted, previous: admittedPrev, trend: admitted - admittedPrev },
      discharged: { current: discharged, previous: dischargedPrev, trend: discharged - dischargedPrev },
      deceased: { current: deceased, previous: deceasedPrev, trend: deceased - deceasedPrev },
    });
  } catch (e) {
    res.status(500).json({ error: e.message });
  }
});

// ============================================================
// DEATHS BREAKDOWN
// ============================================================
router.get('/deaths-breakdown', requireDepartment(['nurses', 'medical', 'health information', 'it', 'superadmin']), async (req, res) => {
  try {
    const period = req.query.period || 'week';
    const { from, to, prevFrom, prevTo } = getDateRange(period);
    const minGroup = req.user ? 1 : 3;

    const deceasedLogs = await prisma.statusLog.findMany({
      where: { newStatus: 'deceased', timestamp: { gte: from, lte: to } },
      select: { patientId: true }
    });
    const patientIds = deceasedLogs.map(l => l.patientId);

    const deaths = await prisma.patient.findMany({
      where: { id: { in: patientIds } },
      include: { ward: { select: { name: true } } }
    });

    const previousTotal = await prisma.statusLog.count({
      where: { newStatus: 'deceased', timestamp: { gte: prevFrom, lte: prevTo } }
    });
    const dischargedInPeriod = await prisma.patient.count({
      where: { dischargeDate: { gte: from, lte: to } }
    });
    const outcomesTotal = deaths.length + dischargedInPeriod;
    const mortalityRate = outcomesTotal > 0
      ? parseFloat(((deaths.length / outcomesTotal) * 100).toFixed(1))
      : 0;

    const byWard = {};
    deaths.forEach(d => { const w = d.ward?.name || 'Unknown'; byWard[w] = (byWard[w] || 0) + 1; });

    const byDiagnosis = {};
    deaths.forEach(d => { const diag = d.causeOfDeath || 'Not specified'; byDiagnosis[diag] = (byDiagnosis[diag] || 0) + 1; });

    const byGender = { Male: 0, Female: 0, Unknown: 0 };
    deaths.forEach(d => {
      const raw = String(d.gender || '').toLowerCase();
      if (raw === 'm' || raw === 'male') byGender.Male++;
      else if (raw === 'f' || raw === 'female') byGender.Female++;
      else byGender.Unknown++;
    });

    const wardList = suppressSmall(Object.entries(byWard).map(([name, count]) => ({ name, count })).sort((a, b) => b.count - a.count), minGroup);
    const diagList = suppressSmall(Object.entries(byDiagnosis).map(([name, count]) => ({ name, count })).sort((a, b) => b.count - a.count), minGroup);

    res.json({
      period,
      range: { from: from.toISOString(), to: to.toISOString() },
      total: deaths.length,
      previousTotal,
      mortalityRate,
      byWard: wardList,
      byDiagnosis: diagList,
      byGender,
    });
  } catch (e) { res.status(500).json({ error: e.message }); }
});

// ============================================================
// ALERTS
// ============================================================
router.get('/alerts', async (req, res) => {
  try {
    const alerts = await computeAlerts();
    res.json(alerts);
  } catch (e) { res.status(500).json({ error: e.message }); }
});

async function computeAlerts() {
  const fiveDaysAgo = new Date(Date.now() - 5 * 86400000);
  const sevenDaysAgo = new Date(Date.now() - 7 * 86400000);
  const fourteenDaysAgo = new Date(Date.now() - 14 * 86400000);

  const overdueFiles = await prisma.patientFile.count({
    where: { status: 'out', checkedOutAt: { lte: fiveDaysAgo } }
  });

  const blockedProjectCount = await prisma.project.count({ where: { status: 'pending' } });
  const blockedProjects = await prisma.project.findMany({
    where: { status: 'pending' },
    select: { id: true, name: true, department: true, updatedAt: true, obstacleReason: true },
    orderBy: { updatedAt: 'asc' },
    take: 20,
  });

  const staleProjects = await prisma.project.count({
    where: { status: 'ongoing', updatedAt: { lte: sevenDaysAgo } }
  });

  const outOfOrderCount = await prisma.equipment.count({ where: { status: 'out_of_order' } });
  const outOfOrder = await prisma.equipment.findMany({
    where: { status: 'out_of_order' },
    select: { id: true, name: true, location: true },
    take: 20,
  });

  const openIncidents = await prisma.securityIncident.count({ where: { status: 'open' } });
  const stalledTenders = await prisma.orderRequest.count({
    where: { status: 'pending', createdAt: { lte: fourteenDaysAgo } }
  });

  const allDepartmentsWithEmployees = await prisma.employee.groupBy({
    by: ['department'], _count: true,
    where: { status: { in: ['active', 'on_leave', 'sick'] } },
  });
  const targets = await prisma.establishmentTarget.findMany();
  const targetedDepartments = new Set(targets.map(t => t.department));
  const noTargetCount = allDepartmentsWithEmployees.filter(d => !targetedDepartments.has(d.department)).length;

  return {
    total: overdueFiles + blockedProjectCount + staleProjects + outOfOrderCount + openIncidents + stalledTenders + noTargetCount,
    files: overdueFiles,
    projects: blockedProjectCount + staleProjects,
    tenders: stalledTenders,
    equipment: outOfOrderCount,
    incidents: openIncidents,
    no_target: noTargetCount,
    details: {
      blockedProjects: blockedProjects.map(p => ({
        id: p.id,
        name: p.name,
        department: p.department,
        reason: p.obstacleReason,
        daysStale: daysSince(p.updatedAt),
      })),
      outOfOrder: outOfOrder.map(e => ({ id: e.id, name: e.name, location: e.location })),
    }
  };
}

// ============================================================
// DEPARTMENTS
// ============================================================
router.get('/departments', async (req, res) => {
  try {
    const [
      patientsAdmitted, patientsTreatment, followUpsDue,
      bodiesInMortuary, scansPending, scansInProgress,
      studentsActive, inventoryCritical, inventoryLow,
      tendersPending, tendersAwaiting,
      platesToday, laundrySentToday, laundryReceivedToday,
      incidentsOpen, filesOverdue,
      equipmentOperational, equipmentOutOfOrder,
      employeesActive, employeesOnLeave,
      transactionsToday,
    ] = await Promise.all([
      prisma.patient.count({ where: { status: 'admitted' } }),
      prisma.patient.count({ where: { status: 'treatment' } }),
      prisma.patient.count({ where: { nextReviewDate: { gte: new Date(new Date().setHours(0, 0, 0, 0)), lte: new Date(new Date().setHours(23, 59, 59, 999)) } } }),
      prisma.mortuaryRecord.count({ where: { status: 'in_mortuary' } }),
      prisma.scanRequest.count({ where: { status: 'pending' } }),
      prisma.scanRequest.count({ where: { status: 'in_progress' } }),
      prisma.schoolStudent.count({ where: { status: 'active' } }),
      prisma.inventoryItem.count({ where: { quantity: { lt: 10 } } }),
      prisma.inventoryItem.count({ where: { quantity: { gte: 10, lt: 50 } } }),
      prisma.orderRequest.count({ where: { status: 'pending' } }),
      prisma.orderRequest.count({ where: { status: 'awaiting_quotation' } }),
      prisma.mealDelivery.aggregate({ where: { createdAt: { gte: new Date(new Date().setHours(0, 0, 0, 0)) } }, _sum: { quantity: true } }),
      prisma.linenMovement.aggregate({ where: { type: 'sent', createdAt: { gte: new Date(new Date().setHours(0, 0, 0, 0)) } }, _sum: { quantity: true } }),
      prisma.linenMovement.aggregate({ where: { type: 'received', createdAt: { gte: new Date(new Date().setHours(0, 0, 0, 0)) } }, _sum: { quantity: true } }),
      prisma.securityIncident.count({ where: { status: 'open' } }),
      prisma.patientFile.count({ where: { status: 'out', checkedOutAt: { lte: new Date(Date.now() - 5 * 86400000) } } }),
      prisma.equipment.count({ where: { status: 'operational' } }),
      prisma.equipment.count({ where: { status: 'out_of_order' } }),
      prisma.employee.count({ where: { status: 'active' } }),
      prisma.employee.count({ where: { status: 'on_leave' } }),
      prisma.cashFlow.count({ where: { date: { gte: new Date(new Date().setHours(0, 0, 0, 0)) } } }),
    ]);

    function health(criticalCount) {
      if (criticalCount > 0) return 'critical';
      return 'healthy';
    }

    const list = [
      { id: 'nurses', name: 'Nurses', category: 'Clinical', status: 'healthy', stats: { admitted: patientsAdmitted, followUps: followUpsDue } },
      { id: 'medical', name: 'Medical', category: 'Clinical', status: 'healthy', stats: { treatment: patientsTreatment, admitted: patientsAdmitted } },
      { id: 'mortuary', name: 'Mortuary', category: 'Clinical', status: 'healthy', stats: { inMortuary: bodiesInMortuary } },
      { id: 'radiography', name: 'Radiography', category: 'Clinical', status: 'healthy', stats: { pending: scansPending, inProgress: scansInProgress } },
      { id: 'schools', name: 'Schools', category: 'Clinical', status: 'healthy', stats: { active: studentsActive } },
      { id: 'stores', name: 'Stores', category: 'Operations', status: health(inventoryCritical), stats: { critical: inventoryCritical, low: inventoryLow } },
      { id: 'procurement', name: 'Procurement', category: 'Operations', status: health(tendersPending), stats: { pending: tendersPending, awaiting: tendersAwaiting } },
      { id: 'it', name: 'IT', category: 'Operations', status: 'healthy', stats: { users: 21 } },
      { id: 'catering', name: 'Catering', category: 'Operations', status: 'healthy', stats: { platesToday: platesToday._sum.quantity || 0 } },
      { id: 'laundry', name: 'Laundry', category: 'Operations', status: 'healthy', stats: { sent: laundrySentToday._sum.quantity || 0, received: laundryReceivedToday._sum.quantity || 0 } },
      { id: 'security', name: 'Security', category: 'Operations', status: health(incidentsOpen), stats: { openIncidents: incidentsOpen } },
      { id: 'biomedical', name: 'Biomedical', category: 'Operations', status: health(equipmentOutOfOrder), stats: { operational: equipmentOperational, outOfOrder: equipmentOutOfOrder } },
      { id: 'hr', name: 'HR', category: 'Admin', status: 'healthy', stats: { active: employeesActive, onLeave: employeesOnLeave } },
      { id: 'accounts', name: 'Accounts', category: 'Admin', status: 'healthy', stats: { transactionsToday: transactionsToday } },
      { id: 'healthinfo', name: 'Health Info', category: 'Admin', status: health(filesOverdue), stats: { overdueFiles: filesOverdue } },
    ];

    res.json(list);
  } catch (e) { res.status(500).json({ error: e.message }); }
});

// ============================================================
// ACTIVITY FEED
// ============================================================
router.get('/activity', async (req, res) => {
  try {
    const staff = !!req.user;
    const events = [];

    const patients = await prisma.patient.findMany({
      orderBy: { updatedAt: 'desc' }, take: 5,
      select: { id: true, status: true, updatedAt: true, ward: { select: { name: true } } },
    });
    patients.forEach(p => events.push({
      type: 'patient', severity: 'info',
      message: staff
        ? 'Patient #' + p.id + ' - ' + p.status + (p.ward ? ' at ' + p.ward.name : '')
        : 'Patient record updated - ' + p.status,
      timestamp: p.updatedAt, portal: 'nurses',
    }));

    const tenders = await prisma.orderRequest.findMany({
      orderBy: { createdAt: 'desc' }, take: 5,
      select: { id: true, itemName: true, status: true, createdAt: true },
    });
    tenders.forEach(t => events.push({
      type: 'tender', severity: t.status === 'pending' ? 'warning' : 'info',
      message: 'Tender #' + t.id + ' - ' + t.itemName + ' (' + t.status + ')',
      timestamp: t.createdAt, portal: 'procurement',
    }));

    const incidents = await prisma.securityIncident.findMany({
      where: { status: 'open' }, orderBy: { createdAt: 'desc' }, take: 5,
      select: { type: true, location: true, createdAt: true },
    });
    incidents.forEach(i => events.push({
      type: 'incident', severity: 'critical',
      message: staff ? 'Security: ' + i.type + ' at ' + i.location : 'Security: ' + i.type + ' reported',
      timestamp: i.createdAt, portal: 'security',
    }));

    const scans = await prisma.scanRequest.findMany({
      orderBy: { createdAt: 'desc' }, take: 3,
      select: { id: true, scanType: true, status: true, createdAt: true, patientId: true },
    });
    scans.forEach(s => events.push({
      type: 'scan', severity: s.status === 'completed' ? 'info' : 'warning',
      message: staff
        ? s.scanType + ' for Patient #' + s.patientId + ' - ' + s.status
        : s.scanType + ' scan - ' + s.status,
      timestamp: s.createdAt, portal: 'radiography',
    }));

    const valid = events.filter(e => e.timestamp && !isNaN(new Date(e.timestamp).getTime()));
    valid.sort((a, b) => new Date(b.timestamp) - new Date(a.timestamp));
    res.json(valid.slice(0, 20));
  } catch (e) { res.status(500).json({ error: e.message }); }
});

// ============================================================
// FINANCE
// ============================================================
router.get('/finance', requireStaff, requireDepartment(['accounts', 'it', 'superadmin']), async (req, res) => {
  try {
    const period = req.query.period || 'today';
    const { from, to } = getDateRange(period);

    const flows = await prisma.cashFlow.findMany({
      where: { date: { gte: from, lte: to } },
      select: { type: true, currency: true, amount: true },
    });

    let usdNet = 0;
    let zwgNet = 0;
    flows.forEach(f => {
      const signed = f.type === 'in' ? f.amount : -f.amount;
      if (f.currency === 'USD') usdNet += signed;
      else if (f.currency === 'ZWG') zwgNet += signed;
    });

    res.json({ period, usdNet, zwgNet, totalTransactions: flows.length });
  } catch (e) { res.status(500).json({ error: e.message }); }
});

// ============================================================
// BREAKDOWN
// ============================================================
const STAFF_ONLY_TYPES = [
  'cashflow-list', 'cashflow-by-currency',
  'movements-list',
  'headcount-by-dept', 'departments-without-targets',
  'disciplinary-list',
  'inventory-list', 'inventory-by-category',
  'users-by-department',
  'audit-by-action', 'audit-recent',
];

const STATUS_LABELS = {
  pending: 'Pending',
  awaiting_quotation: 'Awaiting Quotation',
  ordered: 'Ordered',
  received: 'Received',
  in_storage: 'In Storage',
  open: 'Open',
  under_investigation: 'Under Investigation',
  resolved: 'Resolved',
  dismissed: 'Dismissed',
};

const PERIOD_LABELS = {
  today: 'Today',
  week: 'This Week',
  month: 'This Month',
  last30: 'Last 30 Days',
  all: 'All Time',
};


const BREAKDOWN_ROLES = {
  'cashflow-list': ['accounts', 'it', 'superadmin'],
  'cashflow-by-currency': ['accounts', 'it', 'superadmin'],
  'movements-list': ['hr', 'it', 'superadmin'],
  'headcount-by-dept': ['hr', 'it', 'superadmin'],
  'departments-without-targets': ['hr', 'it', 'superadmin'],
  'disciplinary-list': ['hr', 'it', 'superadmin'],
  'employees-list': ['hr', 'it', 'superadmin'],
  'inventory-list': ['stores', 'procurement', 'accounts', 'it', 'superadmin'],
  'inventory-by-category': ['stores', 'procurement', 'accounts', 'it', 'superadmin'],
  'users-by-department': ['it', 'superadmin'],
  'audit-by-action': ['superadmin'],
  'audit-recent': ['superadmin'],
  'admitted-list': ['nurses', 'medical', 'health information', 'it', 'superadmin'],
  'discharged-list': ['nurses', 'medical', 'health information', 'it', 'superadmin'],
};
function checkBreakdownAccess(req, res, type) {
  const allowed = BREAKDOWN_ROLES[type];
  if (!allowed) return true;
  const dept = String((req.user && req.user.department) || '').toLowerCase();
  if (dept === 'superadmin' || allowed.includes(dept)) return true;
  res.status(403).json({ error: 'Not authorized for this breakdown' });
  return false;
}

router.get('/breakdown', async (req, res) => {
  try {
    const type = req.query.type;
    if (!checkBreakdownAccess(req, res, type)) return;
    const period = req.query.period || 'today';
    const { from, to } = getDateRange(period);
    const staff = !!req.user;

    if (STAFF_ONLY_TYPES.includes(type) && !staff) {
      return res.status(401).json({ error: 'Staff login required', locked: true });
    }

    const periodLabel = PERIOD_LABELS[period] || period;

    let title = '';
    let unit = '';
    let rows = [];
    let view = 'bars';
    let sections = null;
    let summary = null;
    let counts = null;
    let showPercent = false;
    let totalOverride = null;
    let skipSort = false;

    const wards = await prisma.ward.findMany({ orderBy: { name: 'asc' } });
    const wardName = {};
    wards.forEach(w => { wardName[w.id] = w.name; });

    switch (type) {
      case 'patients-by-ward': {
        title = 'Patients In Care - Bed Occupancy';
        unit = 'patients';
        const patients = await prisma.patient.findMany({
          where: { status: { in: ['admitted', 'treatment'] } },
          select: { wardId: true, status: true },
        });
        const byWard = {};
        patients.forEach(p => {
          const wid = p.wardId || 0;
          if (!byWard[wid]) byWard[wid] = { admitted: 0, treatment: 0 };
          byWard[wid][p.status]++;
        });
        rows = wards.map(w => {
          const c = byWard[w.id] || { admitted: 0, treatment: 0 };
          return {
            label: w.name, value: c.admitted + c.treatment, capacity: w.capacity,
            extra: c.admitted + ' admitted | ' + c.treatment + ' in treatment',
          };
        });
        if (byWard[0]) {
          rows.push({ label: 'Unassigned', value: byWard[0].admitted + byWard[0].treatment, capacity: null });
        }
        const totalBeds = wards.reduce((s, w) => s + w.capacity, 0);
        const assigned = patients.length - (byWard[0] ? byWard[0].admitted + byWard[0].treatment : 0);
        const occupancyPct = totalBeds > 0 ? Math.round((assigned / totalBeds) * 100) : 0;
        summary = [
          { label: 'In care', value: patients.length },
          { label: 'Free beds', value: Math.max(0, totalBeds - assigned) },
          { label: 'Occupancy', value: occupancyPct + '%', kind: occupancyPct >= 90 ? 'critical' : (occupancyPct >= 80 ? 'warning' : 'success') },
        ];
        totalOverride = patients.length;
        showPercent = true;
        break;
      }

      case 'employees-list': {
        title = 'Active Employees - By Department';
        unit = 'employees';
        const emps = await prisma.employee.findMany({
          where: { status: 'active' },
          select: { department: true, role: true },
        });
        const byDept = {};
        emps.forEach(e => {
          if (!byDept[e.department]) byDept[e.department] = { count: 0, roles: {} };
          byDept[e.department].count++;
          byDept[e.department].roles[e.role] = (byDept[e.department].roles[e.role] || 0) + 1;
        });
        rows = Object.entries(byDept).map(([dept, d]) => ({
          label: dept,
          value: d.count,
          extra: Object.entries(d.roles).sort((a, b) => b[1] - a[1]).slice(0, 3).map(([r, n]) => r + ' ' + n).join(', '),
        }));
        totalOverride = emps.length;
        showPercent = true;
        break;
      }

      case 'tenders-list': {
        const statusFilter = req.query.status;
        title = (statusFilter ? (STATUS_LABELS[statusFilter] || statusFilter) : 'All') + ' Tenders - By Age';
        unit = 'tenders';

        const where = {};
        if (statusFilter) where.status = statusFilter;

        const tenders = await prisma.orderRequest.findMany({ where });
        let fresh = 0, aging = 0, stalled = 0, oldest = 0;
        const byDept = {};

        tenders.forEach(t => {
          const age = daysSince(t.createdAt);
          if (age >= 14) stalled++;
          else if (age >= 7) aging++;
          else fresh++;
          if (age > oldest) oldest = age;

          const dept = t.originatorDepartment || t.requestingDepartment || 'Unknown';
          if (!byDept[dept]) byDept[dept] = { count: 0, oldestAge: 0 };
          byDept[dept].count++;
          if (age > byDept[dept].oldestAge) byDept[dept].oldestAge = age;
        });

        sections = [
          {
            title: 'By Age', keepOrder: true, showPercent: true,
            rows: [
              { label: 'Under 7 days', value: fresh, kind: 'success' },
              { label: '7-13 days', value: aging, kind: 'warning' },
              { label: '14+ days (stalled)', value: stalled, kind: 'critical' },
            ],
          },
          {
            title: 'By Department',
            rows: Object.entries(byDept).map(([dept, d]) => ({
              label: dept,
              value: d.count,
              extra: 'oldest: ' + d.oldestAge + 'd',
              kind: d.oldestAge >= 14 ? 'critical' : (d.oldestAge >= 7 ? 'warning' : ''),
            })),
          },
        ];
        summary = [
          { label: 'Total', value: tenders.length },
          { label: 'Stalled 14d+', value: stalled, kind: stalled > 0 ? 'critical' : 'success' },
          { label: 'Oldest', value: oldest + 'd' },
        ];
        totalOverride = tenders.length;
        break;
      }

      case 'tenders-stalled': {
        title = 'Stalled Tenders (14+ days) - By Department';
        unit = 'tenders';
        const fourteenAgo = new Date(Date.now() - 14 * 86400000);
        const tenders = await prisma.orderRequest.findMany({
          where: { status: 'pending', createdAt: { lte: fourteenAgo } },
        });
        const byDept = {};
        let oldest = 0;
        tenders.forEach(t => {
          const dept = t.originatorDepartment || t.requestingDepartment || 'Unknown';
          if (!byDept[dept]) byDept[dept] = { count: 0, oldestAge: 0 };
          byDept[dept].count++;
          const age = daysSince(t.createdAt);
          if (age > byDept[dept].oldestAge) byDept[dept].oldestAge = age;
          if (age > oldest) oldest = age;
        });
        rows = Object.entries(byDept).map(([dept, d]) => ({
          label: dept,
          value: d.count,
          extra: 'oldest: ' + d.oldestAge + 'd',
          kind: 'critical',
        }));
        summary = [
          { label: 'Stalled', value: tenders.length, kind: 'critical' },
          { label: 'Oldest', value: oldest + 'd' },
        ];
        totalOverride = tenders.length;
        break;
      }

      case 'admitted-list': {
        title = 'Admissions (' + periodLabel + ')';
        unit = 'cases';
        const pts = await prisma.patient.findMany({
          where: { admissionDate: { gte: from, lte: to } },
          select: { diagnosis: true, wardId: true },
        });
        sections = [
          { title: 'Top Diagnoses', rows: topWithOther(toRows(tally(pts, p => p.diagnosis || 'Not recorded')), 8) },
          { title: 'By Ward', rows: toRows(tally(pts, p => wardName[p.wardId] || 'Unassigned')) },
        ];
        summary = [{ label: 'Admitted', value: pts.length }];
        totalOverride = pts.length;
        showPercent = true;
        break;
      }

      case 'discharged-list': {
        title = 'Discharges (' + periodLabel + ')';
        unit = 'patients';
        const pts = await prisma.patient.findMany({
          where: { dischargeDate: { gte: from, lte: to } },
          select: { outcome: true, wardId: true, admissionDate: true, dischargeDate: true },
        });
        const avg = avgStayDays(pts);
        sections = [
          { title: 'Outcomes', rows: toRows(tally(pts, p => p.outcome || 'Not recorded')) },
          { title: 'By Ward', rows: toRows(tally(pts, p => wardName[p.wardId] || 'Unassigned')) },
        ];
        summary = [
          { label: 'Discharged', value: pts.length },
          { label: 'Avg stay', value: avg === null ? '-' : avg.toFixed(1) + ' days' },
        ];
        totalOverride = pts.length;
        showPercent = true;
        break;
      }

      case 'distribution-admitted':
      case 'distribution-treatment': {
        const status = type === 'distribution-admitted' ? 'admitted' : 'treatment';
        title = status === 'admitted' ? 'Currently Admitted - By Ward' : 'Currently In Treatment - By Ward';
        unit = 'patients';
        const inCare = await prisma.patient.findMany({
          where: { status: { in: ['admitted', 'treatment'] } },
          select: { wardId: true, status: true },
        });
        const careByWard = {};
        const statusByWard = {};
        inCare.forEach(p => {
          const wid = p.wardId || 0;
          careByWard[wid] = (careByWard[wid] || 0) + 1;
          if (p.status === status) statusByWard[wid] = (statusByWard[wid] || 0) + 1;
        });
        rows = wards.map(w => ({
          label: w.name, value: statusByWard[w.id] || 0,
          capacity: w.capacity, inCare: careByWard[w.id] || 0,
        }));
        if (statusByWard[0]) rows.push({ label: 'Unassigned', value: statusByWard[0] });
        const statusTotal = inCare.filter(p => p.status === status).length;
        summary = [
          { label: status === 'admitted' ? 'Admitted' : 'In treatment', value: statusTotal },
          { label: 'Total in care', value: inCare.length },
        ];
        totalOverride = statusTotal;
        showPercent = true;
        break;
      }

      case 'distribution-discharged': {
        title = 'Discharged - By Ward (All Time)';
        unit = 'patients';
        const pts = await prisma.patient.findMany({
          where: { status: 'discharged' },
          select: { wardId: true, outcome: true, admissionDate: true, dischargeDate: true },
        });
        const avg = avgStayDays(pts);
        sections = [
          { title: 'By Ward', rows: toRows(tally(pts, p => wardName[p.wardId] || 'Unassigned')) },
          { title: 'Outcomes', rows: toRows(tally(pts, p => p.outcome || 'Not recorded')) },
        ];
        summary = [
          { label: 'Discharged', value: pts.length },
          { label: 'Avg stay', value: avg === null ? '-' : avg.toFixed(1) + ' days' },
        ];
        totalOverride = pts.length;
        showPercent = true;
        break;
      }

      case 'distribution-deceased': {
        title = 'Deceased - By Ward (All Time)';
        unit = 'patients';
        const pts = await prisma.patient.findMany({ where: { status: 'deceased' }, select: { wardId: true } });
        rows = suppressRows(toRows(tally(pts, p => wardName[p.wardId] || 'Unassigned')), staff ? 1 : 3);
        summary = [{ label: 'Deceased', value: pts.length }];
        totalOverride = pts.length;
        showPercent = true;
        break;
      }

      case 'projects-list':
      case 'projects-attention': {
        const statusFilter = req.query.status;
        view = 'list';
        unit = 'projects';
        skipSort = true;

        let projects;
        if (type === 'projects-attention') {
          title = 'Projects Needing Attention (Blocked or Stale)';
          const sevenAgo = new Date(Date.now() - 7 * 86400000);
          projects = await prisma.project.findMany({
            where: { OR: [{ status: 'pending' }, { status: 'ongoing', updatedAt: { lte: sevenAgo } }] },
            select: { name: true, department: true, status: true, updatedAt: true, targetDate: true, obstacleReason: true },
          });
        } else {
          const names = { pending: 'Blocked Projects', ongoing: 'Ongoing Projects', completed: 'Completed Projects' };
          title = statusFilter ? (names[statusFilter] || (statusFilter + ' Projects')) : 'All Projects';
          const where = {};
          if (statusFilter) where.status = statusFilter;
          projects = await prisma.project.findMany({
            where,
            select: { name: true, department: true, status: true, updatedAt: true, targetDate: true, obstacleReason: true },
          });
        }

        rows = projects.map(projectRow);
        const rank = k => (k === 'critical' ? 0 : (k === 'warning' ? 1 : 2));
        rows.sort((a, b) => rank(a.kind) - rank(b.kind) || (statusFilter === 'completed' ? a.value - b.value : b.value - a.value));

        summary = [
          { label: 'Projects', value: projects.length },
          { label: 'Blocked', value: projects.filter(p => p.status === 'pending').length, kind: 'critical' },
          { label: 'Overdue / stale', value: rows.filter(r => r.kind === 'critical' || r.kind === 'warning').length, kind: 'warning' },
        ];
        totalOverride = projects.length;
        break;
      }

      case 'projects-by-department': {
        title = 'Projects - By Department';
        unit = 'projects';
        view = 'bars';
        const projects = await prisma.project.findMany({ select: { department: true, status: true } });
        const byDept = {};
        projects.forEach(p => {
          if (!byDept[p.department]) byDept[p.department] = { count: 0, pending: 0 };
          byDept[p.department].count++;
          if (p.status === 'pending') byDept[p.department].pending++;
        });
        rows = Object.entries(byDept).map(([label, d]) => ({
          label, value: d.count,
          extra: d.pending > 0 ? d.pending + ' blocked' : undefined,
        }));
        break;
      }

      case 'cashflow-list': {
        const currency = req.query.currency;
        unit = 'transactions';

        const flows = await prisma.cashFlow.findMany({
          where: { date: { gte: from, lte: to }, ...(currency ? { currency } : {}) },
          select: { source: true, type: true, currency: true, amount: true },
        });

        const build = (cur) => {
          const list = flows.filter(f => f.currency === cur);
          const bySource = {};
          let inn = 0;
          let out = 0;
          list.forEach(f => {
            const src = f.source || 'Other';
            if (!bySource[src]) bySource[src] = { inn: 0, out: 0, count: 0 };
            bySource[src].count++;
            if (f.type === 'in') { bySource[src].inn += f.amount; inn += f.amount; }
            else { bySource[src].out += f.amount; out += f.amount; }
          });
          const built = Object.entries(bySource).map(([src, d]) => {
            const net = d.inn - d.out;
            return {
              label: src, value: net, display: money(cur, net),
              extra: 'In ' + money(cur, d.inn) + ' | Out ' + money(cur, d.out) + ' | ' + d.count + ' txns',
              kind: net < 0 ? 'critical' : 'success',
            };
          }).sort((a, b) => Math.abs(b.value) - Math.abs(a.value));
          return { rows: built, inn, out, net: inn - out };
        };

        view = 'list';
        skipSort = true;
        totalOverride = flows.length;

        if (currency) {
          const b = build(currency);
          title = 'Cash Flow - ' + currency + ' (' + periodLabel + ')';
          rows = b.rows;
          summary = [
            { label: 'In', value: money(currency, b.inn), kind: 'success' },
            { label: 'Out', value: money(currency, b.out), kind: 'warning' },
            { label: 'Net', value: money(currency, b.net), kind: b.net < 0 ? 'critical' : 'success' },
          ];
        } else {
          const usd = build('USD');
          const zwg = build('ZWG');
          title = 'Cash Flow - By Source (' + periodLabel + ')';
          sections = [
            { title: 'USD', view: 'list', keepOrder: true, rows: usd.rows },
            { title: 'ZWG', view: 'list', keepOrder: true, rows: zwg.rows },
          ];
          summary = [
            { label: 'USD net', value: money('USD', usd.net), kind: usd.net < 0 ? 'critical' : 'success' },
            { label: 'ZWG net', value: money('ZWG', zwg.net), kind: zwg.net < 0 ? 'critical' : 'success' },
            { label: 'Transactions', value: flows.length },
          ];
        }
        break;
      }

      case 'cashflow-by-currency': {
        title = 'Cash Flow - By Currency & Direction (' + periodLabel + ')';
        unit = 'transactions';
        view = 'bars';
        const flows = await prisma.cashFlow.findMany({
          where: { date: { gte: from, lte: to } },
          select: { type: true, currency: true, amount: true },
        });
        const byKey = {};
        flows.forEach(f => {
          const k = f.currency + ' ' + (f.type === 'in' ? 'IN' : 'OUT');
          if (!byKey[k]) byKey[k] = { count: 0, amount: 0 };
          byKey[k].count++;
          byKey[k].amount += f.amount;
        });
        rows = Object.entries(byKey).map(([label, d]) => ({
          label, value: d.count,
          extra: (label.includes('USD') ? '$' : 'Z$') + d.amount.toFixed(0),
        }));
        break;
      }

      case 'headcount-by-dept': {
        const group = req.query.group;
        unit = 'departments';
        skipSort = true;

        const depts = await prisma.employee.groupBy({
          by: ['department'],
          _count: true,
          where: { status: { in: ['active', 'on_leave', 'sick'] } },
        });

        const targets = await prisma.establishmentTarget.findMany();
        const tMap = {};
        targets.forEach(t => { tMap[t.department] = t; });

        const countMap = {};
        depts.forEach(d => { countMap[d.department] = d._count; });
        targets.forEach(t => { if (countMap[t.department] === undefined) countMap[t.department] = 0; });

        const all = Object.entries(countMap).map(([department, current]) => {
          const t = tMap[department];
          let status = 'none';
          let extra = 'No target set';
          let kind = 'warning';
          let gap = 0;

          if (t) {
            const band = t.minHeadcount + (t.maxHeadcount ? '-' + t.maxHeadcount : '+');
            if (current < t.minHeadcount) {
              status = 'below';
              gap = t.minHeadcount - current;
              extra = 'Short by ' + gap + ' | target ' + band;
              kind = 'critical';
            } else if (t.maxHeadcount && current > t.maxHeadcount) {
              status = 'above';
              gap = current - t.maxHeadcount;
              extra = 'Over by ' + gap + ' | target ' + band;
              kind = 'warning';
            } else {
              status = 'adequate';
              extra = 'Within target ' + band;
              kind = 'success';
            }
          }

          return { label: department, value: current, extra, kind, gap, status };
        });

        counts = {
          below: all.filter(r => r.status === 'below').length,
          above: all.filter(r => r.status === 'above').length,
          adequate: all.filter(r => r.status === 'adequate').length,
          none: all.filter(r => r.status === 'none').length,
        };

        const titles = {
          below: 'Departments Below Target',
          above: 'Departments Above Target',
          none: 'Departments Without Targets',
          adequate: 'Departments Within Target',
        };
        title = titles[group] || 'Headcount vs Target';

        rows = group ? all.filter(r => r.status === group) : all;
        const order = { below: 0, none: 1, above: 2, adequate: 3 };
        rows.sort((a, b) => order[a.status] - order[b.status] || b.gap - a.gap || b.value - a.value);

        summary = [
          { label: 'Below', value: counts.below, kind: counts.below > 0 ? 'critical' : 'success' },
          { label: 'Above', value: counts.above, kind: counts.above > 0 ? 'warning' : 'success' },
          { label: 'Within', value: counts.adequate, kind: 'success' },
          { label: 'No target', value: counts.none, kind: counts.none > 0 ? 'warning' : 'success' },
        ];
        totalOverride = rows.length;
        break;
      }

      case 'departments-without-targets': {
        title = 'Departments Without Headcount Targets';
        unit = 'departments';
        view = 'bars';

        const depts = await prisma.employee.groupBy({
          by: ['department'],
          _count: true,
          where: { status: { in: ['active', 'on_leave', 'sick'] } },
        });

        const targets = await prisma.establishmentTarget.findMany();
        const targetedDepartments = new Set(targets.map(t => t.department));

        rows = depts
          .filter(d => !targetedDepartments.has(d.department))
          .map(d => ({
            label: d.department,
            value: d._count,
            extra: 'staff | no target set',
            kind: 'warning',
          }));
        totalOverride = rows.length;
        break;
      }

      case 'movements-list': {
        const typeFilter = req.query.movementType;
        unit = 'staff';

        const all = await prisma.employeeMovement.findMany({
          where: { createdAt: { gte: from, lte: to } },
          include: { employee: { select: { department: true } } },
        });

        counts = {
          total: all.length,
          transfer: all.filter(m => m.movementType === 'transfer').length,
          retirement: all.filter(m => m.movementType === 'retirement').length,
          resignation: all.filter(m => m.movementType === 'resignation').length,
        };

        const movs = typeFilter ? all.filter(m => m.movementType === typeFilter) : all;
        const typeNames = { transfer: 'Transfers', retirement: 'Retirements', resignation: 'Resignations' };
        title = (typeFilter ? typeNames[typeFilter] : 'Establishment Movements') + ' (' + periodLabel + ')';

        const deptOf = (m) => {
          if (m.movementType === 'transfer') return m.fromDepartment || 'Unknown';
          return m.employee ? m.employee.department : 'Unknown';
        };

        showPercent = true;
        totalOverride = movs.length;

        if (typeFilter === 'transfer') {
          sections = [
            { title: 'Moves (From to To)', rows: toRows(tally(movs, m => (m.fromDepartment || 'Unknown') + ' to ' + (m.toDepartment || 'Unknown'))) },
          ];
          summary = [{ label: 'Transfers', value: movs.length }];
        } else if (typeFilter === 'retirement') {
          const yos = movs.filter(m => m.yearsOfService !== null && m.yearsOfService !== undefined);
          const avgYos = yos.length ? (yos.reduce((s, m) => s + m.yearsOfService, 0) / yos.length).toFixed(1) : '-';
          sections = [{ title: 'By Department', rows: toRows(tally(movs, deptOf)) }];
          summary = [
            { label: 'Retirements', value: movs.length },
            { label: 'Avg service', value: avgYos === '-' ? '-' : avgYos + ' yrs' },
          ];
        } else if (typeFilter === 'resignation') {
          sections = [
            { title: 'By Department', rows: toRows(tally(movs, deptOf)) },
            { title: 'Reasons', rows: toRows(tally(movs, m => m.reason || 'Not recorded')) },
          ];
          summary = [{ label: 'Resignations', value: movs.length }];
        } else {
          const net = {};
          movs.forEach(m => {
            if (m.movementType === 'transfer') {
              const f = m.fromDepartment || 'Unknown';
              const t = m.toDepartment || 'Unknown';
              net[f] = (net[f] || 0) - 1;
              net[t] = (net[t] || 0) + 1;
            } else {
              const d = deptOf(m);
              net[d] = (net[d] || 0) - 1;
            }
          });
          const netRows = Object.entries(net)
            .map(([label, value]) => ({
              label, value,
              display: (value > 0 ? '+' : '') + value,
              kind: value < 0 ? 'critical' : (value > 0 ? 'success' : ''),
            }))
            .sort((a, b) => a.value - b.value);

          sections = [
            {
              title: 'By Type', keepOrder: true,
              rows: [
                { label: 'Transfers', value: counts.transfer },
                { label: 'Retirements', value: counts.retirement },
                { label: 'Resignations', value: counts.resignation },
              ],
            },
            { title: 'By Department', rows: toRows(tally(movs, deptOf)) },
            { title: 'Net Headcount Effect', view: 'list', keepOrder: true, showPercent: false, rows: netRows },
          ];
          summary = [
            { label: 'Total', value: counts.total },
            { label: 'Transfers', value: counts.transfer },
            { label: 'Retirements', value: counts.retirement },
            { label: 'Resignations', value: counts.resignation },
          ];
        }
        break;
      }

      case 'disciplinary-list': {
        const statusFilter = req.query.status;
        unit = 'cases';

        const all = await prisma.disciplinaryCase.findMany({
          where: { reportedDate: { gte: from, lte: to } },
          select: {
            status: true, offenseType: true, reportedDate: true,
            employee: { select: { department: true } },
          },
        });

        const last30 = await prisma.disciplinaryCase.count({
          where: { reportedDate: { gte: new Date(Date.now() - 30 * 86400000), lte: new Date() } },
        });

        counts = {
          total: all.length,
          open: all.filter(c => c.status === 'open').length,
          under_investigation: all.filter(c => c.status === 'under_investigation').length,
          resolved: all.filter(c => c.status === 'resolved').length,
          dismissed: all.filter(c => c.status === 'dismissed').length,
          last30,
        };

        const cases = statusFilter ? all.filter(c => c.status === statusFilter) : all;
        title = (statusFilter ? (STATUS_LABELS[statusFilter] || statusFilter) + ' Cases' : 'Disciplinary Cases') + ' (' + periodLabel + ')';

        const longOpen = cases.filter(c =>
          (c.status === 'open' || c.status === 'under_investigation') && daysSince(c.reportedDate) > 14
        ).length;

        sections = [
          { title: 'By Offense Type', rows: suppressRows(toRows(tally(cases, c => c.offenseType || 'Other')), 3) },
          { title: 'By Department', rows: suppressRows(toRows(tally(cases, c => (c.employee ? c.employee.department : 'Unknown'))), 3) },
        ];
        summary = [
          { label: 'Cases', value: cases.length },
          { label: 'Open 14d+', value: longOpen, kind: longOpen > 0 ? 'critical' : 'success' },
        ];
        showPercent = true;
        totalOverride = cases.length;
        break;
      }

      case 'inventory-list': {
        const bucket = req.query.bucket;
        unit = 'items';
        view = 'list';
        skipSort = true;

        const items = await prisma.inventoryItem.findMany({ orderBy: { quantity: 'asc' } });

        const openOrders = await prisma.orderRequest.findMany({
          where: { status: { in: ['pending', 'awaiting_quotation', 'ordered'] } },
          select: { itemName: true, status: true },
        });
        const orderMap = {};
        openOrders.forEach(o => {
          if (!orderMap[o.itemName]) orderMap[o.itemName] = [];
          orderMap[o.itemName].push(o.status);
        });
        const orderText = (name) => {
          const st = orderMap[name];
          if (!st) return 'no open order';
          if (st.includes('ordered')) return 'order placed';
          if (st.includes('awaiting_quotation')) return 'awaiting quotation';
          return 'request pending';
        };

        let filtered = items;
        const titles = {
          critical: 'Critical Stock (under 10)',
          low: 'Low Stock (10-49)',
          adequate: 'Adequate Stock (50+)',
        };
        if (bucket === 'critical') filtered = items.filter(i => i.quantity < 10);
        else if (bucket === 'low') filtered = items.filter(i => i.quantity >= 10 && i.quantity < 50);
        else if (bucket === 'adequate') filtered = items.filter(i => i.quantity >= 50);
        title = titles[bucket] || 'All Inventory Items';

        rows = filtered.map(i => ({
          label: i.name,
          value: i.quantity,
          display: i.quantity + ' ' + i.unit,
          extra: (i.category || 'Uncategorised') + ' | ' +
            (i.lastReceived ? 'received ' + daysSince(i.lastReceived) + 'd ago' : 'never received') + ' | ' +
            orderText(i.name),
          kind: i.quantity < 10 ? 'critical' : (i.quantity < 50 ? 'warning' : 'success'),
        }));

        const critItems = items.filter(i => i.quantity < 10);
        summary = [
          { label: 'Critical', value: critItems.length, kind: 'critical' },
          { label: 'Low', value: items.filter(i => i.quantity >= 10 && i.quantity < 50).length, kind: 'warning' },
          { label: 'Critical, no order', value: critItems.filter(i => !orderMap[i.name]).length, kind: 'critical' },
        ];
        totalOverride = filtered.length;
        break;
      }

      case 'inventory-by-category': {
        title = 'Inventory - By Category';
        unit = 'items';
        view = 'bars';
        const items = await prisma.inventoryItem.findMany({ select: { category: true } });
        const counts2 = {};
        items.forEach(i => { const k = i.category || 'Uncategorised'; counts2[k] = (counts2[k] || 0) + 1; });
        rows = Object.entries(counts2).map(([label, value]) => ({ label, value }));
        break;
      }

      case 'users-by-department': {
        title = 'System Users - By Department';
        unit = 'users';
        view = 'bars';
        const users = await prisma.user.groupBy({ by: ['department'], _count: true });
        rows = users.map(u => ({ label: u.department, value: u._count }));
        showPercent = true;
        break;
      }

      case 'audit-by-action': {
        title = 'Audit Log - By Action';
        unit = 'entries';
        view = 'bars';
        const logs = await prisma.auditLog.groupBy({ by: ['action'], _count: true });
        rows = logs.map(l => ({ label: l.action, value: l._count }));
        showPercent = true;
        break;
      }

      case 'audit-recent': {
        title = 'Audit Log - Entries by Action';
        unit = 'entries';
        view = 'bars';
        const logs = await prisma.auditLog.groupBy({ by: ['action'], _count: true });
        rows = logs.map(l => ({ label: l.action, value: l._count }));
        showPercent = true;
        break;
      }

      case 'equipment-out-of-order': {
        title = 'Equipment Out of Order';
        unit = 'equipment';
        view = 'list';
        skipSort = true;

        const eq = await prisma.equipment.findMany({
          where: { status: 'out_of_order' },
          select: { name: true, category: true, location: true, lastServiced: true },
        });

        rows = eq.map(e => ({
          label: e.name,
          value: 1,
          display: e.location || 'Unknown location',
          extra: (e.category || 'Uncategorised') + ' | ' +
            (e.lastServiced ? 'last serviced ' + daysSince(e.lastServiced) + 'd ago' : 'no service record'),
          kind: e.category === 'Life Support' ? 'critical' : 'warning',
        }));
        rows.sort((a, b) => (a.kind === 'critical' ? 0 : 1) - (b.kind === 'critical' ? 0 : 1) || a.label.localeCompare(b.label));

        summary = [
          { label: 'Out of order', value: eq.length },
          { label: 'Life support', value: eq.filter(e => e.category === 'Life Support').length, kind: 'critical' },
        ];
        totalOverride = eq.length;
        break;
      }

      case 'alerts-files': {
        title = 'Overdue Patient Files (>5 days)';
        unit = 'files';
        view = 'bars';

        const fiveAgo = new Date(Date.now() - 5 * 86400000);
        const files = await prisma.patientFile.findMany({
          where: { status: 'out', checkedOutAt: { lte: fiveAgo } },
        });

        const byWard = {};
        let oldest = 0;
        files.forEach(f => {
          if (!byWard[f.ward]) byWard[f.ward] = { count: 0, oldest: 0 };
          byWard[f.ward].count++;
          const age = daysSince(f.checkedOutAt);
          if (age > byWard[f.ward].oldest) byWard[f.ward].oldest = age;
          if (age > oldest) oldest = age;
        });

        rows = Object.entries(byWard).map(([label, d]) => ({
          label, value: d.count,
          extra: 'oldest: ' + d.oldest + 'd out',
          kind: d.oldest > 10 ? 'critical' : 'warning',
        }));
        summary = [
          { label: 'Overdue files', value: files.length },
          { label: 'Oldest', value: oldest + 'd out', kind: oldest > 10 ? 'critical' : 'warning' },
        ];
        totalOverride = files.length;
        break;
      }

      case 'alerts-incidents': {
        title = 'Open Security Incidents - By Type';
        unit = 'incidents';
        view = 'bars';

        const inc = await prisma.securityIncident.findMany({ where: { status: 'open' } });

        const byType = {};
        inc.forEach(i => {
          if (!byType[i.type]) byType[i.type] = { count: 0, high: 0, medium: 0, low: 0 };
          byType[i.type].count++;
          if (byType[i.type][i.severity] !== undefined) byType[i.type][i.severity]++;
        });

        rows = Object.entries(byType).map(([label, d]) => ({
          label, value: d.count,
          extra: d.high + ' high | ' + d.medium + ' medium | ' + d.low + ' low',
          kind: d.high > 0 ? 'critical' : 'warning',
        }));
        summary = [
          { label: 'Open', value: inc.length },
          { label: 'High severity', value: inc.filter(i => i.severity === 'high').length, kind: 'critical' },
        ];
        totalOverride = inc.length;
        break;
      }

      default:
        return res.status(400).json({ error: 'Unknown breakdown type: ' + type });
    }

    const finalize = (list) => {
      const sum = list.reduce((s, r) => s + Math.abs(r.value), 0);
      list.forEach(r => {
        r.percentage = sum > 0 ? parseFloat(((Math.abs(r.value) / sum) * 100).toFixed(1)) : 0;
      });
    };

    if (sections) {
      sections.forEach(s => {
        if (!s.keepOrder) s.rows.sort((a, b) => b.value - a.value);
        if (s.showPercent === undefined) s.showPercent = showPercent;
        if (!s.view) s.view = view;
        finalize(s.rows);
      });
      rows = sections[0] ? sections[0].rows : [];
    } else {
      if (!skipSort) rows.sort((a, b) => b.value - a.value);
      finalize(rows);
    }

    const total = totalOverride !== null
      ? totalOverride
      : rows.reduce((s, r) => s + Math.abs(r.value), 0);

    res.json({ title, unit, view, rows, sections, summary, counts, showPercent, total, period });
  } catch (e) { res.status(500).json({ error: e.message }); }
});

module.exports = router;