#!/usr/bin/env bash
# Moves the hardcoded indigo / blue / purple accents to the emerald theme.
#
#   ./emerald-migrate.sh           dry run: shows what would change, edits nothing
#   ./emerald-migrate.sh --apply   backs up first, then edits
#
# Run it from the public/ folder (or anywhere: it changes into its own folder).
# Not touched: theme-emerald.css, mobile.css, js/mobile.js.

set -euo pipefail
cd "$(dirname "$0")"
shopt -s nullglob

FILES=()
for f in style.css style-mobile.css entry.html portals/*.html js/*.js; do
  [ -f "$f" ] && FILES+=("$f")
done
PATTERN='#4f46e5|#4338ca|#6366f1|#7c3aed|#6d28d9|#5b21b6|#a5b4fc|#dbe3ff|#eef2ff|#e0e7ff|#2563eb|#1e40af|#dbeafe|rgba\(\s*(79|99|124)\s*,'

echo "Hardcoded blue/indigo/purple found:"
TOTAL=0
HITS=()
for f in "${FILES[@]}"; do
  n=$(grep -ciE "$PATTERN" "$f" || true)
  if [ "${n:-0}" -gt 0 ]; then
    printf '  %-28s %s line(s)\n' "$f" "$n"
    HITS+=("$f")
    TOTAL=$((TOTAL + n))
  fi
done
echo "  total: $TOTAL line(s) in ${#HITS[@]} file(s)"

if [ "${#HITS[@]}" -gt 0 ] && grep -lE "canvas|Chart\(" "${HITS[@]}" >/dev/null 2>&1; then
  echo "  note: a matched file mentions canvas/Chart. Check charts still draw after applying."
fi

if [ "${1:-}" != "--apply" ]; then
  echo
  echo "Dry run only. Re-run with --apply to change them."
  exit 0
fi

[ "${#HITS[@]}" -eq 0 ] && { echo "Nothing to change."; exit 0; }

BK="$HOME/backups/emerald-$(date +%Y%m%d-%H%M%S)"
mkdir -p "$BK"
cp --parents -a "${HITS[@]}" "$BK"
echo
echo "Backup: $BK"

SED_SCRIPT=$(cat <<'EOF'
# banner gradient first (indigo -> purple becomes deep emerald)
s/linear-gradient\(\s*135deg\s*,\s*#4f46e5\s*,\s*#7c3aed\s*\)/linear-gradient(135deg, #047857, #065f46)/gI

# a variable cannot point at itself, so its own definition gets a plain hex
/(^|[{;[:space:]])--primary(-hover|-light)?[[:space:]]*:/{
  s/#4f46e5/#047857/I
  s/#4338ca/#065f46/I
  s/#eef2ff/#d1fae5/I
  s/#e0e7ff/#d1fae5/I
  b
}

# <meta> and SVG attributes cannot take var(), so they get plain hex
/<meta|(fill|stroke|stop-color)="#/{
  s/#4f46e5/#047857/gI
  s/#6366f1/#059669/gI
  s/#2563eb/#047857/gI
  s/#4338ca/#065f46/gI
  s/#1e40af/#065f46/gI
  s/#7c3aed/#065f46/gI
  s/#6d28d9/#065f46/gI
  b
}

# everything else follows the theme (light and dark)
s/#4f46e5/var(--primary)/gI
s/#6366f1/var(--primary)/gI
s/#2563eb/var(--primary)/gI
s/#4338ca/var(--primary-hover)/gI
s/#1e40af/var(--primary-hover)/gI
s/#6d28d9/var(--primary-hover)/gI
s/#5b21b6/var(--primary-hover)/gI
s/#7c3aed/#065f46/gI
s/#a5b4fc/var(--primary-light)/gI
s/#dbe3ff/var(--primary-light)/gI
s/#dbeafe/var(--primary-light)/gI
s/#eef2ff/var(--primary-light)/gI
s/#e0e7ff/var(--primary-light)/gI

# indigo / violet shadows and focus rings
s/rgba\(\s*79\s*,\s*70\s*,\s*229\s*,/rgba(4, 120, 87,/gI
s/rgba\(\s*99\s*,\s*102\s*,\s*241\s*,/rgba(5, 150, 105,/gI
s/rgba\(\s*124\s*,\s*58\s*,\s*237\s*,/rgba(6, 95, 70,/gI
EOF
)

sed -i -E "$SED_SCRIPT" "${HITS[@]}"

LEFT=0
for f in "${HITS[@]}"; do
  n=$(grep -ciE "$PATTERN" "$f" || true)
  LEFT=$((LEFT + ${n:-0}))
done
echo "Changed ${#HITS[@]} file(s). Left over: $LEFT line(s)."
echo
echo "Hard refresh the browser (Ctrl+Shift+R)."
echo "To undo:  cp -a \"$BK\"/. \"$(pwd)\"/"
