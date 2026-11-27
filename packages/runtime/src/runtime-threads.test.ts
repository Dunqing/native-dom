import { spawnSync } from "node:child_process";
import { createRequire } from "node:module";
import { describe, expect, it } from "vite-plus/test";

// Vitest's `threads` pool terminates worker threads on timeouts, cancellation and
// teardown. A worker terminated inside a binding call must not abort the process.
describe("native binding in worker threads", () => {
  it("survives workers terminated in the middle of binding calls", () => {
    const binding = createRequire(import.meta.url).resolve("@native-dom/native-core");
    const worker = `
      const { parentPort } = require("node:worker_threads");
      const core = require(${JSON.stringify(binding)});
      const doc = core.parseHtmlDocumentNative(
        "<main>" + "<p><span></span></p>".repeat(20000) + "</main>"
      );
      const root = doc.documentElement();
      parentPort.postMessage("ready");
      // Returning a large array makes the binding call napi many times per call.
      for (;;) doc.querySelectorAll(root, "span");
    `;
    const main = `
      const { Worker } = require("node:worker_threads");
      (async () => {
        for (let run = 0; run < 6; run++) {
          const worker = new Worker(${JSON.stringify(worker)}, { eval: true });
          await new Promise((resolve) => worker.once("message", resolve));
          await new Promise((resolve) => setTimeout(resolve, 10 + run * 3));
          await worker.terminate();
        }
        console.log("survived");
      })();
    `;
    const result = spawnSync(process.execPath, ["-e", main], { encoding: "utf8" });
    expect(result.stderr).not.toContain("aborting");
    expect(result.signal).toBeNull();
    expect(result.stdout.trim()).toBe("survived");
  }, 60_000);
});
