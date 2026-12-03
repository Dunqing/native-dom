// Run by node/reuse-pool.test.ts in a child process: four files on at most two reused workers, and
// the files in NATIVE_DOM_FIXTURE_ISOLATED (comma-separated) on workers of their own. With
// NATIVE_DOM_FIXTURE_INLINE, the files are in an inline project.
import { defineConfig } from "vitest/config";
import { nativeDom } from "../../config.ts";

const test = {
  include: ["*.check.js"],
  maxWorkers: 2,
  pool: process.env.NATIVE_DOM_FIXTURE_POOL
};

export default defineConfig({
  plugins: [
    nativeDom({
      reuseWorkers: true,
      youngGeneration: false,
      isolatedFiles: process.env.NATIVE_DOM_FIXTURE_ISOLATED?.split(",") ?? []
    })
  ],
  test: process.env.NATIVE_DOM_FIXTURE_INLINE
    ? { maxWorkers: 2, projects: [{ test: { ...test, name: "inline" } }] }
    : test
});
