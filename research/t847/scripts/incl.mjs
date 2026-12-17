// inclusive ms by function name (counted once per sample)
import fs from "node:fs";
const dir = process.argv[2]; const agg = new Map(); let tot = 0;
for (const f of fs.readdirSync(dir)) { const p = JSON.parse(fs.readFileSync(dir + "/" + f));
  const nodes = new Map(p.nodes.map(n => [n.id, n])); const parent = new Map();
  for (const n of p.nodes) for (const c of n.children || []) parent.set(c, n.id);
  p.samples.forEach((id, i) => { const t = p.timeDeltas[i] || 0; tot += t; const seen = new Set();
    for (let c = id; c !== undefined; c = parent.get(c)) { const cf = nodes.get(c).callFrame; const k = `${cf.functionName || "(anon)"}:${cf.lineNumber}`; if (seen.has(k)) continue; seen.add(k); agg.set(k, (agg.get(k) || 0) + t); } }); }
console.log("total ms", (tot / 1000).toFixed(0));
for (const [k, t] of [...agg].sort((a, b) => b[1] - a[1]).slice(0, +process.argv[3] || 40)) console.log((t / 1000).toFixed(1).padStart(7), (100 * t / tot).toFixed(1).padStart(5) + "%", k);
