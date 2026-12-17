import { CSSStyleDeclaration as RuntimeStyle } from "@native-dom/runtime";
import { expect, it } from "vitest";

it("doesn't see the other file's globals or document", () => {
  expect(globalThis.leakedByA).toBeUndefined();
  expect(RuntimeStyle).toBe(CSSStyleDeclaration);
  const proto = RuntimeStyle.prototype;
  const get = Object.getOwnPropertyDescriptor(proto, "marginTop").get;
  expect(get).toBe(Object.getOwnPropertyDescriptor(proto, "margin-top").get);
  expect(get.fixtureTouched).toBeUndefined();
  get.fixtureTouched = true;
  expect(document.getElementById("a")).toBeNull();
  expect(document.body.childNodes.length).toBe(0);
});

// Undici 7 (Node 24) takes a FormData body only if it's an instance of its own FormData.
it("sends the realm's FormData from Request and Response as multipart", async () => {
  const formData = new FormData();
  formData.append("name", "value");
  const request = new Request("/upload", { method: "POST", body: formData });
  expect(request.headers.get("content-type")).toMatch(/^multipart\/form-data; boundary=/);
  expect((await request.formData()).get("name")).toBe("value");
  expect(new Response(formData).headers.get("content-type")).toMatch(/^multipart\/form-data/);
});
