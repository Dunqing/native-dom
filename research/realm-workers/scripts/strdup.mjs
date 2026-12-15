// Who holds a heap snapshot's strings, and how many are copies of each other?
// usage: node strdup.mjs <snapshot> [--big <bytes>] [--paths <n>]
import { readFileSync } from "node:fs";

const file = process.argv[2];
const arg = (flag, fallback) =>
  process.argv.includes(flag) ? Number(process.argv[process.argv.indexOf(flag) + 1]) : fallback;
const BIG = arg("--big", 32 * 1024);
const PATHS = arg("--paths", 12);

const snap = JSON.parse(readFileSync(file, "utf8"));
const meta = snap.snapshot.meta;
const nt = meta.node_types[0];
const et = meta.edge_types[0];
const N = meta.node_fields.length;
const E = meta.edge_fields.length;
const F = (name) => meta.node_fields.indexOf(name);
const [fType, fName, fSize, fEdges] = [F("type"), F("name"), F("self_size"), F("edge_count")];
const { nodes, edges, strings: S } = snap;
const count = nodes.length / N;
const typ = (i) => nt[nodes[i * N + fType]];
const name = (i) => S[nodes[i * N + fName]];
const size = (i) => nodes[i * N + fSize];
const mib = (b) => (b / 2 ** 20).toFixed(2);
const isString = (i) => {
  const t = typ(i);
  return t === "string" || t === "concatenated string" || t === "sliced string";
};

const first = new Int32Array(count + 1);
for (let i = 0, acc = 0; i <= count; i++) {
  first[i] = acc;
  if (i < count) acc += nodes[i * N + fEdges];
}
const edgeType = (k) => et[edges[k * E]];
const edgeName = (k) => {
  const t = edgeType(k);
  const v = edges[k * E + 1];
  return t === "element" || t === "hidden" ? `[${t}]` : S[v];
};
const edgeTo = (k) => edges[k * E + 2] / N;

// 1. Realms alive in the snapshot.
const byName = new Map();
for (let i = 0; i < count; i++) {
  const n = name(i);
  if (
    n === "system / NativeContext" ||
    n === "Window" ||
    n === "SourceTextModule" ||
    n === "ModuleWrap"
  ) {
    byName.set(n, (byName.get(n) ?? 0) + 1);
  }
}
console.log(`${file}\nnodes=${count}`, Object.fromEntries(byName));

// 2. Strings: copies of the same content.
const groups = new Map();
const bands = [
  ["< 1 KiB", 0],
  ["1-32 KiB", 1024],
  [">= 32 KiB", 32 * 1024],
  [">= 256 KiB", 256 * 1024]
].map(([label, min]) => ({ label, min, bytes: 0, count: 0, dupBytes: 0, dupCount: 0 }));
const band = (bytes) => bands.findLast((b) => bytes >= b.min);
let stringBytes = 0;
for (let i = 0; i < count; i++) {
  if (!isString(i)) continue;
  const bytes = size(i);
  stringBytes += bytes;
  const key = `${typ(i)}:${bytes}:${name(i)}`;
  const seen = groups.get(key);
  const b = band(bytes);
  b.bytes += bytes;
  b.count++;
  if (seen) {
    seen.push(i);
    b.dupBytes += bytes;
    b.dupCount++;
  } else groups.set(key, [i]);
}
console.log(`strings total ${mib(stringBytes)} MiB`);
for (const b of bands) {
  console.log(
    `  ${b.label.padEnd(11)} ${mib(b.bytes).padStart(7)} MiB ${String(b.count).padStart(7)}  copies: ${mib(b.dupBytes).padStart(7)} MiB ${b.dupCount}`
  );
}

// 3. Scripts: the same file compiled more than once.
const scripts = new Map();
for (let i = 0; i < count; i++) {
  if (typ(i) !== "code") continue;
  const n = name(i);
  if (n.startsWith("file://") || n.startsWith("/")) scripts.set(n, (scripts.get(n) ?? 0) + 1);
}
const scriptCopies = [...scripts.values()];
console.log(
  `script-named code nodes ${scriptCopies.reduce((a, b) => a + b, 0)}, distinct names ${scripts.size}, max copies ${Math.max(0, ...scriptCopies)}`
);

// 4. Big strings: immediate retainers and a path from the roots.
const big = [];
for (let i = 0; i < count; i++) if (isString(i) && size(i) >= BIG) big.push(i);
big.sort((a, b) => size(b) - size(a));
const bigSet = new Set(big);
const owner = new Int32Array(edges.length / E);
for (let i = 0; i < count; i++) for (let k = first[i]; k < first[i + 1]; k++) owner[k] = i;
const label = (i) => {
  const t = typ(i);
  let n = name(i);
  if (isString(i)) n = JSON.stringify(n.slice(0, 60));
  else if (n.length > 70) n = `...${n.slice(-67)}`;
  return `${t} ${n}`;
};
const generic = (i) => {
  const t = typ(i);
  const n = name(i);
  if (t === "code" && (n.startsWith("file://") || n.startsWith("/"))) return "code <script>";
  if (isString(i)) return `${t} <string>`;
  return `${t} ${n.slice(0, 50)}`;
};
const retainers = new Map();
const kinds = new Map();
for (let k = 0; k < owner.length; k++) {
  const to = edgeTo(k);
  if (!bigSet.has(to) || edgeType(k) === "weak") continue;
  (retainers.get(to) ?? retainers.set(to, []).get(to)).push(k);
  const kind = `${generic(owner[k])} --${edgeType(k)}:${edgeName(k).slice(0, 30)}-->`;
  const entry = kinds.get(kind) ?? kinds.set(kind, { bytes: 0, count: 0 }).get(kind);
  entry.bytes += size(to);
  entry.count++;
}
const bigBytes = big.reduce((a, i) => a + size(i), 0);
console.log(
  `\nbig strings (>= ${BIG} bytes): ${big.length}, ${mib(bigBytes)} MiB; immediate retainers:`
);
for (const [kind, v] of [...kinds].sort((a, b) => b[1].bytes - a[1].bytes).slice(0, 25)) {
  console.log(`  ${mib(v.bytes).padStart(7)} MiB ${String(v.count).padStart(5)}  ${kind}`);
}
const fanIn = new Map();
for (const i of big) {
  const n = retainers.get(i)?.length ?? 0;
  const entry = fanIn.get(n) ?? fanIn.set(n, { bytes: 0, count: 0 }).get(n);
  entry.bytes += size(i);
  entry.count++;
}
console.log(
  "retainers per big string:",
  [...fanIn]
    .sort((a, b) => a[0] - b[0])
    .map(([n, v]) => `${n}: ${v.count} (${mib(v.bytes)} MiB)`)
    .join(", ")
);

// BFS over strong edges from the synthetic root for the shortest retaining path.
const parentEdge = new Int32Array(count).fill(-1);
const seen = new Uint8Array(count);
const queue = new Int32Array(count);
let head = 0;
let tail = 0;
queue[tail++] = 0;
seen[0] = 1;
while (head < tail) {
  const i = queue[head++];
  for (let k = first[i]; k < first[i + 1]; k++) {
    const t = edgeType(k);
    if (t === "weak" || t === "shortcut") continue;
    const to = edgeTo(k);
    if (seen[to]) continue;
    seen[to] = 1;
    parentEdge[to] = k;
    queue[tail++] = to;
  }
}
console.log(`\nlargest ${PATHS} strings, shortest path from the roots:`);
for (const i of big.slice(0, PATHS)) {
  const copies = groups.get(`${typ(i)}:${size(i)}:${name(i)}`).length;
  console.log(`- ${mib(size(i))} MiB x${copies} ${label(i)}`);
  const path = [];
  for (let at = i; parentEdge[at] >= 0; at = owner[parentEdge[at]]) {
    const k = parentEdge[at];
    path.push(`${label(owner[k])} .${edgeName(k).slice(0, 40)}`);
  }
  console.log(`    ${path.reverse().slice(-9).join("\n    ")}`);
  const direct = (retainers.get(i) ?? []).map(
    (k) => `${label(owner[k])} .${edgeName(k).slice(0, 30)}`
  );
  console.log(`    direct: ${direct.slice(0, 6).join(" | ")}`);
}
