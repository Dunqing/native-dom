// usage: node callers.mjs <dir> <functionName> [depth]  -- inclusive time of fn, grouped by caller chain
import fs from "node:fs";
const [dir, fn, depthArg] = process.argv.slice(2); const depth = +depthArg || 2;
const agg = new Map(); let tot = 0;
for (const f of fs.readdirSync(dir).filter(f => f.endsWith(".cpuprofile"))) {
  const p = JSON.parse(fs.readFileSync(`${dir}/${f}`));
  const parent = new Map(); const nodes = new Map(p.nodes.map(n => [n.id, n]));
  for (const n of p.nodes) for (const c of n.children || []) parent.set(c, n.id);
  const dt = new Map(); p.samples.forEach((id, i) => dt.set(id, (dt.get(id) || 0) + (p.timeDeltas[i] || 0)));
  for (const [id, t] of dt) {
    let cur = id, hit = null;
    while (cur !== undefined) { if (nodes.get(cur).callFrame.functionName === fn) { hit = cur; } cur = parent.get(cur); }
    if (hit === null) continue;
    const chain = []; let c = parent.get(hit);
    while (c !== undefined && chain.length < depth) { const cf = nodes.get(c).callFrame; chain.push(`${cf.functionName || "(anon)"}@${cf.url.split("/").pop()}:${cf.lineNumber}`); c = parent.get(c); }
    const k = chain.join(" < "); agg.set(k, (agg.get(k) || 0) + t); tot += t;
  }
}
console.log("inclusive ms", (tot / 1000).toFixed(0));
for (const [k, t] of [...agg].sort((a, b) => b[1] - a[1]).slice(0, 15)) console.log((t / 1000).toFixed(0).padStart(6), k);
