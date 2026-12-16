import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { it } from "vite-plus/test";
import { BaseSequencer, startVitest, type TestSpecification } from "vitest/node";
import { realmPool } from "./realm-pool.js";
const fixtures = fileURLToPath(new URL("../../test/", import.meta.url));
const source = (path: string) => fileURLToPath(new URL(path, import.meta.url));
const out = process.env.T816_SNAP_DIR!;
class ByName extends BaseSequencer {
  override async sort(f: TestSpecification[]) { return f.sort((a, b) => a.moduleId.localeCompare(b.moduleId)); }
}
for (const leaks of [0, 1, 2]) {
  it(`snapshot with ${leaks} leaking files`, { timeout: 120_000 }, async () => {
    const root = mkdtempSync(join(fixtures, "t816-snap-"));
    try {
      for (let i = 0; i < leaks; i++)
        writeFileSync(join(root, `a-leak-${i}.test.js`), `import { it } from 'vitest';\nimport vm from 'node:vm';\nit('leaks', () => { document.body.append(document.createElement('div')); vm.runInThisContext('globalThis').ndHook${i} = () => {}; });`);
      writeFileSync(join(root, `b-clean.test.js`), `import { it } from 'vitest';\nit('clean', () => { document.body.append(document.createElement('div')); });`);
      writeFileSync(join(root, `z-snapshot.test.js`), `import { writeHeapSnapshot } from 'node:v8';\nimport { it } from 'vitest';\nit('writes a heap snapshot', async () => {\n  await new Promise((resolve) => setTimeout(resolve, 1000));\n  console.log(writeHeapSnapshot(${JSON.stringify(join(out, `leaks-${leaks}.heapsnapshot`))}));\n});`);
      const run = await startVitest([], { root, config: false, watch: false, reporters: [], pool: realmPool(), isolate: false, maxWorkers: 1, environment: source("../index.ts"), sequence: { sequencer: ByName } });
      await run.close();
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });
}
