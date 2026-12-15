"""Phase classification of V8 --cpu-prof profiles by call-stack anchors.
Each sample's self time goes to the innermost matching phase (leaf-first).
usage: prof3.py <prefix> [--role worker|main] [--top N] [--detail]
"""
import glob
import json
import os
import re
import sys
from collections import Counter, defaultdict

prefix = sys.argv[1]
d = prefix + ".prof"
role_filter = sys.argv[sys.argv.index("--role") + 1] if "--role" in sys.argv else None
top = int(sys.argv[sys.argv.index("--top") + 1]) if "--top" in sys.argv else 25
detail = "--detail" in sys.argv

def pid_role(path):
    m = re.search(r"\.(\d+)\.\d+\.\d+\.cpuprofile$", path)
    pid = m.group(1) if m else os.path.basename(path).split(".")[0]
    return ("worker" if os.path.exists(f"{d}/{pid}.vitest-worker") else "main"), pid

SELF = {"(garbage collector)": "gc", "(idle)": "idle", "(program)": "program"}
TEST_FNS = {"runTest", "runSuite", "runSuiteChild", "callSuiteHook", "startTests", "runFiles", "collectTests", "callTestCallback"}
MODRUN_FNS = {"directRequest", "fetchModule", "request", "dependencyRequest", "cachedRequest", "loadAndEvaluateModule", "importModuleDynamically", "resolveUrl", "resolveId"}
COMPILE_FNS = {"Script", "SourceTextModule", "compileSourceTextModule", "compileFunction", "compileForInternalLoader", "createCachedData", "Module", "link", "instantiate", "wrapSafe", "ModuleWrap", "requireJson", "parse"}

def classify_chain(chain):
    # chain: list of (functionName, urlShort) from leaf to root. First entry is self frame.
    fn, url, _ = chain[0]
    if fn in SELF and (url == "" or fn == "(garbage collector)"):
        return SELF[fn]
    if fn == "dlopen":
        return "native-load"
    for f, u, _full in chain:
        if f == "setupVM" and u.startswith("environment"):
            return "realm-setup"
        if f == "_runInlinedModule" or (u.startswith("module-evaluator") and f == "runInlinedModule"):
            return "evaluate"
        if f in TEST_FNS and u.startswith("run."):
            return "test-run"
        if f in MODRUN_FNS and (u.startswith("module-runner") or u.startswith("index.") or u.startswith("vm.")):
            return "module-resolve-fetch"
        if u.startswith("vm.") and f in ("requireJs", "_compile", "loadCommonJSModule", "createModule", "loadEsModule", "createEsModule", "getCjsSyntheticModule", "import", "require"):
            return "vm-executor"
        if f in COMPILE_FNS or u == "node:vm:85" or f == "createCachedData":
            return "compile"
    return "other"

def origin(chain):
    fn, url, full = chain[0]
    if url == "" or url.startswith("node:") or url.startswith("internal/"):
        return "node-internal"
    if "/node_modules" in full or "/.pnpm/" in full:
        if "vitest" in full or "/vite" in full or "vite@" in full:
            return "vitest-vite"
        return "dependency"
    if "index.script.js" in full:
        return "native-dom-runtime"
    if "/suites/" in full or full.startswith("/private/tmp/"):
        return "suite-source"
    return "other"

totals = defaultdict(lambda: defaultdict(int))
others = defaultdict(Counter)
per_role_files = Counter()
for f in sorted(glob.glob(d + "/*.cpuprofile")):
    role, pid = pid_role(f)
    if role_filter and role != role_filter:
        continue
    per_role_files[role] += 1
    p = json.load(open(f))
    nodes = {n["id"]: n for n in p["nodes"]}
    parent = {}
    for n in p["nodes"]:
        for c in n.get("children", []):
            parent[c] = n["id"]
    times = defaultdict(int)
    for sm, dt in zip(p["samples"], p["timeDeltas"]):
        times[sm] += max(dt, 0)
    cache = {}
    for nid, t in times.items():
        chain = []
        cur = nid
        while cur is not None and len(chain) < 120:
            cf = nodes[cur]["callFrame"]
            full = cf["url"]
            if full.startswith("file://"):
                full = full[7:]
            u = full.split("/")[-1]
            chain.append((cf["functionName"] or "(anonymous)", u, full))
            cur = parent.get(cur)
        # classify looking at frames bottom-up but only top-most relevant stack; to be fast
        # we cache by node id
        cat, org = cache.get(nid, (None, None))
        if cat is None:
            cat = classify_chain(chain)
            org = origin(chain)
            cache[nid] = (cat, org)
        totals[role][cat] += t
        if cat == "other":
            others[role][(chain[0][0][:44], chain[0][1][:30], org)] += t

for role in sorted(totals):
    total = sum(totals[role].values())
    print(f"\n=== {role}: {per_role_files[role]} profiles, sampled wall {total/1e6:.2f}s")
    for cat, v in sorted(totals[role].items(), key=lambda kv: -kv[1]):
        print(f"  {cat:22} {v/1e6:9.3f}s {v/total*100:5.1f}%")
    if detail:
        print("  -- other by URL origin:")
        agg = Counter()
        for (fn, url, org), v in others[role].items():
            agg[org] += v
        for org, v in agg.most_common():
            print(f"    {org:20} {v/1e6:9.3f}s")
        print("  -- top 'other' frames:")
        for (fn, url, org), v in others[role].most_common(top):
            print(f"    {v/1e6:8.3f}s {fn:44} {url:30} [{org}]")
