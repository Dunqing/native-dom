#!/bin/bash
# usage: ab.sh rounds label -- cmd...   (cmd run in base/ and head/, last number of last line recorded)
rounds=$1; label=$2; shift 3
for r in $(seq $rounds); do for s in base head; do v=$(cd $s && "$@" | tail -1 | grep -oE '[0-9]+\.?[0-9]*' | tail -1); echo "$s $v"; done; done | python3 -c "
import sys,statistics as st
d={'base':[],'head':[]}
for l in sys.stdin: s,v=l.split(); d[s].append(float(v))
b,h=st.median(d['base']),st.median(d['head'])
print('$label', 'base med %.3f head med %.3f ratio %.3f'%(b,h,h/b), 'base', d['base'], 'head', d['head'])"
