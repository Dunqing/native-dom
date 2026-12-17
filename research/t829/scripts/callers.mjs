// callers.mjs <pattern> <profiles...>: inclusive ms of stacks whose frame matches <pattern> (name url:line), grouped by the 4 frames above it
import fs from "node:fs"; import path from "node:path";
const [pat, ...files] = process.argv.slice(2); const re = new RegExp(pat); const m = new Map();
for (const f of files) { const p = JSON.parse(fs.readFileSync(f, "utf8")); const byId = new Map(p.nodes.map((n) => [n.id, n])); const parent = new Map();
  for (const n of p.nodes) for (const c of n.children ?? []) parent.set(c, n.id);
  for (let i = 0; i < p.samples.length; i++) { const d = (p.timeDeltas[i + 1] ?? p.timeDeltas[i]) / 1000; const st = [];
    for (let id = p.samples[i]; id != null; id = parent.get(id)) { const c = byId.get(id).callFrame; st.push(`${c.functionName || "(anon)"} ${path.basename(c.url)}:${c.lineNumber + 1}`); }
    const k = st.findIndex((s) => re.test(s)); if (k < 0) continue; const key = st.slice(k, k + 6).join(" <- "); m.set(key, (m.get(key) ?? 0) + d); } }
for (const [k, v] of [...m].sort((a, b) => b[1] - a[1]).slice(0, 6)) console.log(v.toFixed(0).padStart(6), k.slice(0, 400));
