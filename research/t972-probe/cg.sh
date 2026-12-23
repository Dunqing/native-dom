#!/bin/bash
# usage: cg.sh <side> <kind>
side=$1; kind=$2; out=/home/user/p972/cg/cg.$side.$kind.out
valgrind --tool=callgrind --callgrind-out-file=$out /opt/node22/bin/node --expose-gc /home/user/p972/cg/time.mjs /home/user/w-$side $kind 3 >/dev/null 2>&1
echo "== $side $kind"
callgrind_annotate --inclusive=yes $out 2>/dev/null | grep -E "LayoutEngine>::update |table::compute " | head -3
