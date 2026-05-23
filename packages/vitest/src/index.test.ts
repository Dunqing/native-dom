import { describe, expect, it } from "vite-plus/test";
import { environment } from "./index.js";

describe("native-dom Vitest environment", () => {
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
});

async function setupEnvironment(): Promise<{
  global: typeof globalThis;
  teardown: () => Promise<void>;
}> {
  const global = Object.create(globalThis) as typeof globalThis;
  const result = await environment.setup(global, {});

  return {
    global,
    async teardown() {
      await result?.teardown?.(global);
    }
  };
}
