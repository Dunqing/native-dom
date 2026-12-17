import type { AddressInfo } from "node:net";
import { describe, expect, it, vi } from "vite-plus/test";
import { hostLazyGlobalNames } from "@native-dom/runtime/internal";
import { Element, Window } from "@native-dom/runtime";
import { register, unregister } from "@native-dom/runtime/register";
import { environment } from "./index.js";
import { fileResetKey, type FileReset } from "./node/file-reset.js";

describe("native-dom Vitest environment", () => {
  it("replaces [Replaceable] window attributes and leaves a rejected assignment unapplied", async () => {
    const result = environment.setup(globalThis, {}) as { teardown(global: object): unknown };
    try {
      const global = globalThis as unknown as Record<string, unknown>;
      global.scrollY = 100;
      expect(global.scrollY).toBe(100);
      const document = global.document;
      // [LegacyUnforgeable] and read-only: strict code throws, and nothing changes.
      expect(() => {
        global.document = undefined;
      }).toThrow(TypeError);
      expect(global.document).toBe(document);
    } finally {
      await result.teardown(globalThis);
    }
  });

  it("throws a ReferenceError for a strict assignment to an undeclared name, as Chromium", async () => {
    const result = environment.setup(globalThis, {}) as { teardown(global: object): unknown };
    const global = globalThis as unknown as Record<string, unknown>;
    try {
      const document = global.document as Document;
      document.body.innerHTML = "<div id=named></div>";
      expect(() => (0, eval)('"use strict"; undeclaredGlobal = 1')).toThrow(ReferenceError);
      expect(Object.hasOwn(global, "undeclaredGlobal")).toBe(false);
      // Sloppy code and member assignments still create globals.
      (0, eval)("undeclaredGlobal = 1");
      expect(Object.getOwnPropertyDescriptor(global, "undeclaredGlobal")).toEqual({
        value: 1,
        writable: true,
        enumerable: true,
        configurable: true
      });
      global.memberGlobal = 2;
      expect((0, eval)('"use strict"; memberGlobal')).toBe(2);
      // A named property is a binding, so strict code reads and assigns it.
      expect((0, eval)('"use strict"; named')).toBe(document.getElementById("named"));
      (0, eval)('"use strict"; named = 3');
      expect(Object.getOwnPropertyDescriptor(global, "named")?.value).toBe(3);
    } finally {
      delete global.undeclaredGlobal;
      delete global.memberGlobal;
      delete global.named;
      await result.teardown(globalThis);
    }
  });

  it("leaves Node's lazy globals unloaded", async () => {
    // Reading one of them loads its module: undici, about 20 ms, for FormData,
    // Headers, Request, Response, MessageEvent and WebSocket. Nothing in this
    // worker has read them yet.
    const loaded = () =>
      (process as unknown as { moduleLoadList: string[] }).moduleLoadList.filter((name) =>
        /undici|webcrypto|compression/.test(name)
      );
    expect(loaded()).toEqual([]);
    // The realm's own global, as Vitest passes it: undici reads its origin there.
    const result = environment.setup(globalThis, {}) as { teardown(global: object): unknown };
    try {
      expect(loaded()).toEqual([]);
      // Until undici loads, reading Event asks who reads it. The guard looks at V8's call
      // sites rather than formatting a stack, which runs Error.prepareStackTrace (Vitest
      // installs one for source maps) and took about 19 us per read.
      const prepare = vi.fn(() => "");
      const savedPrepare = Error.prepareStackTrace;
      Error.prepareStackTrace = prepare;
      let read: unknown;
      try {
        read = Event;
      } finally {
        Error.prepareStackTrace = savedPrepare;
      }
      expect(prepare).not.toHaveBeenCalled();
      expect(Error.prepareStackTrace).toBe(savedPrepare);
      expect(read).toBe(
        (document as unknown as { _associatedWindow: Record<string, unknown> })._associatedWindow
          .Event
      );
      expect(loaded()).toEqual([]);
      // react-dom reads AbortController at import and makes a controller per root: that
      // leaves undici unloaded. So do the signal APIs and the page's own reads of them.
      const controller = new AbortController();
      const signal = AbortSignal.any([controller.signal, AbortSignal.timeout(60_000)]);
      expect(controller.signal).toBeInstanceOf(AbortSignal);
      expect(signal).toBeInstanceOf(AbortSignal);
      controller.abort("why");
      expect([signal.aborted, signal.reason]).toEqual([true, "why"]);
      expect(typeof fetch).toBe("function");
      expect(loaded()).toEqual([]);
      // A file that reads Event and EventTarget about as often as one undici load costs
      // (CKEditor's instanceof checks) loads undici, after setup replaced Event, and later
      // reads skip the caller check.
      for (let i = 0; i < 16_384 && loaded().length === 0; i++) {
        expect(i % 2 ? Event : EventTarget).toBe(
          (document as unknown as { _associatedWindow: Record<string, unknown> })._associatedWindow[
            i % 2 ? "Event" : "EventTarget"
          ]
        );
      }
      expect(loaded()).not.toEqual([]);
      expect(await (await fetch("data:,ok")).text()).toBe("ok");
      // Node dispatches undici's MessageEvent with its own EventTarget, so that event must
      // extend Node's Event.
      const sender = new BroadcastChannel("native-dom-lazy-globals");
      const receiver = new BroadcastChannel("native-dom-lazy-globals");
      const message = await new Promise<unknown>((resolve) => {
        receiver.onmessage = (event) => resolve((event as { data: unknown }).data);
        sender.postMessage("delivered");
      });
      sender.close();
      receiver.close();
      expect(message).toBe("delivered");
      expect(Event).toBe(
        (document as unknown as { _associatedWindow: Record<string, unknown> })._associatedWindow
          .Event
      );
      // In a cold worker the page keeps Node's Request, with undici's abort order (the
      // window's Request would have loaded undici on the first AbortController read). It
      // resolves relative URLs against the page, as the window's does.
      const window = (document as unknown as { _associatedWindow: Record<string, unknown> })
        ._associatedWindow;
      expect(Request).not.toBe(window.Request);
      expect(new Request("/api?x=1").url).toBe("http://localhost:3000/api?x=1");
      const source = new AbortController();
      const request = new Request("/api", { signal: source.signal });
      const log: string[] = [];
      source.signal.addEventListener("abort", () => log.push(`source: ${request.signal.aborted}`));
      request.signal.addEventListener("abort", () => log.push("request"));
      source.abort();
      expect(log).toEqual(["request", "source: true"]);
      expect(FormData).toBe(window.FormData);
    } finally {
      await result.teardown(globalThis);
    }
  });

  it("keeps Node's Request once undici has loaded, as in a cold worker", async () => {
    // The test above loaded undici in this worker. A later file gets the same Request and
    // abort order as the first file of a worker.
    const original = Request;
    const result = environment.setup(globalThis, {}) as { teardown(global: object): unknown };
    try {
      expect(Request).toBe(original);
      const controller = new AbortController();
      const { signal } = controller;
      const request = new Request("/api", { signal });
      const log: string[] = [];
      signal.addEventListener("abort", () => log.push(`source: ${request.signal.aborted}`));
      request.signal.addEventListener("abort", () => log.push("request"));
      controller.abort("why");
      expect(log).toEqual(["request", "source: true"]);
    } finally {
      await result.teardown(globalThis);
    }
    expect(Request).toBe(original);
  });

  it.each([
    [{}, false],
    [{ nativeDom: { layout: true } }, true],
    // A file's docblock options, which Vitest passes under the environment's name.
    [{ "native-dom": { layout: true } }, true],
    [{ nativeDom: { layout: true }, "vitest-environment-native-dom": { layout: false } }, false]
  ])("lays documents out only with nativeDom.layout (%j)", async (options, layout) => {
    const { global, teardown } = await setupEnvironment(options);
    try {
      global.document.body.innerHTML = '<div style="height: 10px"></div>';
      const box = global.document.body.firstElementChild as HTMLElement;
      expect(box.offsetHeight).toBe(layout ? 10 : 0);
      expect(box.offsetWidth).toBe(layout ? 1024 - 16 : 0);
    } finally {
      await teardown();
    }
  });

  it.each([
    [{}, "object", 1],
    [{ "@native-dom/vitest/browser": { integerTimerIds: true } }, "number", 2]
  ])(
    "runs real fetch and XMLHttpRequest requests on Node's timers (%j)",
    async (options, handle, connections) => {
      // Node's bundled undici calls the global setTimeout, which is the window's here, and
      // unrefs what it returns, as its keep-alive timer does once a response completes.
      // With integer ids the window's fetch runs undici without timers, so without kept-alive
      // sockets; with Node's Timeouts it keeps them, and its timeouts.
      // Imported here: node:http loads undici, which the first test checks is unloaded.
      const { createServer } = await import("node:http");
      const server = createServer((_request, response) => response.end("ok"));
      let opened = 0;
      server.on("connection", () => opened++);
      await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
      const url = `http://127.0.0.1:${(server.address() as AddressInfo).port}/`;
      const errors: unknown[] = [];
      const record = (error: unknown) => errors.push(error);
      process.on("uncaughtException", record);
      process.on("unhandledRejection", record);
      const result = environment.setup(globalThis, options) as {
        teardown(global: object): unknown;
      };
      try {
        const timer = setTimeout(() => {}, 0);
        expect(typeof timer).toBe(handle);
        clearTimeout(timer);
        expect(await (await fetch(url)).text()).toBe("ok");
        // undici puts the socket back in its pool once the response's end is parsed.
        await new Promise((resolve) => setImmediate(resolve));
        const request = new XMLHttpRequest();
        request.open("GET", url);
        const loaded = new Promise((resolve, reject) => {
          request.onload = resolve;
          request.onerror = reject;
        });
        request.send();
        await loaded;
        expect(request.responseText).toBe("ok");
        expect(opened).toBe(connections);
        // Fake timers probe the global setTimeout once per worker, here under the first
        // case, and return the same kind of handle from then on.
        vi.useFakeTimers({
          toFake: ["setTimeout", "clearTimeout", "setInterval", "clearInterval"]
        });
        try {
          expect(await (await fetch(url)).text()).toBe("ok");
          await new Promise((resolve) => setImmediate(resolve));
        } finally {
          vi.useRealTimers();
        }
        await new Promise((resolve) => setTimeout(resolve, 20));
        expect(errors).toEqual([]);
      } finally {
        await result.teardown(globalThis);
        process.off("uncaughtException", record);
        process.off("unhandledRejection", record);
        server.closeAllConnections();
        server.close();
      }
    }
  );

  it("sends a FormData body from fetch and XMLHttpRequest as multipart", async () => {
    // Undici 7 (Node 24) sent the window's FormData as the text "[object FormData]".
    const { createServer } = await import("node:http");
    const server = createServer((request, response) => {
      let body = "";
      request.setEncoding("utf8");
      request.on("data", (chunk: string) => (body += chunk));
      request.on("end", () => response.end(`${request.headers["content-type"]}\n${body}`));
    });
    await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
    const url = `http://127.0.0.1:${(server.address() as AddressInfo).port}/`;
    const result = environment.setup(globalThis, {}) as { teardown(global: object): unknown };
    try {
      const formData = new FormData();
      formData.append("name", "a\nb");
      formData.append("file", new File(["hello"], 'a"b.txt', { type: "text/plain" }));
      const check = (sent: string) => {
        const [type, body] = sent.split(/\n(.*)/s) as [string, string];
        const boundary = /^multipart\/form-data; boundary=(\S+)$/.exec(type)?.[1];
        expect(body).toBe(
          `--${boundary}\r\nContent-Disposition: form-data; name="name"\r\n\r\na\r\nb\r\n` +
            `--${boundary}\r\nContent-Disposition: form-data; name="file"; filename="a%22b.txt"\r\n` +
            `Content-Type: text/plain\r\n\r\nhello\r\n--${boundary}--\r\n`
        );
      };
      check(await (await fetch(url, { method: "POST", body: formData })).text());
      const request = new XMLHttpRequest();
      request.open("POST", url);
      const loaded = new Promise((resolve, reject) => {
        request.onload = resolve;
        request.onerror = reject;
      });
      request.send(formData);
      await loaded;
      check(request.responseText);
    } finally {
      await result.teardown(globalThis);
      server.closeAllConnections();
      server.close();
    }
  });

  // Node 26's undici negotiates HTTP/2 (Node 22 and 24 stay on HTTP/1.1), whose sessions
  // arm idle and ping timers on the global setTimeout and unref them.
  const nodeFetchVersion =
    Number.parseInt(process.versions.undici ?? "", 10) >= 8 ? "ok 2.0" : "ok 1.1";
  it.each([
    [{}, nodeFetchVersion],
    [{ "@native-dom/vitest/browser": { integerTimerIds: true } }, "ok 1.1"]
  ])(
    "runs HTTPS requests that could use HTTP/2 on Node's timers (%j)",
    async (options, version) => {
      // With Node's Timeouts the window's fetch negotiates as Node's own does; with integer
      // ids it stays on HTTP/1.1. A suite's own HTTP/2 Agent gets Node timers from the
      // window's setTimeout.
      const [{ readFileSync }, { createSecureServer }] = await Promise.all([
        import("node:fs"),
        import("node:http2")
      ]);
      const fixture = (name: string) => readFileSync(new URL(`fixtures/${name}`, import.meta.url));
      const server = createSecureServer(
        {
          key: fixture("localhost-key.pem"),
          cert: fixture("localhost-cert.pem"),
          allowHTTP1: true
        },
        (request, response) => response.end(`ok ${request.httpVersion}`)
      );
      await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
      const url = `https://127.0.0.1:${(server.address() as AddressInfo).port}/`;
      // The window's fetch builds its Agent itself, so the test certificate is trusted this way.
      const rejectUnauthorized = process.env.NODE_TLS_REJECT_UNAUTHORIZED;
      process.env.NODE_TLS_REJECT_UNAUTHORIZED = "0";
      const errors: unknown[] = [];
      const record = (error: unknown) => errors.push(error);
      process.on("uncaughtException", record);
      process.on("unhandledRejection", record);
      const result = environment.setup(globalThis, options) as {
        teardown(global: object): unknown;
      };
      let agent: { close(): Promise<void> } | undefined;
      try {
        vi.useFakeTimers({
          toFake: ["setTimeout", "clearTimeout", "setInterval", "clearInterval"]
        });
        try {
          expect(await (await fetch(url)).text()).toBe(version);
          await new Promise((resolve) => setImmediate(resolve));
        } finally {
          vi.useRealTimers();
        }
        const global = globalThis as unknown as Record<symbol, object | undefined>;
        const Agent = (global[Symbol.for("undici.globalDispatcher.2")] ??
          global[Symbol.for("undici.globalDispatcher.1")])!.constructor as new (
          options: object
        ) => {
          close(): Promise<void>;
        };
        agent = new Agent({ allowH2: true, connect: { rejectUnauthorized: false } });
        const response = await fetch(url, { dispatcher: agent } as RequestInit);
        expect(await response.text()).toBe("ok 2.0");
        await new Promise((resolve) => setTimeout(resolve, 20));
        expect(errors).toEqual([]);
      } finally {
        await agent?.close();
        await result.teardown(globalThis);
        process.off("uncaughtException", record);
        process.off("unhandledRejection", record);
        if (rejectUnauthorized === undefined) {
          delete process.env.NODE_TLS_REJECT_UNAUTHORIZED;
        } else {
          process.env.NODE_TLS_REJECT_UNAUTHORIZED = rejectUnauthorized;
        }
        server.close();
      }
    }
  );

  it("leaves inline scripts inert in the plain environment even with layout", async () => {
    const result = environment.setup(globalThis, { nativeDom: { layout: true } }) as {
      teardown(global: object): void | Promise<void>;
    };
    try {
      const script = document.createElement("script");
      script.textContent = 'document.body.dataset.ran = "yes"';
      document.body.appendChild(script);
      expect(document.body.dataset.ran).toBeUndefined();
    } finally {
      await result.teardown(globalThis);
    }
  });

  it.each([
    [{}, false],
    [{ "@native-dom/vitest/browser": { integerTimerIds: true, images: true } }, true]
  ])("loads images only in browser mode (%j)", async (options, loads) => {
    // Browser mode loads images as Chromium does; the Node environment, as jsdom and
    // happy-dom, loads none (docs/design/image-loading.md).
    const result = environment.setup(globalThis, options) as {
      teardown(global: object): void | Promise<void>;
    };
    try {
      const image = document.createElement("img");
      expect(image.complete).toBe(loads);
    } finally {
      await result.teardown(globalThis);
    }
  });

  it.each([{}, { "@native-dom/vitest/browser": { integerTimerIds: true } }])(
    "runs requests through undici installed from npm on Node's timers (%j)",
    async (options) => {
      // npm undici calls the global setTimeout, the window's here, and unrefs what it gets
      // back, as Node's bundled copy does; a suite can make its Agent the global dispatcher,
      // which the window's fetch then uses.
      const [{ createServer }, undici] = await Promise.all([import("node:http"), import("undici")]);
      const server = createServer((_request, response) => response.end("ok"));
      await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
      const url = `http://127.0.0.1:${(server.address() as AddressInfo).port}/`;
      const errors: unknown[] = [];
      const record = (error: unknown) => errors.push(error);
      process.on("uncaughtException", record);
      process.on("unhandledRejection", record);
      const restoreDispatchers = saveUndiciDispatchers();
      const result = environment.setup(globalThis, options) as {
        teardown(global: object): unknown;
      };
      const agent = new undici.Agent({ keepAliveTimeout: 1000 });
      try {
        expect(await (await undici.request(url)).body.text()).toBe("ok");
        expect(await (await undici.fetch(url)).text()).toBe("ok");
        undici.setGlobalDispatcher(agent);
        expect(await (await fetch(url)).text()).toBe("ok");
        await new Promise((resolve) => setTimeout(resolve, 20));
        expect(errors).toEqual([]);
      } finally {
        restoreDispatchers();
        await agent.close();
        await result.teardown(globalThis);
        process.off("uncaughtException", record);
        process.off("unhandledRejection", record);
        server.closeAllConnections();
        server.close();
      }
    }
  );

  it("gives undici, not the user callbacks it runs, Node's timers with integer ids", async () => {
    // Integer ids, as in browser mode. undici's own timers get Node Timeouts it can unref,
    // also from a copy of undici outside node_modules/undici and through a spy on the
    // global; a user callback undici runs (a MockAgent reply) gets a page timer, whose
    // error reaches the window, as in Chromium.
    const [{ createServer }, undici, { cpSync, mkdtempSync, rmSync }, { tmpdir }, { join }] =
      await Promise.all([
        import("node:http"),
        import("undici"),
        import("node:fs"),
        import("node:os"),
        import("node:path")
      ]);
    const { createRequire } = await import("node:module");
    const server = createServer((_request, response) => response.end("ok"));
    await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
    const url = `http://127.0.0.1:${(server.address() as AddressInfo).port}/`;
    const errors: unknown[] = [];
    const record = (error: unknown) => errors.push(error);
    process.on("uncaughtException", record);
    process.on("unhandledRejection", record);
    const vendored = mkdtempSync(join(tmpdir(), "native-dom-vendored-"));
    cpSync(join(createRequire(import.meta.url).resolve("undici"), ".."), join(vendored, "undici"), {
      recursive: true
    });
    const result = environment.setup(globalThis, {
      "@native-dom/vitest/browser": { integerTimerIds: true }
    }) as { teardown(global: object): unknown };
    const mock = new undici.MockAgent();
    try {
      mock.disableNetConnect();
      let handle: unknown;
      mock
        .get("http://example.test")
        .intercept({ path: "/" })
        .reply(200, () => {
          handle = setTimeout(function onTick() {}, 0);
          return "mocked";
        });
      expect(
        await (await undici.request("http://example.test/", { dispatcher: mock })).body.text()
      ).toBe("mocked");
      expect(typeof handle).toBe("number");

      const copy = createRequire(join(vendored, "index.js"))("./undici") as typeof undici;
      const copyAgent = new copy.Agent({ keepAliveTimeout: 1000 });
      expect(await (await copy.request(url, { dispatcher: copyAgent })).body.text()).toBe("ok");
      await copyAgent.close();

      const spy = vi.spyOn(globalThis, "setTimeout");
      try {
        const spiedAgent = new undici.Agent({ keepAliveTimeout: 1000 });
        expect(await (await undici.request(url, { dispatcher: spiedAgent })).body.text()).toBe(
          "ok"
        );
        await spiedAgent.close();
      } finally {
        spy.mockRestore();
      }

      // A default-options Agent the suite installs is used as it is.
      expect(await (await fetch(url)).text()).toBe("ok");
      const own = new undici.Agent();
      const dispatch = vi.spyOn(own, "dispatch");
      const restoreDispatchers = saveUndiciDispatchers();
      try {
        undici.setGlobalDispatcher(own);
        expect(await (await fetch(url)).text()).toBe("ok");
        expect(dispatch).toHaveBeenCalledTimes(1);
      } finally {
        restoreDispatchers();
        dispatch.mockRestore();
        await own.close();
      }

      await new Promise((resolve) => setTimeout(resolve, 20));
      expect(errors).toEqual([]);
    } finally {
      await mock.close();
      await result.teardown(globalThis);
      process.off("uncaughtException", record);
      process.off("unhandledRejection", record);
      server.closeAllConnections();
      server.close();
      rmSync(vendored, { recursive: true, force: true });
    }
  });

  it("keeps undici's timers running after the window that started them closes", async () => {
    // undici shares one timer tick per process; started from a window that later closes,
    // it would stop with the window's timers, and the next window's requests would never
    // time out.
    const [{ createServer }, undici] = await Promise.all([import("node:http"), import("undici")]);
    const server = createServer((request, response) => {
      if (request.url !== "/hang") {
        response.end("ok");
      }
    });
    await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
    const url = `http://127.0.0.1:${(server.address() as AddressInfo).port}/`;
    const agent = new undici.Agent({ headersTimeout: 1000, keepAliveTimeout: 1000 });
    const first = environment.setup(globalThis, {}) as { teardown(global: object): unknown };
    try {
      expect(await (await undici.request(url, { dispatcher: agent })).body.text()).toBe("ok");
    } finally {
      await first.teardown(globalThis);
    }
    const second = environment.setup(globalThis, {}) as { teardown(global: object): unknown };
    try {
      const outcome = await Promise.race([
        undici.request(`${url}hang`, { dispatcher: agent }).then(
          () => "response",
          (error: { code?: string }) => error.code
        ),
        new Promise((resolve) => setTimeout(() => resolve("no timeout"), 5000))
      ]);
      expect(outcome).toBe("UND_ERR_HEADERS_TIMEOUT");
    } finally {
      await second.teardown(globalThis);
      server.closeAllConnections();
      server.close();
      await agent.destroy();
    }
  });

  it("gives Node's WebSocket Node's events for the ones it constructs with the global Event", async () => {
    // Node's bundled undici extends Node's EventTarget, but creates its "open" event with
    // the global Event, the window's here; Node's dispatchEvent rejected it
    // (ERR_INVALID_ARG_TYPE) and the open listener never ran.
    const [{ createServer }, { createHash }] = await Promise.all([
      import("node:http"),
      import("node:crypto")
    ]);
    const server = createServer();
    server.on("upgrade", (request, socket) => {
      const accept = createHash("sha1")
        .update(`${request.headers["sec-websocket-key"]}258EAFA5-E914-47DA-95CA-C5AB0DC85B11`)
        .digest("base64");
      socket.write(
        "HTTP/1.1 101 Switching Protocols\r\nUpgrade: websocket\r\nConnection: Upgrade\r\n" +
          `Sec-WebSocket-Accept: ${accept}\r\n\r\n`
      );
      // A text frame "hi", then a close frame once the client closes.
      socket.write(Buffer.from([0x81, 0x02, 0x68, 0x69]));
      socket.on("data", () => socket.end(Buffer.from([0x88, 0x00])));
    });
    await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
    const url = `ws://127.0.0.1:${(server.address() as AddressInfo).port}`;
    const result = environment.setup(globalThis, {}) as { teardown(global: object): unknown };
    try {
      const events: string[] = [];
      const reported = await captureHostErrors(async () => {
        const socket = new WebSocket(url);
        await new Promise<void>((resolve) => {
          for (const type of ["open", "message", "error"]) {
            socket.addEventListener(type, () => events.push(type));
          }
          socket.addEventListener("message", () => socket.close());
          socket.addEventListener("close", () => resolve());
        });
      });
      expect(reported).toEqual([]);
      expect(events).toEqual(["open", "message"]);
      // The page's own events of those types stay the window's.
      const window = (document as unknown as { _associatedWindow: { Event: typeof Event } })
        ._associatedWindow;
      expect(new Event("open")).toBeInstanceOf(window.Event);
      expect(new Event("error")).toBeInstanceOf(window.Event);
    } finally {
      await result.teardown(globalThis);
      server.closeAllConnections();
      server.close();
    }
  });

  it("makes Response and Request blob() results the window's Blob, as in Chromium", async () => {
    const { global, teardown } = await setupEnvironment();
    try {
      const { Blob, File, FormData, Request, Response } = global;
      const blob = await new Response("x").blob();
      expect(blob).toEqual(expect.any(Blob));
      expect(
        await new Request("http://localhost:3000/upload", { method: "POST", body: "y" }).blob()
      ).toBeInstanceOf(Blob);
      const formData = new FormData();
      formData.append("blob", blob);
      expect(formData.get("blob")).toBeInstanceOf(File);
      expect((formData.get("blob") as File).name).toBe("blob");
    } finally {
      await teardown();
    }
  });

  it("gives a test file WHATWG streams, as in Chromium", async () => {
    // TransformStream and WritableStream were node:stream's Transform and Writable.
    const { global, teardown } = await setupEnvironment();
    try {
      for (const name of ["ReadableStream", "WritableStream", "TransformStream"] as const) {
        expect(global[name]).toBe(globalThis[name]);
      }
      const upper = new global.TransformStream<string, string>({
        transform: (chunk, controller) => controller.enqueue(chunk.toUpperCase())
      });
      const chunks: string[] = [];
      await new global.Response("abc")
        .body!.pipeThrough(new global.TextDecoderStream())
        .pipeThrough(upper)
        .pipeTo(new global.WritableStream({ write: (chunk) => void chunks.push(chunk) }));
      expect(chunks.join("")).toBe("ABC");
    } finally {
      await teardown();
    }
  });

  it("keeps the plain environment top-level", async () => {
    const { global, teardown } = await setupEnvironment();
    try {
      expect(global.parent).toBe(global);
      expect(global.top).toBe(global);
      expect(global.document.hasFocus()).toBe(true);
    } finally {
      await teardown();
    }
  });

  it("reflects existing tester focus on first parent access and releases parent windows", async () => {
    const { global, teardown } = await setupEnvironment({
      "@native-dom/vitest/browser": { testerFrame: true }
    });
    let last: WindowProxy | undefined;
    let lastFrame: HTMLIFrameElement | undefined;
    try {
      const log: string[] = [];
      global.addEventListener("focus", () => log.push("focus"));
      expect(global.document.hasFocus()).toBe(false);
      global.focus();
      expect(global.document.hasFocus()).toBe(true);
      const parent = global.parent;
      const frame = global.frameElement as HTMLIFrameElement;
      const input = parent.document.createElement("input");
      parent.document.body.append(input);
      global.addEventListener("blur", () => log.push("blur"));
      expect(parent.document.activeElement).toBe(frame);
      expect(log).toEqual(["focus"]);
      (global as unknown as Record<symbol, FileReset>)[fileResetKey].end("a.test.ts");
      expect(parent.closed).toBe(true);
      expect(frame.contentWindow).toBeNull();
      expect(global.document.hasFocus()).toBe(false);
      last = global.parent;
      expect(last).not.toBe(parent);
      expect(last.document.activeElement).toBe(last.document.body);
      global.focus();
      lastFrame = global.frameElement as HTMLIFrameElement;
      input.focus();
      expect(last.document.activeElement).toBe(lastFrame);
      expect(global.document.hasFocus()).toBe(true);
      expect(log).toEqual(["focus", "focus"]);
    } finally {
      await teardown();
    }
    expect(last?.closed).toBe(true);
    expect(lastFrame?.contentWindow).toBeNull();
    expect(Object.hasOwn(global, "frameElement")).toBe(false);
  });

  it("enters the tester when an inner frame is focused before the parent is read", async () => {
    const { global, teardown } = await setupEnvironment({
      "@native-dom/vitest/browser": { testerFrame: true }
    });
    try {
      const inner = global.document.createElement("iframe");
      global.document.body.append(inner);
      inner.contentWindow!.focus();
      expect(global.document.hasFocus()).toBe(true);
      expect(global.document.activeElement).toBe(inner);
      expect(global.parent.document.activeElement).toBe(global.frameElement);
    } finally {
      await teardown();
    }
  });

  it("starts with a standards-mode document", async () => {
    const { global, teardown } = await setupEnvironment();
    try {
      expect(global.document.compatMode).toBe("CSS1Compat");
      // Chromium: the document's only own enumerable member is location.
      expect(global.document.defaultView).toBe(global);
      expect(Object.keys(global.document)).toEqual(["location"]);
      expect(global.document.doctype?.name).toBe("html");
      expect(global.document.documentElement.outerHTML).toBe(
        "<html><head></head><body></body></html>"
      );
    } finally {
      await teardown();
    }
  });

  it("fails the test on errors from timers and async listeners, unless the page cancels them", async () => {
    // As under jsdom and happy-dom; Chromium reports them as uncaught.
    const { global, teardown } = await setupEnvironment();
    try {
      const reported = await captureHostErrors(async () => {
        global.setTimeout(() => {
          throw new Error("timer");
        }, 0);
        const button = global.document.createElement("button");
        button.addEventListener("click", async () => {
          throw new Error("listener");
        });
        button.click();
        await new Promise((resolve) => setTimeout(resolve, 10));

        const cancel = (event: Event) => event.preventDefault();
        global.addEventListener("error", cancel);
        global.addEventListener("unhandledrejection", cancel);
        global.setTimeout(() => {
          throw new Error("canceled timer");
        }, 0);
        button.click();
        await new Promise((resolve) => setTimeout(resolve, 10));
      });
      expect(reported.sort()).toEqual(["uncaughtException timer", "unhandledRejection listener"]);
    } finally {
      await teardown();
    }
  });

  it("leaves reportError off the global", async () => {
    // As Vitest's jsdom environment does (docs/design/environments.md): VueUse's useAsyncState
    // and React report errors through a global reportError when there is one, which would
    // fail the test. The window's other operations are installed.
    const { global, teardown } = await setupEnvironment();
    try {
      expect("reportError" in global).toBe(false);
      expect(typeof global.requestIdleCallback).toBe("function");
    } finally {
      await teardown();
    }
  });

  it("binds global event target methods to the native-dom window", async () => {
    const { global, teardown } = await setupEnvironment();
    const calls: string[] = [];

    try {
      const addEventListener = global.addEventListener as typeof globalThis.addEventListener;
      const dispatchEvent = global.dispatchEvent as typeof globalThis.dispatchEvent;

      expect(() => {
        addEventListener("custom", (event) => calls.push(event.type));
      }).not.toThrow();

      dispatchEvent(new global.Event("custom"));

      expect(calls).toEqual(["custom"]);
    } finally {
      await teardown();
    }
    expect(Object.hasOwn(global, "addEventListener")).toBe(false);
    expect(Object.hasOwn(global, "dispatchEvent")).toBe(false);
  });

  it("restores the host descriptors when tester setup replaces a global twice", async () => {
    const global = Object.create(globalThis) as typeof globalThis;
    const original = { configurable: true, enumerable: true, get: () => null, set: undefined };
    Object.defineProperty(global, "frameElement", original);
    Object.defineProperty(global, "dispatchEvent", original);
    const result = await environment.setup(global, {
      "@native-dom/vitest/browser": { testerFrame: true }
    });
    try {
      expect(global.frameElement).toBeInstanceOf(global.HTMLIFrameElement);
      expect(typeof global.dispatchEvent).toBe("function");
    } finally {
      await result.teardown(global);
    }
    expect(Object.getOwnPropertyDescriptor(global, "frameElement")).toEqual(original);
    expect(Object.getOwnPropertyDescriptor(global, "dispatchEvent")).toEqual(original);
  });

  it("installs the window's accessors on the global without running their getters", async () => {
    // pageXOffset reads the root element's scrollLeft.
    const getter = vi.spyOn(Element.prototype, "scrollLeft", "get");
    const { global, teardown } = await setupEnvironment();
    try {
      expect(getter).not.toHaveBeenCalled();
      expect(global.pageXOffset).toBe(0);
      expect(getter).toHaveBeenCalledTimes(1);
      // Setup binds the window's functions only where they are data properties: an accessor
      // that returned one would reach the global unbound.
      const window = (global.document as unknown as { _associatedWindow: object })
        ._associatedWindow;
      const accessorsReturningFunctions: string[] = [];
      for (
        let object: object | null = window;
        object && object !== Object.prototype;
        object = Object.getPrototypeOf(object)
      ) {
        for (const key of Object.getOwnPropertyNames(object)) {
          const descriptor = Object.getOwnPropertyDescriptor(object, key)!;
          if (
            descriptor.get &&
            key[0] !== key[0].toUpperCase() &&
            typeof descriptor.get.call(window) === "function"
          ) {
            accessorsReturningFunctions.push(key);
          }
        }
      }
      expect(accessorsReturningFunctions).toEqual([]);
    } finally {
      getter.mockRestore();
      await teardown();
    }
  });

  it("installs the timers as data properties, so spies can wrap them", async () => {
    const { global, teardown } = await setupEnvironment();
    try {
      for (const key of ["setTimeout", "clearTimeout", "setInterval", "requestAnimationFrame"]) {
        const descriptor = Object.getOwnPropertyDescriptor(global, key);
        expect(descriptor?.writable, key).toBe(true);
        expect(typeof descriptor?.value, key).toBe("function");
      }
      // What sinon.spy(globalThis, "clearTimeout") does.
      const original = Object.getOwnPropertyDescriptor(global, "clearTimeout")!.value as (
        handle: unknown
      ) => void;
      const calls: unknown[] = [];
      global.clearTimeout = ((handle: unknown) => {
        calls.push(handle);
        original(handle);
      }) as typeof clearTimeout;
      const handle = global.setTimeout(() => {}, 1000);
      global.clearTimeout(handle);
      expect(calls).toEqual([handle]);
    } finally {
      await teardown();
    }
  });

  it("forwards the window's event handler attributes from the Vitest global", async () => {
    const { global, teardown } = await setupEnvironment();
    const calls: string[] = [];

    try {
      const handler = (event: Event) => calls.push(event.type);
      global.window.onmessage = handler;
      expect(global.window.onmessage).toBe(handler);
      (global.dispatchEvent as typeof globalThis.dispatchEvent)(new global.Event("message"));
      expect(calls).toEqual(["message"]);
    } finally {
      await teardown();
    }
    expect(Object.hasOwn(global, "onmessage")).toBe(false);
  });

  it("dispatches window.postMessage events through the Vitest global", async () => {
    const { global, teardown } = await setupEnvironment();
    const seen: unknown[] = [];

    try {
      global.window.addEventListener("message", (event) => {
        seen.push((event as MessageEvent).data);
      });
      global.window.postMessage({ type: "posted" }, "*");
      await new Promise((resolve) => setTimeout(resolve, 20));

      expect(seen).toEqual([{ type: "posted" }]);
    } finally {
      await teardown();
    }
  });

  it("installs data transfer constructors on the Vitest global", async () => {
    const { global, teardown } = await setupEnvironment();

    try {
      const dataTransfer = new global.DataTransfer();
      dataTransfer.items.add("payload", "text/plain");

      expect(global.DataTransferItem).toBe(global.window.DataTransferItem);
      expect(global.DataTransferItemList).toBe(global.window.DataTransferItemList);
      expect(dataTransfer.items).toBeInstanceOf(global.DataTransferItemList);
      expect(dataTransfer.items[0]).toBeInstanceOf(global.DataTransferItem);
    } finally {
      await teardown();
    }
  });

  it("lets a test assign to members Chromium makes read-only, as jsdom and happy-dom do", async () => {
    const { global, teardown } = await setupEnvironment();

    try {
      const document = global.document;
      // Getter-only in Chromium and native-dom's types.
      const mocked = document as unknown as { fonts: unknown; fullscreenElement: unknown };
      // tldraw's setupVitest.js mocks the font loading API.
      const fonts = { add() {}, delete() {}, forEach() {} };
      mocked.fonts = fonts;
      expect(document.fonts).toBe(fonts);
      // Element Web's LegacyCallView test.
      const element = document.createElement("div");
      mocked.fullscreenElement = element;
      expect(document.fullscreenElement).toBe(element);
      // Element Web's wysiwyg composer utils test.
      const input = Object.assign(new global.InputEvent("insertFromPaste"), {
        dataTransfer: "not null"
      });
      expect(input.dataTransfer).toBe("not null");
      // Objects no test assigned to keep the runtime's values.
      const other = document.implementation.createHTMLDocument();
      expect(other.fullscreenElement).toBeNull();
      expect(other.fonts).not.toBe(fonts);
      expect(new global.InputEvent("input").dataTransfer).toBeNull();
      // The interface's prototype isn't an instance: assigning there throws, as in Chromium.
      expect(() => {
        (global.Document.prototype as unknown as Record<string, unknown>).fonts = fonts;
      }).toThrow(TypeError);
      // A file that reuses the window reads the runtime's values again.
      (global as unknown as Record<symbol, FileReset>)[fileResetKey].end("a.test.ts");
      expect(document.fullscreenElement).toBeNull();
      expect(document.fonts).not.toBe(fonts);
    } finally {
      await teardown();
    }
  });

  it("lets canvas mocks construct the global CanvasRenderingContext2D", async () => {
    const { global, teardown } = await setupEnvironment();

    try {
      // vitest-canvas-mock's getContext does `new CanvasRenderingContext2D(this)`.
      const canvas = global.document.createElement("canvas");
      const Context = global.CanvasRenderingContext2D as unknown as new (
        canvas: unknown
      ) => CanvasRenderingContext2D;
      const context = new Context(canvas);
      expect(context.canvas).toBe(canvas);
      expect(context).toBeInstanceOf(global.CanvasRenderingContext2D);
      expect(canvas.getContext("2d")).toBeInstanceOf(global.CanvasRenderingContext2D);
      expect(global.window.CanvasRenderingContext2D).toBe(global.CanvasRenderingContext2D);
      expect(context.constructor).toBe(global.CanvasRenderingContext2D);
      expect(() => (global.CanvasRenderingContext2D as unknown as () => void)()).toThrow(TypeError);
    } finally {
      await teardown();
    }
  });

  it("installs extended DOM constructors on the Vitest global", async () => {
    const { global, teardown } = await setupEnvironment();
    const globalRecord = global as typeof globalThis & Record<string, unknown>;
    const windowRecord = global.window as unknown as Record<string, unknown>;

    try {
      for (const name of [
        "Attr",
        "AudioProcessingEvent",
        "BeforeInputEvent",
        "BeforeUnloadEvent",
        "CanvasGradient",
        "CanvasPattern",
        "CanvasRenderingContext2D",
        "BlobEvent",
        "CharacterData",
        "CSS",
        "CSSFontFaceLoadEvent",
        "CSSConditionRule",
        "CSSContainerRule",
        "CSSFontFaceRule",
        "CSSGroupingRule",
        "CSSKeyframeRule",
        "CSSKeyframesRule",
        "CSSKeywordValue",
        "CSSStyleSheet",
        "CSSStyleValue",
        "CSSSupportsRule",
        "CSSUnitValue",
        "CSSScopeRule",
        "CustomElementRegistry",
        "DOMTokenList",
        "ElementInternals",
        "FetchEvent",
        "HTMLBRElement",
        "HTMLFormControlCollection",
        "ImageData",
        "HTMLOptionsCollection",
        "Map",
        "MediaList",
        "MediaStreamEvent",
        "MimeType",
        "MimeTypeArray",
        "MutationEvent",
        "MutationRecord",
        "NodeIterator",
        "OverconstrainedError",
        "PageTransitionEvent",
        "PaymentRequestUpdateEvent",
        "Plugin",
        "PluginArray",
        "Promise",
        "ResizeObserverEntry",
        "ResizeObserverSize",
        "ShadowRoot",
        "SVGCircleElement",
        "SVGRectElement",
        "StylePropertyMap",
        "StylePropertyMapReadOnly",
        "StorageEvent",
        "SVGEvent",
        "SVGZoomEvent",
        "TextEvent",
        "TextMetrics",
        "TimeEvent",
        "TrackEvent",
        "WebGLContextEvent",
        "WebSocket",
        "XMLHttpRequestEventTarget",
        "XMLHttpRequestUpload"
      ] as const) {
        expect(globalRecord[name]).toBe(windowRecord[name]);
      }
    } finally {
      await teardown();
    }
  });

  it("lets work already running when the worker stops finish before the globals go", async () => {
    // A page's import() can resolve in the same turn as Vitest's stop message: Nuxt UI's lazy
    // Slideover then mounted after teardown and threw `Element is not defined`
    // (docs/design/vitest-integration.md, "Teardown").
    const result = environment.setup(globalThis, {}) as { teardown(global: object): unknown };
    let seen: string | undefined;
    const lateImport = Promise.resolve()
      .then(() => undefined)
      .then(() => {
        seen = typeof (globalThis as Record<string, unknown>).Element;
      });
    await result.teardown(globalThis);
    await lateImport;
    expect(seen).toBe("function");
    expect("Element" in globalThis).toBe(false);
  });

  it("restores the real global object exactly on teardown", async () => {
    // Vitest passes the realm's own global object, so teardown runs while the
    // globals it deletes (`Reflect`, `setTimeout`, ...) are the ones its code uses.
    const { defineProperty, getOwnPropertyDescriptors, is } = Object;
    const { deleteProperty, ownKeys } = Reflect;
    // Node adds undici's dispatcher symbols to the global on first `fetch` access.
    void globalThis.fetch;
    const before = getOwnPropertyDescriptors(globalThis);
    let teardownError: unknown;

    try {
      const result = environment.setup(globalThis, {}) as { teardown(global: object): unknown };
      expect(globalThis.document).toBeDefined();
      try {
        await result.teardown(globalThis);
      } catch (error) {
        teardownError = error;
      }
    } finally {
      const changed: string[] = [];
      const after = getOwnPropertyDescriptors(globalThis);
      for (const key of new Set([...ownKeys(before), ...ownKeys(after)])) {
        const was = before[key as string];
        const now = after[key as string];
        const fields = ["value", "get", "set", "writable", "enumerable", "configurable"] as const;
        if (!was !== !now || fields.some((field) => !is(was?.[field], now?.[field]))) {
          changed.push(String(key));
          // Put the global back so a regression doesn't break the test runner.
          deleteProperty(globalThis, key);
          if (was) {
            defineProperty(globalThis, key, was);
          }
        }
      }
      expect(teardownError).toBeUndefined();
      // Setup doesn't read Node's lazy globals, as that loads their modules
      // (undici for FormData and MessageEvent): those the window replaces are
      // deleted on teardown, which Vitest runs only as the worker stops.
      expect(changed.filter((key) => !hostLazyGlobalNames.has(key))).toEqual([]);
      for (const key of changed.filter((key) => hostLazyGlobalNames.has(key))) {
        expect(after[key]).toBeUndefined();
      }
    }
  });

  it("resets the window between test files that share it", async () => {
    const { global, teardown } = await setupEnvironment();
    const window = global.window;
    const document = global.document;
    const fileReset = (global as unknown as Record<symbol, FileReset>)[fileResetKey];
    const stderrWrite = process.stderr.write;
    const leftovers: string[] = [];
    const previous = process.env.NATIVE_DOM_VITEST_LEFTOVERS;
    process.env.NATIVE_DOM_VITEST_LEFTOVERS = "1";
    process.stderr.write = ((chunk: string) => {
      leftovers.push(String(chunk));
      return true;
    }) as typeof process.stderr.write;

    try {
      const html = document.documentElement;
      const body = document.body;
      html.className = "dark";
      body.innerHTML = "<button>Save</button>";
      (body.firstElementChild as HTMLElement).focus();
      document.title = "Page";
      const style = document.createElement("style");
      style.textContent = ".a { color: red }";
      document.head.append(style);
      document.cookie = "session=1";
      window.localStorage.setItem("key", "value");
      window.sessionStorage.setItem("key", "value");
      window.history.pushState({ page: 2 }, "", "/other#hash");
      const fired: string[] = [];
      const listener = () => fired.push("listener");
      window.addEventListener("custom", listener);
      window.setTimeout(() => fired.push("timeout"), 0);

      fileReset.end("a.test.ts");

      expect(document.documentElement).toBe(html);
      expect(document.body).toBe(body);
      expect(html.outerHTML).toBe(
        "<html><head><style>.a { color: red }</style></head><body></body></html>"
      );
      expect(document.title).toBe("");
      expect(document.activeElement).toBe(body);
      expect(document.cookie).toBe("");
      expect(window.localStorage.length).toBe(0);
      expect(window.sessionStorage.length).toBe(0);
      expect(window.location.href).toBe("http://localhost:3000/");
      expect(window.history.length).toBe(1);
      expect(window.history.state).toBeNull();

      // Listeners and pending work stay: libraries set some up from module state that a
      // reused worker keeps. Pending work is reported.
      window.dispatchEvent(new window.Event("custom"));
      await new Promise((resolve) => setTimeout(resolve, 20));
      window.removeEventListener("custom", listener);
      expect(fired).toEqual(["listener", "timeout"]);
      expect(
        leftovers.map((line) => JSON.parse(line.replace("[native-dom:leftovers] ", "")))
      ).toEqual([{ file: "a.test.ts", timeouts: 1 }]);
    } finally {
      process.stderr.write = stderrWrite;
      if (previous === undefined) {
        delete process.env.NATIVE_DOM_VITEST_LEFTOVERS;
      } else {
        process.env.NATIVE_DOM_VITEST_LEFTOVERS = previous;
      }
      await teardown();
    }
  });

  it("starts the next file with the html option's markup", async () => {
    const html =
      '<html lang="x"><head><meta name="m" content="1"><style>.a {}</style></head>' +
      '<body class="b"><div id="app">ready</div></body></html>';
    const { global, teardown } = await setupEnvironment({ nativeDom: { html } });
    const document = global.document;
    const fileReset = (global as unknown as Record<symbol, FileReset>)[fileResetKey];
    try {
      const first = document.documentElement.outerHTML;
      expect(document.doctype).toBeNull();
      document.getElementById("app")!.textContent = "changed";
      document.documentElement.setAttribute("data-theme", "dark");
      const library = document.createElement("style");
      document.head.append(library);

      fileReset.end("a.test.ts");

      expect(document.doctype).toBeNull();
      // A style sheet a library inserted stays, after the initial ones.
      library.remove();
      expect(document.documentElement.outerHTML).toBe(first);
      fileReset.end("b.test.ts");
      expect(document.documentElement.outerHTML).toBe(first);
    } finally {
      await teardown();
    }
  });

  it("resets the window when a test replaced its scroll accessors", async () => {
    const { global, teardown } = await setupEnvironment();
    const window = global.window;
    const document = global.document;
    const fileReset = (global as unknown as Record<symbol, FileReset>)[fileResetKey];
    const prototype = window.HTMLElement.prototype;
    try {
      // As reka-ui's tests leave them: a read-only scrollTop on HTMLElement.prototype and a
      // window.scrollY that is not 0.
      Object.defineProperty(prototype, "scrollTop", { configurable: true, value: 20 });
      Object.defineProperty(window, "scrollY", { configurable: true, writable: true, value: 120 });
      document.body.innerHTML = "<p>left behind</p>";

      expect(() => fileReset.end("a.test.ts")).not.toThrow();
      expect(document.body.innerHTML).toBe("");
    } finally {
      delete (prototype as { scrollTop?: unknown }).scrollTop;
      delete (window as { scrollY?: unknown }).scrollY;
      await teardown();
    }
  });

  it("installs window global aliases", async () => {
    const { global, teardown } = await setupEnvironment();

    try {
      expect("global" in global).toBe(true);
      expect("GLOBAL" in global).toBe(true);
      expect("root" in global).toBe(true);
    } finally {
      await teardown();
    }
  });

  it("installs the simple dialog functions on the Vitest global", async () => {
    const { global, teardown } = await setupEnvironment();
    try {
      expect(global.alert("hi")).toBeUndefined();
      expect(global.confirm("ok?")).toBe(false);
      expect(global.prompt("name?")).toBeNull();
    } finally {
      await teardown();
    }
  });

  it("restores the globals when closing the window throws", async () => {
    const { global, teardown } = await setupEnvironment();
    expect(Object.hasOwn(global, "document")).toBe(true);
    const close = vi.spyOn(Window.prototype, "_closeBeforeExit").mockImplementation(() => {
      throw new Error("close failed");
    });
    try {
      await expect(teardown()).rejects.toThrow("close failed");
    } finally {
      close.mockRestore();
    }
    expect(Object.hasOwn(global, "document")).toBe(false);
  });

  it("fails with a TypeError for an unknown or misspelled option and a non-boolean layout", async () => {
    await expect(setupEnvironment({ nativeDom: { layuot: true } })).rejects.toThrow(
      new TypeError(
        "environmentOptions.nativeDom.layuot is not an option; did you mean " +
          "environmentOptions.nativeDom.layout? Options: browser, layout, platform, url, html. " +
          "https://github.com/Dunqing/native-dom/blob/main/docs/options.md#user-facing"
      )
    );
    await expect(setupEnvironment({ nativeDom: { width: 800 } })).rejects.toThrow(
      /^environmentOptions\.nativeDom\.width is not an option\. Options: browser, layout, platform, url, html\./
    );
    await expect(setupEnvironment({ nativeDom: { layout: "true" } })).rejects.toThrow(
      'environmentOptions.nativeDom.layout must be true or false, not "true"'
    );
    await expect(setupEnvironment({ nativeDom: true })).rejects.toThrow(TypeError);
  });

  it("emulates Chromium, takes browser: chromium and refuses firefox until its profile exists", async () => {
    const { teardown } = await setupEnvironment({ nativeDom: { browser: "chromium" } });
    await teardown();
    await expect(setupEnvironment({ nativeDom: { browser: "firefox" } })).rejects.toThrow(
      'environmentOptions.nativeDom.browser "firefox" is not supported yet'
    );
    await expect(setupEnvironment({ nativeDom: { browser: "webkit" } })).rejects.toThrow(
      new TypeError(
        'environmentOptions.nativeDom.browser must be "chromium" or "firefox", not "webkit". ' +
          "https://github.com/Dunqing/native-dom/blob/main/docs/options.md#user-facing"
      )
    );
  });

  it("takes the document's URL and markup from environmentOptions.nativeDom", async () => {
    const { global, teardown } = await setupEnvironment({
      nativeDom: { url: "https://example.test/app/", html: "<main id=app>ready</main>" }
    });
    try {
      expect(global.location.href).toBe("https://example.test/app/");
      expect(global.document.getElementById("app")?.textContent).toBe("ready");
      // Without a doctype the document is in quirks mode, as in Chromium.
      expect(global.document.compatMode).toBe("BackCompat");
    } finally {
      await teardown();
    }
    const { global: defaults, teardown: defaultsTeardown } = await setupEnvironment();
    try {
      expect(defaults.location.href).toBe("http://localhost:3000/");
      expect(defaults.document.compatMode).toBe("CSS1Compat");
    } finally {
      await defaultsTeardown();
    }
  });

  it("merges a file's docblock options over environmentOptions.nativeDom", async () => {
    const { global, teardown } = await setupEnvironment({
      nativeDom: { url: "https://example.test/app/", html: "<main id=app></main>" },
      "native-dom": { html: "<!DOCTYPE html><p id=file></p>" }
    });
    try {
      expect(global.location.href).toBe("https://example.test/app/");
      expect(global.document.getElementById("file")).not.toBeNull();
      expect(global.document.compatMode).toBe("CSS1Compat");
    } finally {
      await teardown();
    }
    await expect(setupEnvironment({ "native-dom": { layuot: true } })).rejects.toThrow(
      /^@vitest-environment-options\.layuot is not an option; did you mean @vitest-environment-options\.layout\?/
    );
    // The config's shape, {"nativeDom": {...}}, in a docblock.
    await expect(
      setupEnvironment({ "native-dom": { nativeDom: { layout: true } } })
    ).rejects.toThrow(
      new TypeError(
        // Split: Vitest reads the first "@vitest-environment-options" and a space in a file.
        "@vitest-environment-options" +
          " takes the nativeDom options themselves, without the " +
          'nativeDom key, as in {"layout": true}. ' +
          "https://github.com/Dunqing/native-dom/blob/main/docs/options.md#user-facing"
      )
    );
  });

  it("emulates the OS nativeDom.platform names, and the host's without it", async () => {
    const hostPlatform =
      process.platform === "darwin"
        ? "MacIntel"
        : process.platform === "win32"
          ? "Win32"
          : "Linux x86_64";
    const { global: host, teardown: hostTeardown } = await setupEnvironment();
    const hostUserAgent = host.navigator.userAgent;
    await hostTeardown();
    // The environment's user agent table matches the runtime's Chromium profile.
    const { global: same, teardown: sameTeardown } = await setupEnvironment({
      nativeDom: { platform: hostPlatform }
    });
    try {
      expect(same.navigator.platform).toBe(hostPlatform);
      expect(same.navigator.userAgent).toBe(hostUserAgent);
    } finally {
      await sameTeardown();
    }
    for (const [platform, os] of [
      ["MacIntel", "Macintosh; Intel Mac OS X 10_15_7"],
      ["Linux x86_64", "X11; Linux x86_64"],
      ["Win32", "Windows NT 10.0; Win64; x64"]
    ]) {
      const { global, teardown } = await setupEnvironment({ "native-dom": { platform } });
      try {
        expect(global.navigator.platform).toBe(platform);
        expect(global.navigator.userAgent).toBe(hostUserAgent.replace(/\([^)]*\)/, `(${os})`));
        expect(global.navigator.appVersion).toBe(
          global.navigator.userAgent.slice("Mozilla/".length)
        );
        expect(Object.keys(global.navigator)).toEqual([]);
      } finally {
        await teardown();
      }
    }
    await expect(setupEnvironment({ nativeDom: { platform: "mac" } })).rejects.toThrow(
      new TypeError(
        'environmentOptions.nativeDom.platform must be "MacIntel", "Linux x86_64" or "Win32", ' +
          'not "mac". https://github.com/Dunqing/native-dom/blob/main/docs/options.md#user-facing'
      )
    );
  });

  it("gives the global an unforgeable location, and keeps window and document replaceable", async () => {
    const { global, teardown } = await setupEnvironment();
    const writable = global as unknown as Record<string, unknown>;
    try {
      // window.location is [LegacyUnforgeable] in Chromium: a file can't replace it, so a
      // replacement can't leak into the files a reused worker runs next.
      expect(Object.getOwnPropertyDescriptor(global, "location")).toMatchObject({
        configurable: false,
        enumerable: true
      });
      expect(global.location).toBe(global.document.location);
      expect(() =>
        Object.defineProperty(global, "location", { value: new URL("https://example.com") })
      ).toThrow(TypeError);
      expect(Reflect.deleteProperty(global, "location")).toBe(false);
      writable.location = "#next";
      expect(global.location.href).toBe("http://localhost:3000/#next");
      // Suites delete or stub window and document to run code as it runs on a server.
      const { document, window } = global;
      expect(Reflect.deleteProperty(global, "document")).toBe(true);
      expect(Reflect.deleteProperty(global, "window")).toBe(true);
      writable.document = document;
      writable.window = window;

      // Another setup on the same global points location at its own window.
      const second = await environment.setup(global, {});
      expect(global.location).toBe(global.document.location);
      expect(global.location.href).toBe("http://localhost:3000/");
      await second?.teardown?.(global);
    } finally {
      await teardown();
    }
    expect(Object.getOwnPropertyDescriptor(global, "location")?.get?.()).toBeUndefined();
  });

  it("shares register's location accessor, so both can set up on one global", async () => {
    // Node's own global, as register uses it: its location stays non-configurable after.
    const registered = register({ url: "https://example.test/registered" });
    try {
      expect(globalThis.location).toBe(registered.location);
      const result = await environment.setup(globalThis, {});
      try {
        expect(globalThis.location).toBe(globalThis.document.location);
        expect(globalThis.location.href).toBe("http://localhost:3000/");
      } finally {
        await result?.teardown?.(globalThis);
      }
      expect(globalThis.location).toBeUndefined();
      const again = register({ url: "https://example.test/again" });
      expect(globalThis.location).toBe(again.location);
    } finally {
      unregister();
    }
  });
});

// Undici 8 installs both an Agent and a wrapper for older Node versions.
// Restore both identities before closing the temporary Agent.
function saveUndiciDispatchers(): () => void {
  const global = globalThis as unknown as Record<symbol, unknown>;
  const key = Symbol.for("undici.globalDispatcher.2");
  const legacyKey = Symbol.for("undici.globalDispatcher.1");
  const previous = global[key];
  const previousLegacy = global[legacyKey];
  return () => {
    global[key] = previous;
    global[legacyKey] = previousLegacy;
  };
}

async function setupEnvironment(options: Record<string, unknown> = {}): Promise<{
  global: typeof globalThis;
  teardown: () => Promise<void>;
}> {
  const global = Object.create(globalThis) as typeof globalThis;
  const result = await environment.setup(global, options);

  return {
    global,
    async teardown() {
      await result?.teardown?.(global);
    }
  };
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
