#!/usr/bin/env python3
"""Medians per side of rotate.py output, rounds 1+ (r0 is the warmup)."""
import re, statistics as st, sys, collections
rows = collections.defaultdict(list)
for l in open(sys.argv[1]):
    m = re.match(r"r(\d+) (\S+)\s+wall=([\d.]+) user=([\d.]+) sys=([\d.]+) minflt=(\d+) pgfault=\d+ thp=(\d+) \|.*env=([\d.]+)s.*import=([\d.]+)s tests=([\d.]+)s", l)
    if m and m.group(1) != "0": rows[m.group(2)].append([float(x) for x in m.groups()[2:]])
print(f"{'side':26} {'wall':>6} {'user':>6} {'sys':>5} {'minflt k':>8} {'thp':>4} {'env':>5} {'import':>6} {'tests':>5}  n")
for k, v in rows.items():
    md = [st.median(c) for c in zip(*v)]
    print(f"{k:26} {md[0]:6.1f} {md[1]:6.1f} {md[2]:5.1f} {md[3]/1000:8.0f} {md[4]:4.0f} {md[5]:5.1f} {md[6]:6.1f} {md[7]:5.1f}  {len(v)}")
