// Inclusive time of named functions (by name + file basename) across .cpuprofile files.
import fs from "node:fs";
import path from "node:path";
const files = process.argv.slice(2);
const incl = new Map();
let total = 0;
for (const f of files) {
  const p = JSON.parse(fs.readFileSync(f, "utf8"));
  const byId = new Map(p.nodes.map((n) => [n.id, n]));
  const parent = new Map();
  for (const n of p.nodes) for (const c of n.children ?? []) parent.set(c, n.id);
  const dt = p.timeDeltas;
  for (let i = 0; i < p.samples.length; i++) {
    const d = (dt[i + 1] ?? dt[i]) / 1000;
    total += d;
    const seen = new Set();
    for (let id = p.samples[i]; id != null; id = parent.get(id)) {
      const cf = byId.get(id).callFrame;
      const key = `${cf.functionName || "(anon)"} ${path.basename(cf.url || "")}`;
      if (seen.has(key)) continue;
      seen.add(key);
      incl.set(key, (incl.get(key) ?? 0) + d);
    }
  }
}
console.log("total ms", total.toFixed(0));
for (const [k, v] of [...incl].sort((a, b) => b[1] - a[1]).slice(0, Number(process.env.TOP ?? 60))) console.log(v.toFixed(0).padStart(8), k);
