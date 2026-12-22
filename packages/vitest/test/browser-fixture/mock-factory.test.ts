// A vi.mock factory's exports are read when the mock is imported, as Vitest's browser mocker
// reads them in Chromium 160 (t894): a getter that throws rejects the import, each time.
import { expect, test, vi } from "vitest";

vi.mock("./mock-factory-target.js", () => ({
  get Thrower(): never {
    throw new Error("evaluating the mock failed");
  }
}));

test("a factory mock whose getter throws rejects its import, again on a second import", async () => {
  await expect(import("./mock-factory-target.js")).rejects.toThrow("evaluating the mock failed");
  await expect(import("./mock-factory-target.js")).rejects.toThrow("evaluating the mock failed");
});
