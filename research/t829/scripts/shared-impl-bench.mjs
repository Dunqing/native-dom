// t829: option B's key risk. Shared implementation code stays warm across realms, but if it touches
// per-realm objects, each realm's objects have their own hidden classes, so its inline caches see a
// new shape per realm and go megamorphic. Three ways to run the same element-like workload, each
// in 30 fresh realms in turn:
//   realm        today: implementation and wrappers defined per realm (cold every realm)
//   shared-wrap  implementation defined once in the worker, working on the realm's wrapper objects
//   shared-impl  implementation defined once in the worker, working on worker-created impl objects;
//                the realm defines only a thin wrapper class that forwards to it
// usage: node shared-impl-bench.mjs <variant> [realms=30]
import vm from "node:vm";

const variant = process.argv[2];
const realms = Number(process.argv[3] ?? 30);

// The implementation: attribute map, class list, a version counter, a style map, an event path walk.
const implSource = `({
  makeImpl(tag, parent) { return { tag, parent, attrs: new Map(), classes: new Set(), style: new Map(), version: 0, listeners: [] }; },
  setAttr(n, k, v) { n.attrs.set(k, String(v)); n.version++; if (k === "class") { n.classes = new Set(String(v).split(" ").filter(Boolean)); } },
  getAttr(n, k) { const v = n.attrs.get(k); return v === undefined ? null : v; },
  toggle(n, c) { if (n.classes.has(c)) n.classes.delete(c); else n.classes.add(c); n.version++; return n.classes.has(c); },
  setStyle(n, p, v) { n.style.set(p.toLowerCase(), v.trim()); n.version++; },
  cssText(n) { let s = ""; for (const [k, v] of n.style) s += k + ": " + v + "; "; return s; },
  path(n) { const p = []; for (let x = n; x; x = x.parent) p.push(x); return p; },
  listen(n, f) { n.listeners.push(f); },
  dispatch(n, ev) { let c = 0; for (const x of this.path(n)) for (const f of x.listeners) { f(ev); c++; } return c; }
})`;

// Per-realm wrapper class over an impl object (shared-impl, and realm where the impl is also per realm).
const wrapperSource = `(impl) => class El {
  #n;
  constructor(tag, parent) { this.#n = impl.makeImpl(tag, parent ? parent.#n : null); }
  setAttribute(k, v) { impl.setAttr(this.#n, k, v); }
  getAttribute(k) { return impl.getAttr(this.#n, k); }
  toggle(c) { return impl.toggle(this.#n, c); }
  setStyle(p, v) { impl.setStyle(this.#n, p, v); }
  get cssText() { return impl.cssText(this.#n); }
  addEventListener(f) { impl.listen(this.#n, f); }
  dispatch(ev) { return impl.dispatch(this.#n, ev); }
}`;

// shared-wrap: the per-realm class keeps state on itself; the worker's functions read it directly.
const wrapStateSource = `class El {
  constructor(tag, parent) { this.tag = tag; this.parent = parent ?? null; this.attrs = new Map(); this.classes = new Set(); this.style = new Map(); this.version = 0; this.listeners = []; }
}`;
const sharedOnWrappers = vm.runInThisContext(`({
  setAttr(n, k, v) { n.attrs.set(k, String(v)); n.version++; if (k === "class") { n.classes = new Set(String(v).split(" ").filter(Boolean)); } },
  getAttr(n, k) { const v = n.attrs.get(k); return v === undefined ? null : v; },
  toggle(n, c) { if (n.classes.has(c)) n.classes.delete(c); else n.classes.add(c); n.version++; return n.classes.has(c); },
  setStyle(n, p, v) { n.style.set(p.toLowerCase(), v.trim()); n.version++; },
  cssText(n) { let s = ""; for (const [k, v] of n.style) s += k + ": " + v + "; "; return s; },
  path(n) { const p = []; for (let x = n; x; x = x.parent) p.push(x); return p; },
  dispatch(n, ev) { let c = 0; for (const x of this.path(n)) for (const f of x.listeners) { f(ev); c++; } return c; }
})`);

// The test-like workload, compiled once and run in each realm (as Vitest shares compiled scripts).
const workload = new vm.Script(`(function (api) {
  let total = 0;
  const root = api.make("div", null);
  api.listen(root, () => { total++; });
  for (let i = 0; i < 1500; i++) {
    const el = api.make("li", root);
    api.listen(el, () => { total++; });
    api.setAttr(el, "class", "item item-" + (i % 7));
    api.setAttr(el, "data-index", i);
    api.setAttr(el, "aria-selected", i % 3 === 0 ? "true" : "false");
    if (api.getAttr(el, "aria-selected") === "true") total++;
    api.toggle(el, "active");
    api.setStyle(el, "Width", " " + (50 + i) + "px ");
    api.setStyle(el, "Padding", "4px");
    total += api.cssText(el).length;
    total += api.dispatch(el, { type: "click" });
  }
  return total;
})`, { filename: "workload.js" });

const sharedImpl = vm.runInThisContext(implSource);
const times = [];
for (let r = 0; r < realms; r++) {
  const context = vm.createContext({});
  let api;
  if (variant === "realm") {
    const impl = vm.runInContext(implSource, context);
    const El = vm.runInContext(wrapperSource, context)(impl);
    api = vm.runInContext(`(El) => ({ make: (t, p) => new El(t, p), listen: (n, f) => n.addEventListener(f), setAttr: (n, k, v) => n.setAttribute(k, v), getAttr: (n, k) => n.getAttribute(k), toggle: (n, c) => n.toggle(c), setStyle: (n, p, v) => n.setStyle(p, v), cssText: (n) => n.cssText, dispatch: (n, e) => n.dispatch(e) })`, context)(El);
  } else if (variant === "shared-impl") {
    const El = vm.runInContext(wrapperSource, context)(sharedImpl);
    api = vm.runInContext(`(El) => ({ make: (t, p) => new El(t, p), listen: (n, f) => n.addEventListener(f), setAttr: (n, k, v) => n.setAttribute(k, v), getAttr: (n, k) => n.getAttribute(k), toggle: (n, c) => n.toggle(c), setStyle: (n, p, v) => n.setStyle(p, v), cssText: (n) => n.cssText, dispatch: (n, e) => n.dispatch(e) })`, context)(El);
  } else if (variant === "shared-wrap") {
    const El = vm.runInContext(wrapStateSource + "; El", context);
    const s = sharedOnWrappers;
    api = vm.runInContext(`(El, s) => ({ make: (t, p) => new El(t, p), listen: (n, f) => n.listeners.push(f), setAttr: (n, k, v) => s.setAttr(n, k, v), getAttr: (n, k) => s.getAttr(n, k), toggle: (n, c) => s.toggle(n, c), setStyle: (n, p, v) => s.setStyle(n, p, v), cssText: (n) => s.cssText(n), dispatch: (n, e) => s.dispatch(n, e) })`, context)(El, s);
  } else throw new Error("variant");
  const fn = workload.runInContext(context);
  const t0 = performance.now();
  fn(api);
  times.push(performance.now() - t0);
}
const med = (a) => (a.length ? [...a].sort((x, y) => x - y)[a.length >> 1] : NaN);
console.log(JSON.stringify({ variant, first: +times[0].toFixed(2), realms2to5: +med(times.slice(1, 5)).toFixed(2), realms10to30: +med(times.slice(9)).toFixed(2), times: times.map((t) => +t.toFixed(2)) }));
