// usage: node lines.mjs <dir> <functionName> <defLine> [distFile]
// Aggregates positionTicks (per source line) of a function across .cpuprofile files.
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
const [dir, fn, defLine, dist] = process.argv.slice(2);
const files = (d) =>
  readdirSync(d).flatMap((n) => {
    const p = join(d, n);
    return statSync(p).isDirectory() ? files(p) : n.endsWith(".cpuprofile") ? [p] : [];
  });
const lines = new Map();
let total = 0;
for (const f of files(dir)) {
  const prof = JSON.parse(readFileSync(f, "utf8"));
  const avg = prof.timeDeltas.reduce((a, b) => a + b, 0) / prof.timeDeltas.length / 1000;
  for (const n of prof.nodes) {
    const c = n.callFrame;
    if (c.functionName !== fn || c.lineNumber + 1 !== Number(defLine) || !/runtime/.test(c.url))
      continue;
    for (const t of n.positionTicks ?? []) {
      lines.set(t.line, (lines.get(t.line) ?? 0) + t.ticks * avg);
      total += t.ticks * avg;
    }
  }
}
const src = dist ? readFileSync(dist, "utf8").split("\n") : [];
console.log(`${fn}:${defLine} total ${total.toFixed(0)} ms`);
for (const [l, v] of [...lines].sort((a, b) => b[1] - a[1]).slice(0, 12))
  console.log(`${v.toFixed(0).padStart(6)} ms  ${l}: ${(src[l - 1] ?? "").trim().slice(0, 110)}`);
