import { expect, it, vi } from "vite-plus/test";
import { PopStateEvent, Window } from "./index.js";
import { HAPPY_DOM_API } from "./internal-symbols.js";
import { resetWindow } from "./window-reset.js";

it("makes the window's and document's location and Location's members unforgeable", () => {
  // [LegacyUnforgeable], as in Chromium: own, non-configurable properties.
  const window = new Window({ url: "http://localhost/start" });
  for (const key of ["window", "document", "location", "top"]) {
    const descriptor = Object.getOwnPropertyDescriptor(window, key);
    expect(descriptor, key).toMatchObject({ configurable: false, enumerable: true });
    expect(typeof descriptor?.get, key).toBe("function");
  }
  expect(window.window).toBe(window);
  expect(window.top).toBe(window);
  expect(() => Object.defineProperty(window, "location", { value: {} })).toThrow(TypeError);
  expect(Reflect.deleteProperty(window, "location")).toBe(false);
  expect(Reflect.set(window, "document", null)).toBe(false);
  // [PutForwards=href]: assigning location navigates, which in native-dom changes the URL.
  (window as unknown as { location: unknown }).location = new URL("http://localhost/next");
  expect(window.location.href).toBe("http://localhost/next");
  (window as unknown as { location: unknown }).location = "#next";
  expect(window.location.hash).toBe("#next");

  const { document } = window;
  expect(Object.getOwnPropertyDescriptor(document, "location")).toMatchObject({
    configurable: false,
    enumerable: true
  });
  expect(document.location).toBe(window.location);
  expect(Reflect.deleteProperty(document, "location")).toBe(false);
  (document as unknown as { location: unknown }).location = "#from-document";
  expect(window.location.hash).toBe("#from-document");
  const created = document.implementation.createHTMLDocument();
  expect(created.location).toBeNull();
  (created as unknown as { location: unknown }).location = "/ignored";
  expect(window.location.hash).toBe("#from-document");

  const { location } = window;
  expect(Object.getOwnPropertyNames(window.Location.prototype)).toEqual(["constructor"]);
  for (const key of ["href", "origin", "protocol", "host", "hostname", "port"]) {
    expect(Object.getOwnPropertyDescriptor(location, key), key).toMatchObject({
      configurable: false,
      enumerable: true
    });
  }
  for (const key of ["pathname", "search", "hash", "assign", "replace", "reload", "toString"]) {
    expect(Object.getOwnPropertyDescriptor(location, key), key).toMatchObject({
      configurable: false,
      enumerable: true
    });
  }
  expect(Object.getOwnPropertyDescriptor(location, "assign")?.writable).toBe(false);
  expect(() => vi.spyOn(location, "reload")).toThrow(TypeError);
  expect(Object.getOwnPropertyDescriptor(location, "valueOf")).toEqual({
    value: Object.prototype.valueOf,
    writable: false,
    enumerable: false,
    configurable: false
  });
  expect(Object.getOwnPropertyDescriptor(location, Symbol.toPrimitive)).toEqual({
    value: undefined,
    writable: false,
    enumerable: false,
    configurable: false
  });
  expect(String(location)).toBe("http://localhost/next#from-document");
});

it("supports location and history state basics", async () => {
  const window = new Window();
  const states: unknown[] = [];
  const hashChanges: InstanceType<typeof window.HashChangeEvent>[] = [];

  window.addEventListener("popstate", (event) => {
    states.push((event as PopStateEvent).state);
  });
  window.addEventListener("hashchange", (event) => {
    hashChanges.push(event as InstanceType<typeof window.HashChangeEvent>);
  });

  window[HAPPY_DOM_API].setURL("http://localhost/base");
  expect(window.location.origin).toBe("http://localhost");
  expect(window.location.protocol).toBe("http:");
  expect(window.location.host).toBe("localhost");
  expect(window.location.pathname).toBe("/base");

  window.history.replaceState({ page: 1 }, "", "/first?tab=a#top");
  expect(window.history.length).toBe(1);
  expect(window.history.state).toEqual({ page: 1 });
  expect(window.location.href).toBe("http://localhost/first?tab=a#top");
  expect(window.location.search).toBe("?tab=a");
  expect(window.location.hash).toBe("#top");

  window.history.pushState({ page: 2 }, "", "/second");
  expect(window.history.length).toBe(2);
  expect(window.history.state).toEqual({ page: 2 });
  expect(window.location.pathname).toBe("/second");

  window.history.back();
  expect(window.history.state).toEqual({ page: 2 });
  expect(window.location.pathname).toBe("/second");
  expect(states).toEqual([]);
  // A listener registered immediately after back() still sees the traversal.
  const popped = new Promise<PopStateEvent>((resolve) => {
    window.addEventListener("popstate", (event) => resolve(event as PopStateEvent), { once: true });
  });
  await Promise.resolve();
  expect(window.history.state).toEqual({ page: 2 });
  const event = await popped;
  expect(event.isTrusted).toBe(true);
  expect(event.state).toBe(window.history.state);
  expect(window.history.state).toEqual({ page: 1 });
  expect(window.location.pathname).toBe("/first");
  expect(states).toEqual([{ page: 1 }]);

  // Navigation to another URL only changes the URL: the document stays, and history
  // gets no entry (happy-dom's Window does the same).
  const document = window.document;
  window.location.assign("/assigned");
  expect(window.location.href).toBe("http://localhost/assigned");
  window.location.href = "https://other.test/page?x=1";
  expect(window.location.origin).toBe("https://other.test");
  window.location.pathname = "/path";
  window.location.search = "?q=1";
  expect(window.location.href).toBe("https://other.test/path?q=1");
  // A different path with a fragment is not a fragment navigation: no hashchange.
  window.location.replace("/replaced#hash");
  expect(window.location.href).toBe("https://other.test/replaced#hash");
  (window as unknown as { location: string }).location = "http://localhost/first?tab=a#top";
  expect(window.location.href).toBe("http://localhost/first?tab=a#top");
  expect(window.document).toBe(document);
  expect(window.history.length).toBe(2);

  // A reload or a javascript: URL would need a load or script: NotSupportedError, and the
  // URL stays as it was.
  for (const navigate of [
    () => window.location.reload(),
    () => (window.location.href = "javascript:void 0"),
    () => window.location.assign("JavaScript:void 0")
  ]) {
    expect(navigate).toThrow(
      expect.objectContaining({
        name: "NotSupportedError",
        message: expect.stringContaining("migration.md#navigation")
      })
    );
  }
  expect(window.location.href).toBe("http://localhost/first?tab=a#top");
  window.history.replaceState(null, "", "/replaced");

  // A fragment navigation updates the URL and fires hashchange.
  window.location.replace("#hash");
  expect(window.location.href).toBe("http://localhost/replaced#hash");
  window.location.hash = "#next";
  expect(window.location.href).toBe("http://localhost/replaced#next");
  expect(hashChanges).toEqual([]);
  await window[HAPPY_DOM_API].waitUntilComplete();

  expect(hashChanges.map((event) => [event.oldURL, event.newURL])).toEqual([
    ["http://localhost/replaced", "http://localhost/replaced#hash"],
    ["http://localhost/replaced#hash", "http://localhost/replaced#next"]
  ]);
  expect(hashChanges[0]).toBeInstanceOf(window.HashChangeEvent);
});

it("traverses queued entries in order and updates state and URL before popstate", async () => {
  const window = new Window({ url: "https://example.test/start" });
  const { history, location } = window;
  const events: unknown[] = [];
  window.addEventListener("popstate", (event) => {
    events.push([(event as PopStateEvent).state, history.state, location.pathname, location.hash]);
  });
  window.addEventListener("hashchange", () => events.push("hashchange"));
  history.replaceState(0, "", "/start");
  history.pushState(1, "", "/next#one");
  history.pushState(2, "", "/next#two");
  history.go(-2);
  expect(history.state).toBe(2);
  await window[HAPPY_DOM_API].waitUntilComplete();
  expect(events).toEqual([[0, 0, "/start", ""]]);

  history.forward();
  history.forward();
  expect(history.state).toBe(0);
  await window[HAPPY_DOM_API].waitUntilComplete();
  expect(events).toEqual([
    [0, 0, "/start", ""],
    [1, 1, "/next", "#one"],
    [2, 2, "/next", "#two"],
    "hashchange"
  ]);
  history.go(1);
  history.go(-3);
  history.go(0.5);
  await window[HAPPY_DOM_API].waitUntilComplete();
  expect(events).toHaveLength(4);
});

it("starts new requests from a pushed entry without cancelling a queued back", async () => {
  const window = new Window({ url: "https://example.test/" });
  const { history } = window;
  const states: unknown[] = [];
  window.addEventListener("popstate", () => states.push(history.state));
  history.replaceState(0, "", "/0");
  history.pushState(1, "", "/1");
  history.back();
  history.pushState(9, "", "/9");
  expect(history.length).toBe(3);
  history.forward();
  await window[HAPPY_DOM_API].waitUntilComplete();
  expect(states).toEqual([0]);
  expect(window.location.pathname).toBe("/0");
  expect(history.length).toBe(2);

  history.forward();
  await window[HAPPY_DOM_API].waitUntilComplete();
  expect(history.length).toBe(3);
  history.back();
  history.pushState(9, "", "/9");
  history.back();
  await window[HAPPY_DOM_API].waitUntilComplete();
  expect(states).toEqual([0, 1, 0, 1]);
  expect(window.location.pathname).toBe("/1");
});

it("ignores traversals outside the active entry's range even while a go is pending", async () => {
  const window = new Window();
  const { history } = window;
  const states: unknown[] = [];
  window.addEventListener("popstate", () => states.push(history.state));
  history.replaceState(0, "");
  history.pushState(1, "");
  history.pushState(2, "");
  history.go(-2);
  history.forward();
  await window[HAPPY_DOM_API].waitUntilComplete();
  expect(states).toEqual([0]);
  history.go(2);
  history.back();
  await window[HAPPY_DOM_API].waitUntilComplete();
  expect(states).toEqual([0, 2]);
});

it("treats an empty fragment like an absent one only in the hash setter", async () => {
  const url = "https://example.test/";
  const window = new Window({ url });
  const changes: string[] = [];
  window.addEventListener("hashchange", (event) => {
    changes.push((event as InstanceType<typeof window.HashChangeEvent>).newURL);
  });
  window.location.hash = "#";
  expect(window.location.href).toBe(url);
  window.location.assign("#");
  expect(window.location.href).toBe(url + "#");
  window.location.hash = "";
  expect(window.location.href).toBe(url + "#");
  window.location.hash = "#old";
  window.location.hash = "";
  expect(window.location.href).toBe(url + "#");
  await window[HAPPY_DOM_API].waitUntilComplete();
  expect(changes).toEqual([url + "#", url + "#old", url + "#"]);
});

it("dispatches a trusted hashchange after traversing from an empty to an absent fragment", async () => {
  const window = new Window({ url: "https://example.test/" });
  const { history } = window;
  const events: string[] = [];
  window.addEventListener("popstate", () => events.push("popstate"));
  window.addEventListener("hashchange", (event) => events.push(`hashchange:${event.isTrusted}`));
  history.pushState(1, "", "#");
  history.back();
  await window[HAPPY_DOM_API].waitUntilComplete();
  expect(events).toEqual(["popstate", "hashchange:true"]);
});

it("discards a queued hashchange when reset after popstate", async () => {
  const window = new Window({ url: "https://example.test/" });
  window.history.pushState(1, "", "#old");
  window.history.back();
  await new Promise<void>((resolve) => {
    window.addEventListener("popstate", () => resolve(), { once: true });
  });
  resetWindow(window);
  const listener = vi.fn();
  window.addEventListener("hashchange", listener);
  await window[HAPPY_DOM_API].waitUntilComplete();
  expect(listener).not.toHaveBeenCalled();
  window.location.hash = "#new";
  await window[HAPPY_DOM_API].waitUntilComplete();
  expect(listener).toHaveBeenCalledTimes(1);
});

it("discards pending traversals when the window is reset or closed", async () => {
  const window = new Window({ url: "https://example.test/start" });
  const { history } = window;
  const listener = vi.fn();
  window.addEventListener("popstate", listener);
  history.pushState(1, "", "/old");
  history.back();
  resetWindow(window);
  history.pushState(2, "", "/new");
  await window[HAPPY_DOM_API].waitUntilComplete();
  expect(history.state).toBe(2);
  history.back();
  window.close();
  await new Promise((resolve) => setTimeout(resolve, 0));
  expect(listener).not.toHaveBeenCalled();
  expect(history.state).toBe(2);
});

it("runs a microtask checkpoint after each popstate and hashchange listener of a traversal", async () => {
  // As in Chromium 158 (probed with Playwright): a traversal fires its events from a task, so
  // microtasks a listener queues run before the next listener. vue-router's popstate listener
  // starts its guards in a microtask, and Vuetify's VDialog listens after it.
  const window = new Window({ url: "http://localhost/start" });
  const log: string[] = [];
  for (const type of ["popstate", "hashchange"]) {
    window.addEventListener(
      type,
      (event) => {
        log.push(`${type} capture`);
        void Promise.resolve().then(() => {
          log.push(
            `${type} microtask ${event.eventPhase} ${(window as unknown as { event: unknown }).event === event}`
          );
          void Promise.resolve().then(() => log.push(`${type} nested microtask`));
        });
      },
      true
    );
    window.addEventListener(type, () => log.push(`${type} once`), { once: true });
  }
  (window as unknown as { onpopstate: () => void }).onpopstate = () => log.push("popstate handler");
  window.history.pushState(1, "", "#a");
  window.history.back();
  await new Promise((resolve) => setTimeout(resolve, 10));
  expect(log).toEqual([
    "popstate capture",
    "popstate microtask 2 true",
    "popstate nested microtask",
    "popstate once",
    "popstate handler",
    "hashchange capture",
    "hashchange microtask 2 true",
    "hashchange nested microtask",
    "hashchange once"
  ]);

  // A dispatch from script has script on the stack, so its microtasks wait for the dispatch.
  log.length = 0;
  window.dispatchEvent(new PopStateEvent("popstate"));
  log.push("dispatched");
  await new Promise((resolve) => setTimeout(resolve, 0));
  expect(log).toEqual([
    "popstate capture",
    "popstate handler",
    "dispatched",
    "popstate microtask 0 false",
    "popstate nested microtask"
  ]);
  window.close();
});

it("runs a listener added during a traversal's capture pass in its bubble pass", async () => {
  const window = new Window({ url: "http://localhost/start" });
  const log: string[] = [];
  window.addEventListener(
    "popstate",
    () => {
      log.push("capture");
      void Promise.resolve().then(() =>
        window.addEventListener("popstate", () => log.push("added"))
      );
    },
    { capture: true, once: true }
  );
  window.history.pushState(1, "", "/next");
  window.history.back();
  await new Promise((resolve) => setTimeout(resolve, 10));
  expect(log).toEqual(["capture", "added"]);
  window.close();
});

it("fires a traversal's popstate listeners back to back when its task is on a fake clock", () => {
  // The task runs inside the test's call to advance the clock, with script on the stack.
  // The environments' windows keep their own timers; this window takes the fake ones.
  const window = new Window({ url: "http://localhost/start" });
  vi.useFakeTimers();
  Object.defineProperty(window, "setTimeout", { configurable: true, value: globalThis.setTimeout });
  try {
    const log: string[] = [];
    window.addEventListener("popstate", () => {
      log.push("first");
      void Promise.resolve().then(() => log.push("microtask"));
    });
    window.addEventListener("popstate", () => log.push("second"));
    window.addEventListener("hashchange", () => log.push("hashchange"));
    window.history.pushState(1, "", "#a");
    window.history.back();
    vi.runAllTimers();
    expect(log).toEqual(["first", "second", "hashchange"]);
  } finally {
    vi.useRealTimers();
    window.close();
  }
});
