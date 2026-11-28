#!/bin/sh
# DEV TOOL (macOS) — render every chart through the real ECharts (SSR) and rasterise to PNG with `sips`,
# on the dark card colour, so they can be eyeballed. Usage: tools/render-charts.sh [outDir] [smoke args…]
# Needs .fixtures/echarts.min.js. Layout/CSS of the page is NOT part of this — only the charts themselves.
set -e
OUT="${1:-/tmp/scoreline-charts}"; shift 2>/dev/null || true
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
rm -rf "$OUT" "$OUT-png"; mkdir -p "$OUT-png"
node "$ROOT/tools/node-smoke.mjs" --real-charts --svg-dir="$OUT" "$@" > "$OUT.log" 2>&1 || { tail -20 "$OUT.log" | cut -c1-240; exit 1; }
for f in "$OUT"/*.svg; do
  b="$(basename "${f%.svg}")"
  python3 -I -c '
import re,sys
s=open(sys.argv[1]).read()
m=re.search(r"<svg[^>]*\swidth=\"(\d+)\"[^>]*\sheight=\"(\d+)\"",s)
w,h=(m.group(1),m.group(2)) if m else ("800","320")
s=re.sub(r"(<svg[^>]*>)", lambda mm: mm.group(1)+"<rect x=\"0\" y=\"0\" width=\""+w+"\" height=\""+h+"\" fill=\"#1a1a19\"/>", s, count=1)
open(sys.argv[2],"w").write(s)
' "$f" "$OUT-png/$b.svg"
  sips -s format png "$OUT-png/$b.svg" --out "$OUT-png/$b.png" >/dev/null 2>&1 || true
done
grep -E "✗|✓|problem" "$OUT.log" | cut -c1-200
echo "PNGs: $(ls "$OUT-png"/*.png 2>/dev/null | wc -l) in $OUT-png"
