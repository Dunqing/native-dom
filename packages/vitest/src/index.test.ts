import { describe, expect, it } from "vite-plus/test";
import { environment } from "./index.js";

/** Whether the binding is built with the `layout` feature. */
const hasLayoutBinding = (document: Document) =>
  typeof (document as unknown as { _native: { layoutBox?: unknown } })._native.layoutBox ===
  "function";

describe("native-dom Vitest environment", () => {
  it.each([
    [{}, false],
    [{ nativeDom: { layout: true } }, true]
  ])("lays documents out only with nativeDom.layout (%j)", async (options, layout) => {
    const { global, teardown } = await setupEnvironment(options);
    const laidOut = layout && hasLayoutBinding(global.document);
    try {
      global.document.body.innerHTML = '<div style="height: 10px"></div>';
      const box = global.document.body.firstElementChild as HTMLElement;
      expect(box.offsetHeight).toBe(10);
      expect(box.offsetWidth).toBe(laidOut ? 1024 - 16 : 0);
    } finally {
      await teardown();
    }
  });

  it("starts with a standards-mode document", async () => {
    const { global, teardown } = await setupEnvironment();
    try {
      expect(global.document.compatMode).toBe("CSS1Compat");
      expect(global.document.doctype?.name).toBe("html");
      expect(global.document.documentElement.outerHTML).toBe(
        "<html><head></head><body></body></html>"
      );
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

  it("restores the real global object exactly on teardown", () => {
    // Vitest passes the realm's own global object, so teardown runs while the
    // globals it deletes (`Reflect`, `setTimeout`, ...) are the ones its code uses.
    const { defineProperty, getOwnPropertyDescriptors, is } = Object;
    const { deleteProperty, ownKeys } = Reflect;
    // Node adds undici's dispatcher symbols to the global on first `fetch` access.
    void globalThis.fetch;
    const before = getOwnPropertyDescriptors(globalThis);
    let teardownError: unknown;

    try {
      const result = environment.setup(globalThis, {}) as { teardown(global: object): void };
      expect(globalThis.document).toBeDefined();
      try {
        result.teardown(globalThis);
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
      expect(changed).toEqual([]);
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

  it("removes ResizeObserver when NATIVE_DOM_VITEST_DISABLE_RESIZE_OBSERVER is set", async () => {
    const previous = process.env.NATIVE_DOM_VITEST_DISABLE_RESIZE_OBSERVER;
    process.env.NATIVE_DOM_VITEST_DISABLE_RESIZE_OBSERVER = "1";
    let environmentResult: Awaited<ReturnType<typeof setupEnvironment>>;
    try {
      environmentResult = await setupEnvironment();
    } finally {
      if (previous === undefined) {
        delete process.env.NATIVE_DOM_VITEST_DISABLE_RESIZE_OBSERVER;
      } else {
        process.env.NATIVE_DOM_VITEST_DISABLE_RESIZE_OBSERVER = previous;
      }
    }
    const { global, teardown } = environmentResult;

    try {
      for (const key of ["ResizeObserver", "ResizeObserverEntry", "ResizeObserverSize"]) {
        expect(key in global).toBe(false);
        expect(key in global.window).toBe(false);
      }
      expect(typeof global.MutationObserver).toBe("function");
    } finally {
      await teardown();
    }

    const { global: enabledGlobal, teardown: enabledTeardown } = await setupEnvironment();
    try {
      expect(typeof enabledGlobal.ResizeObserver).toBe("function");
    } finally {
      await enabledTeardown();
    }
  });
});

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
