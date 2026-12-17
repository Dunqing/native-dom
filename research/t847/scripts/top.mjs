// usage: node top.mjs <dir> [pattern]  -- self time by url group and by function
import fs from "node:fs";
const dir = process.argv[2];
const files = fs.readdirSync(dir).filter(f => f.endsWith(".cpuprofile"));
const byGroup = new Map(), byFn = new Map(); let total = 0;
function group(url) {
  if (!url) return "(native/v8)";
  if (url.includes("@native-dom/runtime")) return "nd-runtime";
  if (url.includes("@native-dom/vitest")) return "nd-vitest";
  if (url.includes("@vitest/browser")) return "vitest-browser";
  if (url.match(/node_modules\/(vitest|@vitest\/(runner|expect|utils|snapshot|spy|mocker))/)) return "vitest";
  if (url.includes("node_modules/chai") || url.includes("tinyspy")||url.includes("loupe")) return "vitest";
  if (url.includes("node_modules/vite/")) return "vite";
  if (url.includes("node_modules/ckeditor5") || url.includes("@ckeditor")) return "ckeditor";
  if (url.includes("/packages/ckeditor5/")) return "test+plugin src";
  if (url.startsWith("node:")) return "node";
  return url.replace(/.*node_modules\//, "nm:").split("/").slice(0, 2).join("/");
}
for (const f of files) {
  const p = JSON.parse(fs.readFileSync(`${dir}/${f}`));
  if (p.nodes.length < (+process.env.MINNODES || 5000)) continue; // skip main/pnpm processes
  const nodes = new Map(p.nodes.map(n => [n.id, n]));
  const dt = new Map();
  p.samples.forEach((id, i) => dt.set(id, (dt.get(id) || 0) + (p.timeDeltas[i] || 0)));
  for (const [id, t] of dt) {
    const n = nodes.get(id); const cf = n.callFrame;
    const g = cf.url ? group(cf.url) : cf.functionName.startsWith("(") ? cf.functionName : "(native/v8)";
    byGroup.set(g, (byGroup.get(g) || 0) + t); total += t;
    const k = `${g} ${cf.functionName || "(anon)"} ${cf.url.split("/").pop()}:${cf.lineNumber}`;
    byFn.set(k, (byFn.get(k) || 0) + t);
  }
}
console.log("total ms", (total / 1000).toFixed(0));
for (const [g, t] of [...byGroup].sort((a, b) => b[1] - a[1]).slice(0, 20)) console.log((t / 1000).toFixed(0).padStart(7), (100 * t / total).toFixed(1).padStart(5) + "%", g);
console.log("--- top functions");
for (const [g, t] of [...byFn].sort((a, b) => b[1] - a[1]).slice(0, +process.argv[3] || 40)) console.log((t / 1000).toFixed(0).padStart(7), (100 * t / total).toFixed(1).padStart(5) + "%", g);
