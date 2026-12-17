// usage: node entries.mjs <dir> [n] -- DOM entry points: the outermost runtime frame below user code.
// time = samples whose leaf is runtime JS or native/GC under that entry (user callbacks inside excluded).
import fs from "node:fs";
const dir = process.argv[2]; const N = +process.argv[3] || 40;
const isRt = (cf) => cf.url.includes("@native-dom/runtime");
const agg = new Map(); let all = 0;
for (const f of fs.readdirSync(dir).filter(f => f.endsWith(".cpuprofile"))) {
  const p = JSON.parse(fs.readFileSync(`${dir}/${f}`)); if (p.nodes.length < 5000) continue;
  const nodes = new Map(p.nodes.map(n => [n.id, n])); const parent = new Map();
  for (const n of p.nodes) for (const c of n.children || []) parent.set(c, n.id);
  const memo = new Map();
  const cls = (id) => {
    if (memo.has(id)) return memo.get(id);
    const st = []; for (let c = id; c !== undefined; c = parent.get(c)) st.push(nodes.get(c).callFrame);
    // st[0] leaf .. root
    let k = null; const leaf = st[0];
    const leafOk = isRt(leaf) || !leaf.url; // runtime JS, native, gc
    if (leafOk) {
      // find the runtime segment containing the leaf: walk up from leaf while runtime or native
      let i = 0; while (i < st.length && (isRt(st[i]) || (!st[i].url && !st[i].functionName.startsWith("(root")))) i++;
      // st[i-1] is the outermost runtime/native frame of that segment; pick outermost runtime frame
      let j = i - 1; while (j >= 0 && !isRt(st[j])) j--;
      if (j >= 0) { const e = st[j]; const caller = st[j + 1];
        k = `${e.functionName || "(anon)"}:${e.lineNumber}`; }
    }
    memo.set(id, k); return k;
  };
  p.samples.forEach((id, i) => { const t = p.timeDeltas[i] || 0; all += t; const k = cls(id); if (k) agg.set(k, (agg.get(k) || 0) + t); });
}
let s = 0; for (const t of agg.values()) s += t;
console.log("worker ms", (all/1000).toFixed(0), "under runtime entries ms", (s/1000).toFixed(0));
for (const [k, t] of [...agg].sort((a, b) => b[1] - a[1]).slice(0, N)) console.log((t / 1000).toFixed(0).padStart(6), k);
