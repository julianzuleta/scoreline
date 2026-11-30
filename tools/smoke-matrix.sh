#!/bin/sh
# DEV TOOL — run the Node smoke test for every demo league × season × several date ranges
# (and, for Argentina, each tournament).
#   tools/smoke-matrix.sh                  # builders only (fast)
#   tools/smoke-matrix.sh --real-charts    # through the real ECharts (needs .fixtures/echarts.min.js)
#   LEAGUES="ger.1 arg.1" tools/smoke-matrix.sh      # only some leagues
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
FAIL=0; RUNS=0
for L in ${LEAGUES:-eng.1 esp.1 ger.1 ita.1 fra.1 arg.1 usa.1 mex.1 col.1}; do
  for Y in $(node -e "console.log(JSON.parse(require('fs').readFileSync('$ROOT/.fixtures/demo/$L/seasons.json','utf8')).join(' '))"); do
    TOURNAMENTS=""; case "$L" in arg.1|mex.1) TOURNAMENTS="1 6";; col.1) TOURNAMENTS="1 5";; esac  # ESPN stage ids of the tournaments in the demo data
    for T in ${TOURNAMENTS:-_}; do
      TARG=""; [ "$T" != "_" ] && TARG="--tournament=$T"
      for R in all 7d "m:$Y-10" "c:$Y-08-22_$Y-08-22" "c:2000-01-01_2000-01-02"; do
        RUNS=$((RUNS+1))
        OUT=$(node "$ROOT/tools/node-smoke.mjs" --quiet --league=$L --season=$Y $TARG --range="$R" "$@" 2>&1)
        if [ $? -ne 0 ]; then FAIL=$((FAIL+1)); printf "  FAIL  %s %s %s %s\n" "$L" "$Y" "$TARG" "$R"; echo "$OUT" | grep -E "✗|Error|threw" | cut -c1-260 | head -6; fi
      done
    done
  done
  printf "  done  %s\n" "$L"
done
[ $FAIL -eq 0 ] && echo "all $RUNS combinations clean" || { echo "$FAIL of $RUNS combination(s) failed"; exit 1; }
