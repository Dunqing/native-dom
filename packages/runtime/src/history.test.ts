import { expect, it, vi } from "vite-plus/test";
import { type HTMLIFrameElement, PopStateEvent, Window } from "./index.js";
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
  for (const key of [
    "pathname",
    "search",
    "hash",
    "ancestorOrigins",
    "assign",
    "replace",
    "reload",
    "toString"
  ]) {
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

type UnloadWindow = { event: unknown; onbeforeunload: unknown; BeforeUnloadEvent: unknown };
type UnloadEvent = { returnValue: string };

it("fires beforeunload inside reload() before throwing, as Chromium 158 does", () => {
  const window = new Window({ url: "http://localhost/page" });
  const view = window as unknown as UnloadWindow;
  const document = window.document;
  const log: unknown[] = [];
  const errors: unknown[] = [];
  window.addEventListener("error", (event) =>
    errors.push((event as unknown as { message: string }).message)
  );
  window.addEventListener(
    "beforeunload",
    (event) => {
      log.push("capture");
      expect(event.eventPhase).toBe(event.AT_TARGET);
    },
    true
  );
  window.addEventListener("beforeunload", (event) => {
    // Chromium's legacy target: the document, while the window's listeners run.
    expect(event).toBeInstanceOf(view.BeforeUnloadEvent as typeof Event);
    expect([event.isTrusted, event.cancelable, event.bubbles, event.composed]).toEqual([
      true,
      true,
      false,
      false
    ]);
    expect([event.target, event.currentTarget, view.event]).toEqual([document, window, event]);
    expect((event as unknown as UnloadEvent).returnValue).toBe("");
    log.push("bubble");
    // A reload() from a listener does nothing and fires nothing again.
    window.location.reload();
    log.push("nested returned");
  });
  window.addEventListener("beforeunload", () => {
    throw new Error("boom");
  });
  expect(() => window.location.reload()).toThrow(
    expect.objectContaining({ name: "NotSupportedError" })
  );
  // A listener's error is reported and doesn't stop the reload.
  expect(log).toEqual(["capture", "bubble", "nested returned"]);
  expect(errors).toEqual(["Uncaught Error: boom"]);
  expect(view.event).toBeUndefined();
  expect(document.defaultView).toBe(window);
});

it("still throws from reload() when beforeunload is canceled", () => {
  // Headless Chromium accepts the prompt a canceled beforeunload asks for, and reloads.
  const window = new Window({ url: "http://localhost/page" });
  const seen: [boolean, string][] = [];
  (window as unknown as UnloadWindow).onbeforeunload = () => "unsaved";
  window.addEventListener("beforeunload", (event) => {
    event.preventDefault();
    seen.push([event.defaultPrevented, (event as unknown as UnloadEvent).returnValue]);
  });
  window.addEventListener("beforeunload", (event) => {
    seen.push([event.defaultPrevented, (event as unknown as UnloadEvent).returnValue]);
  });
  expect(() => window.location.reload()).toThrow(
    expect.objectContaining({ name: "NotSupportedError" })
  );
  // The handler ran first, from its slot: its return value set returnValue.
  expect(seen).toEqual([
    [true, "unsaved"],
    [true, "unsaved"]
  ]);
  expect(window.location.href).toBe("http://localhost/page");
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
  // The traversal task queues hashchange as another task, so a fixed wait expires before it
  // when the loop stalls past both due times (as on a loaded CI runner).
  const complete = window[HAPPY_DOM_API].waitUntilComplete();
  const stalled = Date.now();
  while (Date.now() - stalled < 20);
  await complete;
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

// "Can have its URL rewritten", measured in Chromium 158.0.8127.88 (Playwright): each row is
// [document URL, pushState()'s url, the resulting location.href or null for a SecurityError].
// Chromium relaxes the HTML Standard twice (Blink's CanChangeToUrlForHistoryApi): an
// opaque-origin document may also change its query (about:blank?x).
const rewriteMatrix: [string, string, string | null][] = [
  ["http://a.test:8000/dir/page?q#f", "/x", "http://a.test:8000/x"],
  ["http://a.test:8000/dir/page?q#f", "http://A.TEST:8000/y", "http://a.test:8000/y"],
  ["http://a.test:8000/dir/page?q#f", "//a.test:8000/z", "http://a.test:8000/z"],
  ["http://a.test:8000/dir/page?q#f", "", "http://a.test:8000/dir/page?q#f"],
  ["http://a.test:8000/dir/page?q#f", "#h", "http://a.test:8000/dir/page?q#h"],
  ["http://a.test:8000/dir/page?q#f", "?q2", "http://a.test:8000/dir/page?q2"],
  ["http://a.test:8000/dir/page?q#f", "http://a.test/y", null],
  ["http://a.test:8000/dir/page?q#f", "http://a.test:8001/y", null],
  ["http://a.test:8000/dir/page?q#f", "https://a.test:8000/y", null],
  ["http://a.test:8000/dir/page?q#f", "http://b.test:8000/y", null],
  ["http://a.test:8000/dir/page?q#f", "//b.test/z", null],
  ["http://a.test:8000/dir/page?q#f", "http://user:pw@a.test:8000/y", null],
  ["http://a.test:8000/dir/page?q#f", "http://user@a.test:8000/y", null],
  ["http://a.test:8000/dir/page?q#f", "http://[", null],
  ["http://a.test:8000/dir/page?q#f", "about:blank", null],
  ["http://a.test:8000/dir/page?q#f", "data:text/html,x", null],
  ["http://a.test:8000/dir/page?q#f", "blob:http://a.test:8000/abc", null],
  ["http://a.test:8000/dir/page?q#f", "javascript:1", null],
  ["http://a.test:8000/dir/page?q#f", "file:///tmp/x", null],
  ["http://a.test/", "http://a.test:80/y", "http://a.test/y"],
  ["http://a.test/", "http://a.test:81/y", null],
  ["http://a.test/", "http://sub.a.test/y", null],
  ["https://a.test/", "https://a.test:443/y", "https://a.test/y"],
  ["https://a.test/", "http://a.test/y", null],
  ["http://user:pw@a.test/p", "http://a.test/y", null],
  ["http://user:pw@a.test/p", "http://other@a.test/y", null],
  ["about:blank", "about:blank#x", "about:blank#x"],
  ["about:blank", "#x", "about:blank#x"],
  ["about:blank", "about:blank?x", "about:blank?x"],
  ["about:blank", "", "about:blank"],
  ["about:blank", "/x", null],
  ["about:blank", "?q", null],
  ["about:blank", "about:srcdoc", null],
  ["about:blank", "http://a.test/", null],
  ["data:text/html,<p>x", "#f", "data:text/html,<p>x#f"],
  ["data:text/html,<p>x", "data:text/html,<p>y", null],
  ["data:text/html,<p>x", "?q", null],
  ["file:///tmp/f.html", "?q", "file:///tmp/f.html?q"],
  ["file:///tmp/f.html", "#f", "file:///tmp/f.html#f"],
  ["file:///tmp/f.html", "file:///tmp/g.html", null],
  ["file:///tmp/f.html", "file://host/tmp/f.html", null],
  ["file:///tmp/f.html", "http://a.test/", null]
];

it.each(rewriteMatrix)("pushState and replaceState from %j to %j", (documentUrl, url, expected) => {
  for (const method of ["pushState", "replaceState"] as const) {
    const window = new Window({ url: documentUrl });
    const { history, location } = window;
    if (expected === null) {
      expect(() => history[method](1, "", url)).toThrow(
        expect.objectContaining({ name: "SecurityError", code: 18 })
      );
      // The entry and the URL stay as they were.
      expect([location.href, history.length, history.state]).toEqual([documentUrl, 1, null]);
    } else {
      history[method](1, "", url);
      expect([location.href, history.length]).toEqual([expected, method === "pushState" ? 2 : 1]);
    }
    window.close();
  }
});

it("throws Chromium's SecurityError message for a URL it can't rewrite to", () => {
  const window = new Window({ url: "http://a.test:8000/dir/page?q#f" });
  const { history } = window;
  const message = (method: "pushState" | "replaceState", url: string) => {
    try {
      history[method](null, "", url);
    } catch (error) {
      expect(error).toBeInstanceOf(window.DOMException);
      return (error as DOMException).message;
    }
    throw new Error("no exception");
  };
  // Chromium 158.0.8127.88's messages.
  expect(message("pushState", "//b.test/z")).toBe(
    "Failed to execute 'pushState' on 'History': A history state object with URL 'http://b.test/z' cannot be created in a document with origin 'http://a.test:8000' and URL 'http://a.test:8000/dir/page?q#f'."
  );
  expect(message("replaceState", "http://a.test:8001/y")).toBe(
    "Failed to execute 'replaceState' on 'History': A history state object with URL 'http://a.test:8001/y' cannot be created in a document with origin 'http://a.test:8000' and URL 'http://a.test:8000/dir/page?q#f'."
  );
  // A URL over 1,024 characters keeps its first 511 and last 510 (Blink's KURL::ElidedString).
  const long = "http://b.test/" + "x".repeat(2000);
  expect(message("pushState", long)).toContain(
    `URL '${long.slice(0, 511)}...${long.slice(-510)}' cannot`
  );
  window.close();

  // A relative URL that doesn't parse shows as empty, and about:blank's origin is opaque.
  const blank = new Window();
  expect(() => blank.history.pushState(null, "", "/x")).toThrow(
    "Failed to execute 'pushState' on 'History': A history state object with URL '' cannot be created in a document with origin 'null' and URL 'about:blank'."
  );
  blank.close();
});

it("parses pushState's URL against the document's base URL", () => {
  // In Chromium 158, a <base> at another origin makes every relative URL cross-origin;
  // the empty string still means the document's URL.
  const window = new Window({ url: "http://a.test/based/p" });
  window.document.head.innerHTML = '<base href="http://cdn.test/assets/">';
  expect(() => window.history.pushState(null, "", "x")).toThrow(
    "A history state object with URL 'http://cdn.test/assets/x' cannot be created"
  );
  window.history.pushState(null, "", "");
  window.history.pushState(null, "", "http://a.test/based/q");
  expect(window.location.href).toBe("http://a.test/based/q");
  window.document.head.innerHTML = '<base href="/other/">';
  window.history.replaceState(null, "", "x");
  expect(window.location.href).toBe("http://a.test/other/x");
  window.close();
});

it("resolves against Location's fallback base when the document's URL doesn't parse", () => {
  // Location keeps such a URL as is; a browser has no such document, so nothing is checked.
  const window = new Window({ url: "http://[" });
  expect(window.location.href).toBe("http://[");
  window.history.pushState(null, "", "next");
  expect(window.location.href).toBe("http://localhost/next");
  window.close();
});

it("keeps navigating to another origin through location", async () => {
  // Location's setters change the URL in place (docs/migration.md, Navigation); only the
  // history API checks the origin.
  const window = new Window({ url: "http://a.test/p" });
  window.location.href = "https://b.test/q";
  expect(window.location.origin).toBe("https://b.test");
  window.location.assign("about:blank");
  expect(window.location.origin).toBe("null");
  window.history.replaceState(null, "", "#ok");
  expect(window.location.href).toBe("about:blank#ok");
  await window[HAPPY_DOM_API].waitUntilComplete();
  window.close();
});

it("gives Location the HTML Standard's exotic [[SetPrototypeOf]] and [[PreventExtensions]]", () => {
  const window = new Window({ url: "http://localhost/start" });
  const { location, Location } = window;
  expect(Object.getPrototypeOf(Location)).toBe(Function.prototype);
  expect(Object.getPrototypeOf(Location.prototype)).toBe(Object.prototype);
  expect(Object.getPrototypeOf(location)).toBe(Location.prototype);
  expect(location).toBeInstanceOf(Location);
  expect(() => Object.setPrototypeOf(location, {})).toThrow(TypeError);
  expect(() => {
    (location as unknown as { __proto__: object }).__proto__ = {};
  }).toThrow(TypeError);
  expect(Reflect.setPrototypeOf(location, null)).toBe(false);
  expect(Reflect.setPrototypeOf(location, Location.prototype)).toBe(true);
  expect(() => Object.preventExtensions(location)).toThrow(TypeError);
  expect(Reflect.preventExtensions(location)).toBe(false);
  expect(Object.isExtensible(location)).toBe(true);
  // A chain through location ends the cycle check, as Location's own [[GetPrototypeOf]] does.
  Object.setPrototypeOf(Location.prototype, location);
  expect(Object.getPrototypeOf(Location.prototype)).toBe(location);
  Object.setPrototypeOf(Location.prototype, Object.prototype);
  // The stringifier checks its receiver.
  expect(() => location.toString.call({})).toThrow(new TypeError("Illegal invocation"));
  expect(String(location as unknown)).toBe("http://localhost/start");
  window.close();
});

it("throws SyntaxError for a URL that doesn't parse and a protocol that isn't a scheme", () => {
  const window = new Window({ url: "http://localhost/start" });
  const { location } = window;
  expect(() => location.assign("http://:")).toThrow(
    expect.objectContaining({
      name: "SyntaxError",
      message: "Failed to execute 'assign' on 'Location': 'http://:' is not a valid URL."
    })
  );
  expect(() => location.replace("//")).toThrow(expect.objectContaining({ name: "SyntaxError" }));
  expect(() => (location.href = "http://[")).toThrow(
    expect.objectContaining({
      name: "SyntaxError",
      message: "Failed to set the 'href' property on 'Location': 'http://[' is not a valid URL."
    })
  );
  for (const value of ["\x00", ":", " x", "x!", "1http", "\t", "†"]) {
    expect(() => (location.protocol = value), JSON.stringify(value)).toThrow(
      expect.objectContaining({
        name: "SyntaxError",
        message: `Failed to set the 'protocol' property on 'Location': '${value}' is an invalid protocol.`
      })
    );
  }
  expect(location.href).toBe("http://localhost/start");
  // Tabs and newlines are dropped, and the value ends at its first ":".
  location.protocol = "\thtt\nps:x";
  expect(location.href).toBe("https://localhost/start");
  // A scheme other than HTTP(S) navigates nowhere, as in Chromium 158.
  for (const value of ["ftp", "ws", "file", "about", "foo"]) {
    location.protocol = value;
  }
  expect(location.href).toBe("https://localhost/start");
  window.close();
});

it("adds a history entry for a fragment navigation, as Chromium 158 does", async () => {
  const window = new Window({ url: "http://localhost/page" });
  const { history, location } = window;
  history.replaceState("start", "");
  location.hash = "#a";
  expect([history.length, history.state]).toEqual([2, null]);
  // The URL the document already has leaves the entry and its state alone.
  history.replaceState("kept", "");
  location.hash = "a";
  location.assign("#a");
  location.href = location.toString();
  expect([history.length, history.state]).toEqual([2, "kept"]);
  location.assign("#b");
  expect([history.length, history.state]).toEqual([3, null]);

  history.replaceState("replaced", "");
  location.replace("#c");
  expect([history.length, history.state, location.hash]).toEqual([3, null, "#c"]);
  // Traversals run in order, each firing hashchange (WPT the-history-interface/004.html).
  const hashes: string[] = [];
  window.addEventListener("hashchange", (event) =>
    hashes.push((event as InstanceType<typeof window.HashChangeEvent>).newURL)
  );
  await window[HAPPY_DOM_API].waitUntilComplete();
  hashes.length = 0;
  history.go(-1);
  history.go(-1);
  expect(location.hash).toBe("#c");
  await window[HAPPY_DOM_API].waitUntilComplete();
  expect(hashes).toEqual(["http://localhost/page#a", "http://localhost/page"]);
  expect([location.href, history.state]).toEqual(["http://localhost/page", "start"]);
  window.close();
});

it("records fragment navigations only in the window's own History", () => {
  const window = new Window({ url: "http://localhost/page" });
  const other = new window.History(window.location);
  window.location.hash = "a";
  expect([window.history.length, other.length]).toEqual([2, 1]);
  window.close();
});

it("makes a removed iframe's Location do nothing and its History throw", () => {
  const window = new Window({ url: "http://localhost/top" });
  const { document } = window;
  const iframe = document.createElement("iframe") as HTMLIFrameElement;
  document.body.append(iframe);
  const frame = iframe.contentWindow!;
  const { location, history } = frame;
  expect(window.frameElement).toBeNull();
  expect(frame.frameElement).toBe(iframe);
  const ancestorOrigins = location.ancestorOrigins;
  expect([...ancestorOrigins]).toEqual(["http://localhost"]);
  expect(location.ancestorOrigins).toBe(ancestorOrigins);
  expect(window.location.ancestorOrigins.length).toBe(0);
  history.pushState(null, "", "#ok");
  // The initial about:blank document's entry is replaced, as in Chromium 158.
  expect(history.length).toBe(1);

  iframe.remove();
  expect(frame.location).toBe(location);
  expect(frame.frameElement).toBeNull();
  location.href = "http://localhost/elsewhere";
  location.assign("http://:");
  location.replace("/x");
  const beforeUnload = vi.fn();
  frame.addEventListener("beforeunload", beforeUnload);
  location.reload();
  expect(beforeUnload).not.toHaveBeenCalled();
  location.hash = "next";
  location.protocol = "https";
  location.pathname = "/y";
  // Chromium keeps reading the document's URL.
  expect(location.href).toBe("about:blank#ok");
  const emptied = location.ancestorOrigins;
  expect(emptied).not.toBe(ancestorOrigins);
  expect([emptied.length, location.ancestorOrigins]).toEqual([0, emptied]);
  const notFullyActive = (member: string) =>
    expect.objectContaining({
      name: "SecurityError",
      message: `${member} 'History': May not use a History object associated with a Document that is not fully active`
    });
  expect(() => history.length).toThrow(notFullyActive("Failed to read the 'length' property from"));
  expect(() => history.state).toThrow(notFullyActive("Failed to read the 'state' property from"));
  expect(() => history.go(0)).toThrow(notFullyActive("Failed to execute 'go' on"));
  expect(() => history.back()).toThrow(notFullyActive("Failed to execute 'back' on"));
  expect(() => history.pushState(null, "", "#x")).toThrow(
    notFullyActive("Failed to execute 'pushState' on")
  );
  expect(() => (history.scrollRestoration = "manual")).toThrow(
    notFullyActive("Failed to set the 'scrollRestoration' property on")
  );
  window.close();
});

it("gives an about:blank frame its parent's origin", () => {
  const window = new Window({ url: "http://localhost/top" });
  const { document } = window;
  const outer = document.createElement("iframe") as HTMLIFrameElement;
  document.body.append(outer);
  const inner = outer.contentDocument!.createElement("iframe") as HTMLIFrameElement;
  outer.contentDocument!.body.append(inner);
  const frame = inner.contentWindow!;
  expect([frame.origin, frame.location.origin]).toEqual(["http://localhost", "null"]);
  expect([...frame.location.ancestorOrigins]).toEqual(["http://localhost", "http://localhost"]);
  // Only the fragment of a non-HTTP(S) document's URL may change (Blink's
  // CanChangeToUrlForHistoryApi), now that the document's origin isn't opaque.
  expect(() => frame.history.pushState(null, "", "about:blank?q")).toThrow(
    expect.objectContaining({ name: "SecurityError" })
  );
  frame.history.pushState(null, "", "about:blank#f");
  // A sandboxed frame without allow-same-origin keeps an opaque origin.
  const sandboxed = document.createElement("iframe") as HTMLIFrameElement;
  sandboxed.setAttribute("sandbox", "allow-scripts");
  document.body.append(sandboxed);
  expect(sandboxed.contentWindow!.origin).toBe("null");
  expect(sandboxed.contentWindow!.frameElement).toBeNull();
  // The frame's document has the parent's domain, and follows the parent's URL, which
  // native-dom changes in place.
  expect(frame.document.domain).toBe("localhost");
  window.location.href = "http://other.test/";
  expect([frame.origin, outer.contentWindow!.origin]).toEqual([
    "http://other.test",
    "http://other.test"
  ]);
  expect(outer.contentWindow!.frameElement).toBe(outer);
  // A frame that loaded a URL keeps that URL's origin when it goes to about:blank.
  const loaded = document.createElement("iframe") as HTMLIFrameElement;
  loaded.src = "http://third.test/";
  document.body.append(loaded);
  loaded.contentWindow!.location.href = "about:blank";
  expect([loaded.contentWindow!.origin, loaded.contentWindow!.frameElement]).toEqual([
    "null",
    null
  ]);
  // Removing the outer frame detaches the frames in it too.
  outer.remove();
  expect(() => frame.history.length).toThrow(expect.objectContaining({ name: "SecurityError" }));
  window.close();
});

it("puts a frame with srcdoc and src at about:srcdoc, with its parent's origin", () => {
  // Chromium 158: srcdoc wins over src, even an empty one.
  const window = new Window({ url: "http://example.com/" });
  const { document } = window;
  for (const srcdoc of ["<p>x</p>", ""]) {
    const iframe = document.createElement("iframe") as HTMLIFrameElement;
    iframe.setAttribute("srcdoc", srcdoc);
    iframe.setAttribute("src", "https://other.test/");
    document.body.append(iframe);
    const frame = iframe.contentWindow!;
    expect([frame.location.href, frame.origin, frame.frameElement]).toEqual([
      "about:srcdoc",
      "http://example.com",
      iframe
    ]);
    expect(frame.document.body.innerHTML).toBe(srcdoc);
    // Changing src while srcdoc is set keeps the frame.
    iframe.src = "https://third.test/";
    expect(iframe.contentWindow).toBe(frame);
  }
  window.close();
});

it("moves a frame to about:srcdoc when src is set after a srcdoc attribute", () => {
  // Chromium 158 navigates to about:srcdoc when the attribute is set. native-dom notices
  // only on the src setter, which then rebuilds the frame instead of keeping the old src.
  const window = new Window({ url: "http://example.com/" });
  const iframe = window.document.createElement("iframe") as HTMLIFrameElement;
  iframe.src = "https://a.test/";
  window.document.body.append(iframe);
  expect(iframe.contentWindow!.location.href).toBe("https://a.test/");
  iframe.setAttribute("srcdoc", "<p>x</p>");
  iframe.src = "https://b.test/";
  expect([iframe.contentWindow!.location.href, iframe.contentWindow!.origin]).toEqual([
    "about:srcdoc",
    "http://example.com"
  ]);
  window.close();
});

it("adds entries in an about:blank document that src navigated to", async () => {
  // Chromium 158: only the initial about:blank document replaces; src="about:blank" set on a
  // connected iframe loads a new one, whose fragment navigations add entries.
  const window = new Window({ url: "http://example.com/" });
  const iframe = window.document.createElement("iframe") as HTMLIFrameElement;
  window.document.body.append(iframe);
  iframe.contentWindow!.location.hash = "#initial";
  iframe.src = "about:blank";
  const frame = iframe.contentWindow!;
  frame.location.hash = "#a";
  expect(frame.history.length).toBe(2);
  // Removing and inserting the iframe again gives it a new initial about:blank document.
  iframe.remove();
  window.document.body.append(iframe);
  iframe.contentWindow!.location.hash = "#b";
  expect(iframe.contentWindow!.history.length).toBe(1);
  window.close();
});

it("matches sandbox tokens ASCII case-insensitively for the frame's origin", () => {
  const window = new Window({ url: "http://example.com/" });
  const { document } = window;
  for (const [sandbox, origin] of [
    ["allow-scripts ALLOW-SAME-ORIGIN", "http://example.com"],
    ["\tAllow-Same-Origin\n", "http://example.com"],
    ["allow-scripts", "null"],
    ["", "null"]
  ]) {
    const iframe = document.createElement("iframe") as HTMLIFrameElement;
    iframe.setAttribute("sandbox", sandbox);
    document.body.append(iframe);
    expect(iframe.contentWindow!.origin, sandbox).toBe(origin);
  }
  window.close();
});

it("replaces the initial about:blank document's entry, as Chromium 158 does", async () => {
  const window = new Window({ url: "http://example.com/" });
  const { document } = window;
  const iframe = document.createElement("iframe") as HTMLIFrameElement;
  document.body.append(iframe);
  const frame = iframe.contentWindow!;
  const hashChanges: string[] = [];
  frame.addEventListener("hashchange", (event) =>
    hashChanges.push((event as unknown as { newURL: string }).newURL)
  );
  frame.location.hash = "#x";
  frame.location.href = "about:blank#y";
  frame.location.assign("about:blank#z");
  frame.history.pushState("pushed", "", "about:blank#p");
  expect([frame.history.length, frame.history.state, frame.location.href]).toEqual([
    1,
    "pushed",
    "about:blank#p"
  ]);
  await new Promise((resolve) => setTimeout(resolve, 0));
  expect(hashChanges).toEqual(["about:blank#x", "about:blank#y", "about:blank#z"]);
  // Another document's URL ends it (native-dom keeps the document and changes its URL),
  // also back at about:blank, and so does document.open().
  frame.location.href = "http://example.com/next";
  frame.location.hash = "#a";
  expect(frame.history.length).toBe(2);
  frame.location.href = "about:blank";
  frame.location.hash = "#b";
  expect(frame.history.length).toBe(3);
  // So do a navigation to about:blank from about:blank and a form submission.
  for (const navigate of [
    (frame: Window) => frame.location.assign("about:blank"),
    (frame: Window) => {
      const form = frame.document.createElement("form");
      form.setAttribute("action", "about:blank");
      frame.document.body.append(form);
      form.submit();
    }
  ]) {
    const fresh = document.createElement("iframe") as HTMLIFrameElement;
    document.body.append(fresh);
    navigate(fresh.contentWindow!);
    fresh.contentWindow!.location.hash = "#d";
    expect(fresh.contentWindow!.history.length).toBe(2);
  }
  const opened = document.createElement("iframe") as HTMLIFrameElement;
  document.body.append(opened);
  opened.contentDocument!.open();
  opened.contentDocument!.close();
  opened.contentWindow!.location.hash = "#c";
  expect(opened.contentWindow!.history.length).toBe(2);
  // A srcdoc frame's document isn't the initial about:blank one.
  const srcdoc = document.createElement("iframe") as HTMLIFrameElement;
  srcdoc.srcdoc = "<p>x</p>";
  document.body.append(srcdoc);
  srcdoc.contentWindow!.location.hash = "#s";
  expect(srcdoc.contentWindow!.history.length).toBe(2);
  window.close();
});

it("drops a removed frame's queued traversal and hashchange", async () => {
  const window = new Window({ url: "http://example.com/" });
  const { document } = window;
  const iframe = document.createElement("iframe") as HTMLIFrameElement;
  iframe.srcdoc = "";
  document.body.append(iframe);
  const frame = iframe.contentWindow!;
  const events: string[] = [];
  frame.addEventListener("popstate", () => events.push("popstate"));
  frame.addEventListener("hashchange", () => events.push("hashchange"));
  frame.history.pushState(null, "", "about:srcdoc#a");
  frame.history.back();
  frame.location.hash = "#b";
  iframe.remove();
  await new Promise((resolve) => setTimeout(resolve, 10));
  expect([events, frame.location.href]).toEqual([[], "about:srcdoc#b"]);
  window.close();
});

it("detaches a frame whose window was closed", () => {
  // Chromium 158: the frame's History throws and its Location navigates nowhere.
  const window = new Window({ url: "http://example.com/" });
  const opened = window.open("about:blank")!;
  const iframe = opened.document.createElement("iframe") as HTMLIFrameElement;
  opened.document.body.append(iframe);
  const { history, location } = iframe.contentWindow!;
  opened.close();
  expect(() => history.length).toThrow(expect.objectContaining({ name: "SecurityError" }));
  location.hash = "#a";
  expect(location.href).toBe("about:blank");
  window.close();
});

it("gives a frame at a host blob: URL its parent's origin", () => {
  // Chromium's blob: document has its creator's origin, so only its fragment may change
  // (history_pushstate_url_rewriting.html). Node's blob:nodedata: URL records no creator.
  const window = new Window({ url: "http://example.com/" });
  const { document } = window;
  const url = window.URL.createObjectURL(new window.Blob(["<p>x</p>"], { type: "text/html" }));
  const iframe = document.createElement("iframe") as HTMLIFrameElement;
  iframe.src = url;
  document.body.append(iframe);
  const frame = iframe.contentWindow!;
  expect([frame.origin, frame.frameElement, frame.document.domain]).toEqual([
    "http://example.com",
    iframe,
    "example.com"
  ]);
  frame.history.pushState(null, "", `${url}#newhash`);
  expect(() => frame.history.pushState(null, "", `${url}?newsearch`)).toThrow(
    expect.objectContaining({ name: "SecurityError" })
  );
  window.URL.revokeObjectURL(url);
  window.close();
});

it("relaxes document.domain to a suffix, with Chromium's errors", () => {
  const window = new Window({ url: "http://sub.example.test/a" });
  const { document } = window;
  const error = (message: string) =>
    expect.objectContaining({
      name: "SecurityError",
      message: `Failed to set the 'domain' property on 'Document': ${message}`
    });
  expect(() => (document.domain = "test")).toThrow(error("'test' is a top-level domain."));
  expect(() => (document.domain = "other.test")).toThrow(
    error("'other.test' is not a suffix of 'sub.example.test'.")
  );
  expect(() => (document.domain = "")).toThrow(error("'' is an empty domain."));
  document.domain = "sub.example.test";
  expect(document.domain).toBe("sub.example.test");
  document.domain = "EXAMPLE.test";
  expect(document.domain).toBe("example.test");
  expect(() => (document.domain = "sub.example.test")).toThrow(
    error("'sub.example.test' is not a suffix of 'example.test'.")
  );
  // An about:blank frame has its parent's relaxed domain.
  const iframe = document.createElement("iframe") as HTMLIFrameElement;
  document.body.append(iframe);
  expect(iframe.contentDocument!.domain).toBe("example.test");
  iframe.remove();
  expect(() => (document.implementation.createHTMLDocument().domain = "x")).toThrow(
    error("A browsing context is required to set a domain.")
  );
  // The relaxed domain belongs to the document at this host, and to this file.
  resetWindow(window);
  expect(document.domain).toBe("sub.example.test");
  document.domain = "example.test";
  window.location.href = "http://other.test/";
  expect(document.domain).toBe("other.test");
  window.close();
});
