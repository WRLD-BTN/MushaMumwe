// src/prismaClient.js
//
// Shared Prisma client. Every create / update / delete / upsert (and the
// *Many variants) is recorded in AuditLog with the acting user and the
// before -> after values, in the same hash chain as the request rows.
//
// Notes:
//   * Change rows use action db_insert / db_update / db_delete / db_upsert.
//     Request rows (one per API call) keep create / update / delete / read.
//     Both carry the same requestId.
//   * "Before" values are read with a plain client (not logged themselves).
//     Inside an interactive transaction the extra read is skipped, because on
//     SQLite it could wait for the connection the transaction is holding.
//     Those rows are marked "(before not captured)".
//   * Secrets (anything named like password / secret / token / hash) are never
//     written to the log.
//   * Logging never breaks a request: all audit work is wrapped and runs in
//     the background.
//   * Set AUDIT_CHANGES=off to switch change logging off (maintenance scripts
//     that use this client).

const { PrismaClient } = require('@prisma/client');
const { getContext } = require('./auditContext');

// Plain client for "before" reads, so those reads are not logged.
const base = new PrismaClient();

const TRACKED = new Set([
  'create', 'createMany', 'createManyAndReturn',
  'update', 'updateMany', 'updateManyAndReturn',
  'upsert',
  'delete', 'deleteMany',
]);

// Operations that need the old row(s) read first.
const NEEDS_PREREAD = new Set(['update', 'upsert', 'updateMany', 'updateManyAndReturn', 'deleteMany']);

const PREREAD_MS = 1500;
const MANY_LIMIT = 100;
const REDACT = /password|secret|token|hash/i;

// ------------------------------------------------------------
// Helpers
// ------------------------------------------------------------
function clean(value, depth = 0) {
  if (value === null || value === undefined) return value;
  if (value instanceof Date) return value.toISOString();
  if (typeof value === 'bigint') return value.toString();
  if (Array.isArray(value)) return value.slice(0, 50).map(v => clean(v, depth + 1));
  if (typeof value === 'object') {
    if (depth > 3) return '[object]';
    const out = {};
    for (const [k, v] of Object.entries(value)) {
      out[k] = REDACT.test(k) ? '[redacted]' : clean(v, depth + 1);
    }
    return out;
  }
  if (typeof value === 'string' && value.length > 500) {
    return value.slice(0, 500) + '...(+' + (value.length - 500) + ' chars)';
  }
  return value;
}

function toJson(value) {
  try {
    const s = JSON.stringify(clean(value));
    if (s && s.length > 8000) return s.slice(0, 8000) + '...(truncated)';
    return s === undefined ? null : s;
  } catch (e) {
    return null;
  }
}

function withTimeout(promise, ms) {
  let timer;
  const timeout = new Promise((_, reject) => {
    timer = setTimeout(() => reject(new Error('timeout')), ms);
  });
  return Promise.race([promise, timeout]).finally(() => clearTimeout(timer));
}

function sameValue(a, b) {
  if (a instanceof Date || b instanceof Date) {
    return new Date(a).getTime() === new Date(b).getTime();
  }
  return JSON.stringify(a) === JSON.stringify(b);
}

function pickKeys(obj, keys) {
  const out = {};
  keys.forEach(k => { if (obj && k in obj) out[k] = obj[k]; });
  return out;
}

function rowId(result) {
  return result && typeof result === 'object' && result.id != null ? String(result.id) : null;
}

function short(v) {
  if (v === null || v === undefined) return 'null';
  const s = typeof v === 'object' ? JSON.stringify(v) : String(v);
  return s.length > 40 ? s.slice(0, 40) + '...' : s;
}

// Old row(s) before an update/delete. { ok:false } means "not captured".
async function readBefore(model, operation, args) {
  const delegate = base[model.charAt(0).toLowerCase() + model.slice(1)];
  if (!delegate) return { ok: false, value: null };
  const where = args ? args.where : undefined;
  try {
    if (operation === 'update' || operation === 'upsert') {
      return { ok: true, value: await withTimeout(delegate.findFirst({ where }), PREREAD_MS) };
    }
    return { ok: true, value: await withTimeout(delegate.findMany({ where, take: MANY_LIMIT }), PREREAD_MS) };
  } catch (e) {
    return { ok: false, value: null };
  }
}

// Which fields actually changed. Falls back to the requested values when the
// route's select/include left a field out of the returned row.
function changedFields(beforeRow, afterRow, keys, dataObj) {
  const b = {};
  const a = {};
  keys.forEach(k => {
    if (k === 'updatedAt') return;
    const inResult = afterRow && typeof afterRow === 'object' && k in afterRow;
    const newVal = inResult ? afterRow[k] : (dataObj ? dataObj[k] : undefined);
    if (beforeRow && inResult && sameValue(beforeRow[k], newVal)) return;
    a[k] = newVal;
    if (beforeRow) b[k] = beforeRow[k];
  });
  return { b, a };
}

function describeChanges(b, a, known) {
  const keys = Object.keys(a);
  const shown = keys.slice(0, 6).map(k =>
    known && k in b ? k + ' ' + short(b[k]) + ' -> ' + short(a[k]) : k + ' = ' + short(a[k])
  );
  const more = keys.length - shown.length;
  return shown.join('; ') + (more > 0 ? '; +' + more + ' more' : '');
}

function systemReq() {
  return { id: null, method: 'SYSTEM', originalUrl: 'background', headers: {}, ip: '127.0.0.1' };
}

// ------------------------------------------------------------
// Build and write one change row
// ------------------------------------------------------------
async function recordChange(ctx, { model, operation, args, result, before }) {
  // Lazy require: auditMiddleware.js requires this file, so a top-level
  // require here would be circular.
  const { writeAuditRow } = require('./auditMiddleware');

  const hasReq = !!(ctx && ctx.req);
  const req = hasReq ? ctx.req : systemReq();
  const u = hasReq ? ctx.req.user : null;

  const data = (args && args.data) || {};
  let action;
  let entityId = null;
  let beforeJson = null;
  let afterJson = null;
  let summary;

  if (operation === 'create') {
    action = 'db_insert';
    entityId = rowId(result);
    afterJson = toJson(result);
    summary = 'DB insert ' + model + (entityId ? ' #' + entityId : '');

  } else if (operation === 'createMany' || operation === 'createManyAndReturn') {
    const rows = Array.isArray(data) ? data : [data];
    const n = Array.isArray(result) ? result.length : (result && result.count != null ? result.count : rows.length);
    action = 'db_insert';
    afterJson = toJson(rows.slice(0, 20));
    summary = 'DB insert ' + model + ' x ' + n;

  } else if (operation === 'delete') {
    action = 'db_delete';
    entityId = rowId(result);
    beforeJson = toJson(result);
    summary = 'DB delete ' + model + (entityId ? ' #' + entityId : '');

  } else if (operation === 'deleteMany') {
    action = 'db_delete';
    const rows = before.ok ? before.value : null;
    const n = result && result.count != null ? result.count : '?';
    beforeJson = rows ? toJson(rows) : null;
    summary = 'DB delete ' + model + ' x ' + n +
      (rows && typeof n === 'number' && n > rows.length ? ' (first ' + rows.length + ' stored)' : '');

  } else if (operation === 'updateMany' || operation === 'updateManyAndReturn') {
    action = 'db_update';
    const keys = Object.keys(data);
    const rows = before.ok ? before.value : null;
    const n = Array.isArray(result) ? result.length : (result && result.count != null ? result.count : '?');
    beforeJson = rows ? toJson(rows.map(r => pickKeys(r, ['id'].concat(keys)))) : null;
    afterJson = toJson(data);
    summary = 'DB update ' + model + ' x ' + n + ': ' + keys.slice(0, 6).join(', ') +
      (rows ? '' : ' (before not captured)');

  } else {
    // update / upsert
    entityId = rowId(result);
    const isUpsert = operation === 'upsert';

    if (isUpsert && before.ok && !before.value) {
      action = 'db_insert';
      afterJson = toJson(result);
      summary = 'DB insert ' + model + (entityId ? ' #' + entityId : '') + ' (upsert)';
    } else {
      const dataObj = isUpsert ? (args.update || {}) : data;
      const beforeRow = before.ok ? before.value : null;
      const known = !!beforeRow;
      const { b, a } = changedFields(beforeRow, result, Object.keys(dataObj), dataObj);

      // Nothing really changed: not worth a row.
      if (known && Object.keys(a).length === 0) return;

      const cb = clean(b);
      const ca = clean(a);
      action = isUpsert && !before.ok ? 'db_upsert' : 'db_update';
      beforeJson = known ? toJson(cb) : null;
      afterJson = toJson(ca);
      summary = 'DB ' + (action === 'db_upsert' ? 'upsert' : 'update') + ' ' + model +
        (entityId ? ' #' + entityId : '') + ': ' + describeChanges(cb, ca, known) +
        (known ? '' : ' (before not captured)');
    }
  }

  await writeAuditRow(req, {
    action,
    entity: model,
    entityId,
    summary,
    before: beforeJson,
    after: afterJson,
    username:   u ? u.username   : (hasReq ? 'anonymous' : 'system'),
    fullName:   u ? u.fullName   : (hasReq ? 'Anonymous' : 'System'),
    department: u ? u.department : (hasReq ? 'unknown' : 'system'),
    role:       u ? u.role       : (hasReq ? 'unknown' : 'system'),
    userId:     u && u.id != null ? u.id : null,
  });
}

// ------------------------------------------------------------
// The extended client everything else imports
// ------------------------------------------------------------
const prisma = base.$extends({
  name: 'audit-changes',
  query: {
    $allModels: {
      async $allOperations({ model, operation, args, query, __internalParams }) {
        if (!TRACKED.has(operation) || model === 'AuditLog' || process.env.AUDIT_CHANGES === 'off') {
          return query(args);
        }

        const ctx = getContext();
        const inTx = !!(__internalParams && __internalParams.transaction);

        let before = { ok: false, value: null };
        if (NEEDS_PREREAD.has(operation) && !inTx) {
          before = await readBefore(model, operation, args);
        }

        const result = await query(args);

        // Background write: never delays or breaks the request.
        recordChange(ctx, { model, operation, args, result, before }).catch((e) => {
          console.error('[audit] change log failed:', e.message);
        });

        return result;
      },
    },
  },
});

module.exports = prisma;
