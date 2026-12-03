import { execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { expect, it } from "vite-plus/test";

it("keeps the generated CSS property tables in sync with @webref/css", () => {
  const script = fileURLToPath(
    new URL("../../../../scripts/generate-css-properties.mjs", import.meta.url)
  );
  expect(() =>
    execFileSync(process.execPath, [script, "--check"], { stdio: "pipe" })
  ).not.toThrow();
});
