// A React-commit-like op mix through captured prototype functions (monomorphic call sites in this file),
// over elements of K tags (K classes), so the time difference between K=1 and K>4 is the runtime's own
// megamorphic cost. Usage: node mix.mjs <rt-name|main> <K> [rounds]
const [rtName, Ks, roundsS] = process.argv.slice(2);
const path = rtName === "main" ? "/home/user/native-dom/packages/runtime/dist/index.js" : `/tmp/claude-0/s/315184415373/scratchpad/rt/rt-${rtName}/dist/index.js`;
const { Window } = await import(path);
// "one": 16 tags that are all HTMLElement; "many": 16 tags of 16 classes with no insertion or attribute steps.
const SETS = { one: ["section","nav","header","footer","article","aside","main","address","hgroup","figure","figcaption","b","i","em","strong","small"],
  many: ["div","span","p","h1","ul","li","pre","blockquote","dl","hr","menu","ol","caption","data","time","del"] };
const TAGS = SETS[Ks.split(":")[0]]; const K = Number(Ks.split(":")[1]), ROUNDS = Number(roundsS ?? 300);
const w = new Window(); const d = w.document;
const g = (o, k) => { for (let p = o; p; p = Object.getPrototypeOf(p)) { const x = Object.getOwnPropertyDescriptor(p, k); if (x) return x; } };
const D = w.Document.prototype, N = w.Node.prototype, E = w.Element.prototype, T = w.EventTarget.prototype, H = w.HTMLElement.prototype;
const createElement = D.createElement, createTextNode = D.createTextNode, appendChild = N.appendChild, insertBefore = N.insertBefore, removeChild = N.removeChild;
const setAttribute = E.setAttribute, getAttribute = E.getAttribute, removeAttribute = E.removeAttribute;
const addEL = T.addEventListener, removeEL = T.removeEventListener;
const parentNode = g(N, "parentNode").get, firstChild = g(N, "firstChild").get, nextSibling = g(N, "nextSibling").get, nodeType = g(N, "nodeType").get;
const setText = g(N, "textContent").set, style = g(H, "style").get;
const cb = () => {};
let sink = 0;
function round() {
  const root = createElement.call(d, "div"); appendChild.call(d.body, root);
  const els = [];
  for (let i = 0; i < 64; i++) {
    const el = createElement.call(d, TAGS[i % K]);
    setAttribute.call(el, "class", "c" + (i & 7));
    setAttribute.call(el, "data-k", "v");
    setText.call(el, "t");
    addEL.call(el, "click", cb);
    appendChild.call(root, el); els.push(el);
  }
  for (let pass = 0; pass < 4; pass++) for (let i = 0; i < 64; i++) {
    const el = els[i];
    sink += getAttribute.call(el, "class").length;
    sink += parentNode.call(el) === root ? 1 : 0;
    sink += nodeType.call(firstChild.call(el));
    const n = nextSibling.call(el); if (n) sink += nodeType.call(n);
    setAttribute.call(el, "aria-x", pass & 1 ? "a" : "b");
  }
  for (let i = 0; i < 64; i += 2) { removeEL.call(els[i], "click", cb); removeChild.call(root, els[i]); insertBefore.call(root, els[i], els[i + 1]); }
  removeChild.call(d.body, root);
}
for (let r = 0; r < 30; r++) round();
const t0 = process.hrtime.bigint(); for (let r = 0; r < ROUNDS; r++) round(); const ms = Number(process.hrtime.bigint() - t0) / 1e6;
const classes = new Set(); for (let i = 0; i < K; i++) classes.add(d.createElement(TAGS[i]).constructor.name);
console.log(JSON.stringify({ rt: rtName, set: Ks, classes: classes.size, node: process.version, msPerRound: +(ms / ROUNDS).toFixed(4) }));
