#!/usr/bin/env python3
"""Hot spots of a DOM library in Vitest workers' CPU profiles.

Mirrors monitor-native-dom's src/realworld-own-cost.ts (c5ab77a) attribution: a sample counts
for the DOM when its nearest userland (file) frame is the library's, outside the environment
setup window (from setupBaseEnvironment/loadEnvironment to the first @vitest/runner frame).

usage: hotspots.py <profile dir> <native-dom|happy-dom> [--top N] [--folded out.txt]
"""
import json, os, re, sys
from collections import Counter, defaultdict

SETUP = {"setupBaseEnvironment", "loadEnvironment"}
RUNNER = {"runBaseTests", "startTests", "collectTests", "runFiles", "runSuite", "runTest", "callSuiteHook"}
LIBS = {
    "native-dom": re.compile(r"/@native-dom/"),
    "happy-dom": re.compile(r"/happy-dom/(lib|src)/"),
}


def userland(url):
    return url.startswith("file://") or url.startswith("/")


def short(cf):
    url = cf["url"]
    m = re.search(r"/(@native-dom/[^/]+|happy-dom)/(.*)$", url)
    if m:
        path = m.group(1) + "/" + m.group(2)
    elif "node_modules/" in url:
        path = url[url.rfind("node_modules/") + 13:]
    else:
        path = re.sub(r"^.*/native-dom-realworld/", "", url)
    name = cf["functionName"] or "(anon)"
    return f"{name} {path}:{cf.get('lineNumber', -1) + 1}" if url else name


def main():
    args = sys.argv[1:]
    d, dom = args[0], args[1]
    top = int(args[args.index("--top") + 1]) if "--top" in args else 40
    folded_out = args[args.index("--folded") + 1] if "--folded" in args else None
    lib = LIBS[dom]
    is_lib = lambda url: bool(lib.search(url))

    totals = Counter()
    nearest = Counter()      # nearest library frame (the frame the sample is charged to)
    entry = Counter()        # outermost library frame on the stack (API entry from app code)
    caller = Counter()       # entry library frame + the non-library frame that called it
    leaf_native = Counter()  # non-userland leaf under a library frame (napi, builtins, GC-free)
    setup_self = Counter()   # setup-window samples, nearest userland frame
    setup_lib_entry = Counter()
    folded = Counter()
    nprof = 0
    for f in sorted(os.listdir(d)):
        if not f.endswith(".cpuprofile"):
            continue
        p = json.load(open(os.path.join(d, f)))
        nodes = {n["id"]: n for n in p["nodes"]}
        parent = {}
        for n in p["nodes"]:
            for c in n.get("children", []):
                parent[c] = n["id"]
        if not any("vitest" in n["callFrame"]["url"] and n["callFrame"]["functionName"] in (RUNNER | SETUP) for n in p["nodes"]):
            continue
        nprof += 1
        cache = {}

        def info(nid):
            if nid in cache:
                return cache[nid]
            stack = []
            cur = nid
            while cur is not None:
                stack.append(nodes[cur]["callFrame"])
                cur = parent.get(cur)
            # stack: leaf -> root
            setup = any("vitest" in cf["url"] and cf["functionName"] in SETUP for cf in stack)
            runner = any("vitest" in cf["url"] and cf["functionName"] in RUNNER for cf in stack)
            near = next((cf for cf in stack if userland(cf["url"])), None)
            near_lib = near is not None and is_lib(near["url"])
            # The API the app called: walking up from the leaf, the last library frame before
            # the first non-library userland frame (a realm wrapper further up doesn't count).
            outer = None
            for i, cf in enumerate(stack):
                if is_lib(cf["url"]):
                    outer = i
                elif userland(cf["url"]) and outer is not None:
                    break
            r = dict(stack=stack, setup=setup, runner=runner, near=near, near_lib=near_lib, outer=outer)
            cache[nid] = r
            return r

        samples, deltas = p["samples"], p["timeDeltas"]
        in_setup = True
        for i, s in enumerate(samples):
            ms = (deltas[i + 1] if i + 1 < len(deltas) else 0) / 1000
            n = nodes.get(s)
            if not n or n["callFrame"]["functionName"] == "(idle)":
                continue
            totals["worker"] += ms
            if n["callFrame"]["functionName"] == "(garbage collector)":
                totals["gc"] += ms
            x = info(s)
            if x["setup"]:
                in_setup = True
            elif x["runner"]:
                in_setup = False
            if in_setup:
                totals["setup"] += ms
                setup_self[short(x["near"]) if x["near"] else x["stack"][0]["functionName"]] += ms
                if x["near_lib"]:
                    totals["setup_lib"] += ms
                if x["outer"] is not None:
                    setup_lib_entry[short(x["stack"][x["outer"]])] += ms
                continue
            if not x["near_lib"]:
                continue
            totals["dom"] += ms
            st = x["stack"]
            nearest[short(x["near"])] += ms
            if st[0] is not x["near"]:
                leaf_native[st[0]["functionName"] or "(anon)"] += ms
            else:
                totals["dom_self"] += ms
            o = x["outer"]
            entry[short(st[o])] += ms
            call = next((cf for cf in st[o + 1:] if userland(cf["url"])), None)
            caller[short(st[o]) + "  <=  " + (short(call) if call else "?")] += ms
            # folded: library frames only, root first, plus first app caller
            frames = [short(cf).replace(";", ",") for cf in reversed(st[: o + 1]) if is_lib(cf["url"])]
            folded[";".join(([short(call).replace(";", ",")] if call else []) + frames)] += ms

    def show(title, c, n=top):
        tot = sum(c.values())
        print(f"\n## {title} (sum {tot:.0f} ms)")
        for k, v in c.most_common(n):
            print(f"{v:9.1f} ms {100 * v / max(totals['dom'], 1):5.1f}%  {k}")

    print(f"# {dom}: {nprof} worker profiles from {d}")
    for k in ["worker", "gc", "setup", "setup_lib", "dom", "dom_self"]:
        print(f"{k:10s} {totals[k]:10.1f} ms")
    show("DOM CPU by nearest library frame", nearest)
    show("DOM CPU by outermost library frame (API entry)", entry)
    show("DOM CPU by API entry and app caller", caller)
    show("DOM CPU in non-userland leaves under library frames (napi, builtins)", leaf_native, 25)
    show("Setup window by nearest userland frame (all code)", setup_self, 25)
    show("Setup window by outermost library frame", setup_lib_entry, 15)
    if folded_out:
        with open(folded_out, "w") as fh:
            for k, v in folded.most_common():
                fh.write(f"{k} {int(v * 1000)}\n")


if __name__ == "__main__":
    main()
