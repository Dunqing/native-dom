import { describe, expect, it } from "vite-plus/test";
import { EventTarget, ScreenDetailed, ScreenDetails, Window } from "../index.js";

it("exposes screen.orientation as a ScreenOrientation EventTarget, as Chromium does", async () => {
  const window = new Window();
  const orientation = window.screen.orientation;
  expect(orientation).toBeInstanceOf(window.ScreenOrientation);
  expect(orientation).toBeInstanceOf(EventTarget);
  expect(() => new window.ScreenOrientation()).toThrow(TypeError);
  expect(orientation.angle).toBe(0);
  expect(orientation.type).toBe("landscape-primary");
  expect(orientation.onchange).toBeNull();
  const events: string[] = [];
  orientation.onchange = () => events.push("handler");
  orientation.addEventListener("change", () => events.push("listener"));
  orientation.dispatchEvent(new window.Event("change"));
  expect(events.sort()).toEqual(["handler", "listener"]);
  await expect(orientation.lock("portrait")).rejects.toMatchObject({ name: "NotSupportedError" });
  await expect(orientation.lock("sideways")).rejects.toBeInstanceOf(TypeError);
  expect(orientation.unlock()).toBeUndefined();
});

it("has navigator.vibrate, which converts the pattern and returns true, as Chromium 158", () => {
  const { navigator, Navigator } = new Window() as unknown as {
    navigator: globalThis.Navigator;
    Navigator: typeof globalThis.Navigator;
  };
  expect(Object.getOwnPropertyDescriptor(Navigator.prototype, "vibrate")).toMatchObject({
    configurable: true,
    enumerable: true,
    writable: true
  });
  expect(Navigator.prototype.vibrate.length).toBe(1);
  // No vibration hardware or user activation needed: every pattern returns true.
  for (const pattern of [100, [100, 50, 100], [], "abc", -1, 1e10, new Array(200).fill(1), {}]) {
    expect(navigator.vibrate(pattern as never)).toBe(true);
  }
  const failed = "Failed to execute 'vibrate' on 'Navigator': ";
  expect(() => (navigator.vibrate as () => boolean)()).toThrow(
    `${failed}1 argument required, but only 0 present.`
  );
  expect(() => navigator.vibrate(Symbol() as never)).toThrow(
    `${failed}Cannot convert a Symbol value to a number`
  );
  expect(() => navigator.vibrate([1, Symbol() as never])).toThrow(
    `${failed}Cannot convert a Symbol value to a number`
  );
  expect(() => navigator.vibrate({ [Symbol.iterator]: 1 } as never)).toThrow(
    `${failed}@@iterator must be a function`
  );
  expect(() => Navigator.prototype.vibrate.call({}, 1 as never)).toThrow("Illegal invocation");
});

it("supports screen details and navigator beacons", async () => {
  const window = new Window();
  const fetchCalls: Array<[string, RequestInit | undefined]> = [];
  (window as unknown as { fetch: typeof window.fetch }).fetch = (
    input: string | URL | globalThis.Request,
    init?: RequestInit
  ) => {
    fetchCalls.push([String(input), init]);
    return Promise.resolve(new Response(null));
  };

  const details = await window.getScreenDetails();
  expect(details).toBeInstanceOf(ScreenDetails);
  expect(details).toBeInstanceOf(EventTarget);
  expect(details.currentScreen).toBeInstanceOf(ScreenDetailed);
  expect(details.currentScreen.width).toBe(1024);
  expect(details.currentScreen.devicePixelRatio).toBe(1);
  expect(details.currentScreen.availLeft).toBe(0);
  expect(details.screens).toEqual([details.currentScreen]);

  expect(window.navigator.sendBeacon("https://example.test/beacon", "payload")).toBe(true);
  expect(fetchCalls).toEqual([
    [
      "https://example.test/beacon",
      {
        body: "payload",
        keepalive: true,
        method: "POST"
      }
    ]
  ]);
});

it("supports clipboard items and permission denial", async () => {
  const window = new Window();
  const item = new window.ClipboardItem({
    "text/html": new window.Blob(["<b>ignored</b>"], { type: "text/html" }),
    "text/plain": "plain"
  });

  await window.navigator.clipboard.write([item]);

  expect(await window.navigator.clipboard.read()).toEqual([item]);
  expect(await window.navigator.clipboard.readText()).toBe("plain");
  expect(await (await item.getType("text/plain")).text()).toBe("plain");

  const permission = await window.navigator.permissions.query({ name: "clipboard-read" });
  expect(await window.navigator.permissions.query({ name: "clipboard-read" })).toBe(permission);
  expect(() => window.navigator.permissions.query({ name: "invalid" })).toThrow(
    "not a valid enum value of type PermissionName"
  );
  permission.state = "denied";
  await expect(window.navigator.clipboard.readText()).rejects.toThrow(
    "Failed to execute 'readText' on 'Clipboard': The request is not allowed"
  );
});

// A documented leniency (docs/migration.md, "Assigning navigator properties"): Chromium
// throws a TypeError for this assignment; jsdom-era stubs rely on it here.
it("lets Object.assign replace navigator.clipboard, unlike Chromium", () => {
  const window = new Window();
  const stub = { read: () => Promise.resolve([]) } as unknown as Clipboard;

  expect(() => Object.assign(window.navigator, { clipboard: stub })).not.toThrow();
  expect(window.navigator.clipboard).toBe(stub);
  const other = new Window();
  expect(other.navigator.clipboard).toBeInstanceOf(other.Clipboard);
});

it("supports URL constructors and blob object URLs", () => {
  const window = new Window();
  const url = new window.URL("/items?filter=all", "https://example.test/base");
  const params = new window.URLSearchParams("a=1&a=2");
  const blob = new window.Blob(["hello"], { type: "text/plain" });
  const firstObjectUrl = window.URL.createObjectURL(blob);
  const secondObjectUrl = window.URL.createObjectURL(blob);
  const file = new window.File(["abc"], "a.txt", {
    lastModified: 123,
    type: "text/plain"
  });

  expect(url.href).toBe("https://example.test/items?filter=all");
  expect(url.origin).toBe("https://example.test");
  expect(url.searchParams.get("filter")).toBe("all");
  expect(params.getAll("a")).toEqual(["1", "2"]);
  expect(blob.size).toBe(5);
  expect(blob.type).toBe("text/plain");
  expect(firstObjectUrl.startsWith("blob:")).toBe(true);
  expect(secondObjectUrl.startsWith("blob:")).toBe(true);
  expect(secondObjectUrl).not.toBe(firstObjectUrl);
  expect(window.URL.revokeObjectURL(firstObjectUrl)).toBeUndefined();
  expect(window.URL.revokeObjectURL(firstObjectUrl)).toBeUndefined();
  expect(file).toBeInstanceOf(window.File);
  expect(file).toBeInstanceOf(window.Blob);
  expect(file.name).toBe("a.txt");
  expect(file.type).toBe("text/plain");
  expect(file.size).toBe(3);
  expect(file.lastModified).toBe(123);
});

it("supports basic Fetch API globals", async () => {
  const window = new Window();
  const headers = new window.Headers({ "x-test": "1" });
  const request = new window.Request("data:text/plain,hello", { headers });
  const response = new window.Response("ok", {
    headers: { "content-type": "text/plain" },
    status: 201
  });
  const fetched = await window.fetch("data:text/plain,hello");

  expect(headers.get("x-test")).toBe("1");
  expect(request.url).toBe("data:text/plain,hello");
  expect(request.headers.get("x-test")).toBe("1");
  expect(response.status).toBe(201);
  expect(response.headers.get("content-type")).toBe("text/plain");
  await expect(response.text()).resolves.toBe("ok");
  expect(fetched.status).toBe(200);
  expect(fetched.ok).toBe(true);
  expect(fetched.headers.get("content-type")).toBe("text/plain");
  await expect(fetched.text()).resolves.toBe("hello");
  expect(new window.AbortController().signal.aborted).toBe(false);
  expect(window.AbortSignal.abort("reason").reason).toBe("reason");
  expect(window.AbortSignal.timeout(1)).toBeInstanceOf(window.AbortSignal);
});

it("resolves relative window.fetch URLs against the window location", async () => {
  const originalFetch = globalThis.fetch;
  const calls: Array<[string, RequestInit | undefined]> = [];
  Object.defineProperty(globalThis, "fetch", {
    configurable: true,
    value: (input: RequestInfo | URL, init?: RequestInit) => {
      calls.push([String(input), init]);
      return Promise.resolve(new Response("ok"));
    }
  });
  try {
    const window = new Window("", "https://example.test/base/page.html");
    const init = { method: "POST" };

    await window.fetch("child?x=1", init);

    expect(calls).toEqual([["https://example.test/base/child?x=1", init]]);
  } finally {
    Object.defineProperty(globalThis, "fetch", {
      configurable: true,
      value: originalFetch
    });
  }
});

it("passes a replaced fetch's result through, and its own errors unchanged", async () => {
  const originalFetch = globalThis.fetch;
  const failure = new TypeError("offline");
  const mocked = { ok: true };
  let result: unknown = mocked;
  Object.defineProperty(globalThis, "fetch", {
    configurable: true,
    value: () => result
  });
  try {
    const window = new Window();
    // A mock that returns a plain value, as some suites install before the window.
    expect(window.fetch("/api")).toBe(mocked);
    // An error of this realm is already the page's TypeError (realm mode converts the host's).
    result = Promise.reject(failure);
    await expect(window.fetch("/api")).rejects.toBe(failure);
  } finally {
    Object.defineProperty(globalThis, "fetch", {
      configurable: true,
      value: originalFetch
    });
  }
});

it("still uses the host transport when window.fetch is installed globally", async () => {
  const window = new Window();
  const originalFetch = Object.getOwnPropertyDescriptor(globalThis, "fetch")!;
  Object.defineProperty(globalThis, "fetch", {
    ...originalFetch,
    value: window.fetch.bind(window)
  });
  try {
    const response = await globalThis.fetch("data:text/plain,hello");
    await expect(response.text()).resolves.toBe("hello");
  } finally {
    Object.defineProperty(globalThis, "fetch", originalFetch);
  }
});

it("creates object URLs while its URL is the global URL", () => {
  const window = new Window();
  const hostURL = globalThis.URL;
  // The Vitest environment installs the window's URL as the global one.
  globalThis.URL = window.URL as unknown as typeof globalThis.URL;
  try {
    const url = window.URL.createObjectURL(new window.Blob(["x"]));
    expect(url.startsWith("blob:")).toBe(true);
    expect(() => window.URL.revokeObjectURL(url)).not.toThrow();
  } finally {
    globalThis.URL = hostURL;
  }
});

it("provides in-memory web storage", () => {
  const window = new Window();

  expect(window.localStorage).toBeInstanceOf(window.Storage);
  expect(window.localStorage.length).toBe(0);

  window.localStorage.setItem("theme", "dark");
  window.localStorage.setItem("count", "1");

  expect(window.localStorage.getItem("theme")).toBe("dark");
  expect(window.localStorage.key(1)).toBe("count");
  expect(window.localStorage.length).toBe(2);
  const storageProperties = window.localStorage as unknown as Record<string, string>;
  expect(storageProperties.theme).toBe("dark");
  expect(Object.keys(window.localStorage)).toEqual(["theme", "count"]);

  storageProperties.count = "2";
  storageProperties.mode = "compact";
  expect(window.localStorage.getItem("count")).toBe("2");
  expect(window.localStorage.getItem("mode")).toBe("compact");
  expect(window.localStorage.length).toBe(3);
  storageProperties.length = "ignored";
  expect(window.localStorage.length).toBe(3);

  window.localStorage.removeItem("theme");
  expect(window.localStorage.getItem("theme")).toBeNull();
  expect(storageProperties.theme).toBeUndefined();

  window.localStorage.clear();
  expect(window.localStorage.length).toBe(0);
});

describe("file inputs and DataTransfer", () => {
  // Checked against Chromium.
  it("assign a DataTransfer's files to a file input", () => {
    const window = new Window();
    const { document } = window;
    const transfer = new window.DataTransfer();
    transfer.items.add(new window.File(["x"], "a.txt"));
    expect(transfer.items[0].webkitGetAsEntry()).toBe(null);
    expect(transfer.files).toBe(transfer.files);
    const text = document.createElement("input") as unknown as { files: unknown };
    expect(text.files).toBe(null);
    const input = document.createElement("input") as unknown as {
      type: string;
      files: unknown;
      value: string;
    };
    input.type = "file";
    input.files = transfer.files;
    expect(input.files).toBe(transfer.files);
    expect(input.value).toBe("C:\\fakepath\\a.txt");
    input.files = null;
    expect(input.files).toBe(transfer.files);
    expect(() => (input.files = [1])).toThrow(TypeError);
  });
});

it("gives navigator no own properties: its attributes are prototype accessors, as Chromium", () => {
  const { navigator } = new Window();
  expect(Object.keys(navigator)).toEqual([]);
  expect({ ...navigator }.userAgent).toBeUndefined();
  expect(typeof navigator.userAgent).toBe("string");
  expect(
    Object.getOwnPropertyDescriptor(Object.getPrototypeOf(navigator), "userAgent")?.get
  ).toBeTypeOf("function");
});

it("canonicalizes about:blank and localhost root URLs in Location without losing fields", () => {
  const blank = new Window({ url: "about:blank" });
  expect(blank.location.href).toBe("about:blank");
  expect(blank.location.origin).toBe("null");
  expect(blank.location.protocol).toBe("about:");
  expect(blank.location.pathname).toBe("blank");
  blank.close();

  const localNoSlash = new Window({ url: "http://localhost:3000" });
  expect(localNoSlash.location.href).toBe("http://localhost:3000/");
  expect(localNoSlash.location.origin).toBe("http://localhost:3000");
  expect(localNoSlash.location.protocol).toBe("http:");
  expect(localNoSlash.location.host).toBe("localhost:3000");
  expect(localNoSlash.location.hostname).toBe("localhost");
  expect(localNoSlash.location.port).toBe("3000");
  expect(localNoSlash.location.pathname).toBe("/");
  localNoSlash.close();

  const httpsDefaultPort = new Window({ url: "https://localhost:443/" });
  expect(httpsDefaultPort.location.href).toBe("https://localhost/");
  expect(httpsDefaultPort.location.origin).toBe("https://localhost");
  expect(httpsDefaultPort.location.port).toBe("");
  httpsDefaultPort.close();
});

it("reuses host URL outside realm mode and updates cached Location parts across mutations", () => {
  const window = new Window({ url: "https://example.com:8443/a/b?x=1#top" });
  expect(window.URL).toBe(globalThis.URL);
  expect(new window.URL("https://example.com/") instanceof globalThis.URL).toBe(true);
  expect(window.location.protocol).toBe("https:");
  expect(window.location.hostname).toBe("example.com");
  expect(window.location.port).toBe("8443");
  expect(window.location.pathname).toBe("/a/b");
  expect(window.location.search).toBe("?x=1");
  expect(window.location.hash).toBe("#top");

  window.location.hash = "#next";
  expect(window.location.hash).toBe("#next");
  expect(window.location.href).toBe("https://example.com:8443/a/b?x=1#next");

  window.history.replaceState(null, "", "/c?y=2");
  expect(window.location.pathname).toBe("/c");
  expect(window.location.search).toBe("?y=2");
  expect(window.location.hash).toBe("");
  expect(window.location.protocol).toBe("https:");

  // Patching URL.prototype getters cannot capture or corrupt Location's cached URL.
  const origDesc = Object.getOwnPropertyDescriptor(globalThis.URL.prototype, "pathname")!;
  let captured: URL | null = null;
  Object.defineProperty(globalThis.URL.prototype, "pathname", {
    configurable: true,
    get() {
      captured = this as URL;
      return origDesc.get!.call(this);
    }
  });
  try {
    expect(window.location.pathname).toBe("/c");
    expect(captured).toBeNull();
  } finally {
    Object.defineProperty(globalThis.URL.prototype, "pathname", origDesc);
  }
  window.close();
});

it("accepts a Request signal that can't be extended", () => {
  const window = new Window();
  const controller = new window.AbortController();
  Object.preventExtensions(controller.signal);
  const request = new window.Request("/path", { signal: controller.signal });
  const clone = request.clone();
  controller.abort("why");
  expect(request.signal.aborted).toBe(true);
  expect(request.signal.reason).toBe("why");
  expect(clone.signal.aborted).toBe(true);
  window.close();
});

it("marks Request signals aborted before the source event and fires them afterwards", () => {
  const window = new Window();
  for (const composite of [false, true]) {
    const controller = new window.AbortController();
    const { signal } = controller;
    const source = composite ? window.AbortSignal.any([signal]) : signal;
    const log: string[] = [];
    const init = Object.freeze({
      get signal() {
        log.push(this === init ? "read" : "wrong receiver");
        return source;
      }
    });
    const request = new window.Request("/path", init);
    const copy = new window.Request(request);
    const clone = request.clone();
    const independent = new window.Request(request, { signal: null });
    const signals = [request.signal, copy.signal, clone.signal];
    expect(new Set(signals).size).toBe(3);
    for (const dependent of signals) {
      dependent.addEventListener("abort", () => log.push("dependent"));
    }
    signal.addEventListener("abort", () => {
      log.push(`source: ${signals.every((s) => s.aborted && s.reason === "why")}`);
    });
    controller.abort("why");
    expect(log).toEqual(["read", "source: true", "dependent", "dependent", "dependent"]);
    expect(independent.signal.aborted).toBe(false);
    expect(request.signal).toBe(signals[0]);
    expect(request.clone().signal.reason).toBe("why");
  }
  window.close();
});
