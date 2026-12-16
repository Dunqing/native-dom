#!/usr/bin/env python3
"""Folded native profiles: frames below the first frame matching <substring>, depth N.
usage: native_below.py <dir> <substring> [depth]"""
import glob, re, sys
from collections import Counter
d, sub = sys.argv[1], sys.argv[2]; depth = int(sys.argv[3]) if len(sys.argv) > 3 else 2
c = Counter(); tot = 0
clean = lambda x: re.sub(r'<[^<>]*>', '', re.sub(r'<[^<>]*>', '', x))[:90]
for f in glob.glob(d + '/*.folded'):
    for line in open(f):
        st, n = line.rstrip().rsplit(' ', 1); fr = st.split(';')
        k = next((i for i, x in enumerate(fr) if sub in x), None)
        if k is None: continue
        tot += int(n)
        c[' > '.join(clean(x) for x in fr[k + 1:k + 1 + depth]) or '(self)'] += int(n)
print(tot, 'samples under', sub)
for k, v in c.most_common(14): print(f'{v:6d}  {k}')
