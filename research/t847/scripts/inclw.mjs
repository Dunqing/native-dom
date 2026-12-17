// inclusive ms of named functions in worker profiles
import fs from "node:fs";
const dir = process.argv[2]; const names = new Set(process.argv.slice(3)); const agg = new Map(); let tot = 0;
for (const f of fs.readdirSync(dir).filter(f => f.endsWith(".cpuprofile"))) { const p = JSON.parse(fs.readFileSync(dir + "/" + f)); if (p.nodes.length < 5000) continue;
  const nodes = new Map(p.nodes.map(n => [n.id, n])); const parent = new Map();
  for (const n of p.nodes) for (const c of n.children || []) parent.set(c, n.id);
  p.samples.forEach((id, i) => { const t = p.timeDeltas[i] || 0; tot += t; const seen = new Set();
    for (let c = id; c !== undefined; c = parent.get(c)) { const fn = nodes.get(c).callFrame.functionName; if (names.has(fn) && !seen.has(fn)) { seen.add(fn); agg.set(fn, (agg.get(fn) || 0) + t); } } }); }
console.log("total ms", (tot / 1000).toFixed(0)); for (const [k, t] of agg) console.log((t / 1000).toFixed(0).padStart(6), k);
