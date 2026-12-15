#!/bin/bash
set -eu
# From the monitor checkout, after a diagnostic warmup of each suite.
here=$(cd "$(dirname "$0")" && pwd)
out=${1:?absolute scratch directory}
shift
source "$here/run-case.sh"
mkdir -p "$out"
for round in 1 2; do
  if [ "$round" = 1 ]; then
    sides=(default 1 4 half aa 2)
  else
    sides=(2 aa half 4 1 default)
  fi
  for suite in "$@"; do
    case $suite in
      preact|element-web) half=8 ;;
      directus|vuetify) half=2 ;;
      *) exit 2 ;;
    esac
    for side in "${sides[@]}"; do
      run_case "$suite" "$round.$side" "$side" "$half"
    done
  done
done
