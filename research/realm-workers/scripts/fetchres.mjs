// Size the module text that Vitest's module runner holds per realm: objects with
// both `tmp` and `code` properties are fetch results read from the fs module cache.
// usage: node fetchres.mjs <snapshot>
import { readFileSync } from "node:fs";

const file = process.argv[2];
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
const first = new Int32Array(count + 1);
for (let i = 0, acc = 0; i <= count; i++) {
  first[i] = acc;
  if (i < count) acc += nodes[i * N + fEdges];
}
const stringKinds = new Set(["string", "concatenated string", "sliced string"]);

// Flat strings behind a (possibly sliced or concatenated) string node.
function flat(i, into) {
  const stack = [i];
  while (stack.length) {
    const at = stack.pop();
    const t = typ(at);
    if (t === "string") into.add(at);
    else if (stringKinds.has(t)) {
      for (let k = first[at]; k < first[at + 1]; k++) {
        if (et[edges[k * E]] === "internal") stack.push(edges[k * E + 2] / N);
      }
    }
  }
}

const results = [];
for (let i = 0; i < count; i++) {
  if (typ(i) !== "object") continue;
  const props = {};
  for (let k = first[i]; k < first[i + 1]; k++) {
    if (et[edges[k * E]] !== "property") continue;
    const prop = S[edges[k * E + 1]];
    if (prop === "tmp" || prop === "code" || prop === "sourceMap" || prop === "id")
      props[prop] = edges[k * E + 2] / N;
  }
  if (props.tmp === undefined || props.code === undefined || !stringKinds.has(typ(props.code)))
    continue;
  const strings = new Set();
  flat(props.code, strings);
  if (props.sourceMap !== undefined && stringKinds.has(typ(props.sourceMap)))
    flat(props.sourceMap, strings);
  results.push({ tmp: name(props.tmp), strings });
}

const all = new Set();
const perTmp = new Map();
for (const r of results) {
  for (const s of r.strings) all.add(s);
  const entry = perTmp.get(r.tmp) ?? perTmp.set(r.tmp, { copies: 0, bytes: 0 }).get(r.tmp);
  entry.copies++;
  if (entry.copies === 1) for (const s of r.strings) entry.bytes += size(s);
}
let total = 0;
for (const s of all) total += size(s);
let once = 0;
const histogram = new Map();
for (const { copies, bytes } of perTmp.values()) {
  once += bytes;
  histogram.set(copies, (histogram.get(copies) ?? 0) + 1);
}
let stringBytes = 0;
for (let i = 0; i < count; i++) if (stringKinds.has(typ(i))) stringBytes += size(i);
console.log(file);
console.log(`fetch results ${results.length}, distinct cache files ${perTmp.size}`);
console.log(
  `copies per cache file: ${[...histogram]
    .sort((a, b) => a[0] - b[0])
    .map(([c, n]) => `${c}x: ${n}`)
    .join(", ")}`
);
console.log(
  `module text held by fetch results ${mib(total)} MiB of ${mib(stringBytes)} MiB strings`
);
console.log(`one copy per cache file ${mib(once)} MiB; extra copies ${mib(total - once)} MiB`);
