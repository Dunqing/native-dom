// A project's own browser commands (`test.browser.commands`, set by src/index.test.ts) run in
// Vitest's main process, as in Chromium mode (@vitest/browser-playwright), checked against it.
import { expect, test } from "vitest";
import { commands } from "vitest/browser";
import { registerCommands } from "../../src/browser/commands.js";

const project = commands as unknown as Record<string, (...args: unknown[]) => Promise<any>>;

test("a project command runs in the main process with the test file's context", async () => {
  const where = await project.where();
  expect(where.mainThread).toBe(true);
  expect(where.testPath).toMatch(/commands\.test\.ts$/);
  expect(typeof where.sessionId).toBe("string");
  expect(where.provider).toBe("native-dom");
});

test("its state is shared by every test file", async () => {
  // commands-shared.test.ts calls it too; src/index.test.ts checks the main process saw both.
  expect(await project.count()).toBeGreaterThan(0);
});

test("values cross as through Vitest's browser RPC", async () => {
  const echoed = await project.echo({ a: undefined, date: new Date(0), list: [1, undefined] }, 2);
  expect(echoed.args).toEqual([
    { a: undefined, date: "1970-01-01T00:00:00.000Z", list: [1, undefined] },
    2
  ]);
  expect(Object.keys(echoed.args[0])).toContain("a");
  expect(echoed.returned).toEqual({
    name: "TypeError",
    message: "as a value",
    stack: expect.any(String)
  });
});

test("a command's error rejects with its name and message", async () => {
  const error = await project.fail("bad input").catch((error: unknown) => error);
  expect(error).toBeInstanceOf(Error);
  expect((error as Error).name).toBe("RangeError");
  expect((error as Error).message).toBe("bad input");
});

test("calls start in the order they are made, and settle as their commands do", async () => {
  const done = await Promise.all([project.delayed("slow", 50), project.delayed("fast", 0)]);
  expect(done).toEqual(["slow", "fast"]);
  expect(await project.log()).toEqual(["start slow", "start fast", "end fast", "end slow"]);
});

test("a command calls another through its context", async () => {
  expect(await project.viaContext()).toEqual({ mainThread: true, provider: "native-dom" });
});

test("a command registered in process takes the place of the project's", async () => {
  registerCommands({ where: () => "in process" });
  expect(await project.where()).toBe("in process");
});
