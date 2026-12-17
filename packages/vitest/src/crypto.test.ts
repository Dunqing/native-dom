import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vite-plus/test";
import { startVitest } from "vitest/node";
import { nativeDomBrowser, realmPool } from "./browser/index.js";

const fixture = fileURLToPath(new URL("../test/crypto-fixture/", import.meta.url));
const source = (path: string) => fileURLToPath(new URL(path, import.meta.url));

// The window's crypto (runtime platform/crypto.ts) reaches the page in every pool, one per
// file, so a patch doesn't reach the next file. In forks and threads Node's Web Crypto loads
// on the page's first crypto read. Vitest's node setupVM, which the vm pools, realmPool() and
// nativeDomBrowser() run, reads every global's descriptor once per worker, which loads it.
describe("crypto in each pool", () => {
  const pools: [string, Record<string, unknown>, boolean, boolean][] = [
    ["forks", { pool: "forks" }, false, true],
    ["threads", { pool: "threads" }, false, true],
    ["vmThreads", { pool: "vmThreads" }, false, false],
    ["vmForks", { pool: "vmForks" }, false, false],
    ["realmPool()", { pool: realmPool() }, false, false],
    ["nativeDomBrowser()", {}, true, false]
  ];
  for (const [name, test, browser, lazy] of pools) {
    it(name, { timeout: 60_000 }, async () => {
      const run = async (filters: string[], options: Record<string, unknown>) => {
        const vitest = await startVitest(
          "test",
          filters,
          {
            root: fixture,
            config: false,
            watch: false,
            reporters: [],
            environment: source("./index.ts"),
            maxWorkers: 1,
            ...test,
            ...options
          },
          {
            plugins: browser ? [nativeDomBrowser()] : [],
            resolve: {
              alias: {
                "@native-dom/runtime/internal": source("../../runtime/src/internal.ts"),
                "@native-dom/runtime": source("../../runtime/src/index.ts")
              }
            }
          }
        );
        const results = vitest.state
          .getFiles()
          .flatMap((file) => file.tasks ?? [])
          .map((task) => [task.name, task.result?.state, task.result?.errors?.[0]?.message]);
        const errors = vitest.state.getUnhandledErrors();
        await vitest.close();
        return { results, errors };
      };
      const first = await run(["crypto.test"], lazy ? { env: { CRYPTO_FIXTURE_FIRST: "1" } } : {});
      expect(first).toEqual({
        results: [["gives the page a crypto of its own, created on first read", "pass", undefined]],
        errors: []
      });
      const both = await run([], { isolate: false });
      expect(both.errors).toEqual([]);
      expect(both.results.map(([, state, message]) => [state, message])).toEqual([
        ["pass", undefined],
        ["pass", undefined]
      ]);
    });
  }
});
