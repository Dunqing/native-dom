// Summarize a V8 .cpuprofile: self time by function and by bucket.
// Usage: node research/microbench/profile-summary.mjs <file.cpuprofile> [top=25] [rootFunctionName]
// N-API calls don't get frames of their own: their time is self time of the JS caller.
import { readFileSync } from "node:fs";

const [file, topArg, root] = process.argv.slice(2);
const profile = JSON.parse(readFileSync(file, "utf8"));
const top = Number(topArg ?? 25);
const byId = new Map(profile.nodes.map((n) => [n.id, n]));
const self = new Map();
const deltas = profile.timeDeltas;
for (let i = 0; i < profile.samples.length; i++) {
  const id = profile.samples[i];
  self.set(id, (self.get(id) ?? 0) + (deltas[i] ?? 0));
}
// With a root function name, keep only samples under a frame of that name (inclusive view).
const parent = new Map();
for (const n of profile.nodes) for (const c of n.children ?? []) parent.set(c, n.id);
function under(id) {
  for (let cur = id; cur !== undefined; cur = parent.get(cur)) {
    if (byId.get(cur).callFrame.functionName === root) return true;
  }
  return false;
}
if (root) for (const id of [...self.keys()]) if (!under(id)) self.delete(id);
const total = [...self.values()].reduce((a, b) => a + b, 0);

function bucket(node) {
  const { url, functionName } = node.callFrame;
  if (functionName === "(garbage collector)") return "gc";
  if (functionName === "(program)" || functionName === "(idle)") return functionName;
  if (url === "") return "native/builtin (no url)";
  if (url.includes("/packages/runtime/")) return "native-dom runtime JS";
  if (url.includes("react-dom") || url.includes("/react/") || url.includes("scheduler"))
    return "react";
  if (url.includes("happy-dom")) return "happy-dom";
  if (url.includes("jsdom")) return "jsdom";
  if (url.includes("research/microbench")) return "harness";
  if (url.startsWith("node:")) return "node internals";
  return "other";
}

const byFn = new Map();
const byBucket = new Map();
for (const [id, t] of self) {
  const node = byId.get(id);
  const { functionName, url, lineNumber } = node.callFrame;
  const key = `${functionName || "(anon)"} ${url.split("/").slice(-2).join("/")}:${lineNumber + 1}`;
  byFn.set(key, (byFn.get(key) ?? 0) + t);
  const b = bucket(node);
  byBucket.set(b, (byBucket.get(b) ?? 0) + t);
}
const pct = (t) => ((100 * t) / total).toFixed(1).padStart(5) + "%";
console.log(`total sampled ${(total / 1000).toFixed(0)} ms`);
for (const [b, t] of [...byBucket].sort((a, b) => b[1] - a[1])) console.log(`${pct(t)}  ${b}`);
console.log("--- top self");
for (const [k, t] of [...byFn].sort((a, b) => b[1] - a[1]).slice(0, top))
  console.log(`${pct(t)}  ${k}`);
