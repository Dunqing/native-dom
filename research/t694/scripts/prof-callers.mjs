// Self time of functions matching a name, grouped by their caller chain.
//   node prof-callers.mjs <dir> <functionName regex> [depth=4]
import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
const [dir, re, depth = 4] = process.argv.slice(2);
const match = new RegExp(re);
const out = new Map();
for (const f of readdirSync(dir).filter((f) => f.endsWith(".cpuprofile"))) {
  const p = JSON.parse(readFileSync(join(dir, f), "utf8"));
  const byId = new Map(p.nodes.map((n) => [n.id, n]));
  const parent = new Map();
  for (const n of p.nodes) for (const c of n.children ?? []) parent.set(c, n);
  const self = new Map();
  for (let i = 0; i < p.samples.length; i++) self.set(p.samples[i], (self.get(p.samples[i]) ?? 0) + (p.timeDeltas[i + 1] ?? 0) / 1000);
  for (const [id, t] of self) {
    const n = byId.get(id);
    if (!match.test(n.callFrame.functionName)) continue;
    const chain = [];
    for (let c = parent.get(n.id); c && chain.length < depth; c = parent.get(c.id))
      chain.push(`${c.callFrame.functionName || "(anon)"}@${c.callFrame.url.split("/").pop()}:${c.callFrame.lineNumber}`);
    const k = chain.join(" < ");
    out.set(k, (out.get(k) ?? 0) + t);
  }
}
for (const [k, t] of [...out].sort((a, b) => b[1] - a[1]).slice(0, 12)) console.log(`${t.toFixed(0).padStart(6)} ms  ${k}`);
