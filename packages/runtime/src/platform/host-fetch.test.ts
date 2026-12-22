import { afterEach, expect, it } from "vite-plus/test";
import { Window } from "../index.js";

// The window's FormData links to Node's on the first fetch or Request read of this module
// instance (form-data.ts), so the first test makes its FormData before that link.

const originalFetch = globalThis.fetch;
afterEach(() => {
  globalThis.fetch = originalFetch;
});

/** Installs a mock as Node's global fetch, before a Window takes it, recording each init. */
function mockFetch(): Array<RequestInit | undefined> {
  const seen: Array<RequestInit | undefined> = [];
  globalThis.fetch = (async (_input: RequestInfo | URL, init?: RequestInit) => {
    seen.push(init);
    return new Response("ok");
  }) as typeof fetch;
  return seen;
}

const multipart = /^multipart\/form-data; boundary=\S+$/;

it("sends a frozen init's FormData made before the link as multipart", async () => {
  const seen = mockFetch();
  const window = new Window({ url: "http://localhost/" });
  const formData = new window.FormData();
  formData.append("name", "value");
  const other = new window.FormData();
  other.append("other", "value");
  const init = Object.freeze({ method: "POST", body: formData as unknown as FormData });
  await window.fetch("/upload", init);
  const body = seen[0]!.body as Blob;
  expect(body).toBeInstanceOf(Blob);
  expect(body.type).toMatch(multipart);
  expect(await body.text()).toContain('name="name"\r\n\r\nvalue');
  expect(seen[0]!.method).toBe("POST");
  expect({ ...seen[0] }.method).toBe("POST");

  await window.fetch("/upload", {
    method: "POST",
    get body() {
      return formData as unknown as FormData;
    }
  });
  expect((seen[1]!.body as Blob).type).toMatch(multipart);

  class Init {
    #method = "POST";
    body = formData as unknown as FormData;
    get method(): string {
      return this.#method;
    }
  }
  await window.fetch("/upload", new Init());
  expect(seen[2]!.method).toBe("POST");
  expect((seen[2]!.body as Blob).type).toMatch(multipart);
  const copied = Object.defineProperties({}, Object.getOwnPropertyDescriptors(seen[2]!));
  expect((copied as RequestInit).body).toBe(seen[2]!.body);

  await window.fetch("/upload", Object.freeze(new Init()));
  expect(seen[3]!.method).toBe("POST");
  expect((seen[3]!.body as Blob).type).toMatch(multipart);

  // A wrapper's writes to the init it gets stay visible.
  globalThis.fetch = (async (_input: RequestInfo | URL, hostInit?: RequestInit) => {
    hostInit!.body = "replaced";
    (hostInit as { duplex?: string }).duplex = "half";
    seen.push({
      ...hostInit,
      body: hostInit!.body,
      duplex: (hostInit as { duplex?: string }).duplex
    } as RequestInit);
    return new Response("ok");
  }) as typeof fetch;
  const wrapped = new Window({ url: "http://localhost/" });
  await wrapped.fetch("/upload", init);
  await wrapped.fetch("/upload", { method: "POST", body: formData as unknown as FormData });
  for (const sent of seen.slice(4)) {
    expect(sent!.body).toBe("replaced");
    expect((sent as { duplex?: string }).duplex).toBe("half");
  }
  expect(seen).toHaveLength(6);

  // Another FormData made before the link, set by a wrapper, is encoded too.
  globalThis.fetch = (async (_input: RequestInfo | URL, hostInit?: RequestInit) => {
    hostInit!.body = other as unknown as FormData;
    seen.push({ body: hostInit!.body });
    return new Response("ok");
  }) as typeof fetch;
  const otherWindow = new Window({ url: "http://localhost/" });
  await otherWindow.fetch("/upload", { method: "POST", body: formData as unknown as FormData });
  await otherWindow.fetch("/upload", init);
  for (const sent of seen.slice(6)) {
    expect(await (sent!.body as Blob).text()).toContain('name="other"\r\n\r\nvalue');
  }
  expect(seen).toHaveLength(8);

  const request = new window.Request("/upload", init);
  expect(request.headers.get("content-type")).toMatch(multipart);
});

it("passes the caller's init to a replaced host fetch when its body needs no conversion", async () => {
  const seen = mockFetch();
  const window = new Window({ url: "http://localhost/" });
  const formData = new window.FormData();
  formData.append("name", "value");
  const inits: RequestInit[] = [
    { method: "GET", headers: { a: "b" } },
    { method: "POST", body: "text" },
    Object.freeze({ method: "POST", body: new URLSearchParams("a=b") }),
    // Made after the link, so Node's fetch takes it as it is.
    { method: "POST", body: formData as unknown as FormData }
  ];
  for (const init of inits) await window.fetch("/x", init);
  await window.fetch("/x");
  expect(seen).toHaveLength(inits.length + 1);
  inits.forEach((init, index) => expect(seen[index]).toBe(init));
  expect(seen[inits.length]).toBeUndefined();
});
