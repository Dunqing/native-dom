import http from "node:http";
import https from "node:https";
import { setFlagsFromString } from "node:v8";
import { createContext, runInContext, runInNewContext } from "node:vm";
import { describe, expect, it, vi } from "vite-plus/test";
import { Blob as WindowBlob, File as WindowFile } from "@native-dom/runtime";
import NativeDomEnvironment from "./index.js";

type EnvironmentConfig = ConstructorParameters<typeof NativeDomEnvironment>[0];

function createEnvironment(
  testEnvironmentOptions: object = {},
  Environment: typeof NativeDomEnvironment = NativeDomEnvironment
): NativeDomEnvironment {
  const config = {
    globalConfig: {},
    projectConfig: {
      testEnvironmentOptions,
      fakeTimers: {},
      globals: {},
      injectGlobals: true
    }
  } as unknown as EnvironmentConfig;
  return new Environment(config, {
    console,
    docblockPragmas: {},
    testPath: "test.js"
  } as unknown as ConstructorParameters<typeof NativeDomEnvironment>[1]);
}

function run<T>(environment: NativeDomEnvironment, code: string): T {
  return runInContext(code, environment.getVmContext()!) as T;
}

describe("@native-dom/jest-environment", () => {
  it("makes the Jest global the window", async () => {
    const environment = createEnvironment();
    await environment.setup();
    expect(
      run(
        environment,
        `[window === globalThis, self === window, top === window, parent === window,
          document.defaultView === window, typeof window.addEventListener,
          document.createElement("div") instanceof HTMLElement, Object.keys(document).join()]`
      )
    ).toEqual([true, true, true, true, true, "function", true, "location"]);
    await environment.teardown();
  });

  it("gives new Text() and new Comment() the environment's document and keeps them", async () => {
    // The runtime runs outside the test's vm context, where globalThis.document is unset.
    const environment = createEnvironment();
    await environment.setup();
    try {
      expect(
        run(
          environment,
          `const text = new Text("x");
           const comment = new Comment("y");
           document.body.append(text, comment);
           [text.ownerDocument === document, comment.ownerDocument === document,
            document.body.firstChild === text, document.body.lastChild === comment]`
        )
      ).toEqual([true, true, true, true]);
    } finally {
      await environment.teardown();
    }
  });

  it("makes DOMException an Error of the test file's realm until teardown", async () => {
    const environment = createEnvironment();
    await environment.setup();
    const thrown = `let caught; try { document.createElement("1"); } catch (error) { caught = error; }`;
    expect(
      run(
        environment,
        `${thrown} [new DOMException("x") instanceof Error, caught instanceof DOMException,
          caught instanceof Error, Object.prototype.toString.call(caught)]`
      )
    ).toEqual([true, true, true, "[object DOMException]"]);
    await environment.teardown();
    expect(new DOMException("x")).toBeInstanceOf(Error);
  });

  it("gives a test file the window's Blob and File, which take Node's, as in Chromium", async () => {
    // Node's own Blob and File globals stayed, so FormData stored them as strings.
    const environment = createEnvironment();
    await environment.setup();
    try {
      expect(run(environment, "Blob")).toBe(WindowBlob);
      expect(run(environment, "File")).toBe(WindowFile);
      const result = run<Promise<unknown[]>>(
        environment,
        `(async () => {
          const formData = new FormData();
          formData.append("blob", new Blob(["x"]));
          formData.append("file", new File(["y"], "a.txt"));
          formData.append("response", await new Response("z").blob());
          const values = ["blob", "file", "response"].map((name) => formData.get(name));
          return [...values.map((value) => value instanceof File && value.name),
            await values[2].text(), (await new Response("z").blob()) instanceof Blob];
        })()`
      );
      expect(await result).toEqual(["blob", "a.txt", "blob", "z", true]);
    } finally {
      await environment.teardown();
    }
  });

  it("sends the window's FormData from Request and Response as multipart, as Chromium does", async () => {
    // Undici 7 (Node 24) sent it as the text "[object FormData]".
    const environment = createEnvironment();
    await environment.setup();
    try {
      const result = run<Promise<unknown[]>>(
        environment,
        `(async () => {
          const formData = new FormData();
          formData.append("file", new File(["y"], "a.txt"));
          const request = new Request("http://localhost/upload", { method: "POST", body: formData });
          const file = (await request.formData()).get("file");
          return [request.headers.get("content-type"), file.name, await file.text(),
            new Response(formData).headers.get("content-type")];
        })()`
      );
      const [requestType, name, text, responseType] = await result;
      expect([name, text]).toEqual(["a.txt", "y"]);
      expect(requestType).toMatch(/^multipart\/form-data; boundary=/);
      expect(responseType).toMatch(/^multipart\/form-data; boundary=/);
    } finally {
      await environment.teardown();
    }
  });

  it("gives a test file WHATWG streams, as in Chromium", async () => {
    const environment = createEnvironment();
    await environment.setup();
    try {
      const result = run<Promise<unknown[]>>(
        environment,
        `(async () => {
          const upper = new TransformStream({
            transform: (chunk, controller) => controller.enqueue(chunk.toUpperCase())
          });
          const chunks = [];
          await new Response("abc").body.pipeThrough(new TextDecoderStream())
            .pipeThrough(upper)
            .pipeTo(new WritableStream({ write: (chunk) => void chunks.push(chunk) }));
          return chunks.join("");
        })()`
      );
      expect(await result).toBe("ABC");
    } finally {
      await environment.teardown();
    }
  });

  it("runs detached EventTarget methods on the window, as in Chromium", async () => {
    const environment = createEnvironment();
    await environment.setup();
    expect(
      run(
        environment,
        `"use strict";
         const calls = [];
         const detached = document.body.addEventListener;
         detached("ping", () => calls.push("detached"));
         addEventListener("ping", () => calls.push("global"));
         window.dispatchEvent(new Event("ping"));
         const { dispatchEvent } = document.body;
         dispatchEvent(new Event("ping"));
         calls`
      )
    ).toEqual(["detached", "global", "detached", "global"]);
    await environment.teardown();
  });

  it("makes window, document, location and top unforgeable, as in Chromium", async () => {
    const environment = createEnvironment();
    await environment.setup();
    try {
      expect(
        run(
          environment,
          `["window", "document", "location", "top", "self"].map(
             (name) => Object.getOwnPropertyDescriptor(globalThis, name).configurable)`
        )
      ).toEqual([false, false, false, false, true]);
      // A strict delete on a vm global returns false on Node 24 and throws on
      // Node 26. Reflect reports whether the property could be deleted on both.
      expect(
        run(
          environment,
          `[Reflect.deleteProperty(window, "location"), Reflect.deleteProperty(globalThis, "document"),
            typeof location, typeof document]`
        )
      ).toEqual([false, false, "object", "object"]);
      expect(() =>
        run(environment, `Object.defineProperty(window, "location", { value: {} });`)
      ).toThrow("Cannot redefine property: location");
      expect(() =>
        run(environment, `Object.defineProperty(globalThis, "document", { value: null });`)
      ).toThrow("Cannot redefine property: document");
      expect(
        run(
          environment,
          `window = null; document = null; top = null; location = "#next";
           [window === globalThis, document.defaultView === window, top === window,
            location === window.location, location.hash]`
        )
      ).toEqual([true, true, true, true, "#next"]);
    } finally {
      await environment.teardown();
    }
  });

  it("makes window, document, location and top own properties of the window", async () => {
    const environment = createEnvironment();
    await environment.setup();
    try {
      // As in Chromium: in, Object.hasOwn and Object.keys see them, and only location
      // has a setter. Node's vm answers these from the context global itself.
      expect(
        run(
          environment,
          `const keys = Object.keys(window);
           ["window", "document", "location", "top"].map((name) => {
             const { get, set, ...rest } = Object.getOwnPropertyDescriptor(window, name);
             return [name in window, Object.hasOwn(window, name), keys.includes(name),
               typeof get, typeof set, rest];
           })`
        )
      ).toEqual(
        ["window", "document", "location", "top"].map((name) => [
          true,
          true,
          true,
          "function",
          name === "location" ? "function" : "undefined",
          { enumerable: true, configurable: false }
        ])
      );
      const mocker = environment.moduleMocker!;
      const global = run<{ open(): unknown }>(environment, "window");
      mocker.spyOn(global, "open").mockReturnValue(null);
      expect(run(environment, `[window.open("/next"), open.mock.calls.length]`)).toEqual([null, 1]);
      expect(
        run(environment, `location = "/next"; [location.pathname, window.location === location]`)
      ).toEqual(["/next", true]);
    } finally {
      await environment.teardown();
    }
  });

  it("returns Node's Timeout objects from the timers", async () => {
    const environment = createEnvironment();
    await environment.setup();
    try {
      expect(
        run(
          environment,
          `const timer = setTimeout(() => {}, 0);
           clearTimeout(timer);
           [typeof timer, typeof timer.unref]`
        )
      ).toEqual(["object", "function"]);
    } finally {
      await environment.teardown();
    }
  });

  it("resolves packages with the browser export condition, as jest-environment-jsdom", () => {
    expect(createEnvironment().exportConditions()).toEqual(["browser"]);
    expect(
      createEnvironment({ customExportConditions: ["node", "custom"] }).exportConditions()
    ).toEqual(["node", "custom"]);
  });

  it("fails with a TypeError for an unknown or misspelled option", () => {
    expect(() => createEnvironment({ nativeDom: { Layout: true } })).toThrow(
      "testEnvironmentOptions.nativeDom.Layout is not an option; did you mean " +
        "testEnvironmentOptions.nativeDom.layout?"
    );
    expect(() => createEnvironment({ nativeDom: { layout: 1 } })).toThrow(TypeError);
  });

  it("takes browser: chromium and refuses firefox until its profile exists", () => {
    expect(() => createEnvironment({ nativeDom: { browser: "chromium" } })).not.toThrow();
    expect(() => createEnvironment({ nativeDom: { browser: "firefox" } })).toThrow(
      'testEnvironmentOptions.nativeDom.browser "firefox" is not supported yet'
    );
    expect(() => createEnvironment({ nativeDom: { browser: "Chromium" } })).toThrow(TypeError);
  });

  it("takes the document's URL and markup from testEnvironmentOptions.nativeDom", async () => {
    const environment = createEnvironment({
      nativeDom: { url: "https://example.test/app/", html: "<!DOCTYPE html><main>ready</main>" }
    });
    await environment.setup();
    try {
      expect(
        run(environment, `[location.href, document.querySelector("main").textContent]`)
      ).toEqual(["https://example.test/app/", "ready"]);
    } finally {
      await environment.teardown();
    }
  });

  it("fails the test on errors from timers and async listeners, unless the page cancels them", async () => {
    // As under jsdom and happy-dom; Chromium reports them as uncaught.
    const environment = createEnvironment();
    await environment.setup();
    try {
      const reported = await captureHostErrors(async () => {
        run(
          environment,
          `setTimeout(() => { throw new Error("timer"); }, 0);
           const button = document.createElement("button");
           button.addEventListener("click", async () => { throw new Error("listener"); });
           button.click();`
        );
        await new Promise((resolve) => setTimeout(resolve, 10));
        run(
          environment,
          `addEventListener("error", (event) => event.preventDefault());
           addEventListener("unhandledrejection", (event) => event.preventDefault());
           setTimeout(() => { throw new Error("canceled timer"); }, 0);
           const canceled = document.createElement("button");
           canceled.addEventListener("click", async () => { throw new Error("canceled listener"); });
           canceled.click();`
        );
        await new Promise((resolve) => setTimeout(resolve, 10));
      });
      expect(reported.sort()).toEqual(["uncaughtException timer", "unhandledRejection listener"]);
    } finally {
      await environment.teardown();
    }
  });

  it("lays documents out with nativeDom.layout", async () => {
    const environment = createEnvironment({ nativeDom: { layout: true } });
    await environment.setup();
    expect(run(environment, `document.body.offsetWidth`)).toBe(1024 - 16);
    await environment.teardown();
  });

  it("dispatches events added on the global to the window", async () => {
    const environment = createEnvironment();
    await environment.setup();
    expect(
      run(
        environment,
        `let count = 0;
         addEventListener("resize", () => count++);
         window.onresize = () => count++;
         window.dispatchEvent(new Event("resize"));
         count`
      )
    ).toBe(2);
    await environment.teardown();
  });

  it("fakes window.setTimeout with Jest's fake timers", async () => {
    const environment = createEnvironment();
    await environment.setup();
    environment.fakeTimersModern!.useFakeTimers();
    run(environment, `globalThis.fired = false; window.setTimeout(() => { fired = true; }, 1000);`);
    environment.fakeTimersModern!.advanceTimersByTime(1000);
    expect(run(environment, `fired`)).toBe(true);
    environment.fakeTimersModern!.useRealTimers();
    await environment.teardown();
  });

  it("fakes requestAnimationFrame with Jest's fake timers", async () => {
    const environment = createEnvironment();
    await environment.setup();
    environment.fakeTimersModern!.useFakeTimers();
    run(environment, `globalThis.frames_ = 0; requestAnimationFrame(() => { frames_++; });`);
    environment.fakeTimersModern!.advanceTimersToNextFrame();
    expect(run(environment, `frames_`)).toBe(1);
    environment.fakeTimersModern!.useRealTimers();
    await environment.teardown();
  });

  it("lets window-level mocks reach the globals", async () => {
    const environment = createEnvironment();
    await environment.setup();
    expect(
      run(
        environment,
        `Object.defineProperty(window, "matchMedia", { configurable: true, value: () => "mocked" });
         const spied = [];
         const original = window.getComputedStyle;
         window.getComputedStyle = (element) => { spied.push(element); return original(element); };
         getComputedStyle(document.body);
         [matchMedia("(min-width: 1px)"), spied.length]`
      )
    ).toEqual(["mocked", 1]);
    await environment.teardown();
  });

  it("keeps window state live and lets read-only members be replaced", async () => {
    const environment = createEnvironment();
    await environment.setup();
    expect(
      run(
        environment,
        // innerWidth is [Replaceable]: assigning it leaves the 1024px viewport as it is.
        `window.innerWidth = 500;
         window.scrollY = 12;
         [innerWidth, matchMedia("(max-width: 600px)").matches, scrollY]`
      )
    ).toEqual([500, false, 12]);
    await environment.teardown();
  });

  it("lets a test assign to members Chromium makes read-only, as jsdom and happy-dom do", async () => {
    const environment = createEnvironment();
    await environment.setup();
    expect(
      run(
        environment,
        `"use strict";
         const fonts = { add() {} };
         document.fonts = fonts;
         const element = document.createElement("div");
         document.fullscreenElement = element;
         const input = Object.assign(new InputEvent("insertFromPaste"), { dataTransfer: "x" });
         const other = document.implementation.createHTMLDocument();
         const canvas = document.createElement("canvas");
         const context = new CanvasRenderingContext2D(canvas);
         [
           document.fonts === fonts,
           document.fullscreenElement === element,
           input.dataTransfer,
           other.fullscreenElement,
           new InputEvent("input").dataTransfer,
           context.canvas === canvas,
           canvas.getContext("2d") instanceof CanvasRenderingContext2D,
           window.CanvasRenderingContext2D === CanvasRenderingContext2D
         ]`
      )
    ).toEqual([true, true, "x", null, null, true, true, true]);
    await environment.teardown();
  });

  it("keeps window and document defined for tasks that run after teardown", async () => {
    const environment = createEnvironment();
    await environment.setup();
    const context = environment.getVmContext()!;
    const result = new Promise<unknown>((resolve, reject) => {
      context.resolve = resolve;
      context.reject = reject;
    });
    runInContext(
      `setImmediate(() => {
         try {
           resolve([typeof window, window.document.createElement("p").tagName]);
         } catch (error) {
           reject(error);
         }
       });`,
      context
    );
    await environment.teardown();
    await expect(result).resolves.toEqual(["object", "P"]);
  });

  it("undoes a file's patches to the shared interface objects at teardown", async () => {
    const patch = `
      const patched = Symbol("patched");
      const { focus } = HTMLElement.prototype;
      Object.defineProperty(HTMLElement.prototype, patched, { configurable: true, get: () => focus });
      HTMLElement.prototype.focus = function () { return focus.call(this); };
      HTMLElement.prototype.scrollIntoView = () => {};
      HTMLElement.extra = 1;
      Element.prototype.fileGetter = undefined;
      Object.defineProperty(Element.prototype, "fileGetter", { configurable: true, get: () => 1 });
    `;
    const first = createEnvironment();
    await first.setup();
    const before = run<unknown[]>(
      first,
      `[HTMLElement.prototype.focus, HTMLElement.prototype.scrollIntoView,
        Object.getOwnPropertySymbols(HTMLElement.prototype).length]`
    );
    run(first, patch);
    await first.teardown();
    const second = createEnvironment();
    await second.setup();
    expect(
      run<unknown[]>(
        second,
        `[HTMLElement.prototype.focus, HTMLElement.prototype.scrollIntoView,
          Object.getOwnPropertySymbols(HTMLElement.prototype).length]`
      )
    ).toEqual(before);
    expect(run(second, `["fileGetter" in Element.prototype, "extra" in HTMLElement]`)).toEqual([
      false,
      false
    ]);
    await second.teardown();
  });

  it("undoes primitive patches, deletions and overwrites of interface members", async () => {
    const read = `{
      const el = document.createElement("div");
      document.body.append(el);
      [el.offsetHeight, el.offsetWidth, el.myFlag, typeof el.scrollIntoView, typeof el.focus,
        el.fromFile, Object.getOwnPropertyDescriptor(Element.prototype, "id").enumerable]
    }`;
    const first = createEnvironment();
    await first.setup();
    const before = run<unknown[]>(first, read);
    run(
      first,
      `Object.defineProperty(HTMLElement.prototype, "offsetHeight", { configurable: true, value: 50 });
       Object.defineProperty(HTMLElement.prototype, "offsetWidth", { configurable: true, get: () => 60 });
       Element.prototype.myFlag = true;
       delete Element.prototype.scrollIntoView;
       HTMLElement.prototype.focus = undefined;
       Node.prototype.fromFile = "A";
       Object.defineProperty(Element.prototype, "id", { enumerable: false });`
    );
    expect(run(first, read)).toEqual([50, 60, true, "undefined", "undefined", "A", false]);
    await first.teardown();
    const second = createEnvironment();
    await second.setup();
    expect(run(second, read)).toEqual(before);
    await second.teardown();
  });

  it("restores a member a file replaced with a Proxy whose traps throw", async () => {
    const first = createEnvironment();
    await first.setup();
    const focus = run(first, "Element.prototype.focus");
    run(
      first,
      `const throwing = new Proxy(Element.prototype.focus, {
         get() { throw new Error("strict proxy"); },
         getPrototypeOf() { throw new Error("strict proxy"); }
       });
       Element.prototype.focus = throwing;
       const { proxy, revoke } = Proxy.revocable({}, {});
       Element.prototype.revoked = proxy;
       revoke();`
    );
    await expect(first.teardown()).resolves.toBeUndefined();
    const second = createEnvironment();
    await second.setup();
    expect(run(second, `[Element.prototype.focus, "revoked" in Element.prototype]`)).toEqual([
      focus,
      false
    ]);
    await expect(second.teardown()).resolves.toBeUndefined();
  });

  it("puts back the interface members a file replaced with Jest mocks", async () => {
    const first = createEnvironment();
    await first.setup();
    const before = run<unknown[]>(
      first,
      `[Element.prototype.scrollIntoView, Element.prototype.scrollTo, "animate" in Element.prototype]`
    );
    // The mocker jest.fn() and jest.spyOn use, made in the outer realm.
    const mocker = first.moduleMocker!;
    const prototype = run<Record<string, unknown>>(first, "Element.prototype");
    prototype.scrollIntoView = mocker.fn();
    mocker.spyOn(prototype as { scrollTo(): void }, "scrollTo");
    prototype.notInBaseline = mocker.fn();
    await first.teardown();
    const second = createEnvironment();
    await second.setup();
    expect(
      run<unknown[]>(
        second,
        `[Element.prototype.scrollIntoView, Element.prototype.scrollTo, "animate" in Element.prototype]`
      )
    ).toEqual(before);
    expect(run(second, `"notInBaseline" in Element.prototype`)).toBe(false);
    await second.teardown();
  });

  it("undoes a file's polyfills on the worker's typed arrays", async () => {
    // jest-environment-node gives every file the worker's own Uint8Array and Buffer.
    const first = createEnvironment();
    await first.setup();
    expect(run(first, "Uint8Array")).toBe(Uint8Array);
    run(
      first,
      `Uint8Array.prototype.fileToHex = function () {};
       Object.getPrototypeOf(Uint8Array.prototype).fileAt = function () {};
       Buffer.prototype.fileWrite = function () {};
       ArrayBuffer.fileIsView = function () {};`
    );
    await first.teardown();
    const second = createEnvironment();
    await second.setup();
    expect(
      run(
        second,
        `["fileToHex" in Uint8Array.prototype, "fileAt" in Uint8Array.prototype,
          "fileWrite" in Buffer.prototype, "fileIsView" in ArrayBuffer]`
      )
    ).toEqual([false, false, false, false]);
    await second.teardown();
  });

  it("undoes a file's patches to Node's http and https modules", async () => {
    // Every file of a worker shares Node's built-in modules. nock replaces these members in
    // each file that loads it and calls the ones it found, so without the restore each
    // file's patch keeps the previous file's, and with them every earlier file's context.
    const members = [http, https].flatMap((module) =>
      (["request", "get"] as const).map((name) => [module, name] as const)
    );
    const originals = [http.ClientRequest, ...members.map(([module, name]) => module[name])];
    try {
      const patch = await (async (): Promise<WeakRef<Function>> => {
        const environment = createEnvironment();
        await environment.setup();
        const request = run<(modules: object[]) => Function>(
          environment,
          `(([http, https]) => {
             const { ClientRequest } = http;
             http.ClientRequest = function (...args) { return new ClientRequest(...args); };
             for (const module of [http, https]) {
               const { request, get } = module;
               module.request = (...args) => request(...args);
               module.get = (...args) => get(...args);
             }
             http.fileAgent = {};
             return http.request;
           })`
        )([http, https]);
        const patchRequest = new WeakRef(request);
        await environment.teardown();
        return patchRequest;
      })();
      [http.ClientRequest, ...members.map(([module, name]) => module[name])].forEach(
        (member, index) => expect(member).toBe(originals[index])
      );
      expect(Object.hasOwn(http, "fileAgent")).toBe(false);
      for (let collection = 0; collection < 2; collection++) {
        await new Promise((resolve) => setImmediate(resolve));
        collectGarbage({ type: "major" });
      }
      expect(patch.deref()).toBeUndefined();
    } finally {
      Reflect.deleteProperty(http, "fileAgent");
      http.ClientRequest = originals[0] as typeof http.ClientRequest;
      members.forEach(([module, name], index) => {
        (module as Record<string, unknown>)[name] = originals[index + 1];
      });
    }
  });

  it("doesn't keep the worker's first window alive", async () => {
    // The baseline belongs to the module: take a fresh one, so this file is the first.
    vi.resetModules();
    const { default: FreshEnvironment } = await import("./index.js");
    const create = () => createEnvironment({}, FreshEnvironment);
    let first: NativeDomEnvironment | null = create();
    await first.setup();
    const document = new WeakRef(run<object>(first, "document"));
    await first.teardown();
    first = null;
    for (let i = 0; i < 2; i++) {
      const next = create();
      await next.setup();
      await next.teardown();
    }
    // A collection can miss it while a V8 job still holds a handle to the first file's
    // context (seen as a "Handle scope" root): collect again in later tasks.
    for (let round = 0; round < 20 && document.deref(); round++) {
      await new Promise((resolve) => setImmediate(resolve));
      collectGarbage();
    }
    expect(document.deref()).toBeUndefined();
  });

  // The environment leaves a value chosen on Node's command line alone.
  const chosenRetention = process.execArgv
    .map((arg) => /retain[-_]maps[-_]for[-_]n[-_]gc=(\d+)/.exec(arg)?.[1])
    .find((value) => value !== undefined);
  const retentionChosen =
    chosenRetention !== undefined ||
    [...process.execArgv, process.env.NODE_OPTIONS ?? ""].some((arg) => /jitless/.test(arg));

  it.skipIf(retentionChosen)(
    "lets a finished file's context go at the next major collection",
    async () => {
      // V8 keeps a map that optimized code embeds while the map's constructor lives;
      // Mattermost's workers held 25-30 finished files that way. The environment turns map
      // retention off for the worker, as a backstop to the runtime avoiding the pattern.
      createEnvironment();
      setFlagsFromString("--allow-natives-syntax");
      const optimize = new Function(
        "read",
        "object",
        `%PrepareFunctionForOptimization(read); read(object); read(object);
       %OptimizeFunctionOnNextCall(read); read(object);`
      ) as (read: (object: { x?: number }) => unknown, object: object) => void;
      setFlagsFromString("--no-allow-natives-syntax");
      const read = (object: { x?: number }) => object.x;
      const context = new WeakRef(
        ((): object => {
          const context = createContext({});
          // The map Object.create makes here has the worker's Object as its constructor,
          // which outlives the context, and the context's object as its prototype.
          optimize(read, Object.create(runInContext("({ x: 1 })", context) as object) as object);
          return context;
        })()
      );
      await new Promise((resolve) => setImmediate(resolve));
      collectGarbage({ type: "major" });
      expect(context.deref()).toBeUndefined();
    }
  );

  it("lets a file that patched HTMLElement.prototype go with V8's default map retention", async () => {
    // user-event redefines focus and blur on HTMLElement.prototype in every test file. A
    // `super` read on that shared prototype (HTMLElement's dispatchEvent and focus did one)
    // let optimized runtime code keep the prototype's map, which holds the file's functions,
    // and with it the finished file (docs/design/docs/design/environments.md, "Map retention"). This
    // checks that teardown releases such a file without the environment's backstop. It
    // didn't reproduce the `super` retention on Node 22.23 or 24.22 (t478), so the
    // prototypes' own members are checked in html-element.test.ts as well.
    setFlagsFromString("--allow-natives-syntax");
    const optimize = new Function(
      "method",
      "receiver",
      "argument",
      `%PrepareFunctionForOptimization(method); method.call(receiver, argument);
       method.call(receiver, argument); %OptimizeFunctionOnNextCall(method);
       method.call(receiver, argument);`
    ) as (method: Function, receiver: object, argument?: unknown) => void;
    setFlagsFromString("--no-allow-natives-syntax");
    // Two windows first, so state the runtime sets up once per process isn't counted.
    await (async () => {
      for (let window = 0; window < 2; window++) {
        const environment = createEnvironment();
        await environment.setup();
        await environment.teardown();
      }
    })();
    // The patch's getter belongs to the file; only a map that kept the patched descriptors
    // would hold it after teardown. (The file's vm context itself can outlive two
    // collections in Node's own bookkeeping.) The WeakRef is made inside, so no register of
    // this function holds the getter.
    const patch = await (async (): Promise<WeakRef<Function>> => {
      const environment = createEnvironment();
      setFlagsFromString("--retain-maps-for-n-gc=2");
      await environment.setup();
      const [element, dispatchEvent, focus, event, getter] = run<
        [object, Function, Function, object, Function]
      >(
        environment,
        `const patched = Symbol("patched");
           const { focus, blur } = HTMLElement.prototype;
           Object.defineProperties(HTMLElement.prototype, {
             focus: { configurable: true, get: () => function () { return focus.call(this); } },
             blur: { configurable: true, get: () => function () { return blur.call(this); } },
             [patched]: { configurable: true, get: () => ({ focus, blur }) }
           });
           const element = document.body.appendChild(document.createElement("button"));
           [element, element.dispatchEvent, focus, new Event("ping"),
            Object.getOwnPropertyDescriptor(HTMLElement.prototype, patched).get];`
      );
      optimize(dispatchEvent, element, event);
      optimize(focus, element);
      const patchGetter = new WeakRef(getter);
      await environment.teardown();
      return patchGetter;
    })();
    try {
      for (let collection = 0; collection < 2; collection++) {
        await new Promise((resolve) => setImmediate(resolve));
        collectGarbage({ type: "major" });
      }
      expect(patch.deref()).toBeUndefined();
    } finally {
      setFlagsFromString(`--retain-maps-for-n-gc=${chosenRetention ?? 0}`);
    }
  });
});

/** All available garbage by default, or one collection of `options.type`. */
function collectGarbage(options?: { type: "major" }): void {
  setFlagsFromString("--expose-gc");
  const gc = runInNewContext("gc") as (options?: { type: "major" }) => void;
  if (options === undefined) {
    gc();
  } else {
    gc(options);
  }
}

/**
 * Runs `body` with the process's uncaught exception and unhandled rejection listeners
 * replaced by ones that record what reaches them, so the errors don't fail this run.
 */
async function captureHostErrors(body: () => Promise<void>): Promise<string[]> {
  const reported: string[] = [];
  const kinds = ["uncaughtException", "unhandledRejection"] as const;
  const saved = kinds.map((kind) => [kind, process.listeners(kind)] as const);
  const record = (kind: string) => (error: unknown) =>
    reported.push(`${kind} ${(error as Error).message}`);
  for (const kind of kinds) {
    process.removeAllListeners(kind);
    process.on(kind, record(kind));
  }
  try {
    await body();
    // Node reports unhandled rejections after the microtask queue drains.
    await new Promise((resolve) => setImmediate(resolve));
  } finally {
    for (const [kind, listeners] of saved) {
      process.removeAllListeners(kind);
      for (const listener of listeners) {
        process.on(kind, listener as (...args: unknown[]) => void);
      }
    }
  }
  return reported;
}
