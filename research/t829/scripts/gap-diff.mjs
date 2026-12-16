// Per-function self time inside the workload (stack holds workload.js), realm profile minus
// window profile, per run. usage: gap-diff.mjs <realm.cpuprofile> <window.cpuprofile> <runs>
import fs from "node:fs"; import path from "node:path";
const [a, b, runs] = process.argv.slice(2);
function load(f) {
  const p = JSON.parse(fs.readFileSync(f, "utf8"));
  const byId = new Map(p.nodes.map((n) => [n.id, n])); const parent = new Map();
  for (const n of p.nodes) for (const c of n.children ?? []) parent.set(c, n.id);
  const self = new Map(); let total = 0;
  for (let i = 0; i < p.samples.length; i++) {
    const d = (p.timeDeltas[i + 1] ?? p.timeDeltas[i]) / 1000;
    const stack = []; for (let id = p.samples[i]; id != null; id = parent.get(id)) stack.push(byId.get(id).callFrame);
    if (!stack.some((c) => c.url.endsWith("workload.js"))) continue;
    total += d;
    const leaf = stack[0];
    const js = stack.find((c) => c.url && !c.url.startsWith("node:"));
    const k = leaf.url ? `${leaf.functionName || "(anon)"} ${path.basename(leaf.url)}:${leaf.lineNumber + 1}` : `${leaf.functionName} <- ${js ? (js.functionName || "(anon)") + " " + path.basename(js.url) + ":" + (js.lineNumber + 1) : "?"}`;
    self.set(k, (self.get(k) ?? 0) + d);
  }
  return { self, total };
}
const A = load(a), B = load(b); const n = Number(runs);
console.log(`workload ms/run: realm ${(A.total / n).toFixed(2)} window ${(B.total / n).toFixed(2)} gap ${((A.total - B.total) / n).toFixed(2)}`);
const keys = new Set([...A.self.keys(), ...B.self.keys()]);
const rows = [...keys].map((k) => [k, ((A.self.get(k) ?? 0) - (B.self.get(k) ?? 0)) / n, (A.self.get(k) ?? 0) / n]).sort((x, y) => y[1] - x[1]);
for (const [k, d, r] of rows.slice(0, Number(process.env.TOP ?? 30))) console.log(d.toFixed(3).padStart(7), r.toFixed(3).padStart(7), k.slice(0, 140));
