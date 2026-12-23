#!/bin/bash
cd /home/user/p972
while read pre n _ _; do f=min/${pre}_$n.txt; [ -s $f ] || echo "$pre $n"; done < worse.count.txt | \
  xargs -P3 -L1 bash -c 'timeout 900 python3 minimize.py cases/$0.txt $1 min/$0_$1.txt >/dev/null 2>&1 || echo "fail $0 $1"'
echo alldone
