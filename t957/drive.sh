#!/bin/bash
# drive.sh <runtime-entry> <start> <end> <tag>: resumes after a panic aborts node.
entry=$1; start=$2; end=$3; tag=$4; prog=$PWD/out/$tag
mkdir -p out; : > $prog.panics; rm -f $prog.diff
i=$start
while [ $i -lt $end ]; do
  node layout-cmp.mjs "$entry" $i $end $prog > $prog.log 2>&1
  last=$(cat $prog)
  case $last in done*) break;; esac
  echo $last >> $prog.panics; i=$((last + 1))
done
echo "$tag panics $(wc -l < $prog.panics) diffs $(cat $prog.diff 2>/dev/null | wc -l)"
