// usage: node under.mjs <dir> <fn> [depth] -- inclusive ms of call paths below fn (depth frames)
import fs from "node:fs";
const [dir, fn, d] = process.argv.slice(2); const depth = +d || 1; const agg = new Map(); let tot = 0;
for (const f of fs.readdirSync(dir).filter(f => f.endsWith(".cpuprofile"))) { const p = JSON.parse(fs.readFileSync(dir + "/" + f)); if (p.nodes.length < 5000 && !process.env.ALL) continue;
  const nodes = new Map(p.nodes.map(n => [n.id, n])); const parent = new Map();
  for (const n of p.nodes) for (const c of n.children || []) parent.set(c, n.id);
  p.samples.forEach((id, i) => { const st = []; for (let c = id; c !== undefined; c = parent.get(c)) st.push(nodes.get(c).callFrame.functionName || "(anon)");
    const j = st.lastIndexOf(fn); if (j < 0) return; const t = p.timeDeltas[i] || 0; tot += t;
    const k = st.slice(Math.max(0, j - depth), j).reverse().join(">") || "(self)"; agg.set(k, (agg.get(k) || 0) + t); }); }
console.log(fn, "ms", (tot / 1000).toFixed(0)); for (const [k, t] of [...agg].sort((a, b) => b[1] - a[1]).slice(0, 20)) console.log((t / 1000).toFixed(0).padStart(6), k);
