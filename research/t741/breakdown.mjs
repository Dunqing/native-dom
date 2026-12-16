// Per-change cost breakdown: layout flush (gBCR), its native build/layout split, hit_geometry, elementFromPoint.
import { performance } from "node:perf_hooks";
const [, , dist, nArg = "2000", kind = "width", layoutKind = "block"] = process.argv;
const { Window } = await import(dist);
const window = new Window({ width: 800, height: 600, layout: true });
const doc = window.document;
doc.head.innerHTML = layoutKind === "grid" ? "<style>body{display:grid;grid-template-columns:repeat(10,1fr)}</style>" : "";
let html = "";
for (let i = 0; i < Number(nArg); i++) html += `<div class=c${i % 7}><span>item ${i}</span></div>`;
doc.body.innerHTML = html;
const root = doc.documentElement;
root.getBoundingClientRect();
const b = doc._native;
const target = doc.body.children[1000];
const acc = { flush: [], build: [], layout: [], geom: [], gen: [], hit: [] };
for (let i = 0; i < 60; i++) {
  if (kind === "width") target.style.width = (i % 2 ? 100 : 200) + "px";
  else if (kind === "insert") { if (i % 2) target.nextSibling.remove(); else target.after(doc.createElement("p")); }
  const s0 = b.layoutStats();
  let t = performance.now(); root.getBoundingClientRect(); acc.flush.push(performance.now() - t);
  const s1 = b.layoutStats();
  acc.build.push(s1[1] - s0[1]); acc.layout.push(s1[2] - s0[2]);
  const v = doc._styleVersion();
  t = performance.now(); b.layoutGeneration(v); acc.gen.push(performance.now() - t);
  t = performance.now(); b.layoutHitGeometry(v); acc.geom.push(performance.now() - t);
  t = performance.now(); doc.elementFromPoint(50, 50); acc.hit.push(performance.now() - t);
}
const med = (a) => +a.slice(10).sort((x, y) => x - y)[(a.length - 10) >> 1].toFixed(3);
console.log(nArg, kind, layoutKind, JSON.stringify(Object.fromEntries(Object.entries(acc).map(([k, a]) => [k, med(a)]))));
process.exit(0);
