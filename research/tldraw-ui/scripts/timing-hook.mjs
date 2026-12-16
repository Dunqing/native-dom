// Preload: times a few native-dom DOM entry points from the outside, outermost call only.
// NODE_OPTIONS=--import=<this file> ND_TIMING_DIR=<dir>. Writes timing-<pid>.json at exit:
// { member: [calls, totalMs, maxMs] }. Timing adds ~0.1 us per call; compare counts and means.
import { registerHooks } from "node:module";
import { writeFileSync } from "node:fs";

const dir = process.env.ND_TIMING_DIR;
const runtimeEntry = /\/@native-dom\/runtime\/dist\/index\.js$/;
const self = import.meta.url;
if (dir) {
  registerHooks({
    load(url, context, nextLoad) {
      const result = nextLoad(url, context);
      if (!runtimeEntry.test(url) || result.format !== "module") return result;
      return {
        ...result,
        source: `${result.source}\nimport { __ndTime } from ${JSON.stringify(self)};\nimport * as __ndSelf from ${JSON.stringify(url)};\n__ndTime(__ndSelf);\n`
      };
    }
  });
}

const stats = new Map();
let depth = 0;
const now = performance.now.bind(performance);
function wrap(proto, key, label, kind = "value") {
  const d = Object.getOwnPropertyDescriptor(proto, key);
  if (!d) return;
  const fn = kind === "value" ? d.value : d.set;
  if (typeof fn !== "function") return;
  const s = [0, 0, 0];
  stats.set(label, s);
  const wrapped = function (...args) {
    if (depth > 0) return fn.apply(this, args);
    depth++;
    const t = now();
    try {
      return fn.apply(this, args);
    } finally {
      const ms = now() - t;
      depth--;
      s[0]++;
      s[1] += ms;
      if (ms > s[2]) s[2] = ms;
    }
  };
  Object.defineProperty(proto, key, kind === "value" ? { ...d, value: wrapped } : { ...d, set: wrapped });
}
export function __ndTime(rt) {
  const P = (name) => rt[name]?.prototype;
  wrap(P("Element"), "setAttribute", "Element.setAttribute");
  wrap(P("Element"), "removeAttribute", "Element.removeAttribute");
  wrap(P("Document"), "createElement", "Document.createElement");
  wrap(P("Document"), "createElementNS", "Document.createElementNS");
  wrap(P("Node"), "appendChild", "Node.appendChild");
  wrap(P("Node"), "insertBefore", "Node.insertBefore");
  wrap(P("Node"), "removeChild", "Node.removeChild");
  wrap(P("HTMLElement"), "focus", "HTMLElement.focus");
  const css = P("CSSStyleDeclaration");
  for (const k of ["color", "transform", "mask", "webkitMask", "outline", "cssText"]) wrap(css, k, `style.${k}=`, "set");
  wrap(css, "setProperty", "style.setProperty");
  wrap(css, "removeProperty", "style.removeProperty");
  process.on("exit", () => {
    if (dir) writeFileSync(`${dir}/timing-${process.pid}.json`, JSON.stringify(Object.fromEntries(stats)));
  });
}
