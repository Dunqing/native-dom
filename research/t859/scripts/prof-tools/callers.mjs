// Inclusive time of frames named <fn>, split by caller chain (depth N).
// usage: node callers.mjs <dir> <functionName> [depth]
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
const [dir, fn, depthArg] = process.argv.slice(2);
const depth = Number(depthArg ?? 3);
function files(d) {
  const out = [];
  for (const name of readdirSync(d)) {
    const p = join(d, name);
    if (statSync(p).isDirectory()) out.push(...files(p));
    else if (name.endsWith(".cpuprofile")) out.push(p);
  }
  return out;
}
const by = new Map();
let total = 0;
const short = (c) =>
  `${c.functionName || "(anon)"}@${c.url.replace(/^.*\//, "")}:${c.lineNumber + 1}`;
for (const f of files(dir)) {
  let prof;
  try {
    prof = JSON.parse(readFileSync(f, "utf8"));
  } catch {
    continue;
  }
  const byId = new Map(),
    parent = new Map();
  for (const n of prof.nodes) {
    byId.set(n.id, n);
    for (const c of n.children ?? []) parent.set(c, n.id);
  }
  const cache = new Map();
  const find = (id) => {
    if (cache.has(id)) return cache.get(id);
    let cur = id,
      res = null;
    while (cur !== undefined) {
      const n = byId.get(cur);
      if (n.callFrame.functionName === fn) {
        res = n;
      }
      cur = parent.get(cur);
    }
    // res is the outermost frame named fn
    let key = null;
    if (res) {
      const chain = [];
      let p = parent.get(res.id);
      while (p !== undefined && chain.length < depth) {
        chain.push(short(byId.get(p).callFrame));
        p = parent.get(p);
      }
      key = chain.join(" < ");
    }
    cache.set(id, key);
    return key;
  };
  const { samples, timeDeltas } = prof;
  for (let i = 0; i < samples.length; i++) {
    const key = find(samples[i]);
    if (key === null) continue;
    const ms = (timeDeltas[i + 1] ?? 0) / 1000;
    total += ms;
    by.set(key, (by.get(key) ?? 0) + ms);
  }
}
console.log(`${fn} inclusive ${total.toFixed(0)} ms`);
for (const [k, v] of [...by].sort((a, b) => b[1] - a[1]).slice(0, 15))
  console.log(`${v.toFixed(0).padStart(6)} ms  ${k}`);
