// below.mjs <name-regex> <profiles...>: inclusive ms under frames matching, grouped by the path of up to 3 frames below
import fs from "node:fs"; import path from "node:path";
const [pat, ...files] = process.argv.slice(2); const re = new RegExp(pat); const m = new Map(); let tot = 0;
for (const f of files) { const p = JSON.parse(fs.readFileSync(f, "utf8")); const byId = new Map(p.nodes.map((n) => [n.id, n])); const parent = new Map();
  for (const n of p.nodes) for (const c of n.children ?? []) parent.set(c, n.id);
  for (let i = 0; i < p.samples.length; i++) { const d = (p.timeDeltas[i + 1] ?? p.timeDeltas[i]) / 1000;
    const st = []; for (let id = p.samples[i]; id != null; id = parent.get(id)) st.push(byId.get(id).callFrame);
    const lbl = (c) => `${c.functionName || "(anon)"} ${path.basename(c.url).slice(0, 30)}:${c.lineNumber}`;
    const k = st.findIndex((c) => re.test(lbl(c))); if (k < 0) continue; tot += d;
    const key = st.slice(Math.max(0, k - 3), k).reverse().map(lbl).join(" > ") || "(self)"; m.set(key, (m.get(key) ?? 0) + d); } }
console.log("total", tot.toFixed(0)); for (const [k, v] of [...m].sort((a, b) => b[1] - a[1]).slice(0, 14)) console.log(v.toFixed(0).padStart(7), k);
