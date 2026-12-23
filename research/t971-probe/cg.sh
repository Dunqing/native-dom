#!/bin/bash
# usage: cg.sh <sideRoot> <label> [kind]   -> prints LayoutEngine::update inclusive and key self costs
root=$1; label=$2; kind=${3:-notable}
out=$PWD/cg.$label.$kind.out
valgrind --tool=callgrind --callgrind-out-file=$out /opt/node22/bin/node --expose-gc $PWD/time.mjs $root $kind 3 >/dev/null 2>&1
echo "== $label $kind"
callgrind_annotate --inclusive=yes $out 2>/dev/null | grep -E "LayoutEngine>::update |table::compute " | head -3
callgrind_annotate $out 2>/dev/null | grep -E "set_unrounded_layout|compute_child_layout|inline::compute[ <]|cell_shift" | head -6
