// test-audit-changes.js
//
// Run from the project root:  node test-audit-changes.js
// Creates, updates and deletes one throwaway SystemSettings row as a fake
// user, then checks the audit log recorded all three with before -> after.
// Safe to run while the app is up. Leaves no data behind.

require('dotenv').config();

const { als } = require('./src/auditContext');
const prisma = require('./src/prismaClient');

const req = {
  id: 'test-' + Date.now(),
  method: 'TEST',
  originalUrl: 'test-audit-changes.js',
  headers: { 'user-agent': 'test-audit-changes' },
  ip: '127.0.0.1',
  user: { id: 99, username: 'tester', fullName: 'Audit Tester', department: 'IT', role: 'staff' },
};

let failed = 0;
function check(name, ok, detail) {
  if (ok) console.log('  PASS ' + name);
  else { console.log('  FAIL ' + name + (detail ? ' - ' + detail : '')); failed++; }
}

(async () => {
  const last = await prisma.auditLog.findFirst({ orderBy: { id: 'desc' }, select: { id: true } });
  const startId = last ? last.id : 0;

  await als.run({ req }, async () => {
    const row = await prisma.systemSettings.create({ data: { key: 'audit-test-' + Date.now(), value: 'one' } });
    await prisma.systemSettings.update({ where: { id: row.id }, data: { value: 'two' } });
    await prisma.systemSettings.delete({ where: { id: row.id } });
  });

  // change rows are written in the background
  await new Promise(r => setTimeout(r, 2000));

  const rows = await prisma.auditLog.findMany({ where: { id: { gt: startId } }, orderBy: { id: 'asc' } });
  console.log('\nNew audit rows:');
  rows.forEach(r => console.log('  #' + r.id + ' ' + r.action + ' | ' + r.username + ' | ' + r.summary));
  console.log('');

  const [ins, upd, del] = rows;
  check('3 change rows written', rows.length === 3, 'got ' + rows.length);
  check('insert row', ins && ins.action === 'db_insert' && ins.entity === 'SystemSettings');
  check('update row has before -> after',
    upd && upd.action === 'db_update' && upd.before === '{"value":"one"}' && upd.after === '{"value":"two"}',
    upd && (upd.before + ' | ' + upd.after));
  check('delete row keeps the removed record',
    del && del.action === 'db_delete' && del.before && JSON.parse(del.before).value === 'two');
  check('all rows signed by the acting user', rows.length > 0 && rows.every(r => r.username === 'tester' && r.department === 'IT'));
  check('all rows carry the request id', rows.length > 0 && rows.every(r => r.requestId === req.id));
  check('rows are hash-chained', rows.length > 0 && rows.every(r => r.rowHash && r.prevHash));

  console.log(failed === 0 ? '\nALL PASS' : '\n' + failed + ' FAILED');
  await prisma.$disconnect();
  process.exit(failed ? 1 : 0);
})().catch(async (e) => {
  console.error('TEST ERROR:', e.message);
  try { await prisma.$disconnect(); } catch (x) { /* ignore */ }
  process.exit(1);
});
