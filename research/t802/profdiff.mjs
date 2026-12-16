// node profdiff.mjs <dirA> <dirB>: per-function self and inclusive time (ms) of native-dom frames
import fs from "node:fs";
import path from "node:path";
function walk(dir) {
  const out = [];
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, e.name);
    if (e.isDirectory()) out.push(...walk(p));
    else if (e.name.endsWith(".cpuprofile")) out.push(p);
  }
  return out;
}
function agg(dir) {
  const self = new Map(), incl = new Map();
  for (const file of walk(dir)) {
    const prof = JSON.parse(fs.readFileSync(file, "utf8"));
    const byId = new Map(prof.nodes.map((n) => [n.id, n]));
    const parent = new Map();
    for (const n of prof.nodes) for (const c of n.children ?? []) parent.set(c, n.id);
    const dt = new Map();
    for (let i = 0; i < prof.samples.length; i++) {
      const id = prof.samples[i];
      dt.set(id, (dt.get(id) ?? 0) + (prof.timeDeltas[i + 1] ?? 0) / 1000);
    }
    for (const [id, ms] of dt) {
      let n = byId.get(id);
      const key = (n) => `${n.callFrame.functionName || "(anon)"}`;
      if (n.callFrame.url.includes("native-dom")) self.set(key(n), (self.get(key(n)) ?? 0) + ms);
      const seen = new Set();
      while (n) {
        if (n.callFrame.url.includes("native-dom")) {
          const k = key(n);
          if (!seen.has(k)) { seen.add(k); incl.set(k, (incl.get(k) ?? 0) + ms); }
        }
        n = byId.get(parent.get(n.id));
      }
    }
  }
  return { self, incl };
}
const [a, b] = process.argv.slice(2).map(agg);
for (const kind of ["self", "incl"]) {
  const keys = new Set([...a[kind].keys(), ...b[kind].keys()]);
  const rows = [...keys].map((k) => [k, a[kind].get(k) ?? 0, b[kind].get(k) ?? 0]).map(([k, x, y]) => [k, x, y, y - x]);
  rows.sort((p, q) => Math.abs(q[3]) - Math.abs(p[3]));
  console.log(`== ${kind}: top diffs (A ms, B ms, B-A)`);
  for (const r of rows.slice(0, 25)) console.log(r[1].toFixed(0).padStart(7), r[2].toFixed(0).padStart(7), r[3].toFixed(0).padStart(6), r[0]);
}
