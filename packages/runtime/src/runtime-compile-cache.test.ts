import { execFileSync, spawnSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vite-plus/test";

// V8 (seen on Node 22.23) segfaults lazily compiling a method of a class with more than ~75
// private names and a static private method when the code comes from a code cache. Loading the
// runtime with NODE_COMPILE_CACHE, which users and tools can set, must not crash.
describe("runtime under Node's compile cache", () => {
  it("creates windows from cached code", () => {
    const packageDir = fileURLToPath(new URL("..", import.meta.url));
    // Inside the package so that the bundle resolves @native-dom/native-core.
    const outDir = mkdtempSync(join(packageDir, "node_modules", ".compile-cache-test-"));
    try {
      execFileSync("vp", ["pack", "src/index.ts", "--out-dir", outDir, "--no-dts"], {
        cwd: packageDir,
        stdio: "pipe"
      });
      // One non-ASCII character makes Node decode the whole bundle into a two-byte string, which
      // costs every worker about 1.5 ms and 1 MB; vite.config.ts sets the ASCII charset, which
      // escapes strings but keeps comments as they are.
      const bundle = readFileSync(join(outDir, "index.js"), "latin1");
      expect(bundle.match(/[\u0080-\u00ff].*/)?.[0]).toBeUndefined();
      const script = `
        const { Window } = await import(${JSON.stringify(join(outDir, "index.js"))});
        const window = new Window();
        window.document.body.innerHTML = '<p id="named">x</p>';
        console.log(window.named.id);
      `;
      const env = { ...process.env, NODE_COMPILE_CACHE: join(outDir, "cache") };
      // The first run writes the cache; the crash came in about nine of ten runs that read it.
      for (let run = 0; run < 5; run++) {
        const result = spawnSync(process.execPath, ["--input-type=module", "-e", script], {
          encoding: "utf8",
          env
        });
        expect(result.signal, `run ${run}`).toBeNull();
        expect(result.stderr).toBe("");
        expect(result.stdout.trim()).toBe("named");
      }
    } finally {
      rmSync(outDir, { recursive: true, force: true });
    }
  }, 120_000);
});
