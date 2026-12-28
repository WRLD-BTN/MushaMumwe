#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")"

STAMP=$(date +%Y%m%d-%H%M%S)
BACKUP=".batch2-backups-$STAMP"
mkdir -p "$BACKUP"

declare -a TOUCHED=()
rollback() {
  echo
  echo "!! FAILURE — rolling back from $BACKUP"
  for f in "${TOUCHED[@]}"; do
    local bf="$BACKUP/$(echo "$f" | tr '/' '_')"
    if [[ -f "$bf" ]]; then cp -a "$bf" "$f"; echo "  restored $f"; fi
  done
  exit 1
}
trap rollback ERR

snap() { cp -a "$1" "$BACKUP/$(echo "$1" | tr '/' '_')"; TOUCHED+=("$1"); }

echo "== Batch 2 — backups in $BACKUP =="

echo; echo ">>> 1. Lock -public routes"
for f in src/routes/patients.js src/routes/employees.js src/routes/projects.js \
         src/routes/orders.js src/routes/disciplinary.js src/routes/establishment.js; do
  [ -f "$f" ] && snap "$f"
done

python3 <<'PY'
import pathlib
patches = {
    "src/routes/patients.js": ["/board", "/summary", "/today-summary", "/detail-public"],
    "src/routes/employees.js": ["/summary"],
    "src/routes/projects.js": ["/summary-public", "/detail-public"],
    "src/routes/orders.js": ["/summary-public", "/detail-public"],
    "src/routes/disciplinary.js": ["/summary-public", "/detail-public"],
    "src/routes/establishment.js": ["/headcount-public", "/summary-public", "/detail-public"],
}
for path, routes in patches.items():
    p = pathlib.Path(path)
    if not p.exists(): print(f"  [MISS] {path}"); continue
    s = p.read_text()
    for route in routes:
        old = f"router.get('{route}', async"
        new = f"router.get('{route}', requireAuth, async"
        if old in s:
            s = s.replace(old, new, 1)
            print(f"  [PATCH] {path}: {route}")
        elif f"router.get('{route}', requireAuth" in s:
            print(f"  [SKIP] {path}: {route} (already protected)")
        else:
            print(f"  [WARN] {path}: {route} pattern not found")
    p.write_text(s)
PY

echo; echo ">>> 2. Dashboard RBAC"
snap "src/routes/dashboard.js"
python3 <<'PY'
import pathlib
p = pathlib.Path("src/routes/dashboard.js")
s = p.read_text()

if "requireDepartment" not in s:
    s = s.replace("const { requireAuth } = require('../auth');",
                  "const { requireAuth, requireDepartment } = require('../auth');", 1)
    print("  [PATCH] added requireDepartment import")

if "BREAKDOWN_ROLES" not in s:
    rbac_block = '''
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
'''
    marker = "router.get('/breakdown', async (req, res) => {"
    if marker in s:
        s = s.replace(marker, rbac_block + "\n" + marker, 1)
        print("  [PATCH] inserted BREAKDOWN_ROLES + checkBreakdownAccess")

old_bd = """router.get('/breakdown', async (req, res) => {
  try {
    const type = req.query.type;"""
new_bd = """router.get('/breakdown', async (req, res) => {
  try {
    const type = req.query.type;
    if (!checkBreakdownAccess(req, res, type)) return;"""
if old_bd in s:
    s = s.replace(old_bd, new_bd, 1)
    print("  [PATCH] /breakdown enforces RBAC")

old_fin = "router.get('/finance', requireStaff, async (req, res) => {"
new_fin = "router.get('/finance', requireStaff, requireDepartment(['accounts', 'it', 'superadmin']), async (req, res) => {"
if old_fin in s:
    s = s.replace(old_fin, new_fin, 1)
    print("  [PATCH] /finance requires accounts/it/superadmin")

old_db = "router.get('/deaths-breakdown', async (req, res) => {"
new_db = "router.get('/deaths-breakdown', requireDepartment(['nurses', 'medical', 'health information', 'it', 'superadmin']), async (req, res) => {"
if old_db in s:
    s = s.replace(old_db, new_db, 1)
    print("  [PATCH] /deaths-breakdown requires clinical/it/superadmin")

p.write_text(s)
PY

echo; echo ">>> 3. Audit redaction"
if [ -f "src/auditMiddleware.js" ]; then
  snap "src/auditMiddleware.js"
  python3 <<'PY'
import pathlib
p = pathlib.Path("src/auditMiddleware.js")
s = p.read_text()
changed = False

old_path = "const path = req.originalUrl || req.url || null;"
new_path = "const _rawPath = req.originalUrl || req.url || ''; const path = _rawPath.split('?')[0] || null;"
if old_path in s:
    s = s.replace(old_path, new_path, 1); changed = True
    print("  [PATCH] path query string stripped")

old_sum = "const summary = `${req.method} ${req.originalUrl || req.url} -> ${res.statusCode}`;"
new_sum = "const _cleanPath = (req.originalUrl || req.url || '').split('?')[0]; const summary = `${req.method} ${_cleanPath} -> ${res.statusCode}`;"
if old_sum in s:
    s = s.replace(old_sum, new_sum, 1); changed = True
    print("  [PATCH] summary query string stripped")

if "new PrismaClient" in s:
    old_pr = "const { PrismaClient } = require('@prisma/client');\nconst prisma = new PrismaClient();"
    new_pr = "const prisma = require('./prismaClient');"
    if old_pr in s:
        s = s.replace(old_pr, new_pr, 1); changed = True
        print("  [PATCH] using shared prisma client")

if changed: p.write_text(s)
PY
fi

echo; echo ">>> 4. Login rate limit"
if [ -f "src/routes/auth.js" ]; then
  snap "src/routes/auth.js"
  python3 <<'PY'
import pathlib
p = pathlib.Path("src/routes/auth.js")
s = p.read_text()
if "_loginAttempts" not in s:
    rl_block = '''
const _loginAttempts = new Map();
function _checkRateLimit(key, maxAttempts = 10, windowMs = 15 * 60 * 1000) {
  const now = Date.now();
  const entry = _loginAttempts.get(key) || { count: 0, resetAt: now + windowMs };
  if (now > entry.resetAt) { entry.count = 0; entry.resetAt = now + windowMs; }
  entry.count++;
  _loginAttempts.set(key, entry);
  if (_loginAttempts.size > 1000) {
    for (const [k, v] of _loginAttempts) if (Date.now() > v.resetAt) _loginAttempts.delete(k);
  }
  return entry.count > maxAttempts;
}
'''
    if "const router = express.Router();" in s:
        s = s.replace("const router = express.Router();",
                      "const router = express.Router();\n" + rl_block, 1)
        print("  [PATCH] added rate limiter")

    old_login = "router.post('/login', async (req, res) => {\n  const { username, password, department } = req.body;"
    new_login = """router.post('/login', async (req, res) => {
  const { username, password, department } = req.body;
  const _rlKey = (req.ip || 'unknown') + ':' + (username || 'anon');
  if (_checkRateLimit(_rlKey)) return res.status(429).json({ error: 'Too many login attempts. Try again in 15 minutes.' });"""
    if old_login in s:
        s = s.replace(old_login, new_login, 1)
        print("  [PATCH] login handler uses rate limiter")

    p.write_text(s)
else:
    print("  [SKIP] rate limiter already present")
PY
fi

echo; echo ">>> 5. Idle logout (frontend)"
if [ -f "public/js/core.js" ]; then
  snap "public/js/core.js"
  python3 <<'PY'
import pathlib
p = pathlib.Path("public/js/core.js")
s = p.read_text()
if "_idleTimer" not in s:
    idle_block = '''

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
'''
    s = s.rstrip() + idle_block
    p.write_text(s)
    print("  [PATCH] idle auto-logout added")
else:
    print("  [SKIP] already present")
PY
fi

echo; echo ">>> 6. nurses.js today-summary token"
if [ -f "public/js/nurses.js" ]; then
  snap "public/js/nurses.js"
  python3 <<'PY'
import pathlib
p = pathlib.Path("public/js/nurses.js")
s = p.read_text()
old = "fetch('/api/patients/today-summary?from=' + today + '&to=' + today)"
new = "fetch('/api/patients/today-summary?from=' + today + '&to=' + today, { headers: { Authorization: 'Bearer ' + token() } })"
if old in s:
    s = s.replace(old, new, 1)
    p.write_text(s)
    print("  [PATCH] nurses.js sends token to today-summary")
else:
    print("  [SKIP] pattern not found (may already be updated)")
PY
fi

echo; echo ">>> 7. Syntax checks"
for f in "${TOUCHED[@]}"; do
  if node -c "$f" 2>/dev/null; then echo "  ok $f"; else
    echo "  SYNTAX ERROR: $f"; node -c "$f"; exit 1
  fi
done

echo; echo ">>> 8. Restart PM2"
pm2 restart mushamumwe || true

echo; echo ">>> 9. Verify (expect 401 for all)"
sleep 2
for path in \
  /api/patients/board /api/patients/summary /api/patients/today-summary /api/patients/detail-public \
  /api/employees/summary \
  /api/projects/summary-public /api/projects/detail-public \
  /api/orders/summary-public /api/orders/detail-public \
  /api/disciplinary/summary-public /api/disciplinary/detail-public \
  /api/establishment/headcount-public /api/establishment/summary-public /api/establishment/detail-public
do
  code=$(curl -sk -o /dev/null -w "%{http_code}" "https://world.local$path")
  echo "  $path -> $code"
done

echo
echo "=========================================="
echo " Batch 2 complete."
echo " Backups: $BACKUP"
echo "=========================================="
