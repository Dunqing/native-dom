import json, sys, statistics as st, collections
d = sys.argv[1]
files = [json.loads(l) for l in open(f"{d}/files.jsonl")]
runs = [json.loads(l) for l in open(f"{d}/runs.jsonl")]
# warm files: skip each pid's first file (cold import of the environment)
seen = set(); warm = collections.defaultdict(list)
for f in files:
    k = (f["label"], f["pid"])
    if k in seen: warm[f["label"]].append(f)
    else: seen.add(k)
for lab in sorted(warm):
    w = warm[lab]
    def med(key): return st.median(x[key] for x in w)
    def mean(key): return st.mean(x[key] for x in w)
    print(f"{lab:3} warm={len(w):4} envMs med {med('envMs'):.2f} mean {mean('envMs'):.2f} | resolve med {med('resolveMs'):.2f} mean {mean('resolveMs'):.2f} | import med {med('importMs'):.2f} mean {mean('importMs'):.2f}")
by = collections.defaultdict(list)
for r in runs: by[r["label"]].append(r)
for lab in sorted(by):
    rs = by[lab]
    print(f"{lab:3} runs={len(rs)} wall med {st.median(r['wallMs'] for r in rs)} [{min(r['wallMs'] for r in rs)}-{max(r['wallMs'] for r in rs)}] envSum med {st.median(r['envSum'] for r in rs)} [{min(r['envSum'] for r in rs)}-{max(r['envSum'] for r in rs)}]")
