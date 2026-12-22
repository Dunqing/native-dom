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
