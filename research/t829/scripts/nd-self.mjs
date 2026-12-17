// Self time of native-dom functions (URL under @native-dom or native-dom-install), test time only
// (samples without setupVM/loadRealmRuntime on the stack). usage: nd-self.mjs <profiles...>
import fs from "node:fs"; import path from "node:path";
const nd = /@native-dom|native-dom-install/;
const self = new Map(); let total = 0, ndTotal = 0;
for (const f of process.argv.slice(2)) {
  const p = JSON.parse(fs.readFileSync(f, "utf8"));
  const byId = new Map(p.nodes.map((n) => [n.id, n])); const parent = new Map();
  for (const n of p.nodes) for (const c of n.children ?? []) parent.set(c, n.id);
  for (let i = 0; i < p.samples.length; i++) {
    const d = (p.timeDeltas[i + 1] ?? p.timeDeltas[i]) / 1000; total += d;
    const stack = []; for (let id = p.samples[i]; id != null; id = parent.get(id)) stack.push(byId.get(id).callFrame);
    if (stack.some((c) => c.functionName === "setupVM" || c.functionName === "loadRealmRuntime")) continue;
    const own = stack.find((c) => c.url && !c.url.startsWith("node:"));
    if (!own || !nd.test(own.url)) continue;
    ndTotal += d;
    const leaf = stack[0];
    const k = `${own.functionName || "(anon)"} ${path.basename(own.url)}:${own.lineNumber}` + (leaf !== own ? `  [${leaf.functionName || "(native)"}]` : "");
    self.set(k, (self.get(k) ?? 0) + d);
  }
}
console.log(`native-dom test-time ms ${ndTotal.toFixed(0)} of ${total.toFixed(0)}`);
for (const [k, v] of [...self].sort((a, b) => b[1] - a[1]).slice(0, Number(process.env.TOP ?? 15))) console.log(v.toFixed(0).padStart(7), (100 * v / ndTotal).toFixed(1).padStart(5) + "%", k.slice(0, 150));
