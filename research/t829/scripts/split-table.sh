#!/bin/bash
# split-table.sh <profile dir> [setup substrings]: compact category table from prof-split.mjs
node /home/user/t829/scripts/prof-split.mjs --setup=${2:-__none__} $1/*.cpuprofile | python3 -c "
import sys,json
d=json.load(sys.stdin)
print('total', d['totalMs'], 'busy', d['busyMs'])
for k,v in d['categories'].items(): print(f\"{v['ms']:8} {str(v['pctBusy']):>5}% {k}\")"
