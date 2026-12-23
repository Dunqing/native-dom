import { CSSStyleDeclaration as RuntimeStyle } from "@native-dom/runtime";
import { expect, it } from "vitest";

it("runs in its own realm, with that realm's DOM classes", () => {
  expect(Object.prototype.toString.call(window)).toBe("[object Window]");
  expect(Object.hasOwn(window, Symbol.toStringTag)).toBe(false);
  expect(Object.prototype.toString.call({})).toBe("[object Object]");
  globalThis.leakedByA = true;
  expect(RuntimeStyle).toBe(CSSStyleDeclaration);
  const proto = RuntimeStyle.prototype;
  const get = Object.getOwnPropertyDescriptor(proto, "marginTop").get;
  expect(get).toBe(Object.getOwnPropertyDescriptor(proto, "margin-top").get);
  expect(get.fixtureTouched).toBeUndefined();
  get.fixtureTouched = true;
  document.body.innerHTML = "<p id=a>a</p>";
  const p = document.getElementById("a");
  expect(p).toBeInstanceOf(HTMLElement);
  expect(Object.getPrototypeOf(p.getAttributeNames())).toBe(Array.prototype);
  const input = document.createElement("input");
  input.pattern = "[a-z]+";
  input.value = "123";
  expect(input.validity.patternMismatch).toBe(true);
  input.value = "abc";
  expect(input.validity.patternMismatch).toBe(false);
  let error;
  try {
    document.createElement("1");
  } catch (caught) {
    error = caught;
  }
  expect(error).toBeInstanceOf(DOMException);
  expect(error).toBeInstanceOf(Error);
  expect(error.name).toBe("InvalidCharacterError");
});

it("rejects fetch with its own realm's TypeError, as Chromium does", async () => {
  // Node's fetch rejects with the worker's TypeError; an unknown scheme fails without a network.
  const error = await fetch("native-dom-unknown-scheme:x").then(
    () => undefined,
    (caught) => caught
  );
  expect(Object.getPrototypeOf(error)).toBe(TypeError.prototype);
  expect(error).toBeInstanceOf(Error);
  expect(error.cause).toBeDefined();
});

// Undici 7 (Node 24) takes a FormData body only if it's an instance of its own FormData.
it("sends the realm's FormData from Request and Response as multipart", async () => {
  const formData = new FormData();
  formData.append("name", "value");
  expect([Request.name, Response.name]).toEqual(["Request", "Response"]);
  const request = new Request("/upload", { method: "POST", body: formData });
  expect(request.headers.get("content-type")).toMatch(/^multipart\/form-data; boundary=/);
  expect((await request.formData()).get("name")).toBe("value");
  expect(new Response(formData).headers.get("content-type")).toMatch(/^multipart\/form-data/);
});

// formData() returns the worker's FormData, which counts as the realm's, as Chromium's
// single FormData does. A subclass keeps the ordinary check.
it("counts formData() results as the realm's FormData", async () => {
  const formData = new FormData();
  formData.append("file", new File(["%PDF"], "report.pdf", { type: "application/pdf" }));
  const parsed = await new Request("/upload", { method: "POST", body: formData }).formData();
  expect(parsed).toBeInstanceOf(FormData);
  expect(await new Response(formData).formData()).toBeInstanceOf(FormData);
  expect(parsed.get("file")).toBeInstanceOf(File);
  expect(FormData.prototype.get.call(parsed, "file")).toBeInstanceOf(File);
  expect({}).not.toBeInstanceOf(FormData);
  class SubFormData extends FormData {}
  expect(new SubFormData()).toBeInstanceOf(FormData);
  expect(parsed).not.toBeInstanceOf(SubFormData);
  const again = new Request("/upload", { method: "POST", body: parsed });
  expect(again.headers.get("content-type")).toMatch(/^multipart\/form-data; boundary=/);
});
