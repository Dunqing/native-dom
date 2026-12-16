// node agg.mjs <files...> : self time per function (ms, mean per file)
import { readFileSync } from "node:fs";
const files = process.argv.slice(2); const self = new Map(); let ms = [];
for (const f of files) {
  const { ms: m, profile } = JSON.parse(readFileSync(f, "utf8")); ms.push(m);
  const byId = new Map(profile.nodes.map((n) => [n.id, n]));
  const dt = profile.timeDeltas; 
  profile.samples.forEach((id, i) => { const n = byId.get(id); const cf = n.callFrame;
    const k = `${cf.functionName || "(anon)"} ${cf.url.split("/").slice(-2).join("/")}:${cf.lineNumber}`;
    self.set(k, (self.get(k) ?? 0) + (dt[i] ?? 0) / 1000 / files.length); });
}
ms.sort((a, b) => a - b); console.log("setup median ms", ms[ms.length >> 1].toFixed(2));
for (const [k, v] of [...self].sort((a, b) => b[1] - a[1]).slice(0, 25)) console.log(v.toFixed(2), k);
