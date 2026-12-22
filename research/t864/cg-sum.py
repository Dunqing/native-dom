import glob, re, sys, os
# For each worker pid: the dump triggered before stop_benchmark holds the measured region; the uri dump that follows names it.
out = sys.argv[1]
rows = []
for base in sorted(glob.glob(os.path.join(out, "cg.*.out"))):
    files = sorted(glob.glob(base + ".*"), key=lambda f: int(f.rsplit(".", 1)[1]))
    pending = None
    for f in files:
        trig = tot = None
        with open(f) as fh:
            for line in fh:
                if line.startswith("desc: Trigger:"): trig = line.split(":", 2)[2].strip()
                elif line.startswith("summary:") or line.startswith("totals:"):
                    tot = int(line.split()[1]); break
        if "instrument_hooks_stop_benchmark" in (trig or ""): pending = tot
        elif trig and trig.startswith("Client Request:") and "::" in trig and pending is not None:
            rows.append((trig.split("::", 1)[1], pending)); pending = None
for name, ins in rows: print(f"{ins:>14,}  {name}")
