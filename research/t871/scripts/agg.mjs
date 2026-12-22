import fs from "fs";
import path from "path";
const dir = process.argv[2];
const names = [
  "flushes",
  "sync",
  "trav",
  "restyles",
  "slots",
  "traversedEls",
  "flushTraverse",
  "full",
  "rulesChanged",
  "contentChanged",
  "declChanged",
  "traverseNs",
  "processStyleNs",
  "restyleSubtree",
  "setAuthor",
  "cascadeDirtyFlush",
  "restyleRoot",
  "flushNsUnchangedInsertOnly",
  "flushNsTargetStyledUnchanged",
  "restyledEls",
  "liveSty",
  "peakSty",
  "restyleOfStyled",
  "sameRules",
  "flushNsTotal"
];
const tot = { calls: 0, ns: 0, multi: 0, multiNs: 0, files: 0, slow: 0, slowNs: 0 };
const nat = new Array(25).fill(0);
const props = {};
const perPid = {};
for (const f of fs.readdirSync(dir)) {
  const c = JSON.parse(fs.readFileSync(path.join(dir, f)));
  tot.files++;
  for (const k of ["calls", "ns", "multi", "multiNs", "slow", "slowNs"]) tot[k] += c[k];
  for (const [p, v] of Object.entries(c.props)) props[p] = (props[p] || 0) + v;
  const pid = f.split("-")[1];
  if (c.native) {
    const m = (perPid[pid] ??= new Array(25).fill(0));
    c.native.forEach((v, i) => (m[i] = Math.max(m[i], v)));
  }
}
for (const m of Object.values(perPid)) m.forEach((v, i) => (nat[i] += v));
console.log(
  tot,
  "ms single",
  (tot.ns / 1e6).toFixed(0),
  "ms multi",
  (tot.multiNs / 1e6).toFixed(0)
);
console.log(
  Object.fromEntries(
    names.map((n, i) => [n, i === 11 || i === 12 ? +(nat[i] / 1e6).toFixed(0) + "ms" : nat[i]])
  )
);
console.log(
  Object.entries(props)
    .sort((a, b) => b[1] - a[1])
    .slice(0, 15)
);
