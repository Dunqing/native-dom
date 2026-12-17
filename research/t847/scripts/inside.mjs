// usage: node inside.mjs <dir> <entryFn> [n] -- self time by leaf inside the outermost runtime frame named entryFn
import fs from "node:fs";
const [dir, fn, n] = process.argv.slice(2);
const isRt = (cf) => cf.url.includes("@native-dom/runtime");
const agg = new Map(); let tot = 0;
for (const f of fs.readdirSync(dir).filter(f => f.endsWith(".cpuprofile"))) {
  const p = JSON.parse(fs.readFileSync(`${dir}/${f}`)); if (p.nodes.length < 5000) continue;
  const nodes = new Map(p.nodes.map(n => [n.id, n])); const parent = new Map();
  for (const n of p.nodes) for (const c of n.children || []) parent.set(c, n.id);
  p.samples.forEach((id, i) => {
    const st = []; for (let c = id; c !== undefined; c = parent.get(c)) st.push(nodes.get(c).callFrame);
    if (!(isRt(st[0]) || !st[0].url)) return;
    let k = 0; while (k < st.length && (isRt(st[k]) || (!st[k].url && !st[k].functionName.startsWith("(root")))) k++;
    let j = k - 1; while (j >= 0 && !isRt(st[j])) j--;
    if (j < 0 || st[j].functionName !== fn) return;
    const t = p.timeDeltas[i] || 0; tot += t;
    const path = st.slice(0, j + 1).reverse().map(c => c.functionName || "(anon)").slice(1).join(">");
    const key = `${st[0].functionName || "(anon)"}${st[0].url ? "" : " [native]"}  | ${path.slice(-140)}`;
    agg.set(key, (agg.get(key) || 0) + t);
  });
}
console.log(fn, "ms", (tot / 1000).toFixed(0));
for (const [k, t] of [...agg].sort((a, b) => b[1] - a[1]).slice(0, +n || 15)) console.log((t / 1000).toFixed(0).padStart(5), k);
