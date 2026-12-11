import { expect, it } from "vitest";

it("rejects an invalid unregister token without registering", () => {
  let called = false;
  const registry = new FinalizationRegistry(() => {
    called = true;
  });
  expect(() => registry.register({}, "held", 5)).toThrow(TypeError);
  expect(registry.unregister({})).toBe(false);
  expect(called).toBe(false);
});

it("shares the realm's runtime with the file's imports of the same build", async () => {
  const runtime = await import("@native-dom/runtime");
  expect(document).toBeInstanceOf(runtime.Document);
  expect(document.createElement("div")).toBeInstanceOf(runtime.HTMLElement);
});

it("rejects an invalid token in unregister", () => {
  const registry = new FinalizationRegistry(() => {});
  expect(() => registry.unregister(5)).toThrow(TypeError);
});
