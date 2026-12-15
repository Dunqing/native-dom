// Heap-snapshot dominator analysis (Lengauer-Tarjan, iterative) for a V8
// .heapsnapshot. Reports retained sizes of node categories and selected roots.
// usage: node dom.mjs <snapshot> [--top N] [--roots] [--retainers <name>]
import { readFileSync } from "node:fs";

const file = process.argv[2];
const topN = process.argv.includes("--top")
  ? Number(process.argv[process.argv.indexOf("--top") + 1])
  : 25;
const wantRoots = process.argv.includes("--roots");
const retainerName = process.argv.includes("--retainers")
  ? process.argv[process.argv.indexOf("--retainers") + 1]
  : null;

const snap = JSON.parse(readFileSync(file, "utf8"));
const meta = snap.snapshot.meta;
const nt = meta.node_types[0];
const et = meta.edge_types[0];
const N = meta.node_fields.length;
const E = meta.edge_fields.length;
const nodes = snap.nodes;
const edges = snap.edges;
const S = snap.strings;
const count = nodes.length / N;
const typ = (i) => nt[nodes[i * N]];
const name = (i) => S[nodes[i * N + 1]];
const size = (i) => nodes[i * N + 3];
const weak = et.indexOf("weak");
const first = new Int32Array(count);
let acc = 0;
for (let i = 0; i < count; i++) {
  first[i] = acc;
  acc += nodes[i * N + 4];
}

// CSR forward edges (excluding weak).
const outStart = new Int32Array(count + 1);
let m = 0;
for (let i = 0; i < count; i++) {
  outStart[i] = m;
  for (let k = first[i]; k < first[i] + nodes[i * N + 4]; k++) if (et[edges[k * E]] !== "weak") m++;
}
outStart[count] = m;
const out = new Int32Array(m);
for (let i = 0, w = 0; i < count; i++) {
  for (let k = first[i]; k < first[i] + nodes[i * N + 4]; k++) {
    if (et[edges[k * E]] !== "weak") out[w++] = edges[k * E + 2] / N;
  }
}

// Iterative DFS from root 0.
const dfn = new Int32Array(count).fill(-1);
const parentDfn = new Int32Array(count + 1).fill(-1); // parent in dfs-number space
const vertex = new Int32Array(count); // dfs number -> node index
let n = 0;
{
  const stack = [0];
  const iter = [outStart[0]];
  dfn[0] = 0;
  vertex[0] = 0;
  n = 1;
  while (stack.length) {
    const v = stack[stack.length - 1];
    const k = iter[iter.length - 1];
    if (k < outStart[v + 1]) {
      iter[iter.length - 1] = k + 1;
      const w = out[k];
      if (dfn[w] === -1) {
        dfn[w] = n;
        vertex[n] = w;
        parentDfn[n] = dfn[v];
        n++;
        stack.push(w);
        iter.push(outStart[w]);
      }
    } else {
      stack.pop();
      iter.pop();
    }
  }
}

// Lengauer-Tarjan.
const semi = new Int32Array(n);
const idom = new Int32Array(n).fill(-1);
const ancestor = new Int32Array(n).fill(-1);
const label = new Int32Array(n);
const bucketHead = new Int32Array(n).fill(-1);
const bucketNext = new Int32Array(n).fill(-1);
for (let i = 0; i < n; i++) {
  semi[i] = i;
  label[i] = i;
}
// Predecessor lists in dfs space.
const predCount = new Int32Array(n);
for (let i = 0; i < n; i++) {
  const v = vertex[i];
  for (let k = outStart[v]; k < outStart[v + 1]; k++) {
    const w = dfn[out[k]];
    if (w !== -1) predCount[w]++;
  }
}
const predStart = new Int32Array(n + 1);
for (let i = 0; i < n; i++) predStart[i + 1] = predStart[i] + predCount[i];
const preds = new Int32Array(predStart[n]);
{
  const fillPos = predStart.slice(0, n);
  for (let i = 0; i < n; i++) {
    const v = vertex[i];
    for (let k = outStart[v]; k < outStart[v + 1]; k++) {
      const w = dfn[out[k]];
      if (w !== -1) preds[fillPos[w]++] = i;
    }
  }
}
function evalLT(v) {
  if (ancestor[v] === -1) return label[v];
  const path = [];
  let u = v;
  while (ancestor[ancestor[u]] !== -1) {
    path.push(u);
    u = ancestor[u];
  }
  for (let i = path.length - 1; i >= 0; i--) {
    const x = path[i];
    const a = ancestor[x];
    if (semi[label[a]] < semi[label[x]]) label[x] = label[a];
    ancestor[x] = ancestor[a];
  }
  return label[v];
}
for (let w = n - 1; w >= 1; w--) {
  for (let k = predStart[w]; k < predStart[w + 1]; k++) {
    const v = preds[k];
    const u = evalLT(v);
    if (semi[u] < semi[w]) semi[w] = semi[u];
  }
  bucketNext[w] = bucketHead[semi[w]];
  bucketHead[semi[w]] = w;
  const p = parentDfn[w];
  ancestor[w] = p;
  for (let v = bucketHead[p]; v !== -1; v = bucketNext[v]) {
    const u = evalLT(v);
    idom[v] = semi[u] < semi[v] ? u : p;
  }
  bucketHead[p] = -1;
}
for (let w = 1; w < n; w++) {
  if (idom[w] !== semi[w]) idom[w] = idom[idom[w]];
}
idom[0] = -1;

// Retained sizes in dfs space.
const retained = new Float64Array(n);
for (let i = 0; i < n; i++) retained[i] = size(vertex[i]);
for (let w = n - 1; w >= 1; w--) retained[idom[w]] += retained[w];

const MiB = 2 ** 20;
const f = (x) => (x / MiB).toFixed(2);
console.log(
  `${file}: nodes=${count} reachable=${n} edges=${m} reachable self=${f(retained[0])} MiB`
);

// Group retained by node name/type (sum of retained size only counts each node once if we
// sum self size of dominated subtree: group by node's own self? Report nodes whose retained>=1MiB
// grouped by name with sum of self and sum retained (top-level dominator roots).
const byName = new Map();
for (let i = 1; i < n; i++) {
  if (retained[i] < 0.05 * MiB) continue;
  const v = vertex[i];
  const key = `${typ(v)}:${name(v).slice(0, 60)}`;
  let e = byName.get(key);
  if (!e) byName.set(key, (e = { self: 0, ret: 0, count: 0, maxRet: 0 }));
  e.self += size(v);
  e.ret += retained[i];
  e.count++;
  if (retained[i] > e.maxRet) e.maxRet = retained[i];
}
if (topN) {
  console.log(
    `\nGroups with retained >= 50 KiB (count, self MiB, sum retained MiB, max retained MiB):`
  );
  for (const [k, e] of [...byName.entries()].sort((a, b) => b[1].ret - a[1].ret).slice(0, topN)) {
    console.log(
      `  ${f(e.ret).padStart(8)} sum  ${f(e.maxRet).padStart(7)} max  ${f(e.self).padStart(7)} self  ${String(e.count).padStart(5)}  ${k}`
    );
  }
}
if (wantRoots) {
  console.log("\nNativeContext retained sizes:");
  for (let i = 1; i < n; i++) {
    const v = vertex[i];
    if (typ(v) === "hidden" && name(v) === "system / NativeContext")
      console.log(`  node ${v} dfn ${i} self ${f(size(v))} retained ${f(retained[i])} MiB`);
  }
  const interesting = [
    "Window",
    "global proxy",
    "Global",
    "SourceTextModule",
    "ModuleWrap",
    "ContextifyScript",
    "Module",
    "Script"
  ];
  for (const target of interesting) {
    const list = [];
    for (let i = 1; i < n; i++) {
      const v = vertex[i];
      if (name(v) === target && (typ(v) === "object" || typ(v) === "native" || typ(v) === "hidden"))
        list.push([retained[i], i, v]);
    }
    list.sort((a, b) => b[0] - a[0]);
    if (!list.length) continue;
    console.log(`\n${target}: ${list.length} nodes; top by retained:`);
    for (const [r, i, v] of list.slice(0, 6))
      console.log(
        `  dfn ${i} node ${v} self ${f(size(v))} retained ${f(r)} MiB idom ${vertex[idom[i]]} (${typ(vertex[idom[i]])}:${name(vertex[idom[i]]).slice(0, 40)})`
      );
  }
}
if (process.argv.includes("--big")) {
  const arr = [];
  for (let i = 1; i < n; i++) if (retained[i] >= 0.5 * MiB) arr.push(i);
  arr.sort((a, b) => retained[b] - retained[a]);
  console.log(`\nNodes with retained >= 0.5 MiB: ${arr.length}`);
  for (const i of arr.slice(0, Number(process.argv[process.argv.indexOf("--big") + 1]) || 25)) {
    const v = vertex[i];
    let path = [];
    let d = idom[i];
    while (d > 0 && path.length < 5) {
      const pv = vertex[d];
      path.push(`${typ(pv)}:${name(pv).slice(0, 26)}`);
      d = idom[d];
    }
    console.log(
      `  dfn ${i} ${f(retained[i])} MiB self ${f(size(v))} ${typ(v)}:${name(v).slice(0, 60)}  <- ${path.join(" <- ")}`
    );
  }
}
if (retainerName) {
  // For nodes whose type:name contains retainerName and have large self size, print their
  // path to root through dominators? Instead print top retained nodes of that name and their idom chain.
  let found = 0;
  for (let i = n - 1; i >= 1 && found < 8; i--) {
    const v = vertex[i];
    if (name(v).includes(retainerName)) {
      found++;
      let path = [];
      let d = i;
      while (d !== -1 && path.length < 14) {
        const pv = vertex[d];
        path.push(`${typ(pv)}:${name(pv).slice(0, 30)}(${f(size(pv))})`);
        d = idom[d];
      }
      console.log(
        `node ${v} self ${f(size(v))} retained ${f(retained[i])}\n   ${path.join(" <- ")}`
      );
    }
  }
}
