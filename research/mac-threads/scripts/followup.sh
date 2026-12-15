#!/bin/bash
set -eu
# Short comparisons to separate Vitest concurrency from the native pools.
here=$(cd "$(dirname "$0")" && pwd)
out=${1:?absolute scratch directory}
source "$here/run-case.sh"
for round in 1 2 3 4; do
  case $round in
    1) sides=(default half generic four-workers) ;;
    2) sides=(half four-workers default generic) ;;
    3) sides=(generic default four-workers half) ;;
    4) sides=(four-workers generic half default) ;;
  esac
  for side in "${sides[@]}"; do run_case preact "extra$round.$side" "$side"; done
done
run_case element-web extra1.default default
run_case element-web extra1.canvas canvas
run_case element-web extra2.canvas canvas
run_case element-web extra2.default default
for suite in preact directus element-web; do
  run_case "$suite" diag-1 diag-1
done
run_case preact diag-ps diag-ps
run_case directus diag-warm diag-warm
run_case directus diag-cold diag-cold
