// t829 warm-up experiment: does each realm run native-dom's DOM code cold?
// Runs one fixed, test-like DOM workload under three modes and times each run:
//   realm   a fresh realm per run (runtime factory + new Window), as realmPool does per file
//   window  one realm, a fresh Window per run (classes shared, as happy-dom shares them)
//   same    one realm and one Window, the workload repeated (fully warm)
// The workload script is compiled once and run in each context, as Vitest shares compiled
// scripts. Realms are built like @native-dom/vitest's createRealmContext (t778 factory-bench).
// Usage: node --expose-gc --no-compilation-cache warmup-bench.mjs <runtime dist> <mode> <runs> [reps]
//   reps: workload repetitions inside each run (default 1); per-rep times are reported.
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import vm from "node:vm";
import inspector from "node:inspector";
import { writeFileSync } from "node:fs";
// PROF=<file>: CPU profile of the whole process (50 µs), written at the end.
const prof = process.env.PROF && new inspector.Session();
if (prof) { prof.connect(); prof.post("Profiler.enable"); prof.post("Profiler.setSamplingInterval", { interval: 50 }); prof.post("Profiler.start"); }

const [dist, mode, runsArg, repsArg] = process.argv.slice(2);
const runs = Number(runsArg ?? 30);
const reps = Number(repsArg ?? 1);
const filename = join(dist, "index.script.js");
const runtime = new vm.Script(readFileSync(filename, "latin1"), { filename });
const url = pathToFileURL(filename).href;
const values = new Map();
const realmSharedData = Object.freeze({
  data(key, compute) {
    if (!values.has(key)) values.set(key, JSON.parse(JSON.stringify(compute())));
    return values.get(key);
  }
});
const sharedKey = Symbol.for("native-dom.realm-shared-data");
const special = new Set(["GLOBAL", "root", "global", "Buffer", "ArrayBuffer", "Uint8Array"]);
const hostGlobals = Object.entries(Object.getOwnPropertyDescriptors(globalThis)).filter(([k]) => !special.has(k));
function realmContext() {
  const context = vm.createContext(vm.constants.DONT_CONTEXTIFY);
  for (const [k, d] of hostGlobals) {
    if (Object.hasOwn(context, k)) continue;
    if (!d.configurable) { Object.defineProperty(context, k, d); continue; }
    Object.defineProperty(context, k, {
      configurable: true, enumerable: d.enumerable,
      get() { const v = Reflect.get(globalThis, k); Object.defineProperty(context, k, { configurable: true, enumerable: d.enumerable, value: v, writable: true }); return v; },
      set(v) { Object.defineProperty(context, k, { configurable: true, enumerable: d.enumerable, value: v, writable: true }); }
    });
  }
  context.global = context;
  context.Buffer = Buffer; context.ArrayBuffer = ArrayBuffer; context.Uint8Array = Uint8Array;
  return context;
}
function newRealm() {
  const context = realmContext();
  Object.defineProperty(context, Symbol.for("native-dom.realm"), { value: true });
  Object.defineProperty(context, sharedKey, { configurable: true, value: realmSharedData });
  const out = runtime.runInContext(context)(createRequire, url);
  delete context[sharedKey];
  const Window = out.find((v) => typeof v === "function" && v.name === "Window");
  // WL=host: the workload function is made once in the main context and stays warm, so only
  // native-dom's own code starts cold in each realm.
  const workload = process.env.WL === "host" ? (hostWorkload ??= workloadScript.runInThisContext()) : workloadScript.runInContext(context);
  return { context, Window, workload };
}

// A component-test-like workload: build a tree from markup and by hand, attributes, classes,
// inline styles, computed style, layout reads, listeners and dispatch, selectors, mutation, removal.
const workloadScript = new vm.Script(`(function (window) {
  const document = window.document;
  const root = document.createElement("div");
  root.id = "app";
  document.body.appendChild(root);
  const style = document.createElement("style");
  style.textContent = ".item { padding: 4px; margin: 2px; display: block } .item.active { color: red; font-weight: bold } ul > li:nth-child(2n) { background: #eee }";
  document.head.appendChild(style);
  let clicks = 0;
  for (let n = 0; n < 4; n++) {
    root.innerHTML = '<form><label for="f' + n + '">Name</label><input id="f' + n + '" name="name" value="x"><select><option>a</option><option selected>b</option></select><button type="button">Go</button></form>';
    const list = document.createElement("ul");
    for (let i = 0; i < 40; i++) {
      const li = document.createElement("li");
      li.className = "item";
      li.setAttribute("data-index", String(i));
      li.setAttribute("aria-selected", i % 3 === 0 ? "true" : "false");
      li.textContent = "Item " + i;
      li.style.width = (50 + i) + "px";
      li.addEventListener("click", (e) => { clicks++; e.currentTarget.classList.toggle("active"); });
      list.appendChild(li);
    }
    root.appendChild(list);
    for (const li of root.querySelectorAll('li[aria-selected="true"]')) li.dispatchEvent(new window.MouseEvent("click", { bubbles: true }));
    const input = root.querySelector("input");
    input.focus();
    input.value = "hello";
    input.dispatchEvent(new window.Event("input", { bubbles: true }));
    let sum = 0;
    for (const li of root.querySelectorAll("li.item")) {
      sum += parseFloat(window.getComputedStyle(li).paddingTop) || 0;
      sum += li.getBoundingClientRect().width;
      if (li.matches(".active")) sum++;
      if (li.closest("ul") !== list) throw new Error("closest");
    }
    root.querySelector("button").click();
    list.remove();
  }
  root.remove();
  style.remove();
  return clicks;
})`, { filename: "workload.js" });

let hostWorkload;
const times = []; // [run][rep] ms
const setupMs = [];
const keep = [];
let shared, win;
for (let r = 0; r < runs; r++) {
  const s0 = performance.now();
  if (mode === "realm" || !shared) shared = newRealm();
  if (mode !== "same" || !win) { win?.close?.(); win = new shared.Window({ url: "http://localhost/" }); }
  setupMs.push(performance.now() - s0);
  const row = [];
  for (let k = 0; k < reps; k++) {
    const t0 = performance.now();
    const clicks = shared.workload(win);
    row.push(performance.now() - t0);
    if (clicks !== 56) throw new Error("unexpected clicks " + clicks);
  }
  times.push(row);
  if (mode === "realm") { keep.push(shared.context); if (keep.length > 3) keep.shift(); }
  if (r % 10 === 9) globalThis.gc?.();
}
if (prof) prof.post("Profiler.stop", (e, r) => writeFileSync(process.env.PROF, JSON.stringify(r.profile)));
console.log(JSON.stringify({ node: process.version, mode, wl: process.env.WL ?? "realm", runs, reps, setupMs: setupMs.map((x) => +x.toFixed(2)), times: times.map((row) => row.map((x) => +x.toFixed(2))) }));
