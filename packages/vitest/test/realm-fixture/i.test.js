import { EventEmitter } from "node:events";
import { readFileSync } from "node:fs";
import { expect, it } from "vitest";
import { meta } from "./i-source.js";

const catching = (run) => {
  try {
    run();
  } catch (error) {
    return error;
  }
  throw new Error("expected a throw");
};

it("matches the worker's errors with the realm's Error constructors", async () => {
  const missing = catching(() => readFileSync(import.meta.filename + ".missing"));
  const invalid = catching(() => readFileSync(1n));
  const range = catching(() => Buffer.alloc(-1));
  const specifier = "native-dom-missing-package";
  const loader = await import(/* @vite-ignore */ specifier).catch((error) => error);
  const clone = catching(() => structuredClone(() => {}));
  // Node's, not the realm's: the worker's errors would fail the checks below without the bridge.
  expect(Object.getPrototypeOf(missing)).not.toBe(Error.prototype);
  expect(missing).toBeInstanceOf(Error);
  expect(missing instanceof Error).toBe(true);
  expect(() => readFileSync(import.meta.filename + ".missing")).toThrow(Error);
  expect(invalid).toBeInstanceOf(TypeError);
  expect(invalid).not.toBeInstanceOf(RangeError);
  expect(range).toBeInstanceOf(RangeError);
  expect({ error: loader }).toEqual({ error: expect.any(Error) });
  expect(clone).toEqual(expect.any(Error));
  expect(clone).toBeInstanceOf(DOMException);
  // A class of the file's own keeps ordinary instanceof.
  class FileError extends Error {}
  expect(new FileError()).toBeInstanceOf(Error);
  expect(missing).not.toBeInstanceOf(FileError);
  expect(new TypeError()).not.toBeInstanceOf(RangeError);
  expect({}).not.toBeInstanceOf(Error);
  expect(Object.create(Error.prototype)).toBeInstanceOf(Error);
});

it("passes the realm's errors to Node APIs that check instanceof Error", async () => {
  class FileError extends Error {}
  const warning = new FileError("from the realm");
  const warned = new Promise((resolve) => process.once("warning", resolve));
  process.emitWarning(warning);
  expect(await warned).toBe(warning);
  const thrown = catching(() => new EventEmitter().emit("error", warning));
  expect(thrown).toBe(warning);
  expect(catching(() => process.emitWarning({}))).toHaveProperty("code", "ERR_INVALID_ARG_TYPE");
});

it("clones a Request as the window's Request", () => {
  const request = new Request("https://example.com/", { headers: { a: "1" } });
  expect(request.clone()).toEqual(expect.any(Request));
  expect(request.clone().headers.get("a")).toBe("1");
  const signal = new AbortController().signal;
  expect(new Request(request, { signal }).clone()).toBeInstanceOf(Request);
  class AppRequest extends Request {}
  const clone = new AppRequest("https://example.com/").clone();
  expect(Object.getPrototypeOf(clone)).toBe(Request.prototype);
});

it("gives modules import.meta.filename and dirname", () => {
  expect(import.meta.filename).toMatch(/realm-fixture[\\/]i\.test\.js$/);
  expect(import.meta.dirname).toMatch(/realm-fixture$/);
  expect(meta.filename).toMatch(/realm-fixture[\\/]i-source\.js$/);
  expect(meta.dirname).toBe(import.meta.dirname);
});
