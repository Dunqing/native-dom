#!/usr/bin/env node
// Breaks down the Vitest worker CPU profiles of one harness profiled run.
//
//   node analyze-prof.mjs <profile dir> [--json=out.json] [--top=30]
//
// Uses the harness's own-cost rules (monitor-native-dom src/realworld-own-cost.ts):
// a sample counts for its nearest userland frame (file:// or absolute path), so
// native code and Node builtins count for the JavaScript that called them; the
// setup window runs from a sample under setupBaseEnvironment/loadEnvironment/
// setupVM until the first sample under the test runner. Worker profiles are
// the ones whose pid has a .vitest-worker marker, or, with no markers, those
// with a runner frame.
import { readdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";

const args = process.argv.slice(2);
const dir = args.find((a) => !a.startsWith("--"));
const jsonOut = args.find((a) => a.startsWith("--json="))?.slice(7);
const top = Number(args.find((a) => a.startsWith("--top="))?.slice(6) ?? 30);

const setupFns = new Set(["setupBaseEnvironment", "loadEnvironment", "setupVM"]);
const runnerFns = new Set(["runBaseTests", "startTests", "collectTests", "runFiles", "runSuite", "runTest", "callSuiteHook"]);
const isUserland = (url) => url.startsWith("file://") || url.startsWith("/");
const isND = (url) => url.includes("/@native-dom/");

function pkgOf(url) {
  if (!url) return "(none)";
  if (isND(url)) return "native-dom";
  const i = url.lastIndexOf("node_modules/");
  if (i >= 0) {
    const rest = url.slice(i + 13).split("/");
    const name = rest[0].startsWith("@") ? `${rest[0]}/${rest[1]}` : rest[0];
    if (name.startsWith("vitest") || name.startsWith("@vitest")) return "vitest";
    if (name === "vite" || name.startsWith("@vite") || name === "rolldown" || name.startsWith("@rolldown")) return "vite/rolldown";
    if (name.startsWith("@vue/") || name === "vue") return name === "@vue/test-utils" ? "@vue/test-utils" : "vue";
    return name;
  }
  if (url.includes("/packages/frontend/editor-ui/")) return "n8n editor-ui";
  if (url.includes("/n8n/packages/")) return "n8n other packages";
  return "other userland";
}

const files = readdirSync(dir);
const markers = new Set(files.filter((f) => f.endsWith(".vitest-worker")).map((f) => f.split(".")[0]));
const total = {
  profiles: 0, workerCpuMs: 0, setupCpuMs: 0, ndSetupCpuMs: 0, gcMs: 0, programMs: 0,
  nd: { nearestMs: 0, selfJsMs: 0, nativeMs: 0, stackMs: 0 },
};
const byPkg = new Map();
const ndSelf = new Map(); // native-dom JS function -> self ms (own JS frame is the leaf)
const ndNative = new Map(); // leaf non-userland frame under a native-dom frame -> ms
const ndIncl = new Map(); // native-dom function -> inclusive ms (nearest-userland samples, once per sample)
const ndEntry = new Map(); // outermost native-dom frame below non-native-dom code -> ms of nearest-native-dom samples
const ndCaller = new Map(); // package of the frame that called the outermost native-dom frame -> ms
const leafAll = new Map(); // outside setup: every leaf frame (with its nearest userland frame when native)
const setupPkg = new Map(); // setup window, by package of the nearest userland frame
const setupND = new Map(); // setup window, native-dom samples by leaf function (userland or native)
const add = (m, k, v) => m.set(k, (m.get(k) ?? 0) + v);

for (const file of files) {
  if (!file.endsWith(".cpuprofile")) continue;
  const pid = file.split(".")[3];
  const profile = JSON.parse(readFileSync(join(dir, file), "utf8"));
  const byId = new Map();
  const parent = new Map();
  for (const n of profile.nodes) {
    byId.set(n.id, n);
    for (const c of n.children ?? []) parent.set(c, n.id);
  }
  // Per node: stack info, computed lazily from the root.
  const info = new Map();
  const infoOf = (id) => {
    let v = info.get(id);
    if (v) return v;
    const node = byId.get(id);
    const p = parent.get(id);
    const pi = p === undefined ? { setup: false, runner: false, nearest: null, ndFrames: [], entry: null, caller: null } : infoOf(p);
    const { functionName, url } = node.callFrame;
    v = { ...pi };
    if (/vitest/.test(url)) {
      if (setupFns.has(functionName)) v.setup = true;
      else if (runnerFns.has(functionName)) v.runner = true;
    }
    if (isUserland(url)) {
      const key = `${functionName || "(anonymous)"} ${url.replace(/^.*\/@native-dom\//, "@native-dom/").replace(/^.*node_modules\//, "")}:${node.callFrame.lineNumber + 1}`;
      if (isND(url)) {
        if (!pi.nearest || !isND(pi.nearest.url)) {
          v.entry = key;
          v.caller = pi.nearest ? pkgOf(pi.nearest.url) : "(no userland caller)";
        }
        v.ndFrames = pi.ndFrames.includes(key) ? pi.ndFrames : [...pi.ndFrames, key];
      }
      v.nearest = { url, key };
    }
    info.set(id, v);
    return v;
  };
  const isWorker = markers.size ? markers.has(pid) : profile.nodes.some((n) => runnerFns.has(n.callFrame.functionName) && /vitest/.test(n.callFrame.url));
  if (!isWorker) continue;
  total.profiles++;
  let inSetup = true;
  const { samples, timeDeltas } = profile;
  for (let i = 0; i < samples.length; i++) {
    const ms = (timeDeltas[i + 1] ?? 0) / 1000;
    const node = byId.get(samples[i]);
    if (!node) continue;
    const fn = node.callFrame.functionName;
    if (fn === "(idle)") continue;
    total.workerCpuMs += ms;
    if (fn === "(garbage collector)") { total.gcMs += ms; add(byPkg, "(garbage collector)", ms); continue; }
    if (fn === "(program)") { total.programMs += ms; add(byPkg, "(program)", ms); continue; }
    const v = infoOf(node.id);
    if (v.setup) inSetup = true;
    else if (v.runner) inSetup = false;
    const nearestND = v.nearest && isND(v.nearest.url);
    if (inSetup) {
      total.setupCpuMs += ms;
      if (nearestND) total.ndSetupCpuMs += ms;
      add(byPkg, "(setup window)", ms);
      add(setupPkg, v.nearest ? pkgOf(v.nearest.url) : "(no userland frame)", ms);
      if (nearestND) add(setupND, isUserland(node.callFrame.url) ? v.nearest.key : `${fn || "(anonymous)"} ${node.callFrame.url}`.trim(), ms);
      continue;
    }
    add(byPkg, v.nearest ? pkgOf(v.nearest.url) : "(no userland frame)", ms);
    add(leafAll, isUserland(node.callFrame.url) ? v.nearest.key : `${fn || "(anonymous)"} ${node.callFrame.url} <- ${v.nearest ? v.nearest.key : "-"}`, ms);
    if (v.ndFrames.length) total.nd.stackMs += ms;
    if (!nearestND) continue;
    total.nd.nearestMs += ms;
    if (isUserland(node.callFrame.url)) {
      total.nd.selfJsMs += ms;
      add(ndSelf, v.nearest.key, ms);
    } else {
      total.nd.nativeMs += ms;
      add(ndNative, `${fn || "(anonymous)"} ${node.callFrame.url}`.trim(), ms);
    }
    for (const k of v.ndFrames) add(ndIncl, k, ms);
    add(ndEntry, v.entry, ms);
    add(ndCaller, v.caller, ms);
  }
}

const sorted = (m, n = top) => [...m].sort((a, b) => b[1] - a[1]).slice(0, n).map(([k, ms]) => [k, Math.round(ms)]);
const result = {
  dir,
  ...total,
  byPackage: sorted(byPkg, 40),
  ndSelfTop: sorted(ndSelf),
  ndNativeLeafTop: sorted(ndNative),
  ndInclusiveTop: sorted(ndIncl),
  ndEntryTop: sorted(ndEntry),
  ndCallerPackage: sorted(ndCaller, 15),
  setupByPackage: sorted(setupPkg, 15),
  leafTopAll: sorted(leafAll, 200),
  setupNativeDomTop: sorted(setupND),
};
const r = (x) => Math.round(x);
console.log(`profiles ${total.profiles}  worker CPU ${r(total.workerCpuMs)} ms  setup window ${r(total.setupCpuMs)} (native-dom nearest ${r(total.ndSetupCpuMs)})  GC ${r(total.gcMs)}  (program) ${r(total.programMs)}`);
console.log(`native-dom outside setup: nearest ${r(total.nd.nearestMs)} = self JS ${r(total.nd.selfJsMs)} + native/builtins ${r(total.nd.nativeMs)}; on stack ${r(total.nd.stackMs)}`);
for (const [name, list] of [["by package", result.byPackage], ["native-dom self JS", result.ndSelfTop], ["native/builtin leaves under native-dom", result.ndNativeLeafTop], ["native-dom inclusive", result.ndInclusiveTop], ["native-dom entry points", result.ndEntryTop], ["callers of native-dom", result.ndCallerPackage], ["setup window by package", result.setupByPackage], ["setup window, native-dom leaves", result.setupNativeDomTop]]) {
  console.log(`\n== ${name}`);
  for (const [k, ms] of list.slice(0, top)) console.log(`${String(ms).padStart(8)}  ${k}`);
}
if (jsonOut) writeFileSync(jsonOut, JSON.stringify(result, null, 1));
