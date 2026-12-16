// Per-step cost of TreeLinks#isInclusiveAncestor against a tight parent loop over links.read.
const { Window } = await import("@native-dom/runtime");
const w = new Window(`<div id="outside"></div>${"<div>".repeat(30)}<b></b>${"</div>".repeat(30)}`);
const d = w.document as any;
const links = d._links;
const deep = d.querySelector("b")._nativeId;
const ids: number[] = [];
for (let id = deep; id; id = links.read(id, 0) ?? 0) ids.push(id);
const n = 2_000_000;
function bench(name: string, fn: () => number) {
  for (let r = 0; r < 3; r++) fn();
  const t = performance.now();
  for (let r = 0; r < 5; r++) fn();
  console.log(name, ((((performance.now() - t) / 5) * 1e6) / n).toFixed(1), "ns");
}
for (const steps of [2, 6, 11]) {
  const anc = ids[steps];
  bench(`isInclusiveAncestor ${steps} steps`, () => {
    let k = 0;
    for (let i = 0; i < n; i++) k += links.isInclusiveAncestor(anc, deep) ? 1 : 0;
    return k;
  });
  bench(`read loop ${steps} steps`, () => {
    let k = 0;
    for (let i = 0; i < n; i++) {
      let cur = deep;
      while (cur !== anc && cur) cur = links.read(cur, 0) ?? 0;
      k += cur === anc ? 1 : 0;
    }
    return k;
  });
}
bench("native.contains depth 31", () => {
  let k = 0;
  for (let i = 0; i < n; i++) k += d._native.contains(ids[ids.length - 1], deep) ? 1 : 0;
  return k;
});
