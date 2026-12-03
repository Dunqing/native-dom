// Browser mode's defaults and Vitest's built-in commands, as Chromium mode has them
// (@vitest/browser-playwright).
import { expect, test } from "vitest";
import { commands, page } from "vitest/browser";

// Needs a binding built with the `layout` feature; without it boxes have no size.
const hasLayout = () => document.documentElement.getBoundingClientRect().width > 0;
const layoutTest = test.skipIf(!hasLayout());

const worker = () => (globalThis as any).__vitest_worker__;

test("tests get browser mode's timeouts", () => {
  expect(worker().config.testTimeout).toBe(15_000);
  expect(worker().config.hookTimeout).toBe(30_000);
  expect(worker().config.browser.providerOptions.actionTimeout).toBeUndefined();
});

layoutTest(
  "an action without a timeout waits for what is left of the test's",
  { timeout: 1_500 },
  async () => {
    document.body.innerHTML = "<button disabled>Save</button>";
    const error = await page
      .getByRole("button")
      .click()
      .then(
        () => undefined,
        (error: Error) => error
      );
    // The test's remaining time less Vitest's 100 ms margin, not a provider default.
    expect(error?.message).toMatch(/Timeout 1[0-4]\d\dms exceeded/);
  }
);

test("readFile, writeFile and removeFile work relative to the project's root", async () => {
  // tmp/ is ignored by git; writeFile creates it.
  const name = `tmp/commands-${process.pid}-${Math.random().toString(36).slice(2)}.txt`;
  await commands.writeFile(name, "héllo");
  expect(await commands.readFile(name)).toBe("héllo");
  expect(await commands.readFile(name, { encoding: "base64" })).toBe(
    Buffer.from("héllo").toString("base64")
  );
  await commands.removeFile(name);
  await expect(commands.readFile(name)).rejects.toThrow(/ENOENT/);
  await expect(commands.readFile("/etc/passwd")).rejects.toThrow(/Access denied/);
});

test("commands isn't a thenable", async () => {
  expect((commands as any).then).toBeUndefined();
  expect(await Promise.resolve(commands)).toBe(commands);
});

test("__vitest_fileInfo reads paths relative to the project's root", async () => {
  const info = await (commands as any).__vitest_fileInfo("vitest-defaults.test.ts");
  expect(info.basename).toBe("vitest-defaults.test.ts");
  expect(Buffer.from(info.content, "base64").toString()).toContain("__vitest_fileInfo");
});
