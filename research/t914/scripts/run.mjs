// usage: node run.mjs <runtime index.js> <seeds> <steps> <variant> <out.json>
// Runs harness.js in native-dom (binding from NAPI_RS_NATIVE_LIBRARY_PATH) or, with
// runtime "chromium", in Playwright's Chromium, and writes the snapshots.
import fs from "node:fs";
import { createRequire } from "node:module";
const require = createRequire(import.meta.url);
const [runtime, seedsArg, stepsArg, variant, out] = process.argv.slice(2);
const src = fs.readFileSync(new URL("./harness.js", import.meta.url), "utf8");
const [a, b] = seedsArg.split("-").map(Number);
const steps = Number(stepsArg);
const results = {};
if (runtime === "chromium") {
  const { chromium } = require("playwright");
  const browser = await chromium.launch();
  const page = await browser.newPage();
  results.version = browser.version();
  for (let seed = a; seed <= b; seed++) {
    await page.setContent("<!doctype html><html><head></head><body></body></html>");
    results[seed] = await page.evaluate(
      ([src, seed, steps, variant]) => new Function(src + "\nreturn harness;")()(window, seed, steps, variant),
      [src, seed, steps, variant]
    );
  }
  await browser.close();
} else {
  const { Window } = await import(runtime);
  const harness = new Function("module", src + "\nreturn harness;")(undefined);
  for (let seed = a; seed <= b; seed++) {
    const w = new Window("<!doctype html><html><head></head><body></body></html>");
    try {
      results[seed] = harness(w, seed, steps, variant);
    } catch (e) {
      results[seed] = { error: String(e && e.stack) };
    }
    w.close?.();
  }
}
fs.writeFileSync(out, JSON.stringify(results));
