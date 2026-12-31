# t987: paired per-round differences against a base side (default nd-off): the host's noise is
# correlated within a round, so a side's difference from the base in the same round is steadier
# than its median. Prints median and range of the wall and CPU differences, and the wall ratio.
#   python3 paired.py <time-sides out dir> [base side]
import json, sys, statistics as st, re
d = sys.argv[1]; base = sys.argv[2] if len(sys.argv) > 2 else 'nd-off'
rs = [r for r in json.load(open(d + '/results.json')) if not r.get('warmup')]
rounds = {}
for r in rs:
    rounds.setdefault(re.match(r'round(\d+)-', r['label']).group(1), {})[r['side']] = r
sides = list(dict.fromkeys(r['side'] for r in rs))
print(f"paired against {base}, {len(rounds)} rounds")
print(f"{'side':12} {'wall diff med':>14} {'range':>16} {'ratio med':>9} {'cpu diff med':>13}")
for s in sides:
    if s == base: continue
    dw = [(x[s]['wallMs'] - x[base]['wallMs']) / 1000 for x in rounds.values() if s in x and base in x]
    rw = [x[s]['wallMs'] / x[base]['wallMs'] for x in rounds.values() if s in x and base in x]
    dc = [x[s]['cpuS'] - x[base]['cpuS'] for x in rounds.values() if s in x and base in x]
    print(f"{s:12} {st.median(dw):+13.2f}s {min(dw):+7.2f}..{max(dw):+6.2f} {st.median(rw):9.3f} {st.median(dc):+12.1f}s")
