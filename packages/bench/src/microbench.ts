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
import { bench, type BenchResult } from "./index.js";

const rows = Array.from(
  { length: 250 },
  (_, index) => `<li class="item" data-index="${index}"><button id="b${index}">Row ${index}</button></li>`
).join("");
const html = `<main id="app"><ul>${rows}</ul></main>`;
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
          : Reflect.get(window, name) ?? Reflect.get(window.document.defaultView ?? window, name);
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
  withGlobals(window, () => {
    const container = window.document.createElement("div");
    window.document.body.appendChild(container);
    const root = createRoot(container);
    flushSync(() => {
      root.render(React.createElement(Table));
    });
    flushSync(() => {
      root.unmount();
    });
  }, false);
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

const run = createMicrobenchRun(results);

if (options.history) {
  appendHistory(options.historyFile ?? defaultHistoryFile, run);
}

if (options.json) {
  console.log(JSON.stringify(run, null, 2));
} else {
  for (const result of results) {
    console.log(`${result.name}: ${result.milliseconds.toFixed(2)}ms`);
  }
  if (options.history) {
    console.log(`history appended: ${options.historyFile ?? defaultHistoryFile}`);
  }
}

function createMicrobenchRun(runResults: BenchResult[]): MicrobenchRun {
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
    results: runResults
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
