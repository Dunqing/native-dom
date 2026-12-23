import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { inspect } from "node:util";
import { expect, it } from "vite-plus/test";
import { Window } from "../index.js";

function formWithFile(window: Window): FormData {
  const formData = new window.FormData();
  formData.append("name", "value");
  formData.append("file", new window.File(["hello"], "hello.txt", { type: "text/plain" }));
  return formData as unknown as FormData;
}

const multipart = /^multipart\/form-data; boundary=\S+$/;

// Undici 7 (Node 24 and later) took the window's FormData for a string, "[object FormData]",
// sent as text/plain. Node 22's undici 6 took any FormData-like object.
it("sends a FormData body from Request and Response as multipart, as Chromium does", async () => {
  const window = new Window({ url: "http://localhost/" });
  const formData = formWithFile(window);

  const request = new window.Request("/upload", { method: "POST", body: formData });
  expect(request.headers.get("content-type")).toMatch(multipart);
  const parsed = await request.formData();
  expect([...parsed.keys()]).toEqual(["name", "file"]);
  expect(parsed.get("name")).toBe("value");
  const file = parsed.get("file") as File;
  expect([file.name, file.type, await file.text()]).toEqual(["hello.txt", "text/plain", "hello"]);

  const response = new window.Response(formData);
  expect(response.headers.get("content-type")).toMatch(multipart);
  const text = await response.text();
  expect(text).toContain('Content-Disposition: form-data; name="name"\r\n\r\nvalue\r\n');
  expect(text).toContain(
    'Content-Disposition: form-data; name="file"; filename="hello.txt"\r\nContent-Type: text/plain\r\n\r\nhello\r\n'
  );
});

it("sends a FormData body from fetch and XMLHttpRequest as multipart", async () => {
  const server = createServer((request, response) => {
    let body = "";
    request.setEncoding("utf8");
    request.on("data", (chunk: string) => (body += chunk));
    request.on("end", () => {
      response.setHeader("content-type", "application/json");
      response.end(JSON.stringify({ type: request.headers["content-type"], body }));
    });
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  try {
    const { port } = server.address() as AddressInfo;
    const window = new Window({ url: `http://127.0.0.1:${port}/` });

    const fetched = (await (
      await window.fetch("/upload", { method: "POST", body: formWithFile(window) })
    ).json()) as { type: string; body: string };
    expect(fetched.type).toMatch(multipart);
    expect(fetched.body).toContain('filename="hello.txt"');

    const xhr = new window.XMLHttpRequest();
    xhr.open("POST", "/upload");
    xhr.responseType = "json";
    const loaded = new Promise((resolve) => xhr.addEventListener("load", resolve));
    xhr.send(formWithFile(window));
    await loaded;
    const sent = xhr.response as { type: string; body: string };
    expect(sent.type).toMatch(multipart);
    expect(sent.body).toContain('name="name"\r\n\r\nvalue');

    // Node's FormData, from formData(), goes out the same way.
    const parsed = await new window.Response(formWithFile(window)).formData();
    const refetched = (await (
      await window.fetch("/upload", { method: "POST", body: parsed })
    ).json()) as { type: string; body: string };
    expect(refetched.type).toMatch(multipart);
    expect(refetched.body).toContain('filename="hello.txt"');
    const xhrAgain = new window.XMLHttpRequest();
    xhrAgain.open("POST", "/upload");
    xhrAgain.responseType = "json";
    const loadedAgain = new Promise((resolve) => xhrAgain.addEventListener("load", resolve));
    xhrAgain.send(parsed);
    await loadedAgain;
    const sentAgain = xhrAgain.response as { type: string; body: string };
    expect(sentAgain.type).toMatch(multipart);
    expect(sentAgain.body).toContain('name="name"\r\n\r\nvalue');
  } finally {
    await new Promise((resolve) => server.close(resolve));
  }
});

it("sends FormData through a replaced host fetch as multipart", async () => {
  const server = createServer((request, response) => {
    let body = "";
    request.setEncoding("utf8");
    request.on("data", (chunk: string) => (body += chunk));
    request.on("end", () => {
      response.setHeader("content-type", "application/json");
      response.end(JSON.stringify({ type: request.headers["content-type"], body }));
    });
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const originalFetch = globalThis.fetch;
  try {
    const hostFetch = (input: RequestInfo | URL, init?: RequestInit) => originalFetch(input, init);
    globalThis.fetch = hostFetch;
    const { port } = server.address() as AddressInfo;
    const window = new Window({ url: `http://127.0.0.1:${port}/` });
    const response = await window.fetch("/upload", {
      method: "POST",
      body: formWithFile(window)
    });
    const sent = (await response.json()) as { type: string; body: string };
    expect(sent.type).toMatch(multipart);
    expect(sent.body).toContain('name="name"\r\n\r\nvalue');
  } finally {
    globalThis.fetch = originalFetch;
    await new Promise((resolve) => server.close(resolve));
  }
});

// Node's formData() returns Node's FormData, which Chromium's single FormData answers for.
it("counts Node's FormData from formData() as the window's, as Chromium does", async () => {
  const window = new Window({ url: "http://localhost/" });
  const formData = formWithFile(window);
  const request = new window.Request("/upload", { method: "POST", body: formData });
  const parsed = await request.formData();
  const fromResponse = await new window.Response(formData).formData();
  expect(parsed).toBeInstanceOf(window.FormData);
  expect(fromResponse).toBeInstanceOf(window.FormData);
  expect(parsed.get("file")).toBeInstanceOf(window.File);
  expect(formData).toBeInstanceOf(window.FormData);

  // An unrelated object isn't one, and a subclass keeps the ordinary check.
  expect({}).not.toBeInstanceOf(window.FormData);
  expect(Object.create(null)).not.toBeInstanceOf(window.FormData);
  class SubFormData extends window.FormData {}
  expect(new SubFormData()).toBeInstanceOf(window.FormData);
  expect(new SubFormData()).toBeInstanceOf(SubFormData);
  expect(parsed).not.toBeInstanceOf(SubFormData);
  expect(formData).not.toBeInstanceOf(SubFormData);

  // The window's methods take it too, as Chromium's one FormData's do, and still throw on
  // an object that isn't a FormData.
  const { prototype } = window.FormData;
  expect(prototype.get.call(parsed, "name")).toBe("value");
  expect(prototype.getAll.call(parsed, "file")[0]).toBeInstanceOf(window.File);
  expect(prototype.has.call(parsed, "file")).toBe(true);
  const names: string[] = [];
  prototype.forEach.call(parsed, (_value, name, formData) => {
    expect(formData).toBe(parsed);
    names.push(name);
  });
  expect(names).toEqual(["name", "file"]);
  expect([...prototype.keys.call(parsed)]).toEqual(["name", "file"]);
  expect([...prototype.values.call(parsed)][0]).toBe("value");
  expect([...prototype.entries.call(parsed)][0]).toEqual(["name", "value"]);
  expect([...prototype[Symbol.iterator].call(parsed)]).toHaveLength(2);
  const copy = await new window.Response(formData).formData();
  prototype.append.call(copy, "extra", "1");
  prototype.set.call(copy, "name", "changed");
  prototype.delete.call(copy, "file");
  expect([...copy.entries()]).toEqual([
    ["name", "changed"],
    ["extra", "1"]
  ]);
  expect(() => prototype.get.call({}, "name")).toThrow(TypeError);
  expect(() => prototype.get.call(Object.create(prototype), "name")).toThrow(TypeError);

  // Node's FormData goes back out as a multipart body.
  const again = new window.Request("/upload", { method: "POST", body: parsed });
  expect(again.headers.get("content-type")).toMatch(multipart);
  expect((await again.formData()).get("name")).toBe("value");
});

it("inspects a FormData's entries", () => {
  const window = new Window();
  const formData = new window.FormData();
  formData.append("a", "1");
  formData.append("a", "2");
  formData.append("b", "3");
  expect(inspect(formData)).toBe("FormData { a: [ '1', '2' ], b: '3' }");
  expect(inspect(new window.FormData())).toBe("FormData {}");
});
