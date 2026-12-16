// Runs one WPT testharness.js test file in a fresh child process and sends
// its results. The test's markup becomes a DOM window whose properties are
// installed on the worker's global, as Vitest environments do, and the
// test's scripts run in that global in document order.
import { readFileSync, existsSync } from "node:fs";
import { dirname, join } from "node:path";
import { setTimeout as nextTask } from "node:timers/promises";
import { runInThisContext } from "node:vm";
import { populateGlobal } from "vitest/runtime";
import { installWindowGlobals } from "@native-dom/vitest/internal";

export interface WorkerInput {
  wptRoot: string;
  file: string;
  dom: "native-dom" | "jsdom" | "happy-dom";
  /**
   * The longest a file may run. testharness.js's own timeout (10 s, or 60 s
   * with a long timeout meta) ends it first when it is shorter.
   */
  timeoutMs: number;
  /**
   * The longest a file with a long timeout meta may run, never less than
   * `timeoutMs`. testharness.js's 60 s ends it first when it is shorter.
   */
  longTimeoutMs: number;
}

/** The worker's first message: how long it gives the file before the runner's own timeout. */
export interface WorkerBudget {
  budgetMs: number;
}

/** testharness.js's own timeouts (`settings.harness_timeout`). */
const harnessTimeouts = { normal: 10_000, long: 60_000 };

/**
 * How long the runner waits past testharness.js's timeout, or past
 * `timeoutMs` (`longTimeoutMs` for a long file) when that is shorter. The
 * harness reports a timeout itself, naming each unfinished subtest; the
 * runner's timeout stops a file whose harness never completes, such as one
 * with `explicit_timeout`, and a long file past `longTimeoutMs`, and names the
 * unfinished subtests too.
 */
const runnerGraceMs = 2_000;

export interface SubtestResult {
  name: string;
  status: string;
  message?: string;
}

export interface FileResult {
  file: string;
  harness: string;
  message?: string;
  subtests: SubtestResult[];
  durationMs: number;
}

const input = JSON.parse(process.env.WPT_WORKER_INPUT!) as WorkerInput;
// Captured before the window's globals replace it.
const hostQueueMicrotask = globalThis.queueMicrotask;
const statusNames = ["PASS", "FAIL", "TIMEOUT", "NOTRUN", "PRECONDITION_FAILED"];
const harnessNames = ["OK", "ERROR", "TIMEOUT", "PRECONDITION_FAILED"];
const harnessTimeoutStatus = harnessNames.indexOf("TIMEOUT");
const start = performance.now();
let posted = false;

function post(result: Omit<FileResult, "file" | "durationMs">): void {
  if (posted) {
    return;
  }
  posted = true;
  process.send!({ ...result, file: input.file, durationMs: performance.now() - start });
}

// Errors that escape a script reach testharness.js the way a browser
// delivers them: as an error event on the window, which it reports as a
// harness error.
process.on("uncaughtException", (error) => reportError(error));
process.on("unhandledRejection", (reason) => {
  window.dispatchEvent(
    new (window as unknown as { Event: typeof Event }).Event("unhandledrejection")
  );
  reportError(reason);
});

function reportError(error: unknown): void {
  const view = window as unknown as {
    ErrorEvent?: typeof ErrorEvent;
    Event: typeof Event;
    dispatchEvent(event: Event): boolean;
  };
  const init = { error, message: error instanceof Error ? error.message : String(error) };
  const event = view.ErrorEvent
    ? new view.ErrorEvent("error", init)
    : Object.assign(new view.Event("error"), init);
  view.dispatchEvent(event);
}

// Serve static images and the custom element helper's XHR document from
// the WPT checkout. Other requests still go through the host fetch.
const wptOrigin = "http://web-platform.test:8000/";
const imageExtension = /\.(png|jpe?g|gif|webp|svg|bmp|ico|avif)$/i;
const hostFetch = globalThis.fetch;
globalThis.fetch = (resource: RequestInfo | URL, init?: RequestInit): Promise<Response> => {
  const href = resource instanceof Request ? resource.url : String(resource);
  const path = href.startsWith(wptOrigin) ? new URL(href).pathname.slice(1) : "";
  const html =
    path === "custom-elements/resources/empty-html-document.html" &&
    (init?.method ?? (resource instanceof Request ? resource.method : "GET")) === "GET";
  if (html || imageExtension.test(path)) {
    const file = join(input.wptRoot, decodeURIComponent(path));
    return Promise.resolve(
      existsSync(file)
        ? new Response(readFileSync(file), html ? { headers: { "Content-Type": "text/html" } } : {})
        : new Response(null, { status: 404 })
    );
  }
  return hostFetch(resource, init);
};

const isScriptTest = /\.(any|window)\.js$/.test(input.file);
const testPath = join(input.wptRoot, input.file);
const url = `http://web-platform.test:8000/${input.file.replace(/\.(any|window)\.js$/, ".$1.html")}`;
const markup = isScriptTest
  ? scriptTestMarkup(readFileSync(testPath, "utf8"))
  : readFileSync(testPath, "utf8");

const window = await createWindow(markup, url);
const global = globalThis as unknown as Record<string, unknown>;
if (input.dom === "native-dom") {
  // The globals native-dom's Vitest environment installs, such as getSelection.
  installWindowGlobals(globalThis, window as never);
} else {
  populateGlobal(globalThis, window, { bindFunctions: true });
}
// testharness.js exposes test(), assert_*() and friends on `self`; keep them
// on the global the test scripts run in.
global.self = globalThis;

// testharness.js gives a file its long timeout when the first timeout meta says so.
const timeoutMeta = window.document.querySelector('meta[name="timeout"]');
const longTimeout = timeoutMeta?.getAttribute("content") === "long";
const harnessTimeoutMs = longTimeout ? harnessTimeouts.long : harnessTimeouts.normal;
const runnerTimeoutMs = longTimeout
  ? Math.max(input.timeoutMs, input.longTimeoutMs)
  : input.timeoutMs;
const budgetMs = Math.min(harnessTimeoutMs, runnerTimeoutMs) + runnerGraceMs;
process.send!({ budgetMs } satisfies WorkerBudget);
const timer = setTimeout(
  () =>
    post({ harness: "TIMEOUT", message: "runner timeout", subtests: timedOut("runner timeout") }),
  budgetMs
);

interface HarnessTest {
  name: string;
  status: number;
  message?: string | null;
}
const results: SubtestResult[] = [];
// Every test the harness registered, and those that reported a result.
const registered = new Set<HarnessTest>();
const reported = new Set<HarnessTest>();
/**
 * The reported results, then each registered test that never finished, as
 * TIMEOUT, as Chromium's WPT baselines list a timed-out file's subtests.
 */
function timedOut(message: string): SubtestResult[] {
  const unfinished = [...registered].filter((test) => !reported.has(test));
  return [
    ...results,
    ...unfinished.map((test) => ({ name: test.name, status: "TIMEOUT", message }))
  ];
}

const document = window.document as Document;
const scripts = [...document.querySelectorAll("script")] as HTMLScriptElement[];
for (const script of scripts) {
  const src = script.getAttribute("src");
  if (src?.endsWith("/testharnessreport.js")) {
    hookHarness();
    continue;
  }
  const code = src ? loadScript(src) : (script.textContent ?? "");
  if (code === undefined) {
    continue;
  }
  try {
    runInThisContext(code, { filename: src ?? `${input.file}#inline` });
  } catch (error) {
    // Before testharness.js has loaded, nothing would report the error.
    if (typeof global.add_completion_callback !== "function") {
      clearTimeout(timer);
      post({ harness: "ERROR", message: String(error), subtests: [] });
    } else {
      reportError(error);
    }
  }
  // A browser runs a microtask checkpoint after each script.
  await microtaskCheckpoint();
  if (
    src?.endsWith("/testharness.js") &&
    !scripts.some((s) => s.getAttribute("src")?.endsWith("/testharnessreport.js"))
  ) {
    hookHarness();
  }
}

// Chromium fires DOMContentLoaded as parsing finishes, after the last
// script's microtasks, and load from a later task. The events stay
// untrusted: the runtime has no public way to mark an event trusted.
document.dispatchEvent(
  new (window as unknown as { Event: typeof Event }).Event("DOMContentLoaded", { bubbles: true })
);
// Images delay the load event, as in browsers. happy-dom never completes an image, and
// jsdom loads none here, so only native-dom waits.
// Without pending images the load event follows at once, as before.
const pendingImages =
  input.dom === "native-dom"
    ? [...document.images].filter((image) => !(image as HTMLImageElement).complete)
    : [];
if (pendingImages.length > 0) {
  await Promise.all(
    pendingImages.map(
      (image) =>
        new Promise((resolve) => {
          image.addEventListener("load", resolve, { once: true });
          image.addEventListener("error", resolve, { once: true });
        })
    )
  );
}
// Style elements queue their load event on a zero-delay host timeout while
// the page is parsed, so it runs before this one.
await nextTask(0);
window.dispatchEvent(new (window as unknown as { Event: typeof Event }).Event("load"));

/**
 * Resolves once the microtasks queued so far, and those they queue, have run.
 * Node runs its tick queue only once the microtask queue is empty.
 */
function microtaskCheckpoint(): Promise<void> {
  return new Promise((resolve) => hostQueueMicrotask(() => process.nextTick(resolve)));
}

function hookHarness(): void {
  const addResult = global.add_result_callback as
    | ((cb: (test: HarnessTest) => void) => void)
    | undefined;
  const addCompletion = global.add_completion_callback as
    | ((cb: (tests: HarnessTest[], status: { status: number; message?: string }) => void) => void)
    | undefined;
  const addTestState = global.add_test_state_callback as
    | ((cb: (test: HarnessTest) => void) => void)
    | undefined;
  if (!addResult || !addCompletion) {
    return;
  }
  addTestState?.((test) => registered.add(test));
  addResult((test) => {
    reported.add(test);
    results.push({
      name: test.name,
      status: statusNames[test.status] ?? String(test.status),
      ...(test.message ? { message: String(test.message).slice(0, 300) } : {})
    });
  });
  addCompletion((tests, status) => {
    clearTimeout(timer);
    // A harness timeout completes its unfinished tests without a result.
    for (const test of tests) registered.add(test);
    post({
      harness: harnessNames[status.status] ?? String(status.status),
      ...(status.message ? { message: String(status.message).slice(0, 300) } : {}),
      subtests: status.status === harnessTimeoutStatus ? timedOut("Test timed out") : results
    });
  });
}

function loadScript(src: string): string | undefined {
  const path = src.startsWith("/") ? join(input.wptRoot, src) : join(dirname(testPath), src);
  const clean = path.split("?")[0];
  if (!existsSync(clean)) {
    reportError(new Error(`missing script ${src}`));
    return undefined;
  }
  return readFileSync(clean, "utf8");
}

// .any.js and .window.js tests: the WPT server wraps them in a page that
// loads testharness.js and the scripts named in META comments.
function scriptTestMarkup(source: string): string {
  const scripts = [...source.matchAll(/^\/\/\s*META:\s*script=(.+)$/gm)].map((match) =>
    match[1].trim()
  );
  const title = /^\/\/\s*META:\s*title=(.+)$/m.exec(source)?.[1] ?? "";
  const long = /^\/\/\s*META:\s*timeout=long\s*$/m.test(source);
  return [
    "<!doctype html>",
    ...(long ? ['<meta name="timeout" content="long">'] : []),
    `<title>${title}</title>`,
    '<script src="/resources/testharness.js"></script>',
    '<script src="/resources/testharnessreport.js"></script>',
    ...scripts.map((src) => `<script src="${src}"></script>`),
    `<div id=log></div>`,
    `<script src="${input.file.split("/").pop()}"></script>`
  ].join("\n");
}

async function createWindow(html: string, href: string): Promise<Window> {
  if (input.dom === "happy-dom") {
    const { Window: HappyWindow } = await import("happy-dom");
    // happy-dom's own script evaluation and file loading stay off: the runner
    // executes the page's scripts itself, as for the other DOMs.
    const happyWindow = new HappyWindow({
      url: href,
      settings: {
        disableJavaScriptEvaluation: true,
        disableJavaScriptFileLoading: true,
        disableCSSFileLoading: true,
        disableIframePageLoading: true
      }
    });
    happyWindow.document.write(html);
    return happyWindow as unknown as Window;
  }
  if (input.dom === "jsdom") {
    const { JSDOM } = await import("jsdom");
    return new JSDOM(html, { url: href, pretendToBeVisual: true }).window as unknown as Window;
  }
  const { Window: NativeWindow } = await import("@native-dom/runtime");
  // Images load as in browser mode (the runtime's internal imageLoading switch).
  return new NativeWindow({
    html,
    url: href,
    [Symbol.for("@native-dom/runtime.imageLoading")]: true
  } as never) as unknown as Window;
}
