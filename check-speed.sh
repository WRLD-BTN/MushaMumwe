#!/usr/bin/env bash
BASE="${1:-http://localhost:4000}"
TOKEN="${TOKEN:-}"

AUTH=()
[ -n "$TOKEN" ] && AUTH=(-H "Authorization: Bearer $TOKEN")

PATHS=(
  "/api/dashboard/morning-brief"
  "/api/dashboard/distribution"
  "/api/dashboard/stats?period=today"
  "/api/dashboard/clinical-outcomes?period=today"
  "/api/dashboard/alerts"
  "/api/dashboard/departments"
  "/api/dashboard/activity"
  "/api/dashboard/finance?period=today"
  "/api/dashboard/breakdown?type=movements-list&period=today"
  "/api/dashboard/breakdown?type=headcount-by-dept"
  "/api/dashboard/breakdown?type=disciplinary-list&period=today"
  "/api/projects/summary-public"
)

echo "== One by one (seconds, status, path) =="
for p in "${PATHS[@]}"; do
  curl -s -o /dev/null "${AUTH[@]}" -w "%{time_total}s  %{http_code}  $p\n" "$BASE$p"
done

echo
echo "== All at once, like a real page refresh =="
START=$(date +%s.%N)
for p in "${PATHS[@]}"; do
  curl -s -o /dev/null "${AUTH[@]}" "$BASE$p" &
done
wait
END=$(date +%s.%N)
echo "Total: $(echo "$END - $START" | bc 2>/dev/null || echo "$END $START") s"

echo
echo "== Database =="
ls -lh prisma/dev.db* 2>/dev/null || echo "prisma/dev.db not found"
if command -v sqlite3 >/dev/null 2>&1 && [ -f prisma/dev.db ]; then
  echo "journal mode: $(sqlite3 prisma/dev.db 'PRAGMA journal_mode;')"
  echo "audit rows by action:"
  sqlite3 prisma/dev.db "SELECT action, COUNT(*) FROM AuditLog GROUP BY action;" 2>/dev/null || echo "  (could not read AuditLog)"
else
  echo "sqlite3 not installed, skipping journal mode and audit counts"
fi
