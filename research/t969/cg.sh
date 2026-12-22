#!/bin/bash
# cg.sh <label> <plain|floats> : callgrind inclusive LayoutEngine::update on blocks.mjs, head checkout's JS with whatever .node is in place
S=/home/user/data/cg; mkdir -p $S; out=$S/cg.$1.$2.out
cd $S && valgrind --tool=callgrind --callgrind-out-file=$out /opt/node22/bin/node /home/user/t953-data/research/t953-probe/blocks.mjs /home/user/native-dom $2 5 > $S/cg.$1.$2.log 2>&1
callgrind_annotate --inclusive=yes $out 2>/dev/null | grep -m1 "LayoutEngine>::update" | awk -v l="$1.$2" '{print l, $1}'
