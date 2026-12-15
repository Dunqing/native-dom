// Receiver polymorphism inside the runtime: call runtime getters/methods through a captured function
// (monomorphic call site), over elements of K tags, so only the runtime's own load sites see K maps.
// Usage: node poly2.mjs <K> [ops]
const RT = process.env.RT ? `/tmp/claude-0/s/315184415373/scratchpad/rt/rt-${process.env.RT}/dist/index.js` : "/home/user/native-dom/packages/runtime/dist/index.js";
const { Window } = await import(RT);
const TAGS = ["div","span","p","a","button","input","label","ul","li","img","form","section","h1","table","tr","td","select","option","textarea","ol","dialog","details","pre","canvas","video","audio","iframe","dl","hr","br","fieldset","progress"];
const K = Number(process.argv[2] ?? 1), OPS = Number(process.argv[3] ?? 1e6);
const w = new Window(); const d = w.document;
const els = []; for (let i = 0; i < 256; i++) { const e = d.createElement(TAGS[i % K]); e.setAttribute("id", "e" + i); d.body.appendChild(e); els.push(e); }
if (new Set(els.map(e => e.constructor)).size !== K) throw new Error("classes");
const N = w.Node.prototype, E = w.Element.prototype;
const parentNode = Object.getOwnPropertyDescriptor(N, "parentNode").get;
const nodeName = Object.getOwnPropertyDescriptor(N, "nodeName").get;
const firstChild = Object.getOwnPropertyDescriptor(N, "firstChild").get;
const isConnected = Object.getOwnPropertyDescriptor(N, "isConnected").get;
const getAttribute = E.getAttribute, setAttribute = E.setAttribute, appendChild = N.appendChild;
const addEL = w.EventTarget.prototype.addEventListener, removeEL = w.EventTarget.prototype.removeEventListener;
const cb = () => {};
function bench(name, fn) {
  for (let r = 0; r < 3; r++) fn(OPS / 10);
  const t0 = process.hrtime.bigint(); fn(OPS); return [name, +(Number(process.hrtime.bigint() - t0) / OPS).toFixed(1)];
}
const res = [
  bench("parentNode", n => { let s = 0; for (let i = 0; i < n; i++) s += parentNode.call(els[i & 255]) === null ? 0 : 1; return s; }),
  bench("nodeName", n => { let s = 0; for (let i = 0; i < n; i++) s += nodeName.call(els[i & 255]).length; return s; }),
  bench("firstChild", n => { let s = 0; for (let i = 0; i < n; i++) s += firstChild.call(els[i & 255]) === null ? 1 : 0; return s; }),
  bench("isConnected", n => { let s = 0; for (let i = 0; i < n; i++) s += isConnected.call(els[i & 255]) ? 1 : 0; return s; }),
  bench("getAttribute", n => { let s = 0; for (let i = 0; i < n; i++) s += getAttribute.call(els[i & 255], "id").length; return s; }),
  bench("setAttribute", n => { for (let i = 0; i < n; i++) setAttribute.call(els[i & 255], "data-x", "v"); return 0; }),
  bench("add+removeEventListener", n => { for (let i = 0; i < n; i++) { const e = els[i & 255]; addEL.call(e, "click", cb); removeEL.call(e, "click", cb); } return 0; }),
  bench("appendChild(move)", n => { const b = d.body; for (let i = 0; i < n / 4; i++) appendChild.call(b, els[i & 255]); return 0; }),
];
console.log(JSON.stringify({ rt: process.env.RT ?? "main", K, node: process.version, res }));
