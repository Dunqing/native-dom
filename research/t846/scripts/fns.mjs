// usage: node fns.mjs <dir> name1,name2,...  -- self time (ms) of named functions in library code (ckeditor5 / @ckeditor), all workers
import fs from "node:fs";
const [dir, list] = process.argv.slice(2); const want = new Set(list.split(","));
const out = new Map(); let top = new Map();
for (const f of fs.readdirSync(dir).filter(f => f.endsWith(".cpuprofile"))) {
  const p = JSON.parse(fs.readFileSync(`${dir}/${f}`)); if (p.nodes.length < (+process.env.MINNODES || 5000)) continue;
  const nodes = new Map(p.nodes.map(n => [n.id, n]));
  p.samples.forEach((id, i) => {
    const cf = nodes.get(id).callFrame; const t = p.timeDeltas[i] || 0;
    if (!/ckeditor/.test(cf.url) || /packages\/ckeditor5\/(src|test)\//.test(cf.url)) return;
    const k = `${cf.functionName || "(anon)"} ${cf.url.replace(/.*node_modules\//, "")}:${cf.lineNumber}`;
    top.set(k, (top.get(k) || 0) + t);
    if (want.has(cf.functionName)) out.set(cf.functionName, (out.get(cf.functionName) || 0) + t);
  });
}
console.log("all ckeditor library self ms", ([...top.values()].reduce((a, b) => a + b, 0) / 1000).toFixed(0));
for (const n of want) console.log(n.padEnd(14), ((out.get(n) || 0) / 1000).toFixed(0).padStart(6), "ms");
console.log("-- top ckeditor self time");
for (const [k, t] of [...top].sort((a, b) => b[1] - a[1]).slice(0, +process.env.TOP || 15)) console.log(((t / 1000).toFixed(0)).padStart(6), k);
