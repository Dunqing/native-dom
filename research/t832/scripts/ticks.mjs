// ticks.mjs <fnName> <profiles...>: self ms by source line (positionTicks) for frames named fnName
import fs from "node:fs";
const [name, ...files] = process.argv.slice(2); const lines = new Map(); let url = "";
for (const f of files) { const p = JSON.parse(fs.readFileSync(f, "utf8"));
  const iv = (p.endTime - p.startTime) / p.samples.length / 1000;
  for (const n of p.nodes) { if (n.callFrame.functionName !== name) continue; url = n.callFrame.url;
    for (const t of n.positionTicks ?? []) lines.set(t.line, (lines.get(t.line) ?? 0) + t.ticks * iv);
    if (!n.positionTicks) lines.set("noticks", (lines.get("noticks") ?? 0) + n.hitCount * iv); } }
console.log(url);
for (const [l, v] of [...lines].sort((a, b) => b[1] - a[1]).slice(0, 15)) console.log(v.toFixed(0).padStart(7), l);
