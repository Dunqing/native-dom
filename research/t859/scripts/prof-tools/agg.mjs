// Aggregate @native-dom/runtime frames across .cpuprofile files.
// usage: node agg.mjs <dir> [top]
// self: sample leaf is a runtime frame.
// own: nearest userland (file) frame of the sample is a runtime frame
//      (its self time plus builtins/native calls it makes), as the harness's domCpu.
// native: non-userland leaves under a runtime frame, by name.
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";

const dir = process.argv[2];
const top = Number(process.argv[3] ?? 40);
const isRuntime = (url) =>
  /@native-dom[\\/]+(runtime|native-core)|packages[\\/]runtime[\\/]/.test(url);
const isUserland = (url) => url.startsWith("file://") || url.startsWith("/");

function files(d) {
  const out = [];
  for (const name of readdirSync(d)) {
    const p = join(d, name);
    if (statSync(p).isDirectory()) out.push(...files(p));
    else if (name.endsWith(".cpuprofile")) out.push(p);
  }
  return out;
}

const self = new Map(),
  own = new Map(),
  native = new Map();
const setup = new Map();
let totalSetup = 0;
const SKIPSETUP = !!process.env.ALL;
let totalSelf = 0,
  totalOwn = 0,
  totalCpu = 0,
  profiles = 0;
const add = (m, k, v) => m.set(k, (m.get(k) ?? 0) + v);
for (const f of files(dir)) {
  let prof;
  try {
    prof = JSON.parse(readFileSync(f, "utf8"));
  } catch {
    console.error("skip", f);
    continue;
  }
  profiles++;
  const byId = new Map(),
    parent = new Map();
  for (const n of prof.nodes) {
    byId.set(n.id, n);
    for (const c of n.children ?? []) parent.set(c, n.id);
  }
  const ownerCache = new Map();
  const owner = (id) => {
    if (ownerCache.has(id)) return ownerCache.get(id);
    let cur = id,
      res = null;
    while (cur !== undefined) {
      const n = byId.get(cur);
      if (isUserland(n.callFrame.url)) {
        res = isRuntime(n.callFrame.url) ? n : null;
        break;
      }
      cur = parent.get(cur);
    }
    ownerCache.set(id, res);
    return res;
  };
  const key = (n) => {
    const { functionName, url, lineNumber } = n.callFrame;
    return `${functionName || "(anon)"} ${url.replace(/^.*node_modules\//, "").replace(/^file:\/\/.*packages\//, "")}:${lineNumber + 1}`;
  };
  const SETUP = new Set(["setupBaseEnvironment", "loadEnvironment"]);
  const RUN = new Set([
    "runBaseTests",
    "startTests",
    "collectTests",
    "runFiles",
    "runSuite",
    "runTest",
    "callSuiteHook"
  ]);
  const phaseCache = new Map();
  const phase = (id) => {
    if (phaseCache.has(id)) return phaseCache.get(id);
    let cur = id,
      res = 0;
    while (cur !== undefined) {
      const c = byId.get(cur).callFrame;
      if (/vitest/.test(c.url)) {
        if (SETUP.has(c.functionName)) {
          res = 1;
          break;
        }
        if (RUN.has(c.functionName)) {
          res = 2;
          break;
        }
      }
      cur = parent.get(cur);
    }
    phaseCache.set(id, res);
    return res;
  };
  const isVitest = prof.nodes.some(
    (n) =>
      /vitest/.test(n.callFrame.url) &&
      (RUN.has(n.callFrame.functionName) || SETUP.has(n.callFrame.functionName))
  );
  let inSetup = isVitest;
  const { samples, timeDeltas } = prof;
  for (let i = 0; i < samples.length; i++) {
    const ms = (timeDeltas[i + 1] ?? 0) / 1000;
    const n = byId.get(samples[i]);
    if (!n || /^\((idle|program|garbage collector)\)$/.test(n.callFrame.functionName)) continue;
    totalCpu += ms;
    if (isVitest) {
      const ph = phase(n.id);
      if (ph === 1) inSetup = true;
      else if (ph === 2) inSetup = false;
    }
    const o = owner(n.id);
    if (o && inSetup && !SKIPSETUP) {
      totalSetup += ms;
      add(setup, key(o), ms);
      continue;
    }
    if (!o) continue;
    totalOwn += ms;
    add(own, key(o), ms);
    if (o === n) {
      totalSelf += ms;
      add(self, key(n), ms);
    } else add(native, n.callFrame.functionName || "(anon)", ms);
  }
}
const print = (title, m, total) => {
  console.log(`\n## ${title} (total ${total.toFixed(0)} ms)`);
  for (const [k, v] of [...m].sort((a, b) => b[1] - a[1]).slice(0, top))
    console.log(
      `${v.toFixed(0).padStart(7)} ms ${((100 * v) / total).toFixed(1).padStart(5)}%  ${k}`
    );
};
console.log(
  `profiles ${profiles}, worker cpu (non-idle) ${totalCpu.toFixed(0)} ms, runtime own ${totalOwn.toFixed(0)}, runtime self ${totalSelf.toFixed(0)}`
);
console.log(`runtime own in env setup ${totalSetup.toFixed(0)} ms`);
print("runtime own time in env setup by function", setup, totalSetup);
print("runtime self time by function", self, totalSelf);
print("runtime own time (self + builtins/native it calls) by function", own, totalOwn);
print("builtins/native leaves under runtime frames", native, totalOwn);
