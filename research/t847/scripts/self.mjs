import fs from "node:fs";
const dir = process.argv[2]; const agg = new Map(); let tot = 0;
for (const f of fs.readdirSync(dir)) { const p = JSON.parse(fs.readFileSync(dir + "/" + f));
  const nodes = new Map(p.nodes.map(n => [n.id, n]));
  p.samples.forEach((id, i) => { const cf = nodes.get(id).callFrame; const t = p.timeDeltas[i] || 0; tot += t;
    const k = `${cf.functionName || "(anon)"} ${cf.url.split("/").pop()}:${cf.lineNumber}`; agg.set(k, (agg.get(k) || 0) + t); }); }
console.log("total ms", (tot / 1000).toFixed(0));
for (const [k, t] of [...agg].sort((a, b) => b[1] - a[1]).slice(0, +process.argv[3] || 30)) console.log((t / 1000).toFixed(1).padStart(7), (100 * t / tot).toFixed(1).padStart(5) + "%", k);
