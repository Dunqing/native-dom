import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vite-plus/test";

// Runs the WPT runner with an unknown folder, so it exits after parsing its options.
function runOptions(...args: string[]): string {
  const run = spawnSync(
    process.execPath,
    [
      "--import",
      "tsx",
      fileURLToPath(new URL("./run.ts", import.meta.url)),
      "--no-fetch",
      "--folders=not-a-folder",
      ...args
    ],
    { encoding: "utf8" }
  );
  expect(run.status).toBe(1);
  return run.stderr;
}

describe("WPT runner timeout options", () => {
  it.each(["--timeout=20", "--long-timeout=20"])("accepts %s", (option) => {
    expect(runOptions(option)).toContain("Unknown WPT folders: not-a-folder.");
  });

  it("rejects a timeout setTimeout can't hold", () => {
    expect(runOptions(`--long-timeout=${2 ** 31}`)).toContain("--long-timeout takes milliseconds");
  });
});
