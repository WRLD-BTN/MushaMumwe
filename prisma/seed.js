// ============================================================
// COMPREHENSIVE SEED - Sally Mugabe Central Hospital
// ============================================================
// DESIGN PRINCIPLES:
//
//  1. Cause before effect.
//     Every row's current state is produced by writing the SEQUENCE OF
//     EVENTS that led to it. No direct writes to terminal states.
//
//  2. Every action has its enabling data.
//     If Stores receives an order for "Surgical Gloves", the seed has
//     already created the inventory item, the procurement order, and
//     the supplier. The only thing missing is the human click.
//
//  3. Assertions catch silent drift.
//     If a workflow's preconditions aren't met by end of seed, the seed
//     FAILS LOUDLY, not silently. Better a red seed than a grey board.
//
//  4. Realistic timeframe.
//     Data spans from January 1, 2026 up to the current moment.
//     Nothing that has already "happened" is ever dated in the future.
//
// Run: npm run seed                      (keeps the audit log)
//      npm run seed -- --wipe-audit      (also wipes the audit log)
// WARNING: Destructive. Wipes all data first.
//
// MAINTENANCE MODE: the run is recorded in the audit log as two entries,
// "reseed_started" and "reseed_completed" (with row counts before/after),
// signed by who ran it. Row-by-row changes are not logged.
// ============================================================

const { PrismaClient } = require('@prisma/client');
const bcrypt = require('bcryptjs');
const os = require('os');
const crypto = require('crypto');
const sharedPrisma = require('../src/prismaClient');
const { writeAuditRow } = require('../src/auditMiddleware');

const prisma = new PrismaClient();

const START_DATE = new Date('2026-01-01T00:00:00Z');
const NOW = new Date();

// ============================================================
// NAME POOLS (Zimbabwean)
// ============================================================
const FIRST_NAMES_M = [
  'Tendai','Farai','Tapiwa','Munashe','Blessing','Tatenda','Simba',
  'Kudakwashe','Panashe','Takudzwa','Nyasha','Tinashe','Rufaro','Tafara',
  'Prosper','Knowledge','Prince','Wellington','Tichaona','Marshall',
  'Brighton','Lovemore','Never','Gift','Praise','Wisdom','Takunda',
  'Tanaka','Tanatswa','Tawananyasha','Tirivashe','Tonderai','Tongai',
  'Tungamirai','Vusumuzi','Zvikomborero','Simbarashe','Shingirai',
  'Shadreck','Ropafadzo','Nokutenda','Ngonidzashe','Munyaradzi',
  'Mthokozisi','Mqondisi','Luckson','Kudzanai',
];

const FIRST_NAMES_F = [
  'Rudo','Chipo','Nyasha','Tariro','Rumbidzai','Vimbai','Rutendo',
  'Fadzai','Nyaradzo','Tanyaradzwa','Anesu','Chiedza','Danai','Kudzai',
  'Precious','Memory','Grace','Faith','Hope','Patience','Mercy',
  'Charity','Beauty','Praise','Joy','Tafadzwa','Tendai','Thandiwe',
  'Thandeka','Sibongile','Sithembile','Priscilla','Nyari','Nyarai',
  'Nomatter','Nomsa','Nokuthula','Nobuhle','Melody','Loveness',
  'Kundai','Gamuchirai','Fungai','Constance',
];

const SURNAMES = [
  'Moyo','Ncube','Dube','Sibanda','Mhlanga','Ndlovu','Chikafu','Mutasa',
  'Zhou','Gumbo','Mhaka','Chitongo','Nkomo','Muzenda','Mugabe','Chinamasa',
  'Makoni','Nyoni','Tsvangirai','Chamisa','Mwonzora','Khupe','Biti',
  'Chiwenga','Mnangagwa','Mavima','Marapira','Muswere','Mangwana',
  'Chigumba','Rusere','Sanyatwe','Kazembe','Murambinda','Nyathi',
  'Chikwanha','Mutinhiri','Mabuwa','Muronzi','Chimene','Madziva',
  'Mudzuri','Chibaya','Mliswa','Matemadanda','Ndebele','Dlodlo',
  'Mabuza','Ziyambi','Musabayana','Mhona',
];

// ============================================================
// DIAGNOSES
// ============================================================
const DIAGNOSES_BY_SPECIALTY = {
  general: [
    'Malaria','Typhoid fever','Pneumonia','Bronchopneumonia','Tuberculosis',
    'HIV-related illness','Gastroenteritis','Diarrhoea','Dehydration',
    'Hypertension','Diabetes mellitus type 2','Diabetic ketoacidosis',
    'Anaemia','Sepsis','Epilepsy','Renal failure','Asthma exacerbation',
  ],
  obstetric: [
    'Pre-eclampsia','Eclampsia','Postpartum haemorrhage','Obstructed labour',
    'Puerperal sepsis','Normal spontaneous delivery','Foetal distress',
    'Antepartum haemorrhage','Retained placenta',
  ],
  paediatric: [
    'Severe malaria','Cerebral malaria','Kwashiorkor','Marasmus',
    'Severe malnutrition','Neonatal jaundice','Bronchiolitis','Croup',
    'Measles','Neonatal sepsis','Failure to thrive',
  ],
  surgical: [
    'Appendicitis','Intestinal obstruction','Fracture femur','Head injury',
    'Road traffic accident','Burns','Acute abdomen','Hernia','Gallstones',
  ],
  icu: [
    'Respiratory failure','Cardiac arrest','Multi-organ failure','Sepsis',
    'Severe pneumonia','Acute renal failure','Status epilepticus',
  ],
};

const SYMPTOMS = [
  'Fever, chills, headache','Cough, difficulty breathing','Chest pain',
  'Abdominal pain, vomiting','Diarrhoea, dehydration','Weakness, fatigue',
  'Dizziness, fainting','Severe headache, neck stiffness','Convulsions',
  'Bleeding','Unconscious','Jaundice','Rash','Swelling',
];

const OUTCOMES = ['Recovered','Improved','Referred','Absconded'];
const BLOOD_GROUPS = ['A+','A-','B+','B-','AB+','AB-','O+','O-'];
const REVIEW_DEPARTMENTS = ['Outpatient','Nurses','Medical','Pharmacy','Laboratory'];

// ============================================================
// DEPARTMENTS
// ============================================================
const DEPT_WEIGHTS = {
  'Nurses': 180, 'Medical': 60, 'Mortuary': 8, 'School of Nursing': 15,
  'School of Midwifery': 12, 'Biomedical Equipment': 10, 'Radiography': 14,
  'Catering': 22, 'Security': 16, 'Laundry': 12, 'Health Information': 8,
  'Accounts': 6, 'IT': 5, 'Stores': 8, 'Procurement': 6, 'HR': 6,
};

const ROLES_BY_DEPT = {
  Medical: ['Doctor','Consultant','Medical Officer','Intern'],
  Nurses: ['Registered Nurse','Enrolled Nurse','Nurse Aide','Sister','Matron'],
  Mortuary: ['Mortuary Attendant','Mortician','Mortuary Technician','Mortuary Supervisor'],
  'School of Nursing': ['Tutor','Clinical Instructor','Lecturer','Principal Tutor'],
  'School of Midwifery': ['Midwifery Tutor','Clinical Instructor','Lecturer','Principal Tutor'],
  'Biomedical Equipment': ['Biomedical Engineer','Biomedical Technician','Electronics Technician','Equipment Officer'],
  Radiography: ['Radiologist','Radiographer','Sonographer','CT Technologist','X-Ray Technician'],
  Catering: ['Chef','Head Chef','Cook','Kitchen Assistant','Catering Supervisor','Dietitian'],
  Security: ['Security Guard','Security Officer','Gate Officer','Security Supervisor'],
  Laundry: ['Laundry Attendant','Laundry Supervisor','Laundry Technician'],
  'Health Information': ['Health Information Officer','Records Clerk','Medical Coder','Records Manager'],
  Accounts: ['Accountant','Accounts Clerk','Finance Officer','Cashier','Auditor'],
  IT: ['IT Manager','IT Support Officer','Systems Administrator','Network Engineer'],
  Stores: ['Store Manager','Store Clerk','Stock Controller'],
  Procurement: ['Procurement Officer','Procurement Assistant','Buyer'],
  HR: ['HR Manager','HR Officer','Recruitment Officer'],
};

const SUPPLIERS = [
  'MedSupply Zimbabwe (Pvt) Ltd', 'National Pharmaceuticals Ltd',
  'Harare Medical Wholesalers', 'Bulawayo Surgical Supplies',
  'Zimbabwe Health Consumables', 'Midlands Medical Distributors',
  'Continental MedEquip', 'Southern Cross Healthcare',
];

// ============================================================
// DISCIPLINARY
// ============================================================
const DISCIPLINARY_OFFENSES = [
  'Absenteeism','Late arrival','Insubordination','Negligence','Misconduct',
  'Theft','Substance abuse','Harassment','Patient mistreatment',
  'Breach of confidentiality','Falsification of records','Other',
];

const DISCIPLINARY_DESCRIPTIONS = {
  Absenteeism: ['Failed to report for shift on three consecutive days without notification.','Absent from duty without approved leave for two days.','Repeated unexcused absences documented over the past month.'],
  'Late arrival': ['Arrived 90 minutes after scheduled start without notifying supervisor.','Chronic lateness reported by shift supervisor over two weeks.','Late for three consecutive morning handovers.'],
  Insubordination: ['Refused to follow supervisor instructions during ward round.','Openly argued with senior nurse in front of patients.','Failed to comply with departmental procedure.'],
  Negligence: ['Failed to record patient vitals for an entire shift.','Did not administer prescribed medication at the scheduled time.','Left patient unattended in restricted area.'],
  Misconduct: ['Used hospital equipment for personal purposes.','Inappropriate conduct toward a colleague during working hours.','Violated uniform and hygiene policy after prior warnings.'],
  Theft: ['Removed hospital supplies without authorisation.','Reported for taking medication from the pharmacy store.','Alleged theft of a colleague personal belongings.'],
  'Substance abuse': ['Reported to duty under the influence of alcohol.','Suspected substance use during shift, referred for testing.','Positive breathalyser test at facility entrance.'],
  Harassment: ['Repeated unwanted comments toward a colleague.','Reported for inappropriate messaging outside working hours.','Verbal harassment complaint filed by junior staff.'],
  'Patient mistreatment': ['Rough handling of a patient reported by another staff member.','Patient complaint regarding verbal abuse during procedure.','Inappropriate response to a patient request, witnessed by relative.'],
  'Breach of confidentiality': ['Shared patient information with unauthorised third party.','Posted patient details on social media.','Discussed a patient case outside the clinical setting.'],
  'Falsification of records': ['Recorded vitals that were not actually taken.','Altered a shift log after the fact.','Signed for another staff member duties.'],
  Other: ['Repeated failure to follow infection control procedures.','Brought unauthorised persons into restricted areas.','Refused mandatory training without valid reason.'],
};

const DISCIPLINARY_OUTCOMES = [
  'Employee acknowledged the offense and received formal warning.',
  'Employee disputed the finding; case referred for arbitration.',
  'Employee accepted responsibility; case closed with corrective action.',
  'Committee recommended formal disciplinary action.',
  'Matter resolved through counselling and monitoring.',
];

// ============================================================
// HELPER FUNCTIONS
// ============================================================
function pick(arr) { return arr[Math.floor(Math.random() * arr.length)]; }

function pickWeighted(weights) {
  const entries = Object.entries(weights);
  const total = entries.reduce((s, [, w]) => s + w, 0);
  let r = Math.random() * total;
  for (const [k, w] of entries) {
    r -= w;
    if (r <= 0) return k;
  }
  return entries[entries.length - 1][0];
}

function pickEmployeeStatus() {
  const r = Math.random();
  if (r < 0.85) return 'active';
  if (r < 0.93) return 'on_leave';
  if (r < 0.97) return 'sick';
  return 'terminated';
}

function pickPatientStatus(dayAge) {
  const r = Math.random();
  if (dayAge <= 7) {
    if (r < 0.55) return 'admitted';
    if (r < 0.92) return 'treatment';
    if (r < 0.97) return 'discharged';
    return 'deceased';
  }
  if (dayAge <= 30) {
    if (r < 0.20) return 'admitted';
    if (r < 0.50) return 'treatment';
    if (r < 0.95) return 'discharged';
    return 'deceased';
  }
  if (r < 0.05) return 'treatment';
  if (r < 0.95) return 'discharged';
  return 'deceased';
}

function pickDisciplinaryStatus(dayAge) {
  const r = Math.random();
  if (dayAge <= 7) {
    if (r < 0.55) return 'open';
    if (r < 0.88) return 'under_investigation';
    return 'resolved';
  }
  if (dayAge <= 30) {
    if (r < 0.15) return 'open';
    if (r < 0.50) return 'under_investigation';
    if (r < 0.90) return 'resolved';
    return 'dismissed';
  }
  if (r < 0.70) return 'resolved';
  if (r < 0.95) return 'dismissed';
  return 'under_investigation';
}

function clampAfter(d, floor) {
  if (d <= NOW) return d;
  const lo = floor.getTime();
  return new Date(lo + Math.random() * Math.max(0, NOW.getTime() - lo));
}

function startOfToday() {
  const d = new Date(NOW);
  d.setHours(0, 0, 0, 0);
  return d;
}

function randomDate(start, end, startHour = 6, endHour = 22) {
  const d = new Date(start.getTime() + Math.random() * (end.getTime() - start.getTime()));
  const hours = startHour + Math.floor(Math.random() * (endHour - startHour));
  d.setHours(hours, Math.floor(Math.random() * 60), Math.floor(Math.random() * 60), 0);
  return clampAfter(d, startOfToday());
}

function todayAtHour(hourStart = 8, hourEnd = 18) {
  const d = new Date();
  const hours = hourStart + Math.floor(Math.random() * (hourEnd - hourStart));
  d.setHours(hours, Math.floor(Math.random() * 60), Math.floor(Math.random() * 60), 0);
  return clampAfter(d, startOfToday());
}

function dateOffsetDays(offset) {
  const d = new Date();
  d.setDate(d.getDate() + offset);
  return d;
}

function atTime(daysAgo, hour, minute) {
  const d = new Date(NOW);
  d.setDate(d.getDate() - daysAgo);
  d.setHours(hour, minute, Math.floor(Math.random() * 60), 0);
  return d;
}

function generateNationalId() {
  const p1 = String(Math.floor(10 + Math.random() * 90));
  const p2 = String(Math.floor(1000000 + Math.random() * 9000000));
  const p3 = String.fromCharCode(65 + Math.floor(Math.random() * 26));
  const p4 = String(Math.floor(10 + Math.random() * 90));
  return p1 + '-' + p2 + '-' + p3 + p4;
}

function makeName(gender) {
  const first = gender === 'M' ? pick(FIRST_NAMES_M) : pick(FIRST_NAMES_F);
  return first + ' ' + pick(SURNAMES);
}

const TRANSFER_PAIRS = [
  ['Nurses', 'Medical'], ['Medical', 'Nurses'],
  ['Radiography', 'Biomedical Equipment'], ['Biomedical Equipment', 'Radiography'],
  ['Health Information', 'Accounts'], ['Accounts', 'Health Information'],
  ['Catering', 'Laundry'], ['Laundry', 'Catering'],
  ['School of Nursing', 'Nurses'], ['Nurses', 'School of Nursing'],
  ['School of Midwifery', 'Nurses'], ['Nurses', 'School of Midwifery'],
  ['Stores', 'Procurement'], ['Procurement', 'Stores'],
];

function pickTransferPair(fromDept) {
  const valid = TRANSFER_PAIRS.filter(p => p[0] === fromDept);
  if (valid.length === 0) return null;
  return pick(valid);
}

async function transitionOrder(orderRequestId, oldStatus, newStatus, changedBy, notes, timestamp) {
  await prisma.orderRequestStatusLog.create({
    data: { orderRequestId, oldStatus, newStatus, changedBy, notes: notes || null, timestamp: timestamp || new Date() },
  });
  await prisma.orderRequest.update({
    where: { id: orderRequestId },
    data: { status: newStatus },
  });
}

async function transitionEmployee(employeeId, oldStatus, newStatus, changedBy, timestamp) {
  await prisma.employeeStatusLog.create({
    data: { employeeId, oldStatus, newStatus, changedBy, timestamp: timestamp || new Date() },
  });
  await prisma.employee.update({
    where: { id: employeeId },
    data: { status: newStatus, ...(newStatus === 'terminated' ? { terminationDate: timestamp || new Date() } : {}) },
  });
}

const WIPE_AUDIT = process.argv.includes('--wipe-audit');
const RUN_ID = crypto.randomUUID();

const COUNTED_MODELS = [
  'ward', 'user', 'employee', 'patient', 'inventoryItem', 'orderRequest',
  'procurementOrder', 'itemReceive', 'cashFlow', 'project', 'projectUpdate',
  'disciplinaryCase', 'employeeMovement', 'securityIncident', 'gateLog',
  'scanRequest', 'mealDelivery', 'linenMovement', 'mortuaryRecord',
  'patientFile', 'equipment', 'maintenanceLog', 'schoolStudent',
  'classSchedule', 'auditLog', 'transportVehicle', 'transportTrip', 'fuelLog'
];

async function snapshotCounts() {
  const out = {};
  for (const m of COUNTED_MODELS) out[m] = await prisma[m].count();
  return JSON.stringify(out);
}

async function auditSeed(action, summary, before, after) {
  let osUser = 'unknown';
  try { osUser = os.userInfo().username; } catch (e) { /* ignore */ }

  const req = {
    id: RUN_ID,
    method: 'SEED',
    originalUrl: 'npm run seed' + (WIPE_AUDIT ? ' -- --wipe-audit' : ''),
    headers: { 'user-agent': 'seed.js on ' + os.hostname() },
    ip: '127.0.0.1',
    _auditSuccess: action === 'reseed_started' || action === 'reseed_completed',
  };

  await writeAuditRow(req, {
    action, entity: 'Database', summary, before, after,
    username: 'system', fullName: 'Seed script (' + osUser + ')', department: 'system', role: 'system',
  });
}

async function main() {
  console.log('Seeding database with realistic causal chains...');
  console.log('');

  try {
    const beforeCounts = await snapshotCounts();
    if (WIPE_AUDIT) await prisma.auditLog.deleteMany();
    await auditSeed('reseed_started', 'Database reseed started' + (WIPE_AUDIT ? ' (audit log wiped)' : ''), beforeCounts, null);

    // CLEAR
    console.log('Clearing all tables...');
    await prisma.fuelLog.deleteMany();
    await prisma.transportTrip.deleteMany();
    await prisma.transportVehicle.deleteMany();
    await prisma.mealDelivery.deleteMany();
    await prisma.cateringWard.deleteMany();
    await prisma.cateringMealType.deleteMany();
    await prisma.scanRequest.deleteMany();
    await prisma.gateLog.deleteMany();
    await prisma.securityIncident.deleteMany();
    await prisma.linenMovement.deleteMany();
    await prisma.mortuaryRecord.deleteMany();
    await prisma.patientFile.deleteMany();
    await prisma.maintenanceLog.deleteMany();
    await prisma.equipment.deleteMany();
    await prisma.classSchedule.deleteMany();
    await prisma.schoolStudent.deleteMany();
    await prisma.cashFlow.deleteMany();
    await prisma.projectUpdate.deleteMany();
    await prisma.project.deleteMany();
    await prisma.employeeMovement.deleteMany();
    await prisma.establishmentTarget.deleteMany();
    await prisma.disciplinaryAttachment.deleteMany();
    await prisma.disciplinaryStatusLog.deleteMany();
    await prisma.disciplinaryCase.deleteMany();
    await prisma.itemReceive.deleteMany();
    await prisma.procurementOrder.deleteMany();
    await prisma.orderRequestStatusLog.deleteMany();
    await prisma.orderRequest.deleteMany();
    await prisma.inventoryItem.deleteMany();
    await prisma.statusLog.deleteMany();
    await prisma.employeeStatusLog.deleteMany();
    await prisma.patient.deleteMany();
    await prisma.employee.deleteMany();
    await prisma.user.deleteMany();
    await prisma.ward.deleteMany();
    console.log('  All tables cleared' + (WIPE_AUDIT ? ' (audit log wiped)' : ' (audit log kept)'));

    // WARDS
    console.log('Creating wards...');
    const wards = await Promise.all([
      prisma.ward.create({ data: { name: 'Ward A', capacity: 60 } }),
      prisma.ward.create({ data: { name: 'Ward B', capacity: 60 } }),
      prisma.ward.create({ data: { name: 'ICU', capacity: 20 } }),
      prisma.ward.create({ data: { name: 'Maternity', capacity: 40 } }),
      prisma.ward.create({ data: { name: 'Surgical', capacity: 50 } }),
      prisma.ward.create({ data: { name: 'Paediatrics', capacity: 40 } }),
    ]);
    console.log('  Created ' + wards.length + ' wards');

    // CATERING
    console.log('Seeding catering...');
    const cateringWards = ['Ward A', 'Ward B', 'ICU', 'Maternity', 'Surgical', 'Paediatrics', 'Outpatient', 'Theatre'];
    for (const name of cateringWards) {
      await prisma.cateringWard.create({ data: { name } });
    }
    const mealTypes = ['Breakfast', 'Lunch', 'Dinner', 'Snack', 'Special - Diabetic', 'Special - Low Salt', 'Special - Soft Diet', 'Special - Renal'];
    for (const name of mealTypes) {
      await prisma.cateringMealType.create({ data: { name } });
    }
    console.log('  Created catering configs');

    // USERS
    console.log('Creating users...');
    const users = [
      { username: 'nurse1', password: 'nurse123', fullName: 'Sister Mutsa', department: 'Nurses', role: 'staff', wardId: wards[0].id },
      { username: 'nurse2', password: 'nurse123', fullName: 'Nurse Tatenda', department: 'Nurses', role: 'staff', wardId: wards[1].id },
      { username: 'it1', password: 'it123', fullName: 'IT Manager', department: 'IT', role: 'admin', wardId: null },
      { username: 'it2', password: 'it123', fullName: 'IT Support Officer', department: 'IT', role: 'staff', wardId: null },
      { username: 'procurement1', password: 'proc123', fullName: 'Procurement Officer', department: 'Procurement', role: 'staff', wardId: null },
      { username: 'procurement2', password: 'proc123', fullName: 'Procurement Assistant', department: 'Procurement', role: 'staff', wardId: null },
      { username: 'stores1', password: 'store123', fullName: 'Store Manager', department: 'Stores', role: 'staff', wardId: null },
      { username: 'stores2', password: 'store123', fullName: 'Store Clerk', department: 'Stores', role: 'staff', wardId: null },
      { username: 'hr1', password: 'hr123', fullName: 'HR Manager', department: 'HR', role: 'staff', wardId: null },
      { username: 'hr2', password: 'hr123', fullName: 'HR Officer', department: 'HR', role: 'staff', wardId: null },
      { username: 'medical1', password: 'med123', fullName: 'Dr. James Mwale', department: 'Medical', role: 'staff', wardId: null },
      { username: 'mortuary1', password: 'mort123', fullName: 'Mortuary Supervisor', department: 'Mortuary', role: 'staff', wardId: null },
      { username: 'son1', password: 'son123', fullName: 'Principal Tutor', department: 'School of Nursing', role: 'staff', wardId: null },
      { username: 'som1', password: 'som123', fullName: 'Midwifery Tutor', department: 'School of Midwifery', role: 'staff', wardId: null },
      { username: 'biomed1', password: 'bio123', fullName: 'Biomedical Engineer', department: 'Biomedical Equipment', role: 'staff', wardId: null },
      { username: 'radio1', password: 'rad123', fullName: 'Radiographer', department: 'Radiography', role: 'staff', wardId: null },
      { username: 'catering1', password: 'cat123', fullName: 'Head Chef', department: 'Catering', role: 'staff', wardId: null },
      { username: 'security1', password: 'sec123', fullName: 'Security Supervisor', department: 'Security', role: 'staff', wardId: null },
      { username: 'laundry1', password: 'lau123', fullName: 'Laundry Supervisor', department: 'Laundry', role: 'staff', wardId: null },
      { username: 'healthinfo1', password: 'hi123', fullName: 'Records Manager', department: 'Health Information', role: 'staff', wardId: null },
      { username: 'accounts1', password: 'acc123', fullName: 'Accountant', department: 'Accounts', role: 'staff', wardId: null },
      { username: 'transport1', password: 'trans123', fullName: 'Fleet Manager', department: 'Transport', role: 'staff', wardId: null },
    ];

    for (const u of users) {
      const hash = await bcrypt.hash(u.password, 10);
      await prisma.user.create({
        data: { username: u.username, passwordHash: hash, fullName: u.fullName, department: u.department, role: u.role, wardId: u.wardId },
      });
    }
    console.log('  Created ' + users.length + ' user accounts');

    // EMPLOYEES
    console.log('Creating 1,000 employees...');
    const empIds = [];
    for (let i = 0; i < 1000; i++) {
      const gender = Math.random() < 0.45 ? 'M' : 'F';
      const name = makeName(gender);
      const department = pickWeighted(DEPT_WEIGHTS);
      const role = pick(ROLES_BY_DEPT[department]);
      const status = pickEmployeeStatus();

      const hireDate = randomDate(START_DATE, NOW, 8, 17);
      const wardAssigned = ['Nurses', 'Medical'].includes(department);
      const wardId = wardAssigned && Math.random() < 0.85 ? pick(wards).id : null;

      let terminationDate = null;
      if (status === 'terminated') {
        const daysAfterHire = 30 + Math.floor(Math.random() * 300);
        const tDate = new Date(hireDate);
        tDate.setDate(tDate.getDate() + daysAfterHire);
        if (tDate <= NOW) terminationDate = tDate;
      }

      try {
        const employee = await prisma.employee.create({
          data: { name, department, role, wardId, status: 'active', hireDate, terminationDate },
        });

        await prisma.employeeStatusLog.create({
          data: { employeeId: employee.id, oldStatus: 'new', newStatus: 'active', changedBy: 'HR Manager', timestamp: hireDate },
        });
        if (status !== 'active') {
          await prisma.employeeStatusLog.create({
            data: { employeeId: employee.id, oldStatus: 'active', newStatus: status, changedBy: 'HR Manager', timestamp: dateOffsetDays(-Math.floor(Math.random() * 60)) },
          });
          await prisma.employee.update({
            where: { id: employee.id },
            data: { status, terminationDate },
          });
        }
        empIds.push(employee.id);
      } catch (e) {
        console.error('  Skipped one employee:', e.message);
      }
    }
    console.log('  Employees created: ' + empIds.length);

    // PATIENTS
    console.log('Creating 1,500 patients with lifecycle logs...');
    const patientIds = [];
    const WARD_SPECIALTY = { 'Maternity': 'obstetric', 'Paediatrics': 'paediatric', 'Surgical': 'surgical', 'ICU': 'icu', 'Ward A': 'general', 'Ward B': 'general' };

    for (let i = 0; i < 1500; i++) {
      const gender = Math.random() < 0.5 ? 'M' : 'F';
      const admissionDate = randomDate(START_DATE, NOW, 6, 20);
      const daysInCare = Math.floor((NOW - admissionDate) / 86400000);
      const status = pickPatientStatus(daysInCare);

      const ward = pick(wards);
      const specialty = WARD_SPECIALTY[ward.name] || 'general';
      const diagnosis = pick(DIAGNOSES_BY_SPECIALTY[specialty]);

      const name = makeName(gender);
      const symptoms = pick(SYMPTOMS);
      const bloodGroup = Math.random() < 0.7 ? pick(BLOOD_GROUPS) : null;
      const phone = Math.random() < 0.8 ? '+263 7' + Math.floor(1 + Math.random() * 8) + ' ' + Math.floor(1000000 + Math.random() * 9000000) : null;
      const nationalId = Math.random() < 0.8 ? generateNationalId() : null;

      let dischargeDate = null, finalDiagnosis = null, treatmentSummary = null, outcome = null;
      let dischargeNotes = null, dischargedBy = null, nextReviewDate = null, reviewDepartment = null, patientInstructions = null;
      let causeOfDeath = null;
      const intermediateStatus = (status === 'discharged' || status === 'deceased') ? 'treatment' : status;

      if (status === 'discharged') {
        const stayDays = 2 + Math.floor(Math.random() * 12);
        const dischargeCandidate = new Date(admissionDate);
        dischargeCandidate.setDate(dischargeCandidate.getDate() + stayDays);
        dischargeDate = dischargeCandidate <= NOW ? dischargeCandidate : new Date();

        finalDiagnosis = diagnosis;
        treatmentSummary = 'Standard treatment protocol administered. Patient stabilised.';
        outcome = pick(OUTCOMES);
        dischargeNotes = 'Discharged in stable condition. Advised to return if symptoms recur.';
        dischargedBy = pick(['Sister Mutsa', 'Nurse Tatenda']);
        reviewDepartment = pick(REVIEW_DEPARTMENTS);

        if (Math.random() < 0.6) {
          const rv = new Date(dischargeDate);
          rv.setDate(rv.getDate() + 7 + Math.floor(Math.random() * 21));
          nextReviewDate = rv;
        }
        patientInstructions = 'Take medication as prescribed. Rest. Return for review.';
      }

      if (status === 'deceased') causeOfDeath = diagnosis;

      try {
        const patient = await prisma.patient.create({
          data: {
            name, gender, nationalId, admissionDate,
            wardId: ward.id, status: 'admitted',
            diagnosis, symptoms, phone, bloodGroup,
            finalDiagnosis, treatmentSummary, outcome,
            dischargeDate, dischargeNotes, dischargedBy,
            nextReviewDate, reviewDepartment, patientInstructions,
            causeOfDeath,
          },
        });

        await prisma.statusLog.create({
          data: { patientId: patient.id, oldStatus: 'new', newStatus: 'admitted', changedBy: 'Sister Mutsa', timestamp: admissionDate },
        });

        let treatmentDate = null;
        if (intermediateStatus === 'treatment') {
          treatmentDate = clampAfter(new Date(admissionDate.getTime() + 4 * 3600000), admissionDate);
          await prisma.statusLog.create({
            data: { patientId: patient.id, oldStatus: 'admitted', newStatus: 'treatment', changedBy: 'Dr. James Mwale', timestamp: treatmentDate },
          });
        }

        if (status === 'discharged') {
          await prisma.statusLog.create({
            data: { patientId: patient.id, oldStatus: 'treatment', newStatus: 'discharged', changedBy: dischargedBy, timestamp: dischargeDate },
          });
        } else if (status === 'deceased') {
          const deathDate = clampAfter(
            new Date(admissionDate.getTime() + (1 + Math.floor(Math.random() * 10)) * 86400000),
            treatmentDate || admissionDate
          );

          await prisma.statusLog.create({
            data: { patientId: patient.id, oldStatus: 'treatment', newStatus: 'deceased', changedBy: 'Dr. James Mwale', timestamp: deathDate },
          });
          await prisma.patient.update({ where: { id: patient.id }, data: { updatedAt: deathDate } });
        }

        await prisma.patient.update({ where: { id: patient.id }, data: { status } });
        patientIds.push(patient.id);
      } catch (e) {
        console.error('  Skipped one patient:', e.message);
      }
    }
    console.log('  Patients created: ' + patientIds.length);

    // INVENTORY
    console.log('Creating inventory items...');
    const inventoryItems = [
      { name: 'Medical Gloves (Box)', quantity: 150, unit: 'boxes', category: 'PPE' },
      { name: 'Surgical Masks (Box)', quantity: 200, unit: 'boxes', category: 'PPE' },
      { name: 'N95 Respirators (Box)', quantity: 8, unit: 'boxes', category: 'PPE' },
      { name: 'Face Shields', quantity: 30, unit: 'pieces', category: 'PPE' },
      { name: 'Syringes 5ml (Pack)', quantity: 80, unit: 'packs', category: 'Consumables' },
      { name: 'Bandages (Roll)', quantity: 12, unit: 'rolls', category: 'Consumables' },
      { name: 'IV Drip Sets', quantity: 60, unit: 'sets', category: 'Consumables' },
      { name: 'Antiseptic Solution (L)', quantity: 25, unit: 'liters', category: 'Consumables' },
      { name: 'Paracetamol 500mg (Box)', quantity: 120, unit: 'boxes', category: 'Pharmaceuticals' },
      { name: 'Antibiotics (Box)', quantity: 6, unit: 'boxes', category: 'Pharmaceuticals' },
      { name: 'Thermometers', quantity: 8, unit: 'pieces', category: 'Equipment' },
      { name: 'Wheelchairs', quantity: 5, unit: 'pieces', category: 'Equipment' },
      { name: 'Network Cables', quantity: 40, unit: 'pieces', category: 'IT' },
      { name: 'Office Chairs', quantity: 15, unit: 'pieces', category: 'Furniture' },
      { name: 'Patient File Folders', quantity: 300, unit: 'pieces', category: 'Stationery' },
      { name: 'Invoice Books', quantity: 40, unit: 'books', category: 'Stationery' },
      { name: 'Stethoscopes', quantity: 20, unit: 'pieces', category: 'Equipment' },
      { name: 'Body Bags (Pack)', quantity: 30, unit: 'packs', category: 'Mortuary' },
      { name: 'Commercial Cooking Pots', quantity: 6, unit: 'pieces', category: 'Catering' },
      { name: 'Laundry Detergent (Bulk)', quantity: 45, unit: 'kg', category: 'Laundry' },
      { name: 'Access Cards (Pack)', quantity: 25, unit: 'packs', category: 'Security' },
      { name: 'Accounting Software Licenses', quantity: 5, unit: 'licenses', category: 'IT' },
      { name: 'X-Ray Film (Box)', quantity: 14, unit: 'boxes', category: 'Radiography' },
      { name: 'CT Scan Contrast Media', quantity: 9, unit: 'bottles', category: 'Radiography' },
      { name: 'Calibration Kits', quantity: 4, unit: 'kits', category: 'Biomedical' },
      { name: 'Anatomical Models', quantity: 11, unit: 'pieces', category: 'Education' },
      { name: 'Birthing Simulators', quantity: 3, unit: 'pieces', category: 'Education' },
      { name: 'Recruitment Pack', quantity: 50, unit: 'packs', category: 'HR' },
      { name: 'Filing Cabinets', quantity: 7, unit: 'pieces', category: 'Furniture' },
      { name: 'Shelf Labels', quantity: 200, unit: 'pieces', category: 'Stationery' },
    ];

    const inventoryByName = {};
    for (const item of inventoryItems) {
      const created = await prisma.inventoryItem.create({
        data: { name: item.name, quantity: item.quantity, unit: item.unit, category: item.category, lastReceived: new Date() },
      });
      inventoryByName[item.name] = created;
    }
    console.log('  Created ' + inventoryItems.length + ' inventory items');

    // TENDERS
    console.log('Creating 60 tenders with full procurement chains...');
    const allDepartments = Object.keys(DEPT_WEIGHTS);
    const requesters = ['Sister Mutsa','Nurse Tatenda','Dr. James Mwale','HR Manager','Store Manager','Head Chef','Records Manager','Accountant'];
    const itemNames = Object.keys(inventoryByName);

    const tenderPlan = [];
    for (let i = 0; i < 8; i++) tenderPlan.push({ stage: 'pending-fresh', daysAgo: Math.floor(Math.random() * 6) });
    for (let i = 0; i < 12; i++) tenderPlan.push({ stage: 'pending-aging', daysAgo: 7 + Math.floor(Math.random() * 8) });
    for (let i = 0; i < 8; i++) tenderPlan.push({ stage: 'pending-stalled', daysAgo: 16 + Math.floor(Math.random() * 45) });
    for (let i = 0; i < 12; i++) tenderPlan.push({ stage: 'awaiting', daysAgo: 2 + Math.floor(Math.random() * 20) });
    for (let i = 0; i < 10; i++) tenderPlan.push({ stage: 'ordered', daysAgo: 2 + Math.floor(Math.random() * 14) });
    for (let i = 0; i < 6; i++) tenderPlan.push({ stage: 'received', daysAgo: 7 + Math.floor(Math.random() * 14) });
    for (let i = 0; i < 4; i++) tenderPlan.push({ stage: 'in_storage', daysAgo: 15 + Math.floor(Math.random() * 20) });
    tenderPlan.sort(() => Math.random() - 0.5);

    for (const plan of tenderPlan) {
      const dept = pick(allDepartments);
      const itemName = pick(itemNames);
      const qty = 5 + Math.floor(Math.random() * 100);
      const createdAt = plan.daysAgo === 0 ? todayAtHour(8, 17) : randomDate(START_DATE, NOW, 8, 17);
      const requestingBy = pick(requesters);

      const orderRequest = await prisma.orderRequest.create({
        data: {
          requestingDepartment: dept, originatorDepartment: dept, requestingBy, itemName, quantity: qty, reason: 'Restock required',
          status: 'pending', category: inventoryByName[itemName].category, urgency: pick(['normal', 'high', 'low']), createdAt,
        },
      });

      await prisma.orderRequestStatusLog.create({
        data: { orderRequestId: orderRequest.id, oldStatus: 'created', newStatus: 'pending', changedBy: requestingBy, notes: 'Order request created', timestamp: createdAt },
      });

      if (plan.stage === 'pending-fresh' || plan.stage === 'pending-aging' || plan.stage === 'pending-stalled') continue;

      const awaitingDate = new Date(createdAt);
      awaitingDate.setHours(awaitingDate.getHours() + 24 + Math.floor(Math.random() * 48));
      if (awaitingDate > NOW) awaitingDate.setTime(NOW.getTime());

      await transitionOrder(orderRequest.id, 'pending', 'awaiting_quotation', 'Procurement Officer', 'Requested quotes from suppliers', awaitingDate);
      if (plan.stage === 'awaiting') continue;

      const orderedDate = new Date(awaitingDate);
      orderedDate.setHours(orderedDate.getHours() + 24 + Math.floor(Math.random() * 96));
      if (orderedDate > NOW) orderedDate.setTime(NOW.getTime());

      await transitionOrder(orderRequest.id, 'awaiting_quotation', 'ordered', 'Procurement Officer', 'Approved and sent to supplier', orderedDate);

      const supplierName = pick(SUPPLIERS);
      const priceUsd = parseFloat((50 + Math.random() * 500).toFixed(2));
      const priceZwg = parseFloat((priceUsd * 25 + Math.random() * 2000).toFixed(2));
      const expectedDeliveryDate = plan.stage === 'ordered'
        ? dateOffsetDays(Math.floor(Math.random() * 14) + 3)
        : clampAfter(new Date(orderedDate.getTime() + (3 + Math.floor(Math.random() * 5)) * 86400000), orderedDate);

      const procurementOrder = await prisma.procurementOrder.create({
        data: {
          orderRequestId: orderRequest.id, supplierName, orderDate: orderedDate, expectedDate: expectedDeliveryDate, expectedDeliveryDate,
          approvalNotes: 'Approved for procurement', priceUsd, priceZwg, status: 'ordered',
        },
      });

      if (plan.stage === 'ordered') continue;

      const receivedDate = new Date(orderedDate);
      receivedDate.setDate(receivedDate.getDate() + 2 + Math.floor(Math.random() * 5));
      if (receivedDate > NOW) receivedDate.setTime(NOW.getTime());

      const inventoryItem = inventoryByName[itemName];
      await prisma.itemReceive.create({
        data: { procurementOrderId: procurementOrder.id, inventoryItemId: inventoryItem.id, quantityReceived: qty, receivedBy: 'Store Manager', receivedAt: receivedDate, notes: 'Delivery received in good condition' },
      });

      await prisma.inventoryItem.update({
        where: { id: inventoryItem.id }, data: { quantity: { increment: qty }, lastReceived: receivedDate },
      });

      await transitionOrder(orderRequest.id, 'ordered', 'received', 'Store Manager', 'Items received into stores', receivedDate);
      if (plan.stage === 'received') continue;

      const storageDate = new Date(receivedDate);
      storageDate.setDate(storageDate.getDate() + 1);
      if (storageDate > NOW) storageDate.setTime(NOW.getTime());

      await transitionOrder(orderRequest.id, 'received', 'in_storage', 'Store Manager', 'Items shelved in stores', storageDate);
    }
    console.log('  Created 60 tenders with full procurement chains');

    // CASH FLOW
    console.log('Creating 200 cash flow records...');
    const cashFlowSamples = [
      { type: 'in', currency: 'USD', amount: 1500, source: 'OPD Fees', reason: 'Morning consultations' },
      { type: 'in', currency: 'ZWG', amount: 20000, source: 'OPD Fees', reason: 'Morning consultations' },
      { type: 'in', currency: 'USD', amount: 450, source: 'Pharmacy', reason: 'Drug sales' },
      { type: 'out', currency: 'USD', amount: 200, source: 'Other', reason: 'Cleaning supplies' },
      { type: 'in', currency: 'ZWG', amount: 5000, source: 'Radiology', reason: 'X-Ray scans' },
      { type: 'in', currency: 'USD', amount: 10000, source: 'Grants / Donations', reason: 'Ministry of Health grant' },
      { type: 'out', currency: 'ZWG', amount: 15000, source: 'Staff Payments', reason: 'Locum nurse payments' },
      { type: 'in', currency: 'USD', amount: 300, source: 'Laboratory', reason: 'Blood tests' },
    ];

    for (let i = 0; i < 200; i++) {
      const sample = pick(cashFlowSamples);
      const date = randomDate(START_DATE, NOW, 8, 17);
      await prisma.cashFlow.create({
        data: { date, type: sample.type, currency: sample.currency, amount: sample.amount * (0.8 + Math.random() * 0.4), source: sample.source, reason: sample.reason, addedBy: 'Accountant' },
      });
    }
    console.log('  Created 200 cash flow records');

    // PROJECTS
    console.log('Creating 38 projects with real spread...');
    const projectTemplates = [
      { name: 'CCTV installation - Phase 2', description: 'Install 12 new CCTV cameras.', department: 'IT', head: 'IT Manager', status: 'pending', blockedDays: 15, obstacle: 'Awaiting supplier approval' },
      { name: 'Patient ID card system upgrade', description: 'Roll out new patient ID card system.', department: 'Nurses', head: 'Sister Mutsa', status: 'pending', blockedDays: 20, obstacle: 'Awaiting Ministry sign-off' },
      { name: 'Ward C refurbishment', description: 'Convert disused Ward C.', department: 'Biomedical Equipment', head: 'Maintenance Supervisor', status: 'pending', blockedDays: 30, obstacle: 'Budget allocation pending' },
      { name: 'MRI machine installation', description: 'Install new MRI machine.', department: 'Radiography', head: 'Radiographer', status: 'pending', blockedDays: 8, obstacle: 'Awaiting engineer report' },
      { name: 'Electronic medical records', description: 'Deploy EMR across all wards.', department: 'Health Information', head: 'Records Manager', status: 'pending', blockedDays: 12, obstacle: 'Vendor contract review' },
      { name: 'Nurses call system', description: 'Install patient call buttons.', department: 'Nurses', head: 'Sister Mutsa', status: 'pending', blockedDays: 22, obstacle: 'Awaiting supplier delivery' },
      { name: 'Pharmacy cold chain upgrade', description: 'Upgrade refrigeration.', department: 'Stores', head: 'Store Manager', status: 'pending', blockedDays: 5, obstacle: 'Awaiting quotations' },
      { name: 'Kitchen deep freezer', description: 'Install 500L deep freezer.', department: 'Catering', head: 'Head Chef', status: 'pending', blockedDays: 3, obstacle: 'Delivery scheduling' },
      { name: 'Ward A painting and repairs', description: 'Repaint Ward A walls.', department: 'Biomedical Equipment', head: 'Maintenance Supervisor', status: 'ongoing' },
      { name: 'Staff wellness programme', description: 'Quarterly wellness check-ups.', department: 'HR', head: 'HR Manager', status: 'ongoing' },
      { name: 'Radiology equipment servicing', description: 'Annual servicing of X-ray.', department: 'Radiography', head: 'Radiographer', status: 'ongoing' },
      { name: 'Medical records digitisation', description: 'Scan 5 years of records.', department: 'Health Information', head: 'Records Manager', status: 'ongoing' },
      { name: 'Security gate access control', description: 'Replace manual gate logs.', department: 'Security', head: 'Security Supervisor', status: 'ongoing' },
      { name: 'ICU ventilator maintenance', description: 'Preventive maintenance.', department: 'Biomedical Equipment', head: 'Biomedical Engineer', status: 'ongoing' },
      { name: 'Nurses infection control training', description: 'Refresher training.', department: 'School of Nursing', head: 'Principal Tutor', status: 'ongoing' },
      { name: 'Catering kitchen renovation', description: 'New stoves, workspace redesign.', department: 'Catering', head: 'Head Chef', status: 'ongoing' },
      { name: 'Mortuary cold storage upgrade', description: 'Upgrade refrigeration units.', department: 'Mortuary', head: 'Mortuary Supervisor', status: 'ongoing' },
      { name: 'IT network switch replacement', description: 'Replace aging switches.', department: 'IT', head: 'IT Manager', status: 'ongoing' },
      { name: 'Ward B bed replacement', description: 'Replace 20 old beds.', department: 'Biomedical Equipment', head: 'Maintenance Supervisor', status: 'ongoing' },
      { name: 'Midwifery simulation lab', description: 'New birthing simulators.', department: 'School of Midwifery', head: 'Midwifery Tutor', status: 'ongoing' },
      { name: 'Laundry equipment upgrade', description: 'New washing machines.', department: 'Laundry', head: 'Laundry Supervisor', status: 'ongoing' },
      { name: 'Patient records audit', description: 'Audit patient records.', department: 'Health Information', head: 'Records Manager', status: 'ongoing' },
      { name: 'Cafeteria renovation', description: 'Expand staff cafeteria.', department: 'Catering', head: 'Head Chef', status: 'ongoing' },
      { name: 'IT helpdesk system', description: 'Deploy ticketing system.', department: 'IT', head: 'IT Manager', status: 'ongoing' },
      { name: 'Radiology waiting room upgrade', description: 'Renovate waiting room.', department: 'Radiography', head: 'Radiographer', status: 'ongoing' },
      { name: 'HR records digitisation', description: 'Digitise staff files.', department: 'HR', head: 'HR Manager', status: 'ongoing' },
      { name: 'Ward A bathroom renovation', description: 'Replace fixtures.', department: 'Biomedical Equipment', head: 'Maintenance Supervisor', status: 'ongoing' },
      { name: 'Nurse scheduling system', description: 'Deploy automated scheduling.', department: 'Nurses', head: 'Sister Mutsa', status: 'ongoing' },
      { name: 'Ambulance fleet servicing', description: 'Service 4 ambulances.', department: 'Biomedical Equipment', head: 'Maintenance Supervisor', status: 'ongoing' },
      { name: 'Waste management renewal', description: 'Renew waste contract.', department: 'Health Information', head: 'Records Manager', status: 'ongoing' },
      { name: 'Pharmacy dispensing software', description: 'Deploy dispensing system.', department: 'Stores', head: 'Store Manager', status: 'ongoing' },
      { name: 'Staff uniform replacement', description: 'Order new uniforms.', department: 'HR', head: 'HR Manager', status: 'ongoing' },
      { name: 'X-Ray room lead-lining', description: 'Re-line X-Ray room.', department: 'Radiography', head: 'Radiographer', status: 'ongoing' },
      { name: 'Laundry linen replacement', description: 'Replace 200 sets.', department: 'Laundry', head: 'Laundry Supervisor', status: 'completed' },
      { name: 'Accounts audit readiness', description: 'Prepare records.', department: 'Accounts', head: 'Accountant', status: 'completed' },
      { name: 'Emergency generator servicing', description: 'Full service.', department: 'Biomedical Equipment', head: 'Equipment Officer', status: 'completed' },
      { name: 'Pharmacy stock reconciliation', description: 'Physical inventory count.', department: 'Stores', head: 'Store Manager', status: 'completed' },
      { name: 'Security guard training', description: 'Refresher training.', department: 'Security', head: 'Security Supervisor', status: 'completed' },
    ];

    for (const p of projectTemplates) {
      const startDate = randomDate(START_DATE, NOW);
      const targetDate = dateOffsetDays(15 + Math.floor(Math.random() * 60));
      let lastUpdateDaysAgo;
      if (p.status === 'pending') lastUpdateDaysAgo = p.blockedDays || 5;
      else if (p.status === 'completed') lastUpdateDaysAgo = 5 + Math.floor(Math.random() * 25);
      else lastUpdateDaysAgo = Math.floor(Math.random() * 22);

      const lastUpdateDate = dateOffsetDays(-lastUpdateDaysAgo);

      const project = await prisma.project.create({
        data: {
          name: p.name, description: p.description, department: p.department, projectHead: p.head,
          status: p.status, startDate, targetDate, obstacleReason: p.status === 'pending' ? (p.obstacle || 'Awaiting resolution') : null,
          createdBy: p.head, createdAt: startDate, updatedAt: lastUpdateDate,
        },
      });

      await prisma.projectUpdate.create({
        data: { projectId: project.id, note: 'Project created and assigned to ' + p.head, statusAtUpdate: 'ongoing', actionTaken: 'Initial scoping', updatedBy: p.head, timestamp: startDate },
      });

      if (p.status === 'pending') {
        await prisma.projectUpdate.create({
          data: { projectId: project.id, note: 'Blocked: ' + (p.obstacle || 'Awaiting resolution'), statusAtUpdate: 'pending', obstacleReason: p.obstacle || 'Awaiting resolution', actionTaken: 'Escalated to management', updatedBy: p.head, timestamp: lastUpdateDate },
        });
      } else if (p.status === 'completed') {
        await prisma.projectUpdate.create({
          data: { projectId: project.id, note: 'Project completed successfully.', statusAtUpdate: 'completed', actionTaken: 'Final handover completed', updatedBy: p.head, timestamp: lastUpdateDate },
        });
      } else {
        await prisma.projectUpdate.create({
          data: { projectId: project.id, note: 'Progress update: on track', statusAtUpdate: 'ongoing', actionTaken: 'Continued work', updatedBy: p.head, timestamp: lastUpdateDate },
        });
      }
    }
    console.log('  Created 38 projects');

    // DISCIPLINARY
    console.log('Creating 60 disciplinary cases...');
    const sampleEmployeeIds = empIds.slice(0, 500);
    const discYear = new Date().getFullYear();
    let discSeq = 1;

    for (let i = 0; i < 60; i++) {
      const employeeId = pick(sampleEmployeeIds);
      const offenseType = pick(DISCIPLINARY_OFFENSES);
      const description = pick(DISCIPLINARY_DESCRIPTIONS[offenseType] || DISCIPLINARY_DESCRIPTIONS.Other);
      const daysAgo = Math.floor(Math.random() * 90);
      let status = pickDisciplinaryStatus(daysAgo);
      const reportedDate = daysAgo === 0 ? todayAtHour(8, 17) : randomDate(START_DATE, NOW, 8, 17);

      const investigationDate = new Date(reportedDate.getTime() + 2 * 86400000);
      const closeDate = new Date(reportedDate.getTime() + 5 * 86400000);
      if ((status === 'resolved' || status === 'dismissed') && closeDate > NOW) status = 'under_investigation';
      if (status === 'under_investigation' && investigationDate > NOW) status = 'open';

      const caseNumber = 'DISC-' + discYear + '-' + String(discSeq).padStart(4, '0');
      discSeq++;

      const closedBy = (status === 'resolved' || status === 'dismissed') ? 'HR Manager' : null;
      const closedDate = closedBy ? closeDate : null;

      const record = await prisma.disciplinaryCase.create({
        data: {
          caseNumber, employeeId, offenseType, description, reportedBy: pick(['Ward Supervisor','Senior Nurse','Department Head','Shift Coordinator','Colleague']),
          reportedDate, witnesses: pick([null, 'Sister Mutsa', 'Nurse Tatenda', 'Dr. Mwale']), status: 'open',
          actionTaken: status === 'resolved' ? pick(['Verbal warning','Written warning','Suspension']) : null,
          outcome: status === 'resolved' ? pick(DISCIPLINARY_OUTCOMES) : null, closedBy, closedDate,
        },
      });

      await prisma.disciplinaryStatusLog.create({
        data: { caseId: record.id, oldStatus: 'new', newStatus: 'open', changedBy: 'HR Manager', notes: 'Case filed', timestamp: reportedDate },
      });

      if (status === 'under_investigation') {
        await prisma.disciplinaryStatusLog.create({
          data: { caseId: record.id, oldStatus: 'open', newStatus: 'under_investigation', changedBy: 'HR Manager', notes: 'Investigation opened', timestamp: investigationDate },
        });
      } else if (status === 'resolved' || status === 'dismissed') {
        await prisma.disciplinaryStatusLog.create({
          data: { caseId: record.id, oldStatus: 'open', newStatus: 'under_investigation', changedBy: 'HR Manager', notes: 'Investigation opened', timestamp: investigationDate },
        });
        await prisma.disciplinaryStatusLog.create({
          data: { caseId: record.id, oldStatus: 'under_investigation', newStatus: status, changedBy: 'HR Manager', notes: 'Case concluded', timestamp: closedDate },
        });
      }

      await prisma.disciplinaryCase.update({ where: { id: record.id }, data: { status } });
    }
    console.log('  Created 60 disciplinary cases');

    // ESTABLISHMENT TARGETS
    console.log('Creating establishment targets...');
    const establishmentTargets = [
      { department: 'Nurses',              minHeadcount: 420, maxHeadcount: 500 },
      { department: 'Medical',             minHeadcount: 130, maxHeadcount: 140 },
      { department: 'Catering',            minHeadcount: 45,  maxHeadcount: 60 },
      { department: 'Radiography',         minHeadcount: 35,  maxHeadcount: 48 },
      { department: 'Security',            minHeadcount: 35,  maxHeadcount: 48 },
      { department: 'Laundry',             minHeadcount: 25,  maxHeadcount: 40 },
      { department: 'School of Nursing',   minHeadcount: 30,  maxHeadcount: 40 },
      { department: 'School of Midwifery', minHeadcount: 30,  maxHeadcount: 42 },
      { department: 'Biomedical Equipment',minHeadcount: 8,   maxHeadcount: 12 },
      { department: 'Health Information',  minHeadcount: 6,   maxHeadcount: 10 },
      { department: 'Accounts',            minHeadcount: 4,   maxHeadcount: 8 },
      { department: 'Mortuary',            minHeadcount: 5,   maxHeadcount: 10 },
    ];
    for (const t of establishmentTargets) {
      await prisma.establishmentTarget.create({ data: t });
    }
    console.log('  Created ' + establishmentTargets.length + ' establishment targets');

    // EMPLOYEE MOVEMENTS
    console.log('Creating 40 employee movements...');
    const sampleEmployeesForMovement = await prisma.employee.findMany({
      select: { id: true, department: true, wardId: true, hireDate: true, status: true },
      take: 200,
    });

    const RESIGNATION_REASONS = ['Better opportunity','Relocation','Health reasons','Family reasons','Further studies','Salary dissatisfaction'];

    const movementPlan = [];
    for (let i = 0; i < 6; i++) movementPlan.push({ daysAgo: 0 });
    for (let i = 0; i < 4; i++) movementPlan.push({ daysAgo: 1 });
    for (let i = 0; i < 10; i++) movementPlan.push({ daysAgo: 2 + Math.floor(Math.random() * 5) });
    for (let i = 0; i < 20; i++) movementPlan.push({ daysAgo: 8 + Math.floor(Math.random() * 22) });

    let transfersMade = 0;
    let retirementsMade = 0;
    let resignationsMade = 0;

    for (const plan of movementPlan) {
      const emp = pick(sampleEmployeesForMovement);
      const date = plan.daysAgo === 0 ? todayAtHour(8, 17) : randomDate(START_DATE, NOW, 8, 17);

      const typeRoll = Math.random();
      let movementData = {
        employeeId: emp.id,
        approvedBy: 'HR Manager',
        effectiveDate: date,
        createdAt: date,
      };

      if (typeRoll < 0.4) {
        const pair = pickTransferPair(emp.department);
        if (!pair) {
          const lastDay = new Date(date);
          lastDay.setDate(lastDay.getDate() + 30);
          movementData.movementType = 'resignation';
          movementData.resignationDate = date;
          movementData.lastWorkingDay = lastDay;
          movementData.noticePeriodDays = 30;
          movementData.reason = pick(RESIGNATION_REASONS);
          movementData.exitInterviewDone = Math.random() < 0.6;
          movementData.eligibleForRehire = Math.random() < 0.7;
          resignationsMade++;
        } else {
          const toDepartment = pair[1];
          movementData.movementType = 'transfer';
          movementData.fromDepartment = emp.department;
          movementData.fromWardId = emp.wardId;
          movementData.toDepartment = toDepartment;
          movementData.reason = 'Operational requirement';
          if (plan.daysAgo < 30 && emp.status === 'active') {
            await prisma.employee.update({
              where: { id: emp.id }, data: { department: toDepartment, wardId: null },
            });
          }
          transfersMade++;
        }
      } else if (typeRoll < 0.7) {
        const yearsOfService = Math.floor((NOW - emp.hireDate) / (365.25 * 86400000));
        if (yearsOfService < 5) {
          const lastDay = new Date(date);
          lastDay.setDate(lastDay.getDate() + 30);
          movementData.movementType = 'resignation';
          movementData.resignationDate = date;
          movementData.lastWorkingDay = lastDay;
          movementData.noticePeriodDays = 30;
          movementData.reason = pick(RESIGNATION_REASONS);
          resignationsMade++;
        } else {
          movementData.movementType = 'retirement';
          movementData.plannedDate = date;
          movementData.actualDate = date;
          movementData.yearsOfService = yearsOfService;
          movementData.pensionNotes = 'Standard pension arrangement';
          if (plan.daysAgo < 30 && emp.status === 'active') {
            await transitionEmployee(emp.id, 'active', 'terminated', 'HR Manager', date);
          }
          retirementsMade++;
        }
      } else {
        movementData.movementType = 'resignation';
        movementData.resignationDate = date;
        const lastDay = new Date(date);
        lastDay.setDate(lastDay.getDate() + 30);
        movementData.lastWorkingDay = lastDay;
        movementData.noticePeriodDays = 30;
        movementData.reason = pick(RESIGNATION_REASONS);
        movementData.exitInterviewDone = Math.random() < 0.6;
        movementData.eligibleForRehire = Math.random() < 0.7;
        if (lastDay <= NOW && emp.status === 'active') {
          await transitionEmployee(emp.id, 'active', 'terminated', 'HR Manager', lastDay);
        }
        resignationsMade++;
      }
      await prisma.employeeMovement.create({ data: movementData });
    }
    console.log('  Created 40 movements: ' + transfersMade + ' transfers, ' + retirementsMade + ' retirements, ' + resignationsMade + ' resignations');

    // SECURITY INCIDENTS
    console.log('Creating security incidents and gate logs...');
    const incidentTypes = ['Theft', 'Trespassing', 'Patient Wandering', 'Equipment Damage', 'Assault', 'Fire', 'Other'];
    const locations = ['Ward A', 'Ward B', 'ICU', 'Main Gate', 'Pharmacy', 'Parking Lot', 'Maternity'];
    for (let i = 0; i < 30; i++) {
      const isOpen = i < 8;
      await prisma.securityIncident.create({
        data: {
          type: pick(incidentTypes), location: pick(locations), description: 'Incident reported.',
          severity: pick(['low', 'medium', 'high']), reportedBy: 'Security Supervisor',
          status: isOpen ? 'open' : pick(['under_investigation', 'resolved']), createdAt: randomDate(START_DATE, NOW, 6, 22),
        }
      });
    }
    for (let i = 0; i < 40; i++) {
      const timeIn = randomDate(START_DATE, NOW, 8, 18);
      const hasLeft = Math.random() < 0.7;
      let timeOut = null;
      if (hasLeft) {
        const tOut = new Date(timeIn); tOut.setHours(tOut.getHours() + 1 + Math.floor(Math.random() * 4));
        timeOut = tOut <= NOW ? tOut : null;
      }
      await prisma.gateLog.create({
        data: { name: makeName(pick(['M','F'])), idNumber: generateNationalId(), purpose: pick(['Visiting patient', 'Delivery', 'Meeting']), timeIn, timeOut, loggedBy: 'Security Supervisor' }
      });
    }
    console.log('  Created 30 incidents and 40 gate logs');

    // RADIOGRAPHY
    console.log('Creating 80 scan requests...');
    const admittedPatients = await prisma.patient.findMany({ where: { status: { in: ['admitted', 'treatment'] } }, take: 100, select: { id: true } });
    const scanTypes = ['X-Ray', 'CT Scan', 'MRI', 'Ultrasound', 'ECG'];
    for (let i = 0; i < 80; i++) {
      if (admittedPatients.length === 0) break;
      const patient = pick(admittedPatients);
      let status; if (i < 30) status = 'pending'; else if (i < 50) status = 'in_progress'; else status = 'completed';
      await prisma.scanRequest.create({
        data: { patientId: patient.id, scanType: pick(scanTypes), requestedBy: pick(['Dr. James Mwale', 'Sister Mutsa', 'Nurse Tatenda']), status, notes: Math.random() < 0.4 ? 'Routine scan' : null, createdAt: randomDate(START_DATE, NOW, 8, 16) }
      });
    }
    console.log('  Created 80 scan requests');

    // CATERING
    console.log('Creating daily meal deliveries (last 30 days)...');
    const cateringWardRecords = await prisma.cateringWard.findMany();
    const mealTypeRecords = await prisma.cateringMealType.findMany();
    const cwByName = {};
    cateringWardRecords.forEach(w => { cwByName[w.name] = w; });
    const mtByName = {};
    mealTypeRecords.forEach(m => { mtByName[m.name] = m; });
    const wardCapacity = {};
    wards.forEach(w => { wardCapacity[w.name] = w.capacity; });

    const INPATIENT = ['Ward A', 'Ward B', 'ICU', 'Maternity', 'Surgical', 'Paediatrics'];
    const MEAL_SERVICES = [
      { code: 'BRK', meal: 'Breakfast',           wards: INPATIENT,                        hour: 6,  minute: 30, share: [0.6, 0.9] },
      { code: 'LUN', meal: 'Lunch',               wards: INPATIENT,                        hour: 11, minute: 45, share: [0.6, 0.9] },
      { code: 'DIN', meal: 'Dinner',              wards: INPATIENT,                        hour: 17, minute: 15, share: [0.6, 0.9] },
      { code: 'SNK', meal: 'Snack',               wards: ['Maternity', 'Paediatrics'],     hour: 15, minute: 0,  share: [0.3, 0.6] },
      { code: 'SPD', meal: 'Special - Diabetic',  wards: ['Ward A', 'Ward B', 'Surgical'], hour: 12, minute: 0,  qty: [3, 10] },
      { code: 'SPL', meal: 'Special - Low Salt',  wards: ['Ward A', 'Ward B'],             hour: 12, minute: 5,  qty: [2, 8] },
      { code: 'SPS', meal: 'Special - Soft Diet', wards: ['Surgical', 'ICU'],              hour: 12, minute: 10, qty: [2, 6] },
      { code: 'SPR', meal: 'Special - Renal',     wards: ['ICU', 'Ward B'],                hour: 12, minute: 15, qty: [1, 5] },
    ];

    const mealRows = [];
    for (let daysAgo = 29; daysAgo >= 0; daysAgo--) {
      for (const svc of MEAL_SERVICES) {
        const served = atTime(daysAgo, svc.hour, svc.minute);
        if (served > NOW) continue;

        const ymd = served.getFullYear() +
          String(served.getMonth() + 1).padStart(2, '0') +
          String(served.getDate()).padStart(2, '0');
        const batchId = 'B-' + ymd + '-' + svc.code;
        const inProgress = (NOW - served) < 90 * 60000;

        svc.wards.forEach((wName, idx) => {
          const t = new Date(served.getTime() + idx * 4 * 60000 + Math.floor(Math.random() * 3 * 60000));
          if (t > NOW) return;

          let quantity;
          if (svc.qty) {
            quantity = svc.qty[0] + Math.floor(Math.random() * (svc.qty[1] - svc.qty[0] + 1));
          } else {
            const cap = wardCapacity[wName] || 30;
            quantity = Math.max(1, Math.round(cap * (svc.share[0] + Math.random() * (svc.share[1] - svc.share[0]))));
          }

          mealRows.push({
            batchId, wardId: cwByName[wName].id, mealTypeId: mtByName[svc.meal].id, quantity,
            notes: Math.random() < 0.1 ? 'Extra portions' : null, deliveredBy: 'Head Chef',
            status: inProgress && idx >= Math.ceil(svc.wards.length / 2) ? 'prepared' : 'delivered',
            createdAt: t,
          });
        });
      }
    }
    await prisma.mealDelivery.createMany({ data: mealRows });
    console.log('  Created ' + mealRows.length + ' meal delivery records (30 days, up to now)');

    // LAUNDRY
    console.log('Creating daily laundry movements (last 30 days)...');
    const linenItems = [
      { name: 'Bed Sheets',   range: [20, 60] },
      { name: 'Towels',       range: [15, 40] },
      { name: 'Pillow Cases', range: [15, 40] },
      { name: 'Gowns',        range: [10, 30] },
      { name: 'Blankets',     range: [5, 20] },
    ];
    const laundryWards = ['Ward A', 'Ward B', 'ICU', 'Maternity', 'Surgical', 'Paediatrics'];

    const linenRows = [];
    for (let daysAgo = 29; daysAgo >= 0; daysAgo--) {
      laundryWards.forEach((ward, wIdx) => {
        const items = [...linenItems].sort(() => Math.random() - 0.5).slice(0, 3);
        items.forEach((item, i) => {
          const quantity = item.range[0] + Math.floor(Math.random() * (item.range[1] - item.range[0] + 1));
          const sentAt = atTime(daysAgo, 8, wIdx * 20 + i * 5);
          if (sentAt <= NOW) {
            linenRows.push({
              type: 'sent', itemType: item.name, ward, quantity,
              condition: Math.random() < 0.99 ? 'good' : 'damaged',
              loggedBy: 'Laundry Supervisor', createdAt: sentAt,
            });
          }
          const receivedAt = atTime(daysAgo, 13, wIdx * 20 + i * 5);
          if (receivedAt <= NOW) {
            const roll = Math.random();
            linenRows.push({
              type: 'received', itemType: item.name, ward, quantity,
              condition: roll < 0.85 ? 'good' : (roll < 0.95 ? 'damaged' : 'lost'),
              loggedBy: 'Laundry Supervisor', createdAt: receivedAt,
            });
          }
        });
      });
    }
    await prisma.linenMovement.createMany({ data: linenRows });
    console.log('  Created ' + linenRows.length + ' laundry movements (30 days, up to now)');

    // MORTUARY
    console.log('Creating 25 mortuary records...');
    const mortuaryCauses = ['Cardiac arrest', 'Respiratory failure', 'Severe malaria', 'Road traffic accident', 'Stroke', 'Sepsis'];
    const mortuaryNames = ['Tendai Moyo', 'Rudo Ncube', 'Farai Dube', 'Chipo Sibanda', 'Simba Mhlanga'];
    for (let i = 0; i < 25; i++) {
      const date = randomDate(START_DATE, NOW, 6, 20);
      const releaseDate = new Date(date.getTime() + 86400000);
      const isReleased = i < 20 && releaseDate <= NOW;
      await prisma.mortuaryRecord.create({
        data: {
          bodyId: 'MOR-' + new Date().getFullYear() + '-' + String(i + 1).padStart(4, '0'), patientName: pick(mortuaryNames), age: 20 + Math.floor(Math.random() * 70), gender: pick(['Male', 'Female']),
          dateOfDeath: date, causeOfDeath: pick(mortuaryCauses), nextOfKin: makeName(pick(['M','F'])), contactPhone: '+263 7' + Math.floor(1 + Math.random() * 8) + ' ' + Math.floor(1000000 + Math.random() * 9000000),
          status: isReleased ? 'released' : 'in_mortuary', receivedBy: 'Mortuary Supervisor', releasedTo: isReleased ? 'Family Member' : null, releasedBy: isReleased ? 'Mortuary Supervisor' : null,
          releaseNotes: isReleased ? 'Burial permit verified' : null, releasedAt: isReleased ? releaseDate : null, createdAt: date,
        }
      });
    }
    console.log('  Created 25 mortuary records');

    // HEALTH INFO FILES
    console.log('Creating 80 health info files...');
    const wardsForFiles = ['Ward A', 'Ward B', 'ICU', 'Maternity', 'Surgical', 'Paediatrics', 'Outpatient', 'Theatre', 'Radiology', 'Laboratory', 'Pharmacy', 'Accounts'];
    for (let i = 0; i < 80; i++) {
      const wantReturned = i < 50;
      let daysAgo;
      if (!wantReturned && i < 52) daysAgo = 6 + Math.floor(Math.random() * 3);
      else if (!wantReturned) daysAgo = Math.floor(Math.random() * 4);
      else daysAgo = Math.floor(Math.random() * 14);
      const checkedOutAt = daysAgo === 0 ? todayAtHour(8, 17) : randomDate(START_DATE, NOW, 8, 17);

      const returnDate = new Date(checkedOutAt.getTime() + 86400000);
      const isReturned = wantReturned && returnDate <= NOW;

      await prisma.patientFile.create({
        data: {
          fileNumber: 'HI-' + new Date().getFullYear() + '-' + String(i + 1).padStart(4, '0'), patientName: makeName(pick(['M','F'])), patientId: generateNationalId(), ward: pick(wardsForFiles),
          requestedBy: pick(['Dr. James Mwale', 'Sister Mutsa', 'Nurse Tatenda', 'Accountant']), purpose: pick(['Clinical review', 'Billing', 'Audit', 'Research']),
          status: isReturned ? 'returned' : 'out', checkedOutAt, checkedOutBy: 'Records Manager', returnedAt: isReturned ? returnDate : null, returnedBy: isReturned ? 'Records Manager' : null,
        }
      });
    }
    console.log('  Created 80 files');

    // BIOMEDICAL EQUIPMENT
    console.log('Creating 40 equipment records...');
    const equipmentNames = [
      { name: 'Ventilator', category: 'Life Support' }, { name: 'Defibrillator', category: 'Life Support' }, { name: 'X-Ray Machine', category: 'Diagnostic' },
      { name: 'CT Scanner', category: 'Diagnostic' }, { name: 'MRI Scanner', category: 'Diagnostic' }, { name: 'Ultrasound Machine', category: 'Diagnostic' },
      { name: 'Patient Monitor', category: 'Monitoring' }, { name: 'ECG Machine', category: 'Monitoring' }, { name: 'Anesthesia Machine', category: 'Surgical' },
      { name: 'Infusion Pump', category: 'Surgical' }, { name: 'Centrifuge', category: 'Laboratory' }, { name: 'Microscope', category: 'Laboratory' },
    ];
    const equipmentLocations = ['Ward A', 'Ward B', 'ICU', 'Maternity', 'Surgical', 'Paediatrics', 'Radiology', 'Laboratory', 'Theatre', 'Outpatient'];
    for (let i = 0; i < 40; i++) {
      const template = pick(equipmentNames);
      let status; if (i < 4) status = 'out_of_order'; else if (i < 8) status = 'maintenance'; else status = 'operational';
      const equipment = await prisma.equipment.create({
        data: {
          equipmentId: 'EQ-' + new Date().getFullYear() + '-' + String(i + 1).padStart(4, '0'), name: template.name + ' #' + (i + 1), category: template.category, location: pick(equipmentLocations),
          status, lastServiced: Math.random() < 0.7 ? dateOffsetDays(-30 - Math.floor(Math.random() * 60)) : null, nextService: dateOffsetDays(Math.floor(Math.random() * 90)),
          notes: Math.random() < 0.3 ? 'Serial: SN-' + Math.floor(100000 + Math.random() * 900000) : null,
        }
      });
      for (let l = 0; l < 2; l++) {
        await prisma.maintenanceLog.create({
          data: { equipmentId: equipment.id, logType: pick(['routine', 'calibration', 'inspection']), description: 'Routine maintenance check completed', performedBy: 'Biomedical Engineer', cost: Math.random() < 0.5 ? 50 + Math.random() * 200 : null, statusBefore: 'operational', statusAfter: 'operational', loggedAt: dateOffsetDays(-30 - Math.floor(Math.random() * 60)) }
        });
      }
    }
    console.log('  Created 40 equipment records');

    // SCHOOLS
    console.log('Creating school students and schedules...');
    for (let i = 0; i < 60; i++) {
      await prisma.schoolStudent.create({
        data: {
          studentNumber: 'SON-' + new Date().getFullYear() + '-' + String(i + 1).padStart(4, '0'), name: makeName(Math.random() < 0.3 ? 'M' : 'F'), school: 'Nursing',
          intakeYear: new Date().getFullYear() - Math.floor(Math.random() * 4), currentClass: pick(['Year 1', 'Year 2', 'Year 3', 'Year 4']),
          currentWard: Math.random() < 0.6 ? pick(['Ward A', 'Ward B', 'ICU', 'Maternity', 'Surgical', 'Paediatrics']) : null, status: Math.random() < 0.85 ? 'active' : pick(['graduated', 'withdrawn']),
        }
      });
    }
    for (let i = 0; i < 40; i++) {
      await prisma.schoolStudent.create({
        data: {
          studentNumber: 'SOM-' + new Date().getFullYear() + '-' + String(i + 1).padStart(4, '0'), name: makeName(Math.random() < 0.2 ? 'M' : 'F'), school: 'Midwifery',
          intakeYear: new Date().getFullYear() - Math.floor(Math.random() * 4), currentClass: pick(['Year 1', 'Year 2', 'Year 3', 'Year 4']),
          currentWard: Math.random() < 0.6 ? pick(['Maternity', 'Ward A', 'Ward B']) : null, status: Math.random() < 0.85 ? 'active' : pick(['graduated', 'withdrawn']),
        }
      });
    }
    const nursingClasses = [
      { title: 'Anatomy & Physiology', tutor: 'Principal Tutor', day: 'Monday', start: '08:00', end: '10:00' }, { title: 'Infection Control', tutor: 'Principal Tutor', day: 'Monday', start: '11:00', end: '13:00' },
      { title: 'Pharmacology', tutor: 'Lecturer Moyo', day: 'Tuesday', start: '08:00', end: '10:00' }, { title: 'Clinical Practice', tutor: 'Clinical Instructor', day: 'Tuesday', start: '14:00', end: '16:00' },
      { title: 'Medical-Surgical Nursing', tutor: 'Principal Tutor', day: 'Wednesday', start: '08:00', end: '10:00' }, { title: 'Patient Assessment', tutor: 'Lecturer Ncube', day: 'Thursday', start: '09:00', end: '11:00' },
      { title: 'Wound Care', tutor: 'Clinical Instructor', day: 'Friday', start: '08:00', end: '10:00' },
    ];
    const midwiferyClasses = [
      { title: 'Antenatal Care', tutor: 'Midwifery Tutor', day: 'Monday', start: '08:00', end: '10:00' }, { title: 'Labour & Delivery', tutor: 'Midwifery Tutor', day: 'Monday', start: '11:00', end: '13:00' },
      { title: 'Postnatal Care', tutor: 'Lecturer Dube', day: 'Tuesday', start: '08:00', end: '10:00' }, { title: 'Neonatal Care', tutor: 'Clinical Instructor', day: 'Wednesday', start: '09:00', end: '11:00' },
      { title: 'Obstetric Emergencies', tutor: 'Midwifery Tutor', day: 'Thursday', start: '08:00', end: '10:00' }, { title: 'Family Planning', tutor: 'Lecturer Sibanda', day: 'Friday', start: '10:00', end: '12:00' },
    ];
    for (const c of nursingClasses) {
      await prisma.classSchedule.create({ data: { school: 'Nursing', title: c.title, tutor: c.tutor, location: 'Lecture Room 1', dayOfWeek: c.day, startTime: c.start, endTime: c.end } });
    }
    for (const c of midwiferyClasses) {
      await prisma.classSchedule.create({ data: { school: 'Midwifery', title: c.title, tutor: c.tutor, location: 'Lecture Room 2', dayOfWeek: c.day, startTime: c.start, endTime: c.end } });
    }
    console.log('  Created 100 students and 13 classes');

    // TRANSPORT & LOGISTICS (NEW)
    console.log('Creating Fleet, Trips, and Fuel logs...');
    
    // 1. Vehicles
    const vehicleTypes = ['Ambulance', 'Patient Transfer', 'Staff Bus', 'Utility'];
    const vehicleStatuses = ['available', 'dispatched', 'maintenance', 'out_of_service'];
    const drivers = ['T. Moyo', 'S. Ndlovu', 'F. Dube', 'R. Sibanda', 'K. Mhlanga', 'P. Nkomo'];
    
    const vehiclesData = [
      { regNumber: 'AAB-1234', type: 'Ambulance', status: 'available', odometer: 145000 },
      { regNumber: 'AAB-5678', type: 'Ambulance', status: 'dispatched', odometer: 89000 },
      { regNumber: 'AAC-9012', type: 'Ambulance', status: 'maintenance', odometer: 210000 },
      { regNumber: 'ADB-3456', type: 'Patient Transfer', status: 'available', odometer: 62000 },
      { regNumber: 'ADB-7890', type: 'Patient Transfer', status: 'available', odometer: 55000 },
      { regNumber: 'STA-1111', type: 'Staff Bus', status: 'available', odometer: 120000 },
      { regNumber: 'STA-2222', type: 'Staff Bus', status: 'dispatched', odometer: 118000 },
      { regNumber: 'UTL-3333', type: 'Utility', status: 'available', odometer: 34000 },
      { regNumber: 'UTL-4444', type: 'Utility', status: 'out_of_service', odometer: 250000 },
      { regNumber: 'AMB-5555', type: 'Ambulance', status: 'available', odometer: 15000 },
    ];
    
    const createdVehicles = [];
    for (const v of vehiclesData) {
      const veh = await prisma.transportVehicle.create({ data: v });
      createdVehicles.push(veh);
    }

    // 2. Trips (Past 30 days)
    console.log('  Creating Trip History...');
    const tripDestinations = [
      'Parirenyatwa Hospital', 'Harare Central Hospital', 'Chitungwiza Central', 
      'Local Clinic', 'Ward A to Theatre', 'ICU to Radiology', 'Incident Scene', 
      'Airport Transfer', 'Staff Pickup Route 1'
    ];
    const tripTypes = ['Emergency', 'Inter-facility Transfer', 'Routine'];
    
    for (let i = 0; i < 120; i++) {
      // Random time in the last 30 days
      const dispatchDate = randomDate(dateOffsetDays(-30), NOW, 0, 23);
      const vehicle = pick(createdVehicles);
      
      // Determine duration (15 mins to 4 hours)
      const durationMins = 15 + Math.floor(Math.random() * 225);
      const completeDate = new Date(dispatchDate.getTime() + durationMins * 60000);
      
      // Don't create trips that end in the future
      if (completeDate > NOW) continue;

      const isEmergency = Math.random() < 0.2;
      
      await prisma.transportTrip.create({
        data: {
          vehicleId: vehicle.id,
          tripType: isEmergency ? 'Emergency' : pick(tripTypes),
          destination: pick(tripDestinations),
          patientName: isEmergency ? makeName('M') : null,
          dispatchedAt: dispatchDate,
          completedAt: completeDate,
          status: 'completed',
          notes: isEmergency ? 'Code red response' : null
        }
      });

      // Add odometer mileage for the trip (10 to 80 km)
      const kmDriven = 10 + Math.floor(Math.random() * 70);
      await prisma.transportVehicle.update({
        where: { id: vehicle.id },
        data: { odometer: { increment: kmDriven } }
      });
    }

    // 3. Fuel Logs (Every 3-5 days per vehicle)
    console.log('  Creating Fuel History...');
    for (const vehicle of createdVehicles) {
      let currentOdo = vehicle.odometer - 1500; // Start tracking fuel from 1500km ago
      if (currentOdo < 0) currentOdo = 0;
      
      let daysAgo = 30;
      while (daysAgo > 0) {
        const logDate = randomDate(dateOffsetDays(-daysAgo), dateOffsetDays(-daysAgo + 4), 6, 18);
        
        const liters = 40 + Math.floor(Math.random() * 40); // 40-80L
        const isUsd = Math.random() < 0.7; // Mostly USD
        const cost = isUsd ? liters * 1.55 : liters * 20; // Fake exchange rate
        
        currentOdo += (liters * 5) + Math.floor(Math.random() * 20); // roughly 5km per liter
        
        await prisma.fuelLog.create({
          data: {
            vehicleId: vehicle.id,
            liters: liters,
            cost: parseFloat(cost.toFixed(2)),
            currency: isUsd ? 'USD' : 'ZWG',
            odometerAtFill: currentOdo,
            loggedBy: pick(drivers),
            createdAt: logDate
          }
        });

        daysAgo -= (4 + Math.floor(Math.random() * 3));
      }
    }
    console.log('  Created Transport data');

    // ASSERTIONS
    console.log('');
    console.log('Running causal chain assertions...');

    const thirtyDaysAgo = new Date();
    thirtyDaysAgo.setDate(thirtyDaysAgo.getDate() - 30);

    const assertions = [];
    function assert(name, condition, detail) {
      assertions.push({ name, ok: !!condition, detail });
    }

    assert('Wards exist (>= 6)', (await prisma.ward.count()) >= 6);
    assert('Employees > 500', (await prisma.employee.count()) > 500);
    assert('Active employees > 800', (await prisma.employee.count({ where: { status: 'active' } })) > 800);
    assert('Patients > 1000', (await prisma.patient.count()) > 1000);

    const inCare = await prisma.patient.count({ where: { status: { in: ['admitted', 'treatment'] } } });
    assert('In-care patients between 150 and 500', inCare > 150 && inCare < 500, 'actual: ' + inCare);
    assert('Every patient has a StatusLog', (await prisma.statusLog.groupBy({ by: ['patientId'] })).length === (await prisma.patient.count()));

    const orderedTenders = await prisma.orderRequest.count({ where: { status: 'ordered' } });
    const procurementOrders = await prisma.procurementOrder.count();
    assert('Every "ordered" tender has a ProcurementOrder', procurementOrders >= orderedTenders, 'ordered=' + orderedTenders + ', procurementOrders=' + procurementOrders);

    const receivedTenders = await prisma.orderRequest.count({ where: { status: { in: ['received', 'in_storage'] } } });
    const itemReceives = await prisma.itemReceive.count();
    assert('Every "received"/"in_storage" tender has an ItemReceive', itemReceives >= receivedTenders, 'received=' + receivedTenders + ', itemReceives=' + itemReceives);

    const tenderItemNames = await prisma.orderRequest.findMany({ select: { itemName: true }, distinct: ['itemName'] });
    const invNames = new Set((await prisma.inventoryItem.findMany({ select: { name: true } })).map(i => i.name));
    const missingItems = tenderItemNames.filter(t => !invNames.has(t.itemName));
    assert('Every tender itemName matches an InventoryItem', missingItems.length === 0, 'missing: ' + missingItems.map(m => m.itemName).join(', '));

    const pendingProjects = await prisma.project.count({ where: { status: 'pending' } });
    assert('At least 3 pending projects', pendingProjects >= 3, 'actual: ' + pendingProjects);

    const projectsWithoutUpdates = await prisma.project.count({ where: { updates: { none: {} } } });
    assert('Every project has at least one ProjectUpdate', projectsWithoutUpdates === 0, 'missing updates: ' + projectsWithoutUpdates);

    assert('Establishment targets exist', (await prisma.establishmentTarget.count()) >= 12);

    const movementsIn30d = await prisma.employeeMovement.count({ where: { createdAt: { gte: thirtyDaysAgo } } });
    assert('At least 10 movements in last 30 days', movementsIn30d >= 10, 'actual: ' + movementsIn30d);

    const movementsToday = await prisma.employeeMovement.count({
      where: { createdAt: { gte: new Date(new Date().setHours(0, 0, 0, 0)) } }
    });
    assert('At least 3 movements today', movementsToday >= 3, 'actual: ' + movementsToday);

    const discWithoutLogs = await prisma.disciplinaryCase.count({ where: { statusLogs: { none: {} } } });
    assert('Every disciplinary case has at least one status log', discWithoutLogs === 0, 'missing: ' + discWithoutLogs);

    // TRANSPORT ASSERTIONS
    assert('Transport vehicles exist', (await prisma.transportVehicle.count()) > 0);
    assert('Transport trips recorded', (await prisma.transportTrip.count()) > 0);
    assert('Fuel logs recorded', (await prisma.fuelLog.count()) > 0);

    // No event timestamp may be in the future
    const nowCheck = new Date();
    const futureChecks = [
      ['Patient.admissionDate', prisma.patient.count({ where: { admissionDate: { gt: nowCheck } } })],
      ['Patient.dischargeDate', prisma.patient.count({ where: { dischargeDate: { gt: nowCheck } } })],
      ['StatusLog.timestamp', prisma.statusLog.count({ where: { timestamp: { gt: nowCheck } } })],
      ['Employee.hireDate', prisma.employee.count({ where: { hireDate: { gt: nowCheck } } })],
      ['Employee.terminationDate', prisma.employee.count({ where: { terminationDate: { gt: nowCheck } } })],
      ['EmployeeStatusLog.timestamp', prisma.employeeStatusLog.count({ where: { timestamp: { gt: nowCheck } } })],
      ['OrderRequest.createdAt', prisma.orderRequest.count({ where: { createdAt: { gt: nowCheck } } })],
      ['OrderRequestStatusLog.timestamp', prisma.orderRequestStatusLog.count({ where: { timestamp: { gt: nowCheck } } })],
      ['ProcurementOrder.orderDate', prisma.procurementOrder.count({ where: { orderDate: { gt: nowCheck } } })],
      ['ItemReceive.receivedAt', prisma.itemReceive.count({ where: { receivedAt: { gt: nowCheck } } })],
      ['CashFlow.date', prisma.cashFlow.count({ where: { date: { gt: nowCheck } } })],
      ['Project.startDate', prisma.project.count({ where: { startDate: { gt: nowCheck } } })],
      ['ProjectUpdate.timestamp', prisma.projectUpdate.count({ where: { timestamp: { gt: nowCheck } } })],
      ['DisciplinaryCase.reportedDate', prisma.disciplinaryCase.count({ where: { reportedDate: { gt: nowCheck } } })],
      ['DisciplinaryCase.closedDate', prisma.disciplinaryCase.count({ where: { closedDate: { gt: nowCheck } } })],
      ['DisciplinaryStatusLog.timestamp', prisma.disciplinaryStatusLog.count({ where: { timestamp: { gt: nowCheck } } })],
      ['EmployeeMovement.effectiveDate', prisma.employeeMovement.count({ where: { effectiveDate: { gt: nowCheck } } })],
      ['EmployeeMovement.actualDate', prisma.employeeMovement.count({ where: { actualDate: { gt: nowCheck } } })],
      ['SecurityIncident.createdAt', prisma.securityIncident.count({ where: { createdAt: { gt: nowCheck } } })],
      ['GateLog.timeIn', prisma.gateLog.count({ where: { timeIn: { gt: nowCheck } } })],
      ['GateLog.timeOut', prisma.gateLog.count({ where: { timeOut: { gt: nowCheck } } })],
      ['ScanRequest.createdAt', prisma.scanRequest.count({ where: { createdAt: { gt: nowCheck } } })],
      ['MealDelivery.createdAt', prisma.mealDelivery.count({ where: { createdAt: { gt: nowCheck } } })],
      ['LinenMovement.createdAt', prisma.linenMovement.count({ where: { createdAt: { gt: nowCheck } } })],
      ['MortuaryRecord.dateOfDeath', prisma.mortuaryRecord.count({ where: { dateOfDeath: { gt: nowCheck } } })],
      ['MortuaryRecord.releasedAt', prisma.mortuaryRecord.count({ where: { releasedAt: { gt: nowCheck } } })],
      ['PatientFile.checkedOutAt', prisma.patientFile.count({ where: { checkedOutAt: { gt: nowCheck } } })],
      ['PatientFile.returnedAt', prisma.patientFile.count({ where: { returnedAt: { gt: nowCheck } } })],
      ['MaintenanceLog.loggedAt', prisma.maintenanceLog.count({ where: { loggedAt: { gt: nowCheck } } })],
      ['TransportTrip.dispatchedAt', prisma.transportTrip.count({ where: { dispatchedAt: { gt: nowCheck } } })],
      ['TransportTrip.completedAt', prisma.transportTrip.count({ where: { completedAt: { gt: nowCheck } } })],
      ['FuelLog.createdAt', prisma.fuelLog.count({ where: { createdAt: { gt: nowCheck } } })],
    ];
    const futureCounts = await Promise.all(futureChecks.map(c => c[1]));
    futureChecks.forEach((c, idx) => {
      assert('No future dates in ' + c[0], futureCounts[idx] === 0, 'future rows: ' + futureCounts[idx]);
    });

    const deathLogs = await prisma.statusLog.findMany({ where: { newStatus: 'deceased' }, select: { patientId: true, timestamp: true } });
    const admissionById = new Map((await prisma.patient.findMany({ select: { id: true, admissionDate: true } })).map(p => [p.id, p.admissionDate]));
    const badDeaths = deathLogs.filter(l => l.timestamp < admissionById.get(l.patientId));
    assert('No patient dies before admission', badDeaths.length === 0, 'bad rows: ' + badDeaths.length);

    const dayStart = new Date(new Date().setHours(0, 0, 0, 0));
    const weekAgo = new Date(Date.now() - 7 * 86400000);
    assert('Catering has deliveries in the last 7 days', (await prisma.mealDelivery.count({ where: { createdAt: { gte: weekAgo } } })) > 0);
    assert('Laundry has movements in the last 7 days', (await prisma.linenMovement.count({ where: { createdAt: { gte: weekAgo } } })) > 0);
    if (NOW.getHours() >= 9) {
      assert('Catering has deliveries today', (await prisma.mealDelivery.count({ where: { createdAt: { gte: dayStart } } })) > 0);
      assert('Laundry has movements today', (await prisma.linenMovement.count({ where: { createdAt: { gte: dayStart } } })) > 0);
    }
    for (const school of ['Nursing', 'Midwifery']) {
      assert(school + ' school has students', (await prisma.schoolStudent.count({ where: { school } })) > 0);
      assert(school + ' school has class schedules', (await prisma.classSchedule.count({ where: { school } })) > 0);
    }

    let failures = 0;
    for (const a of assertions) {
      if (a.ok) console.log('  [PASS] ' + a.name);
      else { console.log('  [FAIL] ' + a.name + (a.detail ? ' - ' + a.detail : '')); failures++; }
    }

    await auditSeed(
      failures > 0 ? 'reseed_completed_with_failures' : 'reseed_completed',
      'Database reseed finished (' + (failures > 0 ? failures + ' assertion(s) failed' : 'all assertions passed') + ')',
      beforeCounts,
      await snapshotCounts()
    );

    if (failures > 0) {
      console.log('');
      console.log('SEED COMPLETED BUT ' + failures + ' ASSERTION(S) FAILED');
      process.exit(1);
    }

    console.log('');
    console.log('---');
    console.log('DATABASE SEEDED SUCCESSFULLY');
    console.log('---');
    console.log('');

    const totals = {
      'Wards': await prisma.ward.count(),
      'Users': await prisma.user.count(),
      'Employees': await prisma.employee.count(),
      'Patients': await prisma.patient.count(),
      'Inventory Items': await prisma.inventoryItem.count(),
      'Tenders': await prisma.orderRequest.count(),
      'Procurement Orders': await prisma.procurementOrder.count(),
      'Item Receives': await prisma.itemReceive.count(),
      'Cash Flow Records': await prisma.cashFlow.count(),
      'Projects': await prisma.project.count(),
      'Project Updates': await prisma.projectUpdate.count(),
      'Disciplinary Cases': await prisma.disciplinaryCase.count(),
      'Employee Movements': await prisma.employeeMovement.count(),
      'Security Incidents': await prisma.securityIncident.count(),
      'Gate Logs': await prisma.gateLog.count(),
      'Scan Requests': await prisma.scanRequest.count(),
      'Meal Deliveries': await prisma.mealDelivery.count(),
      'Laundry Movements': await prisma.linenMovement.count(),
      'Mortuary Records': await prisma.mortuaryRecord.count(),
      'Patient Files': await prisma.patientFile.count(),
      'Equipment': await prisma.equipment.count(),
      'Maintenance Logs': await prisma.maintenanceLog.count(),
      'School Students': await prisma.schoolStudent.count(),
      'Class Schedules': await prisma.classSchedule.count(),
      'Transport Vehicles': await prisma.transportVehicle.count(),
      'Transport Trips': await prisma.transportTrip.count(),
      'Fuel Logs': await prisma.fuelLog.count(),
    };
    Object.entries(totals).forEach(([key, val]) => console.log('  ' + key.padEnd(24) + ': ' + val));

    console.log('');
    console.log('ESTABLISHMENT STATUS');
    console.log('---');
    console.log('  Below target (Nurses -4)');
    console.log('  Above target (Medical +10)');
    console.log('  No target set: IT, Procurement, Stores, HR');

    console.log('');
    console.log('TEST CREDENTIALS');
    console.log('---');
    console.log('  Nurses:              nurse1 / nurse123');
    console.log('  IT:                  it1 / it123');
    console.log('  Procurement:         procurement1 / proc123');
    console.log('  Stores:              stores1 / store123');
    console.log('  HR:                  hr1 / hr123');
    console.log('  Medical:             medical1 / med123');
    console.log('  Mortuary:            mortuary1 / mort123');
    console.log('  School of Nursing:   son1 / son123');
    console.log('  School of Midwifery: som1 / som123');
    console.log('  Biomedical Equip:    biomed1 / bio123');
    console.log('  Radiography:         radio1 / rad123');
    console.log('  Catering:            catering1 / cat123');
    console.log('  Security:            security1 / sec123');
    console.log('  Laundry:             laundry1 / lau123');
    console.log('  Health Information:  healthinfo1 / hi123');
    console.log('  Accounts:            accounts1 / acc123');
    console.log('  Transport:           transport1 / trans123');
    console.log('  Super Admin:         Admin / (your configured password)');
    console.log('');
    console.log('Ready - every action on every portal should succeed first try.');
    console.log('');

  } catch (e) {
    console.error('');
    console.error('SEED FAILED: ' + e.message);
    console.error(e);
    await auditSeed('reseed_failed', 'Database reseed FAILED: ' + e.message, null, null);
    process.exit(1);
  }
}

main().finally(async () => { await prisma.$disconnect(); await sharedPrisma.$disconnect(); });