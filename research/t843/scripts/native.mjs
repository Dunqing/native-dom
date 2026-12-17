import fs from "node:fs";
const dir = process.argv[2]; const agg = new Map();
for (const f of fs.readdirSync(dir).filter(f => f.endsWith(".cpuprofile"))) {
  const p = JSON.parse(fs.readFileSync(`${dir}/${f}`)); if (p.nodes.length < 5000) continue;
  const nodes = new Map(p.nodes.map(n => [n.id, n])); const parent = new Map();
  for (const n of p.nodes) for (const c of n.children || []) parent.set(c, n.id);
  const dt = new Map(); p.samples.forEach((id, i) => dt.set(id, (dt.get(id) || 0) + (p.timeDeltas[i] || 0)));
  for (const [id, t] of dt) { const cf = nodes.get(id).callFrame; if (cf.url || cf.functionName.startsWith("(")) continue;
    const pc = nodes.get(parent.get(id))?.callFrame; const k = `${cf.functionName} <- ${pc?.functionName}@${(pc?.url||"").split("/").pop()}`; agg.set(k, (agg.get(k) || 0) + t); }
}
for (const [k, t] of [...agg].sort((a, b) => b[1] - a[1]).slice(0, 25)) console.log((t / 1000).toFixed(0).padStart(6), k);
