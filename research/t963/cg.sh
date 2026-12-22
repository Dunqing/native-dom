#!/bin/bash
# usage: cg.sh <label> <sideRoot> <plain|floats>  -> prints inclusive LayoutEngine::update
S=/tmp/claude-0/s/770901805009/scratchpad
out=$S/cg.$1.$3.out
cd $S && valgrind --tool=callgrind --callgrind-out-file=$out /opt/node22/bin/node /home/user/t953-data/research/t953-probe/blocks.mjs $2 $3 5 > $S/cg.$1.$3.log 2>&1
tail -1 $S/cg.$1.$3.log
callgrind_annotate --inclusive=yes $out 2>/dev/null | grep -m1 "LayoutEngine>::update" | awk -v l="$1.$3" '{print l, $1}'
