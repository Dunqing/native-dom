import { defineConfig } from "vitest/config";
import { BaseSequencer } from "vitest/node";
import { nativeDom, realmPool } from "@native-dom/vitest/config";
class ByName extends BaseSequencer { async sort(f){return [...f].sort((a,b)=>a.moduleId<b.moduleId?-1:1)} async shard(f){return f} }
const pool = process.env.POOL;
const dom = process.env.DOM_ENV ?? "native-dom";
const envPath = new URL("./node_modules/@native-dom/vitest/dist/index.js", import.meta.url).pathname;
export default defineConfig({
  plugins: dom === "native-dom" ? [nativeDom()] : [],
  test: { environment: dom === "native-dom" ? envPath : dom, pool: pool ?? realmPool(), maxWorkers: 1, include: ["t/**/*.test.ts"], sequence: { sequencer: ByName }, testTimeout: 15000 },
});
