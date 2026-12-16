// t731: the three near-parity microbenchmarks from packages/bench/src/microbench.ts
// (matches/closest/contains, delegated click dispatch, React table render), measured with
// setup separated from the operation, warmup, interleaved rounds and an A/A native control.
//
// Usage (from the repository root, after building native-core release + runtime dist):
//   node --expose-gc --import tsx research/microbench/near-parity.ts [--rounds=40] [--warmup=8] [--json=out.json]
//   node --import tsx research/microbench/near-parity.ts --counts   # native calls per operation
//   node --import tsx research/microbench/near-parity.ts --only=native:relations --loop=200  # for --cpu-prof
import { writeFileSync } from "node:fs";
import os from "node:os";
import { Window as HappyWindow } from "happy-dom";
import { JSDOM } from "jsdom";
import React from "react";
import { flushSync } from "react-dom";
import { createRoot } from "react-dom/client";
import { resolve } from "node:path";
import { pathToFileURL } from "node:url";

// RUNTIME_DIR picks another build of the runtime's dist (an A/B against a copy of the baseline).
const runtimeDir = process.env.RUNTIME_DIR;
const runtimeEntry = (file: string, pkg: string) =>
  runtimeDir ? pathToFileURL(resolve(runtimeDir, file)).href : pkg;
const { Window: NativeWindow } = await import(runtimeEntry("index.js", "@native-dom/runtime"));
const { getRuntimeStats, resetRuntimeStats, setRuntimeStatsEnabled } = await import(
  runtimeEntry("internal.js", "@native-dom/runtime/internal")
);

type Impl = "native" | "native-aa" | "happy-dom" | "jsdom";
type AnyWindow = any;

const args = new Map(
  process.argv.slice(2).map((arg) => {
    const [key, value = "true"] = arg.replace(/^--/, "").split("=");
    return [key, value] as const;
  })
);
const rounds = Number(args.get("rounds") ?? 40);
const warmup = Number(args.get("warmup") ?? 8);

// Same markup, loop counts and selectors as packages/bench/src/microbench.ts.
const iterations = 100;
const renderRows = 75;
const rows = Array.from(
  { length: 250 },
  (_, index) =>
    `<li class="item" data-index="${index}"><button id="b${index}">Row ${index}</button></li>`
).join("");
const html = `<main id="app"><ul>${rows}</ul></main>`;
const mixedRows = Array.from(
  { length: 250 },
  (_, index) =>
    `<li class="item ${index % 2 === 0 ? "selected" : "other"}" data-index="${index}"><button id="m${index}">Row ${index}</button></li>`
).join("");
const mixedHtml = `<main id="app"><ul>${mixedRows}</ul></main>`;

function makeWindow(impl: Impl, body = ""): AnyWindow {
  if (impl === "jsdom") {
    return new JSDOM(`<!doctype html><html><head></head><body>${body}</body></html>`).window;
  }
  if (impl === "happy-dom") {
    const window = new HappyWindow();
    if (body) window.document.body.innerHTML = body;
    return window;
  }
  return new NativeWindow(body);
}

function closeWindow(impl: Impl, window: AnyWindow): void {
  if (impl === "happy-dom") void window.happyDOM?.close?.();
  if (impl === "jsdom") window.close();
}

// ---- workloads: setup (untimed) returns the timed operation ----

/** The original loop: one button, the same four calls 20 000 times (cache-friendly). */
function relationsSame(window: AnyWindow): () => number {
  const document = window.document;
  const button = document.querySelector("#m200");
  const app = document.getElementById("app");
  const preceding = 2;
  return () => {
    let hits = 0;
    for (let index = 0; index < iterations * 200; index++) {
      if (button.matches("main > ul li.item button")) hits++;
      if (button.closest("main") === app) hits++;
      if (app.contains(button)) hits++;
      hits += (button.compareDocumentPosition(app) & preceding) !== 0 ? 1 : 0;
    }
    if (hits !== iterations * 200 * 4) throw new Error(`relations: ${hits}`);
    return iterations * 200 * 4;
  };
}

/** Same calls, cycling over the 250 buttons, as event delegation sees different targets. */
function relationsVaried(window: AnyWindow): () => number {
  const document = window.document;
  const buttons = Array.from(document.querySelectorAll("button")) as any[];
  const app = document.getElementById("app");
  const preceding = 2;
  return () => {
    let hits = 0;
    for (let index = 0; index < iterations * 200; index++) {
      const button = buttons[index % buttons.length];
      if (button.matches("main > ul li.item button")) hits++;
      if (button.closest("main") === app) hits++;
      if (app.contains(button)) hits++;
      hits += (button.compareDocumentPosition(app) & preceding) !== 0 ? 1 : 0;
    }
    if (hits !== iterations * 200 * 4) throw new Error(`relations-varied: ${hits}`);
    return iterations * 200 * 4;
  };
}

/** compareDocumentPosition of pairs where neither contains the other (sorting siblings). */
function compareUnrelated(kind: "siblings" | "cousins") {
  return (window: AnyWindow): (() => number) => {
    const document = window.document;
    const nodes = Array.from(
      document.querySelectorAll(kind === "siblings" ? "li" : "button")
    ) as any[];
    const n = iterations * 200;
    return () => {
      let hits = 0;
      for (let index = 0; index < n; index++) {
        const a = nodes[index % nodes.length];
        const b = nodes[(index + 1) % nodes.length];
        hits += a.compareDocumentPosition(b) & 6 ? 1 : 0;
      }
      if (hits !== n) throw new Error(`compare-${kind}: ${hits}`);
      return n;
    };
  };
}

// 25 nested divs, each level with a button, next to an unrelated container: deep targets.
const deepHtml = `<div id="outside"><span></span></div>${"<div>".repeat(25)}${"</div>".repeat(25)}`;
function deepTargets(window: AnyWindow) {
  const document = window.document;
  const divs = Array.from(document.querySelectorAll("div")).slice(1) as any[];
  for (const div of divs) div.prepend(document.createElement("button"));
  const buttons = Array.from(document.querySelectorAll("button")) as any[];
  // Targets 16-25 levels deep.
  return { outside: document.getElementById("outside"), divs, targets: buttons.slice(15) };
}
function deepWorkload(kind: "contains-near" | "contains-outside" | "compare-root") {
  return (window: AnyWindow): (() => number) => {
    const { outside, divs, targets } = deepTargets(window);
    const n = iterations * 200;
    return () => {
      let hits = 0;
      for (let index = 0; index < n; index++) {
        const k = index % targets.length;
        const target = targets[k];
        if (kind === "contains-near") hits += divs[k + 12].contains(target) ? 1 : 0;
        else if (kind === "contains-outside") hits += outside.contains(target) ? 0 : 1;
        else hits += target.compareDocumentPosition(divs[0]) & 8 ? 1 : 0;
      }
      if (hits !== n) throw new Error(`${kind}: ${hits}`);
      return n;
    };
  };
}

/** Each call alone on the varied targets: per-call cost by API. */
function relationsOne(kind: "matches" | "closest" | "contains" | "compare" | "contains-outside") {
  return (window: AnyWindow): (() => number) => {
    const document = window.document;
    const buttons = Array.from(document.querySelectorAll("button")) as any[];
    const app = document.getElementById("app");
    // An <li> that holds none of the buttons it is asked about (index 1 holds only m1).
    const other = document.querySelectorAll("li")[1];
    const n = iterations * 200;
    return () => {
      let hits = 0;
      for (let index = 0; index < n; index++) {
        const button = buttons[(index % (buttons.length - 2)) + 2];
        if (kind === "contains-outside") hits += other.contains(button) ? 0 : 1;
        else if (kind === "matches") hits += button.matches("main > ul li.item button") ? 1 : 0;
        else if (kind === "closest") hits += button.closest("main") === app ? 1 : 0;
        else if (kind === "contains") hits += app.contains(button) ? 1 : 0;
        else hits += button.compareDocumentPosition(app) & 2 ? 1 : 0;
      }
      if (hits !== n) throw new Error(`${kind}: ${hits}`);
      return n;
    };
  };
}

function delegatedClicks(window: AnyWindow): () => number {
  window.document.body.innerHTML = html;
  let count = 0;
  window.document.body.addEventListener("click", () => {
    count++;
  });
  const buttons = Array.from(window.document.querySelectorAll("button")) as any[];
  const MouseEvent = window.MouseEvent;
  const n = iterations * 10;
  return () => {
    count = 0;
    for (let index = 0; index < n; index++) {
      buttons[index % buttons.length].dispatchEvent(
        new MouseEvent("click", { bubbles: true, cancelable: true })
      );
    }
    if (count !== n) throw new Error(`clicks: ${count}`);
    return n;
  };
}

/** Delegation as apps write it: the listener calls closest() on event.target. */
function delegatedClicksClosest(window: AnyWindow): () => number {
  window.document.body.innerHTML = html;
  let count = 0;
  window.document.body.addEventListener("click", (event: any) => {
    if (event.target.closest("li.item")) count++;
  });
  const buttons = Array.from(window.document.querySelectorAll("button")) as any[];
  const MouseEvent = window.MouseEvent;
  const n = iterations * 10;
  return () => {
    count = 0;
    for (let index = 0; index < n; index++) {
      buttons[index % buttons.length].dispatchEvent(
        new MouseEvent("click", { bubbles: true, cancelable: true })
      );
    }
    if (count !== n) throw new Error(`clicks: ${count}`);
    return n;
  };
}

/** Event construction alone, to split dispatch from `new MouseEvent`. */
function constructEvents(window: AnyWindow): () => number {
  const MouseEvent = window.MouseEvent;
  const n = iterations * 10;
  return () => {
    let k = 0;
    for (let index = 0; index < n; index++) {
      if (new MouseEvent("click", { bubbles: true, cancelable: true }).bubbles) k++;
    }
    if (k !== n) throw new Error("construct");
    return n;
  };
}

const GLOBAL_NAMES = [
  "window",
  "document",
  "Node",
  "Element",
  "HTMLElement",
  "HTMLIFrameElement",
  "HTMLInputElement",
  "HTMLSelectElement",
  "HTMLTextAreaElement",
  "Document",
  "DocumentFragment",
  "Text",
  "Comment",
  "Event",
  "MouseEvent"
];
function installGlobals(window: AnyWindow): void {
  for (const name of GLOBAL_NAMES) {
    const value = name === "window" ? window : name === "document" ? window.document : window[name];
    if (value != null) Object.defineProperty(globalThis, name, { configurable: true, value });
  }
}

function Table(): React.ReactElement {
  return React.createElement(
    "table",
    null,
    React.createElement(
      "tbody",
      null,
      Array.from({ length: renderRows }, (_, row) =>
        React.createElement(
          "tr",
          { key: row },
          React.createElement("td", null, `Row ${row}`),
          React.createElement("td", null, React.createElement("button", null, `Edit ${row}`))
        )
      )
    )
  );
}

/** One render + unmount in a fresh window (the original does this 20 times per sample). */
function reactTable(window: AnyWindow): () => number {
  installGlobals(window);
  return () => {
    const container = window.document.createElement("div");
    window.document.body.appendChild(container);
    const root = createRoot(container);
    flushSync(() => root.render(React.createElement(Table)));
    flushSync(() => root.unmount());
    return 1;
  };
}

interface Workload {
  name: string;
  body: string;
  setup: (window: AnyWindow) => () => number;
  /** Fresh window per sample (true) or reused across samples. */
  fresh: boolean;
}

const workloads: Workload[] = [
  { name: "relations", body: mixedHtml, setup: relationsSame, fresh: true },
  { name: "relations-varied", body: mixedHtml, setup: relationsVaried, fresh: true },
  { name: "matches-varied", body: mixedHtml, setup: relationsOne("matches"), fresh: true },
  { name: "closest-varied", body: mixedHtml, setup: relationsOne("closest"), fresh: true },
  { name: "contains-varied", body: mixedHtml, setup: relationsOne("contains"), fresh: true },
  { name: "compare-varied", body: mixedHtml, setup: relationsOne("compare"), fresh: true },
  {
    name: "contains-outside",
    body: mixedHtml,
    setup: relationsOne("contains-outside"),
    fresh: true
  },
  { name: "compare-siblings", body: mixedHtml, setup: compareUnrelated("siblings"), fresh: true },
  { name: "compare-cousins", body: mixedHtml, setup: compareUnrelated("cousins"), fresh: true },
  { name: "deep-contains-near", body: deepHtml, setup: deepWorkload("contains-near"), fresh: true },
  {
    name: "deep-contains-outside",
    body: deepHtml,
    setup: deepWorkload("contains-outside"),
    fresh: true
  },
  { name: "deep-compare-root", body: deepHtml, setup: deepWorkload("compare-root"), fresh: true },
  { name: "click", body: "", setup: delegatedClicks, fresh: true },
  { name: "click-closest", body: "", setup: delegatedClicksClosest, fresh: true },
  { name: "mouseevent-construct", body: "", setup: constructEvents, fresh: true },
  { name: "react-table", body: "", setup: reactTable, fresh: true }
];

// Setup cost the original harness includes in each figure.
const setupOnly: Record<string, (impl: Impl) => void> = {
  "window+parse mixedHtml": (impl) => closeWindow(impl, makeWindow(impl, mixedHtml)),
  "empty window": (impl) => closeWindow(impl, makeWindow(impl, ""))
};

const impls: Impl[] = ["native", "native-aa", "happy-dom", "jsdom"];
const implFilter = args.get("impls")?.split(",") as Impl[] | undefined;
const activeImpls = implFilter ?? impls;
const realImpl = (impl: Impl): Impl => (impl === "native-aa" ? "native" : impl);

function sample(workload: Workload, impl: Impl): { ms: number; ops: number } {
  const window = makeWindow(realImpl(impl), workload.body);
  const op = workload.setup(window);
  const start = performance.now();
  const ops = op();
  const ms = performance.now() - start;
  closeWindow(realImpl(impl), window);
  return { ms, ops };
}

function quantile(sorted: number[], q: number): number {
  const pos = (sorted.length - 1) * q;
  const lo = Math.floor(pos);
  const hi = Math.ceil(pos);
  return sorted[lo] + (sorted[hi] - sorted[lo]) * (pos - lo);
}

function summarize(values: number[]) {
  const sorted = [...values].sort((a, b) => a - b);
  return {
    median: quantile(sorted, 0.5),
    p25: quantile(sorted, 0.25),
    p75: quantile(sorted, 0.75),
    min: sorted[0],
    n: sorted.length
  };
}

function runTimings() {
  const only = args.get("workloads")?.split(",");
  const selected = only ? workloads.filter((w) => only.includes(w.name)) : workloads;
  const samples: Record<string, Record<string, number[]>> = {};
  const opsPer: Record<string, number> = {};
  for (const w of selected) samples[w.name] = Object.fromEntries(activeImpls.map((i) => [i, []]));
  const setupSamples: Record<string, Record<string, number[]>> = {};
  for (const name of Object.keys(setupOnly))
    setupSamples[name] = Object.fromEntries(activeImpls.map((i) => [i, []]));

  let gcMs = 0;
  let wallBy: Record<string, number> = {};
  for (let round = 0; round < warmup + rounds; round++) {
    gcMs = 0;
    wallBy = {};
    // Rotate the implementation order each round so no side always runs first.
    const order = activeImpls.map((_, k) => activeImpls[(k + round) % activeImpls.length]);
    for (const w of selected) {
      for (const impl of order) {
        const g0 = performance.now();
        if (!args.has("nogc")) (globalThis as any).gc?.();
        const g1 = performance.now();
        const { ms, ops } = sample(w, impl);
        gcMs += g1 - g0;
        const key = `${w.name}:${impl}`;
        wallBy[key] = (wallBy[key] ?? 0) + performance.now() - g1;
        opsPer[w.name] = ops;
        if (round >= warmup) samples[w.name][impl].push(ms);
      }
    }
    if (args.has("progress")) {
      console.error(
        `round ${round} t=${(performance.now() / 1000).toFixed(1)}s rss=${(process.memoryUsage().rss / 1e6) | 0}MB gc=${gcMs.toFixed(0)}ms top=${Object.entries(
          wallBy
        )
          .sort((a, b) => b[1] - a[1])
          .slice(0, 3)
          .map(([k, v]) => `${k}=${v.toFixed(0)}`)
          .join(",")}`
      );
    }
    for (const [name, fn] of Object.entries(setupOnly)) {
      for (const impl of order) {
        const start = performance.now();
        fn(realImpl(impl));
        const ms = performance.now() - start;
        if (round >= warmup) setupSamples[name][impl].push(ms);
      }
    }
  }

  const report: any = {
    commit: process.env.BENCH_COMMIT ?? null,
    node: process.version,
    platform: `${process.platform}-${process.arch}`,
    cpu: os.cpus()[0]?.model,
    cpus: os.cpus().length,
    rounds,
    warmup,
    workloads: {},
    setup: {}
  };
  for (const w of selected) {
    const entry: any = { opsPerSample: opsPer[w.name] };
    for (const impl of activeImpls) {
      const s = summarize(samples[w.name][impl]);
      entry[impl] = { ...s, nsPerOp: (s.median * 1e6) / opsPer[w.name] };
    }
    // Per-round paired ratio (happy-dom time / native time); > 1 means native is faster.
    for (const other of ["happy-dom", "jsdom", "native-aa"] as Impl[]) {
      if (!activeImpls.includes(other) || !activeImpls.includes("native")) continue;
      const ratios = samples[w.name][other].map((v, k) => v / samples[w.name].native[k]);
      entry[`ratio_${other}_over_native`] = summarize(ratios);
    }
    report.workloads[w.name] = entry;
  }
  if (args.has("raw")) report.raw = samples;
  for (const name of Object.keys(setupOnly)) {
    report.setup[name] = Object.fromEntries(
      activeImpls.map((impl) => [impl, summarize(setupSamples[name][impl])])
    );
  }
  return report;
}

function printReport(report: any): void {
  console.log(
    `commit=${report.commit} node=${report.node} ${report.platform} cpu="${report.cpu}" x${report.cpus} rounds=${report.rounds} warmup=${report.warmup}`
  );
  const fmt = (v: number) => v.toFixed(3);
  for (const [name, entry] of Object.entries<any>(report.workloads)) {
    const cells = activeImpls.map(
      (impl) =>
        `${impl}=${fmt(entry[impl].median)}ms [${fmt(entry[impl].p25)}-${fmt(entry[impl].p75)}] ${entry[impl].nsPerOp.toFixed(0)}ns/op`
    );
    const ratios = ["happy-dom", "jsdom", "native-aa"]
      .filter((o) => entry[`ratio_${o}_over_native`])
      .map((o) => {
        const r = entry[`ratio_${o}_over_native`];
        return `${o}/native=${r.median.toFixed(2)}x [${r.p25.toFixed(2)}-${r.p75.toFixed(2)}]`;
      });
    console.log(
      `${name} (ops/sample=${entry.opsPerSample})\n  ${cells.join("\n  ")}\n  ${ratios.join("  ")}`
    );
  }
  for (const [name, entry] of Object.entries<any>(report.setup)) {
    console.log(
      `setup ${name}: ${activeImpls.map((impl) => `${impl}=${fmt(entry[impl].median)}ms`).join(" ")}`
    );
  }
}

/** Native calls per operation: instrumented documents count each NativeDocument call. */
function runCounts() {
  const out: Record<string, any> = {};
  for (const w of workloads) {
    // Warm once so JS-side lazy init doesn't count.
    sample(w, "native");
    resetRuntimeStats(true);
    const window = makeWindow("native", w.body);
    const op = w.setup(window);
    const setupCalls = getRuntimeStats().nativeCalls;
    resetRuntimeStats(true);
    const ops = op();
    const stats = getRuntimeStats();
    setRuntimeStatsEnabled(false);
    const total = Object.values(stats.nativeCalls).reduce((a, b) => a + b, 0);
    out[w.name] = {
      ops,
      nativeCallsTotal: total,
      nativeCallsPerOp: total / ops,
      nativeCalls: stats.nativeCalls,
      operations: stats.operations,
      wrappersCreated: stats.wrappers.created,
      setupNativeCalls: Object.values(setupCalls).reduce((a, b) => a + b, 0)
    };
    console.log(
      `${w.name}: ops=${ops} native calls=${total} (${(total / ops).toFixed(3)}/op) wrappers=${stats.wrappers.created} top=${Object.entries(
        stats.nativeCalls
      )
        .sort((a, b) => b[1] - a[1])
        .slice(0, 8)
        .map(([k, v]) => `${k}=${v}`)
        .join(",")}`
    );
  }
  return out;
}

/** Bare N-API call cost on this machine: cheap NativeDocument methods called directly. */
function runCallCost() {
  const window = makeWindow("native", mixedHtml);
  const document = window.document as any;
  const native = document._native;
  const buttons = Array.from(document.querySelectorAll("button")) as any[];
  const ids = buttons.map((b) => b._nativeId as number);
  const appId = (document.getElementById("app") as any)._nativeId as number;
  const n = 2_000_000;
  const cases: Record<string, () => number> = {
    "js loop baseline": () => {
      let k = 0;
      for (let i = 0; i < n; i++) k += ids[i % ids.length] === appId ? 1 : 0;
      return k;
    },
    "native.contains(app, button)": () => {
      let k = 0;
      for (let i = 0; i < n; i++) k += native.contains(appId, ids[i % ids.length]) ? 1 : 0;
      return k;
    },
    "native.compareDocumentPosition(button, app)": () => {
      let k = 0;
      for (let i = 0; i < n; i++) k += native.compareDocumentPosition(ids[i % ids.length], appId);
      return k;
    }
  };
  const out: Record<string, number[]> = {};
  for (let r = 0; r < 7; r++) {
    for (const [name, fn] of Object.entries(cases)) {
      const start = performance.now();
      fn();
      const ns = ((performance.now() - start) * 1e6) / n;
      (out[name] ??= []).push(ns);
    }
  }
  const result = Object.fromEntries(
    Object.entries(out).map(([k, v]) => [k, summarize(v.slice(2)).median])
  );
  for (const [k, v] of Object.entries(result)) console.log(`${k}: ${v.toFixed(1)} ns/call`);
  return result;
}

/** Repeat one workload for a CPU profile. */
function runLoop() {
  const [impl, name] = (args.get("only") ?? "native:relations").split(":") as [Impl, string];
  const w = workloads.find((x) => x.name === name)!;
  const loops = Number(args.get("loop") ?? 200);
  for (let k = 0; k < loops; k++) sample(w, impl);
}

if (args.has("counts")) {
  const counts = runCounts();
  if (args.get("json")) writeFileSync(args.get("json")!, JSON.stringify(counts, null, 2));
} else if (args.has("callcost")) {
  runCallCost();
} else if (args.has("only")) {
  runLoop();
} else {
  const report = runTimings();
  printReport(report);
  if (args.get("json")) writeFileSync(args.get("json")!, JSON.stringify(report, null, 2));
}
