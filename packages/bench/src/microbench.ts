import { appendFileSync, mkdirSync } from "node:fs";
import { dirname } from "node:path";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { Window as HappyWindow } from "happy-dom";
import { JSDOM } from "jsdom";
import React from "react";
import { flushSync } from "react-dom";
import { createRoot } from "react-dom/client";
import { Window as NativeWindow } from "@native-dom/runtime";
import {
  getRuntimeStats,
  resetRuntimeStats,
  setRuntimeStatsEnabled,
  type RuntimeStatsSnapshot
} from "@native-dom/runtime/internal";
import { bench, type BenchResult } from "./index.js";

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
const iterations = 100;
const mutationIterations = 20;
const renderRows = 75;
const defaultHistoryFile = fileURLToPath(
  new URL("../../../benchmarks/history/microbench.jsonl", import.meta.url)
);

interface MicrobenchRun {
  commit: string | null;
  config: {
    iterations: number;
    mutationIterations: number;
    renderRows: number;
  };
  kind: "microbench";
  label?: string;
  node: string;
  platform: string;
  arch: string;
  results: BenchResult[];
  profiles?: Record<string, RuntimeStatsSnapshot>;
  timestamp: string;
}

type BenchWindow = Window & typeof globalThis;

const options = parseArguments(process.argv.slice(2));

function withGlobals<T>(window: BenchWindow, run: () => T, restore = true): T {
  const previous = new Map<string, unknown>();
  for (const name of [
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
  ]) {
    previous.set(name, Reflect.get(globalThis, name));
    const value =
      name === "window"
        ? window
        : name === "document"
          ? window.document
          : (Reflect.get(window, name) ?? Reflect.get(window.document.defaultView ?? window, name));
    if (value != null) {
      Object.defineProperty(globalThis, name, {
        configurable: true,
        value
      });
    }
  }

  try {
    return run();
  } finally {
    if (restore) {
      for (const [name, value] of previous) {
        if (value === undefined) {
          Reflect.deleteProperty(globalThis, name);
        } else {
          Object.defineProperty(globalThis, name, {
            configurable: true,
            value
          });
        }
      }
    }
  }
}

function appendLoop(document: Document): void {
  const list = document.createElement("ul");
  for (let index = 0; index < 250; index++) {
    const item = document.createElement("li");
    item.className = "item";
    item.textContent = `Row ${index}`;
    list.appendChild(item);
  }
  document.body.appendChild(list);
}

function appendFragmentLoop(document: Document): void {
  const fragment = document.createDocumentFragment();
  for (let index = 0; index < 250; index++) {
    const item = document.createElement("li");
    item.className = "item";
    item.textContent = `Row ${index}`;
    fragment.appendChild(item);
  }
  document.body.appendChild(fragment);
}

function insertAdjacentHtmlLoop(document: Document): void {
  const list = document.createElement("ul");
  document.body.appendChild(list);
  for (let index = 0; index < 250; index++) {
    list.insertAdjacentHTML(
      "beforeend",
      `<li class="item" data-index="${index}"><button>Row ${index}</button></li>`
    );
  }
}

function replaceOuterHtmlLoop(document: Document): void {
  const host = document.createElement("main");
  host.innerHTML = '<section id="target"></section>';
  document.body.appendChild(host);
  for (let index = 0; index < 100; index++) {
    const target = document.getElementById("target");
    if (!target) {
      throw new Error("missing outerHTML replacement target");
    }
    target.outerHTML = `<section id="target"><span>${index}</span><button>Save</button></section>`;
  }
}

function readTextContentAfterMutation(document: Document): void {
  const marker = document.createTextNode("");
  document.body.appendChild(marker);
  let totalLength = 0;
  for (let index = 0; index < iterations; index++) {
    marker.nodeValue = `tick ${index}`;
    totalLength += document.body.textContent.length;
  }
  if (totalLength < 0) {
    throw new Error("unreachable");
  }
}

function queryAfterClassMutation(document: Document): void {
  const marker = document.createElement("div");
  document.body.appendChild(marker);
  let totalLength = 0;
  for (let index = 0; index < iterations; index++) {
    marker.className = index % 2 === 0 ? "item" : "other";
    totalLength += document.querySelectorAll(".item").length;
  }
  if (totalLength < 0) {
    throw new Error("unreachable");
  }
}

function readClassCollections(document: Document): void {
  let totalLength = 0;
  for (let index = 0; index < iterations * 20; index++) {
    totalLength += document.getElementsByClassName(
      index % 2 === 0 ? "item selected" : "item"
    ).length;
  }
  if (totalLength < 0) {
    throw new Error("unreachable");
  }
}

function readRelationHelpers(document: Document): void {
  const button = document.querySelector("#m200");
  const app = document.getElementById("app");
  if (!button || !app) {
    throw new Error("missing benchmark nodes");
  }

  const preceding = document.defaultView?.Node.DOCUMENT_POSITION_PRECEDING ?? 2;
  let hits = 0;
  for (let index = 0; index < iterations * 200; index++) {
    if (button.matches("main > ul li.item button")) {
      hits++;
    }
    if (button.closest("main") === app) {
      hits++;
    }
    if (app.contains(button)) {
      hits++;
    }
    hits += (button.compareDocumentPosition(app) & preceding) !== 0 ? 1 : 0;
  }
  if (hits !== iterations * 200 * 4) {
    throw new Error(`unexpected relation helper result: ${hits}`);
  }
}

function dispatchDelegatedClicks(window: BenchWindow): void {
  window.document.body.innerHTML = html;
  let count = 0;
  window.document.body.addEventListener("click", () => {
    count++;
  });
  const buttons = Array.from(window.document.querySelectorAll("button"));
  for (let index = 0; index < iterations * 10; index++) {
    buttons[index % buttons.length].dispatchEvent(
      new window.MouseEvent("click", { bubbles: true, cancelable: true })
    );
  }
  if (count !== iterations * 10) {
    throw new Error(`expected ${iterations * 10} clicks, received ${count}`);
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

function renderReactTable(window: BenchWindow): void {
  withGlobals(
    window,
    () => {
      const container = window.document.createElement("div");
      window.document.body.appendChild(container);
      const root = createRoot(container);
      flushSync(() => {
        root.render(React.createElement(Table));
      });
      flushSync(() => {
        root.unmount();
      });
    },
    false
  );
}

const results: BenchResult[] = [
  bench("native parse + serialize body", () => {
    for (let i = 0; i < iterations; i++) {
      const window = new NativeWindow(html);
      window.document.body.innerHTML;
    }
  }),
  bench("happy-dom parse + serialize body", () => {
    for (let i = 0; i < iterations; i++) {
      const window = new HappyWindow();
      window.document.body.innerHTML = html;
      window.document.body.innerHTML;
    }
  }),
  bench("jsdom parse + serialize body", () => {
    for (let i = 0; i < iterations; i++) {
      const dom = new JSDOM(html);
      dom.window.document.body.innerHTML;
    }
  }),
  bench("native querySelectorAll .item warm/no mutation", () => {
    const window = new NativeWindow(html);
    for (let i = 0; i < iterations; i++) {
      window.document.querySelectorAll(".item").length;
    }
  }),
  bench("happy-dom querySelectorAll .item warm/no mutation", () => {
    const window = new HappyWindow();
    window.document.body.innerHTML = html;
    for (let i = 0; i < iterations; i++) {
      window.document.querySelectorAll(".item").length;
    }
  }),
  bench("jsdom querySelectorAll .item warm/no mutation", () => {
    const dom = new JSDOM(html);
    for (let i = 0; i < iterations; i++) {
      dom.window.document.querySelectorAll(".item").length;
    }
  }),
  bench("native querySelectorAll .item after class mutation", () => {
    queryAfterClassMutation(new NativeWindow(html).document as unknown as Document);
  }),
  bench("happy-dom querySelectorAll .item after class mutation", () => {
    const window = new HappyWindow();
    window.document.body.innerHTML = html;
    queryAfterClassMutation(window.document as unknown as Document);
  }),
  bench("jsdom querySelectorAll .item after class mutation", () => {
    queryAfterClassMutation(new JSDOM(html).window.document);
  }),
  bench("native querySelector button first match", () => {
    const window = new NativeWindow(html);
    for (let i = 0; i < iterations * 100; i++) {
      window.document.querySelector("button");
    }
  }),
  bench("happy-dom querySelector button first match", () => {
    const window = new HappyWindow();
    window.document.body.innerHTML = html;
    for (let i = 0; i < iterations * 100; i++) {
      window.document.querySelector("button");
    }
  }),
  bench("jsdom querySelector button first match", () => {
    const dom = new JSDOM(html);
    for (let i = 0; i < iterations * 100; i++) {
      dom.window.document.querySelector("button");
    }
  }),
  bench("native getElementsByClassName mixed tokens", () => {
    readClassCollections(new NativeWindow(mixedHtml).document as unknown as Document);
  }),
  bench("happy-dom getElementsByClassName mixed tokens", () => {
    const window = new HappyWindow();
    window.document.body.innerHTML = mixedHtml;
    readClassCollections(window.document as unknown as Document);
  }),
  bench("jsdom getElementsByClassName mixed tokens", () => {
    readClassCollections(new JSDOM(mixedHtml).window.document);
  }),
  bench("native matches closest contains relations", () => {
    readRelationHelpers(new NativeWindow(mixedHtml).document as unknown as Document);
  }),
  bench("happy-dom matches closest contains relations", () => {
    const window = new HappyWindow();
    window.document.body.innerHTML = mixedHtml;
    readRelationHelpers(window.document as unknown as Document);
  }),
  bench("jsdom matches closest contains relations", () => {
    readRelationHelpers(new JSDOM(mixedHtml).window.document);
  }),
  bench("native append 250 li", () => {
    for (let i = 0; i < mutationIterations; i++) {
      appendLoop(new NativeWindow().document as unknown as Document);
    }
  }),
  bench("happy-dom append 250 li", () => {
    for (let i = 0; i < mutationIterations; i++) {
      appendLoop(new HappyWindow().document as unknown as Document);
    }
  }),
  bench("jsdom append 250 li", () => {
    for (let i = 0; i < mutationIterations; i++) {
      appendLoop(new JSDOM("").window.document);
    }
  }),
  bench("native append DocumentFragment with 250 li", () => {
    for (let i = 0; i < mutationIterations; i++) {
      appendFragmentLoop(new NativeWindow().document as unknown as Document);
    }
  }),
  bench("happy-dom append DocumentFragment with 250 li", () => {
    for (let i = 0; i < mutationIterations; i++) {
      appendFragmentLoop(new HappyWindow().document as unknown as Document);
    }
  }),
  bench("jsdom append DocumentFragment with 250 li", () => {
    for (let i = 0; i < mutationIterations; i++) {
      appendFragmentLoop(new JSDOM("").window.document);
    }
  }),
  bench("native insertAdjacentHTML beforeend 250 li", () => {
    for (let i = 0; i < mutationIterations; i++) {
      insertAdjacentHtmlLoop(new NativeWindow().document as unknown as Document);
    }
  }),
  bench("happy-dom insertAdjacentHTML beforeend 250 li", () => {
    for (let i = 0; i < mutationIterations; i++) {
      insertAdjacentHtmlLoop(new HappyWindow().document as unknown as Document);
    }
  }),
  bench("jsdom insertAdjacentHTML beforeend 250 li", () => {
    for (let i = 0; i < mutationIterations; i++) {
      insertAdjacentHtmlLoop(new JSDOM("").window.document);
    }
  }),
  bench("native outerHTML replace 100", () => {
    for (let i = 0; i < mutationIterations; i++) {
      replaceOuterHtmlLoop(new NativeWindow().document as unknown as Document);
    }
  }),
  bench("happy-dom outerHTML replace 100", () => {
    for (let i = 0; i < mutationIterations; i++) {
      replaceOuterHtmlLoop(new HappyWindow().document as unknown as Document);
    }
  }),
  bench("jsdom outerHTML replace 100", () => {
    for (let i = 0; i < mutationIterations; i++) {
      replaceOuterHtmlLoop(new JSDOM("").window.document);
    }
  }),
  bench("native innerHTML set", () => {
    const window = new NativeWindow();
    for (let i = 0; i < iterations; i++) {
      window.document.body.innerHTML = html;
    }
  }),
  bench("happy-dom innerHTML set", () => {
    const window = new HappyWindow();
    for (let i = 0; i < iterations; i++) {
      window.document.body.innerHTML = html;
    }
  }),
  bench("jsdom innerHTML set", () => {
    const dom = new JSDOM("");
    for (let i = 0; i < iterations; i++) {
      dom.window.document.body.innerHTML = html;
    }
  }),
  bench("native textContent read warm/no mutation", () => {
    const window = new NativeWindow(html);
    for (let i = 0; i < iterations * 20; i++) {
      window.document.body.textContent;
    }
  }),
  bench("happy-dom textContent read warm/no mutation", () => {
    const window = new HappyWindow();
    window.document.body.innerHTML = html;
    for (let i = 0; i < iterations * 20; i++) {
      window.document.body.textContent;
    }
  }),
  bench("jsdom textContent read warm/no mutation", () => {
    const dom = new JSDOM(html);
    for (let i = 0; i < iterations * 20; i++) {
      dom.window.document.body.textContent;
    }
  }),
  bench("native textContent read after text mutation", () => {
    readTextContentAfterMutation(new NativeWindow(html).document as unknown as Document);
  }),
  bench("happy-dom textContent read after text mutation", () => {
    const window = new HappyWindow();
    window.document.body.innerHTML = html;
    readTextContentAfterMutation(window.document as unknown as Document);
  }),
  bench("jsdom textContent read after text mutation", () => {
    readTextContentAfterMutation(new JSDOM(html).window.document);
  }),
  bench("native delegated click dispatch", () => {
    dispatchDelegatedClicks(new NativeWindow() as unknown as BenchWindow);
  }),
  bench("happy-dom delegated click dispatch", () => {
    dispatchDelegatedClicks(new HappyWindow() as unknown as BenchWindow);
  }),
  bench("jsdom delegated click dispatch", () => {
    dispatchDelegatedClicks(new JSDOM("").window as unknown as BenchWindow);
  }),
  bench("native React table render", () => {
    for (let i = 0; i < mutationIterations; i++) {
      renderReactTable(new NativeWindow() as unknown as BenchWindow);
    }
  }),
  bench("happy-dom React table render", () => {
    for (let i = 0; i < mutationIterations; i++) {
      renderReactTable(new HappyWindow() as unknown as BenchWindow);
    }
  }),
  bench("jsdom React table render", () => {
    for (let i = 0; i < mutationIterations; i++) {
      renderReactTable(new JSDOM("").window as unknown as BenchWindow);
    }
  })
];

const profiles = {
  nativeReactTableRender: profileNativeReactTable()
};
const run = createMicrobenchRun(results, profiles);

if (options.history) {
  appendHistory(options.historyFile ?? defaultHistoryFile, run);
}

if (options.json) {
  console.log(JSON.stringify(run, null, 2));
} else {
  for (const result of results) {
    console.log(`${result.name}: ${result.milliseconds.toFixed(2)}ms`);
  }
  printRuntimeProfile("native React table render", profiles.nativeReactTableRender);
  if (options.history) {
    console.log(`history appended: ${options.historyFile ?? defaultHistoryFile}`);
  }
}

function profileNativeReactTable(): RuntimeStatsSnapshot {
  resetRuntimeStats(true);
  try {
    for (let i = 0; i < mutationIterations; i++) {
      renderReactTable(new NativeWindow() as unknown as BenchWindow);
    }
    return getRuntimeStats();
  } finally {
    setRuntimeStatsEnabled(false);
  }
}

function printRuntimeProfile(name: string, profile: RuntimeStatsSnapshot): void {
  console.log(`${name} runtime profile:`);
  console.log(
    `  wrappers: created=${profile.wrappers.created} cacheHits=${profile.wrappers.cacheHits} documentHits=${profile.wrappers.documentHits}`
  );
  console.log(`  wrapper kinds: ${formatCounters(profile.wrappers.byKind, 8)}`);
  console.log(`  operations: ${formatCounters(profile.operations, 12)}`);
  console.log(`  native calls: ${formatCounters(profile.nativeCalls, 16)}`);
}

function formatCounters(counts: Record<string, number>, limit: number): string {
  const entries = Object.entries(counts).sort((left, right) => right[1] - left[1]);
  if (entries.length === 0) {
    return "-";
  }
  return entries
    .slice(0, limit)
    .map(([name, count]) => `${name}=${count}`)
    .join(", ");
}

function createMicrobenchRun(
  runResults: BenchResult[],
  runProfiles?: Record<string, RuntimeStatsSnapshot>
): MicrobenchRun {
  return {
    kind: "microbench",
    timestamp: new Date().toISOString(),
    label: options.label,
    commit: currentGitCommit(),
    node: process.version,
    platform: process.platform,
    arch: process.arch,
    config: {
      iterations,
      mutationIterations,
      renderRows
    },
    results: runResults,
    profiles: runProfiles
  };
}

function appendHistory(file: string, runResult: MicrobenchRun): void {
  mkdirSync(dirname(file), { recursive: true });
  appendFileSync(file, `${JSON.stringify(runResult)}\n`, "utf8");
}

function currentGitCommit(): string | null {
  const result = spawnSync("git", ["rev-parse", "--short", "HEAD"], {
    cwd: fileURLToPath(new URL("../../..", import.meta.url)),
    encoding: "utf8"
  });
  return result.status === 0 ? result.stdout.trim() : null;
}

function parseArguments(args: string[]): {
  history: boolean;
  historyFile?: string;
  json: boolean;
  label?: string;
} {
  const parsed: {
    history: boolean;
    historyFile?: string;
    json: boolean;
    label?: string;
  } = {
    history: false,
    json: false
  };

  for (const arg of args) {
    if (arg === "--") {
      continue;
    }
    if (arg === "--json") {
      parsed.json = true;
      continue;
    }
    if (arg === "--history") {
      parsed.history = true;
      continue;
    }
    const [name, value] = splitOption(arg);
    switch (name) {
      case "--history-file":
        parsed.history = true;
        parsed.historyFile = value;
        break;
      case "--label":
        parsed.label = value;
        break;
      default:
        throw new Error(`Unknown argument: ${arg}`);
    }
  }

  return parsed;
}

function splitOption(arg: string): [string, string] {
  const separator = arg.indexOf("=");
  return separator === -1 ? [arg, ""] : [arg.slice(0, separator), arg.slice(separator + 1)];
}
