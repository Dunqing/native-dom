// t835: splits CPU samples of Vitest worker processes into module-loading steps.
// usage: node prof-steps.mjs [--setup=<substr,...>] [--json] <profile files or dirs...>
// Each sample's stack is walked from the leaf toward the root. The first frame that
// belongs to a loader step (compile, resolve, read, fetch/RPC, link) decides the step;
// if a module top-level frame (an anonymous function at line 0: an ES module body,
// the CommonJS wrapper or Vitest's inline wrapper) comes first, the sample is that
// module's evaluation, split by where the module lives. Samples with neither go to
// lifecycle buckets (environment, tests, teardown) found anywhere on the stack.
import fs from "node:fs";
import path from "node:path";

const args = process.argv.slice(2);
const setup = (args.find((a) => a.startsWith("--setup="))?.slice(8) ?? "").split(",").filter(Boolean);
const asJson = args.includes("--json");
const inputs = args.filter((a) => !a.startsWith("--"));
// In a --cpu-prof directory the harness's exit preload marks Vitest workers with
// <pid>.vitest-worker; then only those processes' profiles count.
const files = inputs.flatMap((p) => {
  if (!fs.statSync(p).isDirectory()) return [p];
  const all = fs.readdirSync(p);
  const workers = new Set(all.filter((f) => f.endsWith(".vitest-worker")).map((f) => f.split(".")[0]));
  return all
    .filter((f) => f.endsWith(".cpuprofile"))
    // forks: marked worker processes; threads (no markers): worker threads, not main threads
    .filter((f) => {
      const m = f.match(/^CPU\.\d+\.\d+\.(\d+)\.(\d+)\./);
      if (!m) return true;
      return workers.size ? workers.has(m[1]) : m[2] !== "0";
    })
    .map((f) => path.join(p, f));
});

const tool = /\/(vitest|vite|@vitest|tinypool|tinyspy|chai|@jridgewell|magic-string|es-module-lexer|birpc|pathe|tinyrainbow|tinyglobby|std-env|expect-type|obug)\/|\/node_modules\/\.pnpm\/(vitest|vite|@vitest)@/;
const nd = /@native-dom|native-dom-install/;
const happy = /\/happy-dom\/|\/@happy-dom\//;
const internal = (u) => !u || u.startsWith("node:") || u.startsWith("internal");

// [step, test(frame)] in priority order for a single frame
const stepOf = (c) => {
  const f = c.functionName;
  const u = c.url;
  if (/^node:internal\/vm(\/module)?$/.test(u) && /^(Module|SourceTextModule|SyntheticModule|link|evaluate|instantiate|compileFunction)$/.test(f)) return f === "link" || f === "instantiate" ? "link (vm modules)" : f === "evaluate" ? null : "compile (vm: inlined modules, vm-pool externals)";
  if (u === "node:vm" && /^(Script|runInThisContext|runInContext|compileFunction|SourceTextModule|createScript)$/.test(f)) return "compile (vm: inlined modules, vm-pool externals)";
  if (/node:internal\/modules\/cjs\/loader/.test(u) && /^(wrapSafe|compileFunctionForCJSLoader)$/.test(f)) return "compile (Node CJS)";
  if (/node:internal\/modules\/esm\/(translators|utils|loader)/.test(u) && /compileSourceTextModule|ModuleWrap|createCJSModuleWrap|compileSourceTextModuleWithCompileCache/.test(f)) return "compile (Node ESM)";
  if (/node:internal\/modules\/esm\/module_job/.test(u) && /^(link|_link|instantiate|_instantiate|syncLink)$/.test(f)) return "link (Node ESM)";
  if (/node:internal\/modules\/esm\/(resolve|package_config|get_format)|node:internal\/modules\/package_json_reader/.test(u)) return "resolve (Node ESM)";
  if (/node:internal\/modules\/cjs\/loader/.test(u) && /resolve|findPath|_findPath|tryPackage|tryExtensions|tryFile|toRealPath|stat|_nodeModulePaths|lookupPaths|_resolveLookupPaths|trySelf|resolveExports/i.test(f)) return "resolve (Node CJS)";
  if (/node:internal\/modules\/esm\/load/.test(u) || (/node:internal\/modules\/cjs\/loader/.test(u) && /^(Module\._extensions\.\.js|Module\._extensions\.\.json|loadSource|getMaybeCachedSource)$/.test(f))) return "read";
  if (/node:internal\/child_process\/serialization|node:internal\/child_process$|node:v8$/.test(u) && /serialize|deserialize|parseChannelMessages|writeChannelMessage|readMessage|writeHeader|_write|handleMessage/i.test(f)) return "rpc";
  if (tool.test(u) && !nd.test(u)) {
    if (/^(sendCall|_call|onMessage|_onMessage|createBirpc|invoke|resolveFunctionResult|post)$/.test(f)) return "rpc";
    if (/^(readCached|splitSourceMap|readFileSync|fetchWarmModules|readWarmModules|getCachedVitestImport)$/.test(f)) return "read";
    if (/^(resolveId|resolve|getDependencyMockByUrl|resolveMocks|normalizeModuleId|resolveMockPath)$/.test(f)) return "resolve (Vitest runner)";
    if (/^(getVmInlineScript|_runInlinedModule|runInlinedModule|runExternalModule|wrapCode|createRequire|_createCJSGlobals|interopModule|shouldInterop|convertIdToImportUrl)$/.test(f)) return "runner glue";
    if (/^(cachedRequest|_cachedRequest|cachedModule|directRequest|fetchModule|import|getModuleInformation|processImport|ensureModule)$/.test(f)) return "runner glue";
  }
  return null;
};

const isTop = (c) => c.functionName === "" && c.lineNumber === 0 && c.columnNumber <= 64 && !internal(c.url);
const kindOf = (u) =>
  nd.test(u) ? "native-dom" : happy.test(u) ? "happy-dom" : tool.test(u) ? "vitest" : setup.some((s) => u.includes(s)) ? "setup files" : /node_modules/.test(u) ? "deps" : "project";

const lifecycle = (stack) => {
  const names = stack.map((c) => c.functionName);
  if (stack.some((c) => /t835Prof/.test(c.url))) return "profiler";
  if (names.some((n) => /^(setupVM|loadEnvironment|setupBaseEnvironment|setupEnvironment|loadRealmRuntime|withEnv)$/.test(n))) return "environment";
  if (names.some((n) => /^(teardown|stripDisposedContext|releaseRealm|disposeRealm|closeRealm|teardownEnvironment)$/.test(n))) return "teardown";
  if (names.some((n) => /^(runTest|runSuite|runFiles|callSuiteHook|startTests|collectTests|runBaseTests|runVmTests)$/.test(n))) return "tests";
  // test code resumed from timers, microtasks or events (no runner frame on the stack)
  if (stack.some((c) => !internal(c.url) && !tool.test(c.url))) return "tests";
  return "other";
};

const cat = new Map();
const otherAgg = new Map();
const add = (k, d) => cat.set(k, (cat.get(k) ?? 0) + d);
let total = 0;
let startBusy = 0; // busy samples before the first environment-setup sample: Node bootstrap and Vitest's worker runtime
for (const f of files) {
  let p;
  try {
    p = JSON.parse(fs.readFileSync(f, "utf8"));
  } catch {
    console.error(`unreadable ${f}`);
    continue;
  }
  const byId = new Map(p.nodes.map((n) => [n.id, n]));
  const parent = new Map();
  for (const n of p.nodes) for (const c of n.children ?? []) parent.set(c, n.id);
  const memo = new Map();
  const otherStacks = new Map();
  const classify = (leafId) => {
    let r = memo.get(leafId);
    if (r) return r;
    const stack = [];
    for (let id = leafId; id != null; id = parent.get(id)) stack.push(byId.get(id).callFrame);
    const leaf = stack[0].functionName;
    if (leaf === "(idle)") r = "idle";
    else if (leaf === "(garbage collector)") r = "gc";
    else if (leaf === "(program)") r = "program";
    else {
      for (const c of stack) {
        const s = stepOf(c);
        if (s) {
          r = `load: ${s}`;
          break;
        }
        if (isTop(c)) {
          r = `eval: ${kindOf(c.url)}`;
          break;
        }
      }
      if (!r) r = lifecycle(stack);
      // test-time code outside any module body: split DOM library vs rest
      if (r === "tests") {
        const own = stack.find((c) => !internal(c.url));
        if (own && nd.test(own.url)) r = "tests: native-dom";
        else if (own && happy.test(own.url)) r = "tests: happy-dom";
      }
    }
    if (process.env.SHOW_OTHER && r === process.env.SHOW_OTHER) otherStacks.set(leafId, stack.slice(0, 7).map((c) => `${c.functionName}@${path.basename(c.url)}:${c.lineNumber}`).join(" < "));
    memo.set(leafId, r);
    envMemo.set(leafId, stack.some((c) => /^(setupVM|loadEnvironment|setupBaseEnvironment|setupEnvironment|loadRealmRuntime)$/.test(c.functionName)));
    return r;
  };
  const envMemo = new Map();
  let seenEnv = false;
  const dt = p.timeDeltas;
  for (let i = 0; i < p.samples.length; i++) {
    const d = (dt[i + 1] ?? dt[i]) / 1000;
    total += d;
    const c = classify(p.samples[i]);
    const os = otherStacks.get(p.samples[i]);
    if (os) otherAgg.set(os, (otherAgg.get(os) ?? 0) + d);
    if (!seenEnv && envMemo.get(p.samples[i])) seenEnv = true;
    // samples before the first environment-setup sample are the worker's start
    // (Node bootstrap, Vitest's worker runtime); kept apart from the per-file steps
    if (!seenEnv && c !== "idle") {
      startBusy += d;
      add(`start: ${c}`, d);
    } else add(c, d);
  }
}
const busy = total - (cat.get("idle") ?? 0) - (cat.get("profiler") ?? 0);
// CPU each process spent before the in-process profiler started (t835Prof start.json)
let preCpu = 0, starts = 0;
// worker threads (w-<pid>-<tid>-start.json with tid > 0) report process-wide CPU, so only processes count
for (const p of inputs) if (fs.statSync(p).isDirectory()) for (const f of fs.readdirSync(p)) if (f.endsWith("-start.json") && !/^w-\d+-[1-9]\d*-start\.json$/.test(f)) {
  const j = JSON.parse(fs.readFileSync(path.join(p, f), "utf8"));
  preCpu += (j.cpu.user + j.cpu.system) / 1000; starts++;
}
const loading = [...cat].filter(([k]) => k.startsWith("load:") || k.startsWith("eval:")).reduce((a, [, v]) => a + v, 0);
const out = {
  profiles: files.length,
  totalMs: Math.round(total),
  busyMs: Math.round(busy),
  preProfileCpuMs: Math.round(preCpu),
  preProfileCpuPctOfAll: +((100 * preCpu) / (busy + preCpu)).toFixed(1),
  workerStartMs: Math.round(startBusy),
  workerStartPctBusy: +((100 * startBusy) / busy).toFixed(1),
  loadingPctBusy: +((100 * loading) / busy).toFixed(1),
  categories: Object.fromEntries(
    [...cat].sort((a, b) => b[1] - a[1]).map(([k, v]) => [k, { ms: Math.round(v), pctBusy: k === "idle" ? null : +((100 * v) / busy).toFixed(1) }]),
  ),
};
if (asJson) console.log(JSON.stringify(out));
else console.log(JSON.stringify(out, null, 1));
if (process.env.SHOW_OTHER) for (const [k, v] of [...otherAgg].sort((a, b) => b[1] - a[1]).slice(0, 25)) console.error(v.toFixed(0).padStart(7), k.slice(0, 260));
