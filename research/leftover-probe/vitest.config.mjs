import { defineConfig } from "vitest/config";
import { BaseSequencer } from "vitest/node";
import { nativeDom } from "@native-dom/vitest/config";
class ByName extends BaseSequencer { async sort(f){return [...f].sort((a,b)=>a.moduleId<b.moduleId?-1:1)} async shard(f){return f} }
const pool = process.env.POOL;
const dom = process.env.DOM_ENV ?? "native-dom";
export default defineConfig({
  plugins: dom === "native-dom" ? [nativeDom()] : [],
  test: { ...(dom === "native-dom" ? {} : { environment: dom }), ...(pool ? { pool } : {}), maxWorkers: 1, include: ["t/**/*.test.ts"], sequence: { sequencer: ByName }, testTimeout: 15000 },
});
