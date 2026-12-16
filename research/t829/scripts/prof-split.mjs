// Splits CPU samples of Vitest realm workers into cost categories.
// usage: node prof-split.mjs --setup=<substr,...> <profiles...>
// A sample is "module evaluation" when its stack holds a module top-level frame: an anonymous
// function at line 0 near column 0 (vm.SourceTextModule body, CJS wrapper, Vitest's inline wrapper).
// The innermost such frame decides dep (node_modules) vs setup file vs project module.
import fs from "node:fs";
import path from "node:path";
const args = process.argv.slice(2);
const setup = (args.find((a) => a.startsWith("--setup="))?.slice(8) ?? "").split(",").filter(Boolean);
const files = args.filter((a) => !a.startsWith("--"));
const tool = /\/(vitest|vite|@vitest|@native-dom|tinypool|tinyspy|chai|@jridgewell|magic-string|es-module-lexer|birpc|pathe|tinyrainbow)\/|\/node_modules\/\.pnpm\/(vitest|vite|@vitest|@native-dom)@/;
const nd = /@native-dom|native-dom-install/;
const isInternal = (u) => !u || u.startsWith("node:") || u.startsWith("internal") ;
const loaderFns = new Set(["fetchModule", "readFileSync", "splitSourceMap", "readFile", "readBuffer", "cachedRequest", "getModuleInformation", "sendCall", "safeSendCall", "resolveId", "resolve", "fetchWarmModules"]);
const compileFns = new Set(["Script", "SourceTextModule", "createSourceTextModule", "link", "linker", "createModule", "compileFunction", "wrapCode", "createEsModule", "loadEsModule", "SyntheticModule", "store", "get"]);
const cat = new Map();
const leafOther = new Map();
let total = 0;
const add = (k, d) => cat.set(k, (cat.get(k) ?? 0) + d);
for (const f of files) {
  const p = JSON.parse(fs.readFileSync(f, "utf8"));
  const byId = new Map(p.nodes.map((n) => [n.id, n]));
  const parent = new Map();
  for (const n of p.nodes) for (const c of n.children ?? []) parent.set(c, n.id);
  const memo = new Map();
  const classify = (leafId) => {
    if (memo.has(leafId)) return memo.get(leafId);
    const stack = [];
    for (let id = leafId; id != null; id = parent.get(id)) stack.push(byId.get(id).callFrame);
    const leaf = stack[0];
    let r;
    if (leaf.functionName === "(idle)") r = "idle";
    else if (leaf.functionName === "(garbage collector)") r = "gc";
    else if (leaf.functionName === "(program)") r = "program";
    else {
      const names = stack.map((c) => c.functionName);
      const top = stack.find((c) => c.functionName === "" && c.lineNumber === 0 && c.columnNumber <= 64 && !isInternal(c.url));
      // leaf-side first frame with a URL outside Node internals
      const own = stack.find((c) => !isInternal(c.url));
      const ownName = own?.functionName ?? "";
      if (names.includes("setupVM") || names.includes("loadRealmRuntime") || names.includes("loadEnvironment")) r = "setupVM (environment)";
      else if (names.some((n) => /^(teardown|stripDisposedContext|releaseRealm|disposeRealm|closeRealm)$/.test(n))) r = "teardown";
      else if (top) {
        const u = top.url;
        const kind = nd.test(u) ? "native-dom runtime" : tool.test(u) ? "vitest runtime" : /node_modules/.test(u) ? "deps" : setup.some((s) => u.includes(s)) ? "setup files" : "project modules";
        const inLoader = own && tool.test(own.url) && !nd.test(own.url) && (loaderFns.has(own.functionName) || compileFns.has(own.functionName) || /module-runner|module-evaluator|vm\.[A-Za-z0-9_-]+\.js|index\.(C7Nn66Gy|1_nbEjJY)/.test(own.url) && own !== top);
        r = inLoader ? `eval ${kind}: loader (fetch/link/compile)` : `eval ${kind}`;
      } else if (own && tool.test(own.url) && !nd.test(own.url)) {
        r = /run\.[A-Za-z0-9_-]+\.js$/.test(own.url) ? "test runner (vitest)" : loaderFns.has(ownName) || names.some((n) => n === "fetchModule") ? "loader: fetch/read" : compileFns.has(ownName) || names.some((n) => compileFns.has(n) && n !== "get" && n !== "store") ? "loader: compile/link" : "vitest runner/rpc other";
      } else if (own && nd.test(own.url)) r = "native-dom (test time)";
      else if (own) r = /node_modules/.test(own.url) ? "deps (test time)" : "project/test code (test time)";
      else r = "node internals other";
      if (r === "node internals other" || r === "vitest runner/rpc other") {
        const k = `${r} :: ${leaf.functionName} ${path.basename(leaf.url)} <- ${stack.slice(1, 4).map((c) => c.functionName + " " + path.basename(c.url)).join(" <- ")}`;
        memo.set(leafId + ":k", k);
      }
    }
    memo.set(leafId, r);
    return r;
  };
  const dt = p.timeDeltas;
  for (let i = 0; i < p.samples.length; i++) {
    const d = (dt[i + 1] ?? dt[i]) / 1000;
    total += d;
    const c = classify(p.samples[i]);
    add(c, d);
    const k = memo.get(p.samples[i] + ":k");
    if (k) leafOther.set(k, (leafOther.get(k) ?? 0) + d);
  }
}
const busy = total - (cat.get("idle") ?? 0);
const out = { totalMs: Math.round(total), busyMs: Math.round(busy), categories: Object.fromEntries([...cat].sort((a, b) => b[1] - a[1]).map(([k, v]) => [k, { ms: Math.round(v), pctBusy: k === "idle" ? null : +(100 * v / busy).toFixed(1) }])) };
console.log(JSON.stringify(out, null, 1));
if (process.env.SHOW_OTHER) for (const [k, v] of [...leafOther].sort((a, b) => b[1] - a[1]).slice(0, 25)) console.error(v.toFixed(0).padStart(6), k.slice(0, 220));
