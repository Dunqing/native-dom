// Cost of receiver polymorphism on runtime hot paths: the same calls over elements of K tags
// (K distinct element classes, so K hidden classes at every load site in the runtime).
// Usage: node poly.mjs <K> [ops]   (one process per K so ICs start clean)
import { Window } from "/home/user/native-dom/packages/runtime/dist/index.js";
const TAGS = ["div","span","p","a","button","input","label","ul","li","img","form","section","h1","table","tr","td","select","option","textarea","nav","header","footer","svg-skip","pre","canvas","video","audio","iframe","dl","hr","br","fieldset"].filter(t => t !== "svg-skip");
const K = Number(process.argv[2] ?? 1), OPS = Number(process.argv[3] ?? 2e6);
const w = new Window(); const d = w.document;
const tags = TAGS.slice(0, K);
const els = []; for (let i = 0; i < 256; i++) { const e = d.createElement(tags[i % K]); e.setAttribute("id", "e" + i); d.body.appendChild(e); els.push(e); }
const classes = new Set(els.map(e => e.constructor)); if (classes.size !== K) throw new Error("classes " + classes.size);
function bench(name, fn) {
  for (let r = 0; r < 3; r++) fn(OPS / 10); // warm
  const t0 = process.hrtime.bigint(); const s = fn(OPS); const ns = Number(process.hrtime.bigint() - t0) / OPS;
  return [name, ns, s];
}
const res = [
  bench("parentNode", n => { let s = 0; for (let i = 0; i < n; i++) s += els[i & 255].parentNode === null ? 0 : 1; return s; }),
  bench("getAttribute", n => { let s = 0; for (let i = 0; i < n; i++) s += els[i & 255].getAttribute("id").length; return s; }),
  bench("nodeName", n => { let s = 0; for (let i = 0; i < n; i++) s += els[i & 255].nodeName.length; return s; }),
  bench("setAttribute", n => { for (let i = 0; i < n; i++) els[i & 255].setAttribute("data-x", "v"); return 0; }),
  bench("appendChild(move)", n => { const b = d.body; for (let i = 0; i < n / 4; i++) b.appendChild(els[i & 255]); return 0; }),
];
console.log(JSON.stringify({ K, node: process.version, res: res.map(([n, ns]) => [n, +ns.toFixed(1)]) }));
