// Inclusive time under frames named <fn>, split by direct callee (and self).
// usage: node callees.mjs <dir> <functionName>
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
const [dir, fn] = process.argv.slice(2);
const files = (d) =>
  readdirSync(d).flatMap((n) => {
    const p = join(d, n);
    return statSync(p).isDirectory() ? files(p) : n.endsWith(".cpuprofile") ? [p] : [];
  });
const out = new Map();
let total = 0;
for (const f of files(dir)) {
  const prof = JSON.parse(readFileSync(f, "utf8"));
  const byId = new Map(),
    parent = new Map();
  for (const n of prof.nodes) {
    byId.set(n.id, n);
    for (const c of n.children ?? []) parent.set(c, n.id);
  }
  const { samples, timeDeltas } = prof;
  for (let i = 0; i < samples.length; i++) {
    const ms = (timeDeltas[i + 1] ?? 0) / 1000;
    let cur = samples[i],
      child = null;
    while (cur !== undefined) {
      const n = byId.get(cur);
      if (n.callFrame.functionName === fn) {
        const k =
          child === null
            ? "(self)"
            : `${child.callFrame.functionName || "(anon)"}:${child.callFrame.lineNumber + 1}`;
        out.set(k, (out.get(k) ?? 0) + ms);
        total += ms;
        break;
      }
      child = n;
      cur = parent.get(cur);
    }
  }
}
console.log(`${fn} inclusive ${total.toFixed(0)} ms`);
for (const [k, v] of [...out].sort((a, b) => b[1] - a[1]).slice(0, 15))
  console.log(`${v.toFixed(0).padStart(7)} ms  ${k}`);
