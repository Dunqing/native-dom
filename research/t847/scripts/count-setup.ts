// t847: count native calls per DOM entry point (outermost entry only).
import { createRequire } from "node:module";
import { writeFileSync, appendFileSync } from "node:fs";
import { afterAll } from "vitest";
const g = globalThis as any;
const P = g.__t847 ??= (() => {
  const require = createRequire("/home/user/tri/package.json");
  const path = "/home/user/native-dom/packages/native-core/native_dom_native_core.linux-x64-gnu.node";
  const core = require(path);
  const st = { entry: "(none)", depth: 0, calls: new Map<string, number>(), natives: new Map<string, Map<string, number>>() };
  for (const [cname, cls] of Object.entries(core) as any) {
    if (typeof cls !== "function" || !cls.prototype) continue;
    const protos = [cls.prototype, cls];
    for (const proto of protos) for (const k of Object.getOwnPropertyNames(proto)) {
      const d = Object.getOwnPropertyDescriptor(proto, k)!;
      if (typeof d.value !== "function" || k === "constructor" || k === "prototype") continue;
      const orig = d.value; const name = `${cname}.${k}`;
      Object.defineProperty(proto, k, { ...d, value: function (this: any, ...a: any[]) {
        let m = st.natives.get(st.entry); if (!m) st.natives.set(st.entry, m = new Map());
        m.set(name, (m.get(name) || 0) + 1);
        return orig.apply(this, a);
      } });
    }
  }
  for (const [k, v] of Object.entries(core) as any) if (typeof v === "function" && !v.prototype) {
    // free functions
    const name = k; (core as any)[k] = function (...a: any[]) {
      let m = st.natives.get(st.entry); if (!m) st.natives.set(st.entry, m = new Map());
      m.set(name, (m.get(name) || 0) + 1); return v.apply(this, a);
    };
  }
  return st;
})();
function wrap(obj: any, k: string, label: string) {
  while (obj && !Object.prototype.hasOwnProperty.call(obj, k)) obj = Object.getPrototypeOf(obj);
  const d = obj && Object.getOwnPropertyDescriptor(obj, k); if (!d) return;
  const mk = (f: Function) => function (this: any, ...a: any[]) {
    const prev = P.entry; P.entry = label; P.calls.set(label, (P.calls.get(label) || 0) + 1);
    try { return f.apply(this, a); } finally { P.entry = prev; }
  };
  if (d.value) Object.defineProperty(obj, k, { ...d, value: mk(d.value) });
  else Object.defineProperty(obj, k, { ...d, get: d.get && mk(d.get), set: d.set && mk(d.set) });
}
const W = g;
const markups: Map<string, number> = (P as any).markups ??= new Map();
{ let o = W.DOMParser.prototype; while (!Object.prototype.hasOwnProperty.call(o, "parseFromString")) o = Object.getPrototypeOf(o);
  const orig = o.parseFromString; if (!orig.__t847) { const f = function (this: any, m: string, t: string) { const k = t + "|" + m; markups.set(k, (markups.get(k) || 0) + 1); return orig.call(this, m, t); }; (f as any).__t847 = 1; o.parseFromString = f; } }
const targets: [any, string[]][] = [
  [W.Node.prototype, ["appendChild", "insertBefore", "removeChild", "replaceChild", "isEqualNode", "textContent", "parentNode", "firstChild", "nextSibling", "childNodes", "contains"]],
  [W.Element.prototype, ["getClientRects", "getBoundingClientRect", "setAttribute", "setAttributeNS", "removeAttributeNS", "removeAttribute", "getAttribute", "remove", "querySelectorAll", "querySelector", "innerHTML", "children", "clientHeight", "clientWidth", "scrollHeight", "scrollTop", "scrollLeft", "assignedSlot", "classList", "matches", "closest", "append", "insertAdjacentElement"]],
  [W.HTMLElement.prototype, ["focus", "blur", "offsetParent", "offsetWidth", "offsetHeight", "style"]],
  [W.Document.prototype, ["createElement", "createElementNS", "createTextNode", "createDocumentFragment", "body", "createRange", "getSelection", "activeElement"]],
  [W.DOMParser.prototype, ["parseFromString"]],
  [W.DOMImplementation.prototype, ["createHTMLDocument"]],
  [W.Range.prototype, ["getClientRects", "getBoundingClientRect", "setStart", "setEnd"]],
  [W.EventTarget.prototype, ["dispatchEvent", "addEventListener", "removeEventListener"]],
  [W.CSSStyleDeclaration?.prototype ?? {}, ["getPropertyValue", "setProperty"]],
  [W.ResizeObserver.prototype, ["observe"]],
  [W, ["getComputedStyle"]],
];
for (const [o, ks] of targets) for (const k of ks) wrap(o, k, `${o === W ? "window" : o.constructor?.name}.${k}`);
afterAll(() => {
  const out = { calls: Object.fromEntries(P.calls), natives: Object.fromEntries([...P.natives].map(([k, m]) => [k, Object.fromEntries(m)])) };
  writeFileSync(`/home/user/runs/count/${process.pid}-${Date.now()}.json`, JSON.stringify(out)); writeFileSync(`/home/user/runs/count/markups-${process.pid}-${Date.now()}.txt`, JSON.stringify([...markups].map(([k,v])=>[k.slice(0,60),k.length,v]))); markups.clear();
  P.calls = new Map(); P.natives = new Map();
});
