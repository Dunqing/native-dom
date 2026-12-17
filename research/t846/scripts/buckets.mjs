// usage: node buckets.mjs <dir>  -- worker CPU split into the t843 buckets
import fs from "node:fs";
const dir = process.argv[2];
const LAYOUT = /layout|stylo|Rects|RectsOf|flushPending|hitTest|FromPoint|computedStyle|getBoundingClientRect|getClientRects|offset(Width|Height|Top|Left)|scroll(Width|Height|Top|Left)|client(Width|Height)|restyle|syncStyle|syncLayout/i;
function grp(cf) {
  const u = cf.url;
  if (!u) return cf.functionName.startsWith("(") ? cf.functionName : "native";
  if (u.includes("@native-dom/runtime")) return "rt";
  if (u.includes("@native-dom/vitest")) return "ndv";
  if (u.includes("@vitest/browser") || u.includes("ivya")) return "vb";
  if (u.match(/node_modules\/(vitest|@vitest\/|chai|tinyspy|loupe|tinyrainbow|@jridgewell|magic-string)/)) return "vitest";
  if (u.includes("node_modules/vite/") || u.includes("rolldown")) return "vite";
  if (u.startsWith("node:")) return "node";
  return "user";
}
const tot = new Map(); let all = 0;
const add = (k, t) => { tot.set(k, (tot.get(k) || 0) + t); all += t; };
for (const f of fs.readdirSync(dir).filter(f => f.endsWith(".cpuprofile"))) {
  const p = JSON.parse(fs.readFileSync(`${dir}/${f}`)); if (p.nodes.length < (+process.env.MINNODES || 5000)) continue;
  const nodes = new Map(p.nodes.map(n => [n.id, n])); const parent = new Map();
  for (const n of p.nodes) for (const c of n.children || []) parent.set(c, n.id);
  const memo = new Map();
  const classify = (id) => {
    if (memo.has(id)) return memo.get(id);
    const stack = []; for (let c = id; c !== undefined; c = parent.get(c)) stack.push(nodes.get(c).callFrame);
    const leaf = stack[0]; const g = grp(leaf); const names = stack.map(s => s.functionName);
    const has = (re) => stack.some(s => re.test(s.functionName));
    const hasGrp = (x) => stack.some(s => grp(s) === x);
    let k;
    if (g === "(idle)") k = "idle (waiting: timers, polls, RPC)";
    else if (g === "(garbage collector)") k = "GC";
    else if (g === "(program)") k = "V8 (program)";
    else if (names.includes("calledFromUndici")) k = "env: undici guard on Event/EventTarget/File";
    else if (has(/^randomFillSync$|^getRandomValues$/) && stack.some(s => s.url.includes("random") || s.url.includes("webcrypto"))) k = "crypto.getRandomValues (Node)";
    else if (g === "vite" || (g === "node" && /module|loader|resolve|package_json|esm|cjs|vm/.test(leaf.url)) || (g === "native" && /Module|Stat|PackageScope|read|open|lstat|fstat|close|ContextifyScript|createCachedData|dlopen|link|getNamespace/.test(leaf.functionName)) || (g === "vitest" && /module-evaluator|module-runner|execute|client/.test(leaf.url))) k = "module loading/compile";
    else if (g === "rt") k = (LAYOUT.test(leaf.functionName) ? "style/layout (native + glue)" : "DOM runtime JS") + (hasGrp("ndv") ? " [provider]" : hasGrp("vb") ? " [locators]" : "");
    else if (g === "ndv") k = "provider: actionability/locate/input";
    else if (g === "vb") k = "vitest browser client + ivya";
    else if (g === "vitest") k = "vitest runner/expect";
    else if (g === "native" || g === "node") k = "node/native other: " + leaf.functionName;
    else k = "test + library code";
    memo.set(id, k); return k;
  };
  p.samples.forEach((id, i) => add(classify(id), p.timeDeltas[i] || 0));
}
console.log("worker CPU ms", (all / 1000).toFixed(0));
const rows = [...tot].sort((a, b) => b[1] - a[1]);
const merged = new Map(); for (const [k, t] of rows) { const kk = k.startsWith("node/native other") ? "node/native other" : k; merged.set(kk, (merged.get(kk) || 0) + t); }
for (const [k, t] of [...merged].sort((a, b) => b[1] - a[1])) console.log((t / 1000).toFixed(1).padStart(8), (100 * t / all).toFixed(1).padStart(5) + "%", k);
if (process.argv[3]) for (const [k, t] of rows.filter(r => r[0].startsWith("node/native")).slice(0, 10)) console.log("   ", (t / 1000).toFixed(2), k);
