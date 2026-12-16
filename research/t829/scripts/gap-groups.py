import subprocess, sys
# gap-groups.py <realm prof> <window prof> <runs>: split the realm-minus-window gap into
# cache-like functions (>=60% of their realm time is extra) and the spread remainder.
out = subprocess.run(["node", "/home/user/t829/scripts/gap-diff.mjs", *sys.argv[1:4]], env={"TOP": "100000", "PATH": "/usr/bin:/bin:/opt/node22/bin"}, capture_output=True, text=True).stdout.splitlines()
print(out[0])
rows = [(float(l[:7]), float(l[8:15]), l[16:]) for l in out[1:] if l.strip()]
gap = sum(d for d, r, k in rows)
cache = [(d, r, k) for d, r, k in rows if r > 0.02 and d / r >= 0.6]
native = [(d, r, k) for d, r, k in rows if " <- " in k]
print(f"gap {gap:.2f} ms/run; cache-like JS functions {sum(d for d,r,k in cache if ' <- ' not in k):.2f}; native leaves (GC, runtime, IC misses, napi) {sum(d for d,r,k in native):.2f}; spread JS {gap - sum(d for d,r,k in cache if ' <- ' not in k) - sum(d for d,r,k in native):.2f}")
print("cache-like JS:"); [print(f"  {d:.3f} of {r:.3f}  {k[:110]}") for d, r, k in sorted(cache, reverse=True) if " <- " not in k][:12]
print("native leaves:"); [print(f"  {d:.3f} of {r:.3f}  {k[:110]}") for d, r, k in sorted(native, reverse=True)[:10]]
