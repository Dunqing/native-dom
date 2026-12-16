// Inclusive time of samples whose stack has a frame matching each pattern
// ("functionName@file:line" regexes), counted once per sample.
//   node prof-inclusive.mjs <dir> <label=regex>...
import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
const [dir, ...specs] = process.argv.slice(2);
const pats = specs.map((s) => { const i = s.indexOf("="); return [s.slice(0, i), new RegExp(s.slice(i + 1))]; });
const tot = new Map(); let busy = 0;
for (const f of readdirSync(dir).filter((f) => f.endsWith(".cpuprofile"))) {
  const p = JSON.parse(readFileSync(join(dir, f), "utf8"));
  const byId = new Map(p.nodes.map((n) => [n.id, n]));
  const parent = new Map();
  for (const n of p.nodes) for (const c of n.children ?? []) parent.set(c, n);
  const memo = new Map();
  const hits = (n) => {
    if (memo.has(n.id)) return memo.get(n.id);
    const cf = n.callFrame;
    const key = `${cf.functionName || "(anon)"}@${cf.url.split("/").pop()}:${cf.lineNumber}`;
    const up = parent.get(n.id);
    const set = new Set(up ? hits(up) : []);
    for (const [l, r] of pats) if (r.test(key)) set.add(l);
    memo.set(n.id, set); return set;
  };
  for (let i = 0; i < p.samples.length; i++) {
    const n = byId.get(p.samples[i]); const dt = (p.timeDeltas[i + 1] ?? 0) / 1000;
    if (n.callFrame.functionName === "(idle)") continue;
    busy += dt;
    for (const l of hits(n)) tot.set(l, (tot.get(l) ?? 0) + dt);
  }
}
console.log(`busy ${busy.toFixed(0)} ms`);
for (const [l] of pats) { const t = tot.get(l) ?? 0; console.log(`${l.padEnd(28)} ${t.toFixed(0).padStart(7)} ms ${(100 * t / busy).toFixed(1).padStart(5)}%`); }
