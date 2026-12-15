#!/bin/bash
# Replacement blocks for the Mac session only. Run when external builds have finished.
set -eu
here=$(cd "$(dirname "$0")" && pwd)
out=${1:?absolute scratch directory}
source "$here/run-case.sh"
tag=${2:-clean}
for side in generic default four-workers half; do run_case preact "${tag}3.$side" "$side"; done
for side in four-workers generic half default; do run_case preact "${tag}4.$side" "$side"; done
run_case element-web ${tag}1.default default
run_case element-web ${tag}1.canvas canvas
run_case element-web ${tag}2.canvas canvas
run_case element-web ${tag}2.default default
run_case vuetify ${tag}.1 1
run_case vuetify ${tag}.default default
