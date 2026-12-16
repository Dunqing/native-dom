// Summarize V8 .cpuprofile files: self time by category and top functions.
//   node prof-summary.mjs <file-or-dir>... [--top=N]
import { readFileSync, readdirSync, statSync } from "node:fs";
import { join } from "node:path";
const args = process.argv.slice(2);
const top = Number(args.find((a) => a.startsWith("--top="))?.slice(6) ?? 25);
const files = args.filter((a) => !a.startsWith("--")).flatMap((p) =>
  statSync(p).isDirectory() ? readdirSync(p).filter((f) => f.endsWith(".cpuprofile")).map((f) => join(p, f)) : [p]);
function pkg(url) {
  const i = url.lastIndexOf("node_modules/");
  if (i < 0) return url.includes("native-dom/packages/") ? "@native-dom/" + url.split("native-dom/packages/")[1].split("/")[0] : "project";
  const parts = url.slice(i + 13).split("/");
  return parts[0].startsWith("@") ? parts[0] + "/" + parts[1] : parts[0];
}
function category(url, name) {
  if (!url) return name.startsWith("(") ? name : "native/builtin";
  if (url.startsWith("node:")) return "node:" + url.slice(5).split("/")[0];
  return pkg(url);
}
// Owner: the nearest frame (leaf to root) outside Node's own modules, so
// node:fs work done for Vitest's loader counts as Vitest's.
function owner(n, byParent) {
  for (let cur = n; cur; cur = byParent.get(cur.id)) {
    const { url, functionName } = cur.callFrame;
    if (functionName === "(garbage collector)" || functionName === "(program)" || functionName === "(idle)") return functionName;
    if (url && !url.startsWith("node:")) return pkg(url);
  }
  return "node (no JS caller)";
}
const total = { cat: new Map(), fn: new Map(), own: new Map(), ms: 0 };
for (const file of files) {
  const p = JSON.parse(readFileSync(file, "utf8"));
  const byId = new Map(p.nodes.map((n) => [n.id, n]));
  const byParent = new Map();
  for (const n of p.nodes) for (const c of n.children ?? []) byParent.set(c, n);
  const self = new Map();
  for (let i = 0; i < p.samples.length; i++) {
    const dt = (p.timeDeltas[i + 1] ?? 0) / 1000;
    self.set(p.samples[i], (self.get(p.samples[i]) ?? 0) + dt);
  }
  let ms = 0; const cat = new Map();
  for (const [id, t] of self) {
    const n = byId.get(id); const cf = n.callFrame;
    const c = category(cf.url, cf.functionName); ms += t;
    cat.set(c, (cat.get(c) ?? 0) + t);
    total.cat.set(c, (total.cat.get(c) ?? 0) + t);
    const o = owner(n, byParent);
    total.own.set(o, (total.own.get(o) ?? 0) + t);
    const key = `${cf.functionName || "(anon)"} ${cf.url.split("/").slice(-2).join("/")}:${cf.lineNumber}`;
    total.fn.set(key, (total.fn.get(key) ?? 0) + t);
  }
  total.ms += ms;
  const busy = ms - (cat.get("(idle)") ?? 0);
  console.log(`${file.split("/").pop()}: ${ms.toFixed(0)} ms sampled, ${busy.toFixed(0)} ms busy`);
}
const busy = total.ms - (total.cat.get("(idle)") ?? 0);
console.log(`\nAll: ${total.ms.toFixed(0)} ms, busy ${busy.toFixed(0)} ms. Self time by category (% of busy):`);
for (const [c, t] of [...total.cat].sort((a, b) => b[1] - a[1])) if (c !== "(idle)")
  if (t / busy > 0.005) console.log(`  ${c.padEnd(36)} ${t.toFixed(0).padStart(7)} ms ${(100 * t / busy).toFixed(1).padStart(5)}%`);
console.log(`\nBy owner (nearest non-Node frame), % of busy:`);
for (const [c, t] of [...total.own].sort((a, b) => b[1] - a[1]).slice(0, 25)) if (c !== "(idle)")
  console.log(`  ${c.padEnd(36)} ${t.toFixed(0).padStart(7)} ms ${(100 * t / busy).toFixed(1).padStart(5)}%`);
console.log(`\nTop ${top} functions by self time:`);
for (const [k, t] of [...total.fn].sort((a, b) => b[1] - a[1]).slice(0, top + 1)) if (!k.startsWith("(idle)"))
  console.log(`  ${t.toFixed(0).padStart(7)} ms  ${k}`);
