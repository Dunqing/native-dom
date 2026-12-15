// Lists, per function of dist/index.script.js, the V8-relevant patterns it contains, joined with
// the t664 profile weights (frames-*.txt), so hazards can be ranked by real-suite self time.
// Usage: node fnscan.mjs <dist/index.script.js> <frames-*.txt...>
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
const require = createRequire("/home/user/native-dom/packages/runtime/package.json");
const vp = await import(require.resolve("vite-plus")); const parseSync = vp.parseSync ?? vp.default?.parseSync;
const [file, ...frames] = process.argv.slice(2);
const src = readFileSync(file, "latin1");
const { program } = parseSync("index.script.js", src, { sourceType: "script" });
const lineStarts = [0]; for (let i = 0; i < src.length; i++) if (src.charCodeAt(i) === 10) lineStarts.push(i + 1);
const lineOf = (pos) => { let lo = 0, hi = lineStarts.length - 1; while (lo < hi) { const m = (lo + hi + 1) >> 1; if (lineStarts[m] <= pos) lo = m; else hi = m - 1; } return lo + 1; };
// profile weights by line: frames files list "<ms> <pct> <name> @...index.script.js:<line>" (18eb7a8 build lines),
// so match by function name instead of line.
const weight = new Map();
for (const f of frames) {
  const suite = f.replace(/.*frames-|\.txt$/g, "");
  for (const l of readFileSync(f, "utf8").split("\n")) {
    const m = l.match(/^\s*(\d+) ms\s+([\d.]+)%\s+(\S+) @native-dom\/runtime/); if (!m) continue;
    const e = weight.get(m[3]) ?? {}; e[suite] = Math.max(e[suite] ?? 0, +m[2]); weight.set(m[3], e);
  }
}
const fns = [];
function nameOf(node, parent) {
  if (node.id?.name) return node.id.name;
  if (parent && (parent.type === "MethodDefinition" || parent.type === "Property" || parent.type === "PropertyDefinition")) {
    const k = parent.key; const n = k.type === "PrivateIdentifier" ? "#" + k.name : k.name ?? k.value ?? "[computed]";
    return (parent.kind === "get" ? "get " : parent.kind === "set" ? "set " : "") + n;
  }
  if (parent?.type === "VariableDeclarator") return parent.id.name;
  return "(anon)";
}
function walk(node, parent, fn, loopDepth) {
  if (!node || typeof node.type !== "string") return;
  const isFn = /Function/.test(node.type) && node.type !== "FunctionBody";
  if (isFn) {
    const f = { name: nameOf(node, parent), line: lineOf(node.start), hits: {} };
    if (node.params?.some?.((p) => p.type === "RestElement") || node.params?.rest) f.hits.rest = 1;
    if (fn && loopDepth > 0) fn.hits["closureInLoop"] = (fn.hits["closureInLoop"] ?? 0) + 1;
    fns.push(f); fn = f; loopDepth = 0;
  }
  const hit = (k) => { if (fn) fn.hits[k] = (fn.hits[k] ?? 0) + 1; };
  switch (node.type) {
    case "Identifier": if (node.name === "arguments") hit("arguments"); break;
    case "SpreadElement": hit(parent?.type === "CallExpression" || parent?.type === "NewExpression" ? "spreadCall" : "spreadLiteral"); break;
    case "UnaryExpression": if (node.operator === "delete") hit("delete"); break;
    case "TryStatement": hit(node.finalizer ? "tryFinally" : "tryCatch"); break;
    case "ForInStatement": hit("forIn"); break;
    case "Super": if (parent?.type === "MemberExpression") hit("superProp"); break;
    case "NewExpression": if (node.callee.name === "Proxy") hit("newProxy"); break;
    case "CallExpression": {
      const c = node.callee;
      if (c.type === "MemberExpression" && !c.computed) {
        if (c.property.name === "apply" || c.property.name === "call" && false) hit(".apply");
        if (c.property.name === "bind") hit(".bind");
        if (c.object.name === "Reflect") hit("Reflect." + c.property.name);
        if (c.object.name === "Object" && c.property.name === "defineProperty") hit("defineProperty");
      }
      break;
    }
  }
  const loop = /^(For|ForIn|ForOf|While|DoWhile)Statement$/.test(node.type);
  for (const key of Object.keys(node)) {
    if (key === "type" || key === "start" || key === "end") continue;
    const v = node[key];
    if (Array.isArray(v)) for (const c of v) walk(c, node, fn, loop ? loopDepth + 1 : loopDepth);
    else if (v && typeof v === "object") walk(v, node, fn, loop ? loopDepth + 1 : loopDepth);
  }
}
walk(program, null, null, 0);
const out = fns.filter((f) => Object.keys(f.hits).length).map((f) => ({ ...f, w: weight.get(f.name) ?? null }));
out.sort((a, b) => Math.max(0, ...Object.values(b.w ?? {})) - Math.max(0, ...Object.values(a.w ?? {})));
for (const f of out) console.log(`${String(f.line).padStart(6)} ${f.name.padEnd(36)} ${JSON.stringify(f.hits)} ${f.w ? JSON.stringify(f.w) : ""}`);
