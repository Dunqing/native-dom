// Run by reuse-pool.test.ts in a child process: four files on at most two reused workers.
import { defineConfig } from "vitest/config";
import { nativeDom } from "../../config.ts";

export default defineConfig({
  plugins: [nativeDom({ reuseWorkers: true, youngGeneration: false })],
  test: {
    include: ["*.check.js"],
    maxWorkers: 2,
    pool: process.env.NATIVE_DOM_FIXTURE_POOL
  }
});
