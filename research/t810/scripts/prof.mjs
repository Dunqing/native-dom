// node prof.mjs <side-root> <out.json> : profile environment.setup() only (browser options)
import { Session } from "node:inspector/promises";
import { writeFileSync } from "node:fs";
const [root, out] = process.argv.slice(2);
const { environment } = await import(`${root}/packages/vitest/dist/index.js`);
const s = new Session(); s.connect();
await s.post("Profiler.enable"); await s.post("Profiler.setSamplingInterval", { interval: 50 });
await s.post("Profiler.start");
const t0 = performance.now();
await environment.setup(globalThis, { nativeDom: { browser: "chromium", layout: true }, "@native-dom/vitest/browser": { integerTimerIds: true, images: true } });
const t1 = performance.now();
const { profile } = await s.post("Profiler.stop");
globalThis[Symbol.for("native-dom.codeCache.windowClosed")]?.();
writeFileSync(out, JSON.stringify({ ms: t1 - t0, profile }));
