// Per-step cost of a tight parent walk over the link mirror's Uint32Array chunks, against
// TreeLinks#isInclusiveAncestor and a native contains (t808 option 3's premise).
const { Window } = await import("@native-dom/runtime");
const w = new Window(`<div id="outside"></div>${"<div>".repeat(30)}<b></b>${"</div>".repeat(30)}`);
const d = w.document as any;
const links = d._links;
const native = d._native;
const deep = d.querySelector("b")._nativeId;
const outside = d.getElementById("outside")._nativeId;
const chunks: (Uint32Array | undefined)[] = [];
function tight(ancestor: number, id: number): boolean | undefined {
  let current = id;
  let chunkIndex = -1;
  let chunk: Uint32Array | undefined;
  for (;;) {
    if (current === ancestor) return true;
    const index = (current & 0xffffff) - 1;
    const c = index >>> 10;
    if (c !== chunkIndex) {
      chunk = chunks[c] ?? (chunks[c] = native.linkChunk(c) ?? undefined);
      if (chunk === undefined) return undefined;
      chunkIndex = c;
    }
    const next = chunk![(index & 1023) << 3];
    if (next === 0) return false;
    if (next === 0xffffffff) return undefined;
    current = next;
  }
}
const n = 2_000_000;
function bench(name: string, fn: () => number) {
  for (let r = 0; r < 3; r++) fn();
  const t = performance.now();
  for (let r = 0; r < 5; r++) fn();
  console.log(name.padEnd(44), ((((performance.now() - t) / 5) * 1e6) / n).toFixed(1), "ns");
}
const ids: number[] = [];
for (let id = deep; id; id = links.read(id, 0) ?? 0) ids.push(id);
for (const steps of [2, 6, 11]) {
  const anc = ids[steps];
  bench(`isInclusiveAncestor, found ${steps} up`, () => {
    let k = 0;
    for (let i = 0; i < n; i++) k += links.isInclusiveAncestor(anc, deep) ? 1 : 0;
    return k;
  });
  bench(`tight loop, found ${steps} up`, () => {
    let k = 0;
    for (let i = 0; i < n; i++) k += tight(anc, deep) ? 1 : 0;
    return k;
  });
}
bench(`tight loop, false at depth ${ids.length}`, () => {
  let k = 0;
  for (let i = 0; i < n; i++) k += tight(outside, deep) ? 0 : 1;
  return k;
});
bench(`native.contains, false at depth ${ids.length}`, () => {
  let k = 0;
  for (let i = 0; i < n; i++) k += native.contains(outside, deep) ? 0 : 1;
  return k;
});
