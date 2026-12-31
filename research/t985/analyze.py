#!/usr/bin/env python3
"""analyze.py <suite data dir>: summarize t985 jsonl + realm/forks reports into summary.json."""
import glob, json, os, re, sys
from collections import Counter, defaultdict

D = sys.argv[1]
KIND = {
    "TCPSERVERWRAP": "server", "PIPESERVERWRAP": "server", "TCPWRAP": "socket", "PIPEWRAP": "socket",
    "TLSWRAP": "socket", "UDPWRAP": "udp", "FSEVENTWRAP": "fs.watch", "STATWATCHER": "fs.watchFile",
    "PROCESSWRAP": "child process", "WORKER": "worker thread", "MESSAGEPORT": "message port",
    "SIGNALWRAP": "signal", "TTYWRAP": "tty", "HTTP2SESSION": "http2", "FILEHANDLE": "file handle",
    "Timeout": "timer", "Immediate": "immediate", "DNSCHANNEL": "dns channel",
}
NODE_INTERNAL_CB = {"resetCache", "bound checkConnections"}


def classify(x, worker_lines):
    """Return (class, kind). class: user | infra."""
    t = x["type"]
    kind = KIND.get(t, t)
    if "scheduleAnimationTick" in x.get("at", ""):
        return "infra:native-dom-animation-tick", kind
    if x.get("stdio"):
        return "infra:stdio", kind
    if x["cls"] in ("infra", "shared-fetch") or t == "DNSCHANNEL":
        return "infra:" + (x["owner"] if x["cls"] != "shared-fetch" else "undici"), kind
    if t == "Timeout" and x.get("cb") in NODE_INTERNAL_CB:
        return "infra:node-http-internal", kind
    if t == "MESSAGEPORT" and x.get("at", "").split(" | ")[0] in worker_lines:
        return "fold", kind  # a worker's own ports
    if t == "Timeout":
        kind = "interval" if x.get("repeat") else "timeout"
    return "user", kind


runs = sorted(glob.glob(os.path.join(D, "t985", "*.jsonl")))
files_run = 0
per_worker = {}
left_by_file = {}
acts, errs = [], []
handles_diff = Counter()
for path in runs:
    order = []
    for line in open(path):
        try:
            e = json.loads(line)
        except Exception:
            continue
        if e["e"] == "start":
            files_run += 1
            order.append(e["f"])
        elif e["e"] == "td":
            for h in e["handlesDiff"]:
                handles_diff[h["ctor"]] += 1
        elif e["e"] == "end":
            wl = {x.get("at", "").split(" | ")[0] for x in e["left"] if x["type"] == "WORKER"}
            items = []
            for x in e["left"]:
                c, k = classify(x, wl)
                if c == "fold":
                    continue
                items.append({**x, "class": c, "kind": k})
            left_by_file[(path, e["f"])] = (e["file"], items)
        elif e["e"] == "act":
            acts.append((path, e))
        elif e["e"] == "err":
            errs.append((path, e))
    per_worker[path] = order

# Did another file run on the same worker after file f?
followed = set()
for path, order in per_worker.items():
    for i, f in enumerate(order[:-1]):
        followed.add((path, f))

kinds_user = Counter()
kinds_user_ref = Counter()
files_with_user = set()
files_with_user_followed = set()
by_owner = defaultdict(lambda: {"files": set(), "kinds": Counter(), "example": None})
infra = Counter()
for key, (file, items) in left_by_file.items():
    user = [x for x in items if x["class"] == "user"]
    for x in items:
        if x["class"] != "user":
            infra[(x["class"], x["kind"])] += 1
    if not user:
        continue
    files_with_user.add(file)
    if key in followed:
        files_with_user_followed.add(file)
    for k in sorted({x["kind"] for x in user}):
        kinds_user[k] += 1
    for x in user:
        if x.get("ref") is not False:
            kinds_user_ref[x["kind"]] += 1
        o = by_owner[x["owner"]]
        o["files"].add(file)
        o["kinds"][x["kind"]] += 1
        o["example"] = o["example"] or {"file": file, **{k: x.get(k) for k in ("type", "ref", "ms", "repeat", "addr", "at")}}

# Activity during a later file, by a user-owned leftover.
left_ids = {(path, f, x["id"]) for (path, f), (_, items) in left_by_file.items() for x in items if x["class"] == "user"}
act_user = Counter()
act_native = Counter()
act_detail = []
seen = set()
for path, e in acts:
    if e["cls"] in ("infra", "shared-fetch"):
        continue
    if "scheduleAnimationTick" in e.get("at", ""):
        act_native[(e["during"] is not None)] += 1
        continue
    # Between files, a port's close notification after teardown isn't a leftover's activity.
    if e["during"] is None and (path, e["f"], e["id"]) not in left_ids:
        continue
    k = (path, e["f"], e["id"])
    where = "later file" if e["during"] is not None else "between files"
    act_user[(where, KIND.get(e["type"], e["type"]))] += 1
    if k not in seen:
        seen.add(k)
        act_detail.append({"file": e["file"], "type": e["type"], "owner": e["owner"], "during": e.get("duringFile")})
act_infra = Counter((KIND.get(e["type"], e["type"]), e["owner"]) for _, e in acts if e["cls"] in ("infra", "shared-fetch"))


def report(name):
    p = os.path.join(D, name + ".json")
    if not os.path.exists(p):
        return None
    d = json.load(open(p))
    out = []
    for r in d["results"]:
        out.append({"exit": r["exitCode"], "tests": r.get("tests"), "unhandledErrors": r.get("unhandledErrors"),
                    "failed": sorted(r.get("failedTests") or []), "wallMs": round(r["wallMs"])})
    return out


summary = {
    "workers": len(runs),
    "filesRunInRealm": files_run,
    "filesLeavingUserHandles": len(files_with_user),
    "ofThemFollowedOnSameWorker": len(files_with_user_followed),
    "filesByKind": dict(kinds_user),
    "refdLeftoversByKind": dict(kinds_user_ref),
    "owners": {o: {"files": len(v["files"]), "kinds": dict(v["kinds"]), "example": v["example"]}
               for o, v in sorted(by_owner.items(), key=lambda kv: -len(kv[1]["files"]))},
    "activityByUserLeftovers": {f"{a}/{b}": n for (a, b), n in act_user.items()},
    "activityDetail": act_detail[:50],
    "activityNativeDomAnimationTick": {"later file": act_native[True], "between files": act_native[False]},
    "activityInfra": {f"{a}/{b}": n for (a, b), n in act_infra.most_common(20)},
    "errorsFromFinishedFiles": [{"file": e["file"], "during": e["during"], "message": e["message"][:300]} for _, e in errs],
    "infraLeftovers": {f"{a}/{b}": n for (a, b), n in infra.most_common(30)},
    "handlesDiffCtor": dict(handles_diff),
    "realm": report("realm"),
    "forks": report("forks"),
}
json.dump(summary, open(os.path.join(D, "summary.json"), "w"), indent=1, default=list)
s = dict(summary)
for k in ("activityDetail",):
    s[k] = s[k][:10]
for side in ("realm", "forks"):
    if s[side]:
        s[side] = [{**r, "failed": len(r["failed"])} for r in s[side]]
print(json.dumps(s, indent=1, default=list)[:6000])
