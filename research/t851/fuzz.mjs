// Random DOM mutations checked against a JS model of the tree.
import { Window } from "/home/user/native-dom/packages/runtime/dist/index.js";

let seed = Number(process.argv[2] ?? 1);
const steps = Number(process.argv[3] ?? 3000);
function rand() {
  seed = (seed * 1103515245 + 12345) & 0x7fffffff;
  return seed / 0x7fffffff;
}
const pick = (a) => a[Math.floor(rand() * a.length)];

const { document } = new Window();
const root = document.createElement("div");
document.body.append(root);
const model = new Map(); // node -> {parent, children[]}
const info = (n) => {
  let m = model.get(n);
  if (!m) model.set(n, (m = { parent: null, children: [] }));
  return m;
};
info(root);
const doc2 = process.env.DOC2 === "parser" ? new (document.defaultView.DOMParser)().parseFromString("<body></body>", "text/html") : document.implementation.createHTMLDocument("");
const root2 = doc2.createElement("div");
doc2.body.append(root2);
info(root2);
const roots = new Set([root, root2]);
let nodes = [root, root2];

function detach(n) {
  const m = info(n);
  if (m.parent) {
    const pc = info(m.parent).children;
    pc.splice(pc.indexOf(n), 1);
    m.parent = null;
  }
}
function isAncestor(a, b) {
  for (let c = b; c; c = info(c).parent) if (c === a) return true;
  return false;
}
function insert(parent, n, ref) {
  detach(n);
  const pc = info(parent).children;
  const at = ref ? pc.indexOf(ref) : pc.length;
  pc.splice(at, 0, n);
  info(n).parent = parent;
}
function check(step, op) {
  for (const n of nodes) {
    const m = info(n);
    const actualParent = n.parentNode === root.parentNode && n === root ? null : n.parentNode;
    if (!roots.has(n) && actualParent !== m.parent) fail(step, op, n, "parent");
    const kids = [];
    for (let c = n.firstChild; c; c = c.nextSibling) {
      kids.push(c);
      if (kids.length > 10000) fail(step, op, n, "cycle");
    }
    if (kids.length !== m.children.length || kids.some((k, i) => k !== m.children[i]))
      fail(step, op, n, "children " + kids.length + " vs " + m.children.length);
    const back = [];
    for (let c = n.lastChild; c; c = c.previousSibling) back.push(c);
    back.reverse();
    if (back.length !== kids.length || back.some((k, i) => k !== kids[i])) fail(step, op, n, "back");
    if (n.childNodes.length !== kids.length) fail(step, op, n, "childNodes.length");
  }
}
function fail(step, op, n, what) {
  console.log("FAIL seed", process.argv[2], "step", step, op, what, n.nodeName);
  process.exit(1);
}

let op;
process.on('uncaughtException', (e) => { console.log('THROW seed', process.argv[2], 'step', curStep, op, e.message); process.exit(1); });
let curStep = 0;
for (let step = 0; step < steps; step++) {
  curStep = step;
  const r = rand();
  if (r < 0.3 || nodes.length < 20) {
    op = "create";
    const d = rand() < 0.5 ? document : doc2;
    const n = rand() < 0.7 ? d.createElement(pick(["p", "span", "b", "i"])) : d.createTextNode("t");
    const parent = pick(nodes.filter((x) => x.nodeType === 1));
    nodes.push(n);
    info(n);
    if (rand() < 0.8) {
      parent.appendChild(n);
      insert(parent, n, null);
    }
  } else if (r < 0.55) {
    op = "insertBefore";
    const parent = pick(nodes.filter((x) => x.nodeType === 1));
    const n = pick(nodes);
    if (roots.has(n) || isAncestor(n, parent)) continue;
    const kids = info(parent).children;
    let ref = kids.length && rand() < 0.8 ? pick(kids) : null;
    if (ref === n) ref = info(n).parent === parent ? kids[kids.indexOf(n) + 1] ?? null : null;
    parent.insertBefore(n, ref);
    insert(parent, n, ref);
  } else if (r < 0.7) {
    op = "remove";
    const n = pick(nodes);
    if (roots.has(n)) continue;
    n.remove();
    detach(n);
  } else if (r < 0.75) {
    op = "drop";
    // Forget whole detached trees so their wrappers can be collected and their ids reused.
    const topOf = (n) => { let t = n; while (info(t).parent) t = info(t).parent; return t; };
    const keepTop = new Map();
    for (const n of nodes) { const t = topOf(n); if (!keepTop.has(t)) keepTop.set(t, roots.has(t) || rand() < 0.3); }
    nodes = nodes.filter((n) => keepTop.get(topOf(n)));
    const keep = new Set(nodes);
    for (const n of [...model.keys()]) if (!keep.has(n)) model.delete(n);
    if (globalThis.gc && rand() < 0.5) {
      globalThis.gc();
      await new Promise((r) => setTimeout(r, 0));
      globalThis.gc();
    }
  } else if (r < 0.82) {
    op = "textContent";
    const n = pick(nodes.filter((x) => x.nodeType === 1));
    if (!isAncestor(root, n) && !isAncestor(root2, n) && rand() < 0.5) continue;
    for (const c of [...info(n).children]) detach(c);
    n.textContent = rand() < 0.5 ? "" : "x";
    for (let c = n.firstChild; c; c = c.nextSibling) { nodes.push(c); insert(n, c, null); }
  } else if (r < 0.88) {
    op = "innerHTML";
    const n = pick(nodes.filter((x) => x.nodeType === 1));
    for (const c of [...info(n).children]) detach(c);
    n.innerHTML = "<i>a</i>b<span><b>c</b></span>";
    const walk = (p) => { for (let c = p.firstChild; c; c = c.nextSibling) { nodes.push(c); insert(p, c, null); walk(c); } };
    walk(n);
  } else if (r < 0.93) {
    op = "fragment";
    const parent = pick(nodes.filter((x) => x.nodeType === 1));
    const fd = rand() < 0.5 ? document : doc2;
    const f = fd.createDocumentFragment();
    const made = [];
    for (let i = 0; i < 5; i++) { const e = fd.createElement("u"); f.append(e); made.push(e); }
    const kids = info(parent).children;
    const ref = kids.length && rand() < 0.5 ? pick(kids) : null;
    parent.insertBefore(f, ref);
    for (const e of made) { nodes.push(e); insert(parent, e, ref); }
  } else {
    op = "clone";
    const n = pick(nodes.filter((x) => x.nodeType === 1));
    const c = n.cloneNode(true);
    const walk = (p) => { info(p); nodes.push(p); for (let x = p.firstChild; x; x = x.nextSibling) { insert(p, x, null); walk(x); } };
    walk(c);
    const parent = pick(nodes.filter((x) => x.nodeType === 1 && !isAncestor(c, x)));
    parent.appendChild(c);
    insert(parent, c, null);
  }
  check(step, op);
}
console.log("ok seed", process.argv[2], "nodes", nodes.length);
