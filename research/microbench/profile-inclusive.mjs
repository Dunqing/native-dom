// Inclusive (total) time per function in a V8 .cpuprofile, counting each sample once per name.
// Usage: node research/microbench/profile-inclusive.mjs <file.cpuprofile> [top=30]
import { readFileSync } from "node:fs";

const [file, topArg] = process.argv.slice(2);
const profile = JSON.parse(readFileSync(file, "utf8"));
const byId = new Map(profile.nodes.map((n) => [n.id, n]));
const parent = new Map();
for (const n of profile.nodes) for (const c of n.children ?? []) parent.set(c, n.id);
const incl = new Map();
let total = 0;
for (let i = 0; i < profile.samples.length; i++) {
  const dt = profile.timeDeltas[i] ?? 0;
  total += dt;
  const seen = new Set();
  for (let cur = profile.samples[i]; cur !== undefined; cur = parent.get(cur)) {
    const { functionName, url, lineNumber } = byId.get(cur).callFrame;
    const key = `${functionName || "(anon)"} ${url.split("/").slice(-1)[0]}:${lineNumber + 1}`;
    if (seen.has(key)) continue;
    seen.add(key);
    incl.set(key, (incl.get(key) ?? 0) + dt);
  }
}
console.log(`total sampled ${(total / 1000).toFixed(0)} ms`);
for (const [k, t] of [...incl].sort((a, b) => b[1] - a[1]).slice(0, Number(topArg ?? 30)))
  console.log(
    `${((100 * t) / total).toFixed(1).padStart(5)}%  ${(t / 1000).toFixed(0).padStart(6)} ms  ${k}`
  );
