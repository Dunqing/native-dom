// lineincl.mjs <url-substring> <line,line,...> <profiles...>: ms of samples whose stack has a frame at one of those
// 1-based source lines (positionTicks of that frame's node, plus its descendants), and the total.
import fs from "node:fs";
const [urlPart, lineList, ...files] = process.argv.slice(2); const want = new Set(lineList.split(",").map(Number));
const res = new Map(); let total = 0;
for (const f of files) { const p = JSON.parse(fs.readFileSync(f, "utf8")); const byId = new Map(p.nodes.map((n) => [n.id, n])); const parent = new Map();
  for (const n of p.nodes) for (const c of n.children ?? []) parent.set(c, n.id);
  // A child frame is called from some line of its parent: V8 doesn't record it, so use the callee: count samples
  // whose stack has a frame of the function containing the line, called below the line's own ticks. Simplify:
  // self ticks on the line count directly; descendants count when the node has ticks only on that line.
  const iv = (p.endTime - p.startTime) / p.samples.length / 1000; total += p.samples.length * iv;
  for (const n of p.nodes) { if (!n.callFrame.url.includes(urlPart)) continue;
    for (const t of n.positionTicks ?? []) if (want.has(t.line)) res.set(t.line, (res.get(t.line) ?? 0) + t.ticks * iv); } }
console.log("profile ms", total.toFixed(0)); for (const [l, v] of res) console.log(l, v.toFixed(0));
