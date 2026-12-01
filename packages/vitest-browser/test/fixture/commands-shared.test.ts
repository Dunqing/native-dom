// The second file of commands.test.ts's shared-state check.
import { expect, test } from "vitest";
import { commands } from "vitest/browser";

const project = commands as unknown as Record<string, (...args: unknown[]) => Promise<any>>;

test("counts in the same main-process state", async () => {
  expect(await project.count()).toBeGreaterThan(0);
});
