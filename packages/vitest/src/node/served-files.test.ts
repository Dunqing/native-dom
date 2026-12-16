import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, expect, it } from "vite-plus/test";
import { servedFileResolver } from "./served-files.js";

const base = mkdtempSync(join(tmpdir(), "nd-served-"));
const root = join(base, "project");
const publicDir = join(root, "public");
const outside = join(base, "outside");
for (const dir of [join(root, "src"), publicDir, outside]) mkdirSync(dir, { recursive: true });
for (const file of [join(root, "src/a.css"), join(publicDir, "p.css"), join(root, "p.css")]) {
  writeFileSync(file, "");
}
afterAll(() => rmSync(base, { recursive: true, force: true }));

it("maps URL paths to the files Vite serves, inside server.fs.allow", () => {
  const served = servedFileResolver({ root, publicDir, allow: [root] })!;
  const at = (path: string) => served(`http://localhost:3000${path}`);
  expect(at("/src/a.css?t=1#x")).toBe(join(root, "src/a.css"));
  expect(at("/src/a.css?direct")).toBe(join(root, "src/a.css"));
  // Vite sends a JavaScript module for these, and rewrites a CSS module's class names.
  for (const query of ["?inline", "?raw", "?url", "?import", "?t=1&inline"]) {
    expect(at(`/src/a.css${query}`)).toBe(null);
  }
  expect(at("/src/a.module.css")).toBe(null);
  expect(at("/src/a%2Ecss")).toBe(join(root, "src/a.css"));
  // Vite's public middleware runs first.
  expect(at("/p.css")).toBe(join(publicDir, "p.css"));
  expect(at(`/@fs${root}/src/a.css`)).toBe(join(root, "src/a.css"));
  // Outside the allowed directories, as Vite refuses them.
  expect(at(`/@fs${outside}/a.css`)).toBe(null);
  expect(at("/..%2Foutside/a.css")).toBe(null);
  expect(at("/src/%00.css")).toBe(null);
  // Without a public directory, root files are served.
  expect(servedFileResolver({ root, publicDir: "", allow: [root] })!("http://x/p.css")).toBe(
    join(root, "p.css")
  );
});

it("is off without the plugin's option", () => {
  expect(servedFileResolver(undefined)).toBe(null);
  expect(servedFileResolver({ root })).toBe(null);
});
