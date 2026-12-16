import { fork } from "node:child_process";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { afterAll, beforeAll, describe, expect, it } from "vite-plus/test";
import type { FileResult, WorkerBudget, WorkerInput } from "./worker.ts";

// A stand-in for testharness.js with the parts the worker uses. Like the real
// harness, its timeout completes the file as TIMEOUT without a result for the
// tests that had not finished, and explicit_timeout turns it off; it is 100 ms,
// or 600 ms with a long timeout meta, where the real one's is 10 s and 60 s.
// It completes once the page has loaded and every test has finished.
const harness = `(function () {
  var tests = [], results = [], completions = [], states = [];
  var explicit = false, loaded = false, done = false, timer;
  var meta = document.querySelector('meta[name="timeout"]');
  var length = meta && meta.getAttribute("content") === "long" ? 600 : 100;
  function complete(status) {
    if (done) return;
    done = true;
    clearTimeout(timer);
    completions.forEach(function (f) { f(tests, { status: status }); });
  }
  function arm() {
    clearTimeout(timer);
    if (!explicit) timer = setTimeout(function () { complete(2); }, length);
  }
  self.add_result_callback = function (f) { results.push(f); };
  self.add_completion_callback = function (f) { completions.push(f); };
  self.add_test_state_callback = function (f) { states.push(f); };
  self.setup = function (properties) {
    if (properties.explicit_timeout) explicit = true;
    arm();
  };
  self.async_test = function (name) {
    var test = { name: name, status: 3 };
    tests.push(test);
    states.forEach(function (f) { f(test); });
    test.done = function () {
      test.status = 0;
      results.forEach(function (f) { f(test); });
      check();
    };
    return test;
  };
  function check() {
    if (loaded && tests.every(function (t) { return t.status !== 3; })) complete(0);
  }
  window.addEventListener("load", function () { loaded = true; check(); });
  arm();
})();`;

const page = (head: string, body: string): string =>
  [
    "<!doctype html>",
    head,
    '<script src="/resources/testharness.js"></script>',
    '<script src="/resources/testharnessreport.js"></script>',
    `<script>${body}</script>`
  ].join("\n");

const twoTests = 'async_test("finishes").done(); async_test("never finishes");';

let wptRoot: string;

beforeAll(() => {
  wptRoot = mkdtempSync(join(tmpdir(), "wpt-worker-"));
  mkdirSync(join(wptRoot, "resources"));
  writeFileSync(join(wptRoot, "resources", "testharness.js"), harness);
  writeFileSync(join(wptRoot, "resources", "testharnessreport.js"), "");
  writeFileSync(join(wptRoot, "harness-timeout.html"), page("", twoTests));
  writeFileSync(
    join(wptRoot, "explicit-timeout.html"),
    page("", `setup({ explicit_timeout: true }); ${twoTests}`)
  );
  writeFileSync(join(wptRoot, "long.any.js"), `// META: timeout=long\n${twoTests}`);
});

afterAll(() => rmSync(wptRoot, { recursive: true, force: true }));

function runWorker(
  file: string,
  timeoutMs: number,
  dom: WorkerInput["dom"] = "jsdom",
  longTimeoutMs = 60_000
): Promise<{ budgetMs: number; result: FileResult }> {
  const input: WorkerInput = { wptRoot, file, dom, timeoutMs, longTimeoutMs };
  const child = fork(fileURLToPath(new URL("./worker.ts", import.meta.url)), [], {
    execArgv: ["--import", "tsx"],
    env: { ...process.env, WPT_WORKER_INPUT: JSON.stringify(input) },
    serialization: "advanced",
    stdio: ["ignore", "ignore", "ignore", "ipc"]
  });
  let budgetMs = Number.NaN;
  return new Promise((resolve, reject) => {
    child.on("message", (message: FileResult | WorkerBudget) => {
      if ("budgetMs" in message) {
        budgetMs = message.budgetMs;
        return;
      }
      child.kill("SIGKILL");
      resolve({ budgetMs, result: message });
    });
    child.on("error", reject);
    child.on("exit", (code) => reject(new Error(`worker exited with ${code}`)));
  });
}

const subtests = (message: string) => [
  { name: "finishes", status: "PASS" },
  { name: "never finishes", status: "TIMEOUT", message }
];

describe("WPT worker timeouts", () => {
  it("lets the harness time out first and names its unfinished subtests", async () => {
    const { budgetMs, result } = await runWorker("harness-timeout.html", 10_000);
    // testharness.js's 10 s, plus the runner's grace.
    expect(budgetMs).toBe(12_000);
    expect(result.harness).toBe("TIMEOUT");
    expect(result.message).toBeUndefined();
    expect(result.subtests).toEqual(subtests("Test timed out"));
  });

  it("names the unfinished subtests when the runner times out a harness that does not", async () => {
    const { budgetMs, result } = await runWorker("explicit-timeout.html", 200);
    expect(budgetMs).toBe(2200);
    expect(result.harness).toBe("TIMEOUT");
    expect(result.message).toBe("runner timeout");
    expect(result.subtests).toEqual(subtests("runner timeout"));
  });

  it.each([
    [10_000, 60_000, 62_000],
    [10_000, 30_000, 32_000],
    [10_000, 10_000, 12_000],
    // --long-timeout never gives a long file less than --timeout.
    [60_000, 30_000, 62_000]
  ])(
    "caps META timeout=long at --timeout=%i --long-timeout=%i before adding grace",
    async (timeout, longTimeout, budget) => {
      const { budgetMs, result } = await runWorker("long.any.js", timeout, "jsdom", longTimeout);
      expect(budgetMs).toBe(budget);
      expect(result.harness).toBe("TIMEOUT");
      // The stand-in harness's long timeout.
      expect(result.durationMs).toBeGreaterThanOrEqual(600);
      expect(result.message).toBeUndefined();
      expect(result.subtests).toEqual(subtests("Test timed out"));
    }
  );
});

it("serves the custom element HTML fixture from the WPT checkout to native XHR", async () => {
  const directory = join(wptRoot, "custom-elements");
  mkdirSync(join(directory, "resources"), { recursive: true });
  const file = join(directory, "resources", "empty-html-document.html");
  writeFileSync(file, "<html><body>local</body></html>");
  writeFileSync(
    join(directory, "fixture.html"),
    page(
      "",
      `
        const test = async_test("local HTML");
        const xhr = new XMLHttpRequest();
        xhr.open("GET", "resources/empty-html-document.html");
        xhr.onload = () => {
          if (xhr.status === 200 && xhr.getResponseHeader("content-type") === "text/html"
              && xhr.responseText === "<html><body>local</body></html>") test.done();
        };
        xhr.send();
      `
    )
  );
  const { result } = await runWorker("custom-elements/fixture.html", 10000, "native-dom");
  expect(result.harness).toBe("OK");
  expect(result.subtests).toEqual([{ name: "local HTML", status: "PASS" }]);
});

it("fires DOMContentLoaded and load after the scripts' microtasks and style loads", async () => {
  writeFileSync(
    join(wptRoot, "load-order.html"),
    [
      "<!doctype html>",
      "<style>p { color: green }</style>",
      '<script src="/resources/testharness.js"></script>',
      '<script src="/resources/testharnessreport.js"></script>',
      "<script>Promise.resolve().then(() => { self.microtaskRan = true; });</script>",
      `<script>
        const between = async_test("microtasks run between scripts");
        if (self.microtaskRan) between.done();
        const order = [];
        document.querySelector("style").addEventListener("load", () => order.push("style"));
        const ready = async_test("DOMContentLoaded follows the scripts' microtasks, before their timers");
        setTimeout(() => order.push("timer"));
        const load = async_test("load follows the style element's load");
        Promise.resolve().then(() => {
          document.addEventListener("DOMContentLoaded", () => {
            if (order.length === 0) ready.done();
          });
          window.addEventListener("load", () => {
            if (order.includes("style")) load.done();
          });
        });
      </script>`
    ].join("\n")
  );
  const { result } = await runWorker("load-order.html", 10000, "native-dom");
  expect(result.harness).toBe("OK");
  expect(result.subtests).toEqual([
    { name: "microtasks run between scripts", status: "PASS" },
    {
      name: "DOMContentLoaded follows the scripts' microtasks, before their timers",
      status: "PASS"
    },
    { name: "load follows the style element's load", status: "PASS" }
  ]);
});
