import { afterEach, describe, expect, it } from "vite-plus/test";
import { happyDOMApiOf } from "./internal-symbols.js";
import { nativeDomGlobalNames, register, unregister } from "./register-globals.js";
import { resetWindow } from "./window-reset.js";

describe("register", () => {
  afterEach(() => unregister());

  it("installs every window member a browser global has, and removes them again", () => {
    const global = globalThis as unknown as Record<string, unknown>;
    const window = register();
    expect(global.customElements).toBe(window.customElements);
    expect(typeof global.addEventListener).toBe("function");
    expect(typeof global.postMessage).toBe("function");
    expect(global.HTMLDivElement).toBe(window.HTMLDivElement);
    // A module that defines a custom element at import, as VS Code's dom.ts does.
    (global.customElements as CustomElementRegistry).define(
      "x-registered",
      class extends (global.HTMLElement as typeof HTMLElement) {}
    );
    let received = "";
    (global.addEventListener as Window["addEventListener"])("x", (event) => {
      received = event.type;
    });
    window.dispatchEvent(new window.Event("x"));
    expect(received).toBe("x");
    global.onresize = null;
    expect((window as unknown as Record<string, unknown>).onresize).toBeNull();
    // Node's own globals stay.
    expect(global.fetch).toBe(globalThis.fetch);
    unregister();
    for (const name of ["customElements", "addEventListener", "postMessage", "HTMLDivElement"]) {
      expect(name in globalThis).toBe(false);
    }
  });

  it("lays documents out only with the layout option", () => {
    const hasLayoutBinding =
      typeof (register().document as unknown as { _native: { layoutBox?: unknown } })._native
        .layoutBox === "function";
    unregister();
    for (const layout of [false, true]) {
      if (layout && !hasLayoutBinding) {
        expect(() => register({ layout })).toThrow(
          /^@native-dom\/runtime\/register: the layout option needs a @native-dom\/native-core binding built with the `layout` feature.*--no-default-features.*leave layout off/
        );
        continue;
      }
      const window = register({ layout });
      window.document.body.innerHTML = '<div style="height: 10px"></div>';
      const box = window.document.body.firstElementChild as unknown as { offsetWidth: number };
      expect(box.offsetWidth).toBe(layout ? 1024 - 16 : 0);
      unregister();
    }
  });

  it("fails with a TypeError for an unknown or misspelled option", () => {
    expect(() => register({ URL: "http://localhost/" } as never)).toThrow(
      "register(options).URL is not an option; did you mean register(options).url?"
    );
    expect(() => register({ layout: "yes" } as never)).toThrow(TypeError);
  });

  it("starts with a standards-mode document", () => {
    const window = register();
    expect(window.document.compatMode).toBe("CSS1Compat");
    expect(window.document.doctype?.name).toBe("html");
  });

  it("installs window, document, and DOM constructors", () => {
    const window = register();

    expect(globalThis.window).toBe(window);
    expect(globalThis.document).toBe(window.document);
    expect(globalThis.HTMLElement).toBe(window.HTMLElement);
    expect(globalThis.SVGElement).toBe(window.SVGElement);
    expect(globalThis.SVGSVGElement).toBe(window.SVGSVGElement);
    expect(globalThis.SVGPathElement).toBe(window.SVGPathElement);
    expect(globalThis.document.body).not.toBeInstanceOf(globalThis.SVGElement);
    expect(globalThis.Attr).toBe(window.Attr);
    expect(globalThis.DocumentType).toBe(window.DocumentType);
    expect(globalThis.DocumentFragment).toBe(window.DocumentFragment);
    expect(globalThis.CharacterData).toBe(window.CharacterData);
    expect(globalThis.Event).toBe(window.Event);
    expect(globalThis.MutationObserver).toBe(window.MutationObserver);
    expect((globalThis as typeof globalThis & { MutationEvent: unknown }).MutationEvent).toBe(
      window.MutationEvent
    );
    expect(globalThis.MutationRecord).toBe(window.MutationRecord);
    expect(globalThis.AnimationEvent).toBe(window.AnimationEvent);
    expect((globalThis as typeof globalThis & { BeforeInputEvent: unknown }).BeforeInputEvent).toBe(
      window.BeforeInputEvent
    );
    expect(globalThis.BeforeUnloadEvent).toBe(window.BeforeUnloadEvent);
    expect(globalThis.BlobEvent).toBe(window.BlobEvent);
    expect(globalThis.Clipboard).toBe(window.Clipboard);
    expect(globalThis.ClipboardEvent).toBe(window.ClipboardEvent);
    expect(globalThis.ClipboardItem).toBe(window.ClipboardItem);
    expect(globalThis.CloseEvent).toBe(window.CloseEvent);
    expect(globalThis.CompositionEvent).toBe(window.CompositionEvent);
    expect(globalThis.CustomElementRegistry).toBe(window.CustomElementRegistry);
    expect(globalThis.CustomStateSet).toBe(window.CustomStateSet);
    expect(globalThis.CustomEvent).toBe(window.CustomEvent);
    expect(globalThis.DataTransfer).toBe(window.DataTransfer);
    expect(globalThis.DataTransferItem).toBe(window.DataTransferItem);
    expect(globalThis.DataTransferItemList).toBe(window.DataTransferItemList);
    expect(globalThis.CanvasGradient).toBe(window.CanvasGradient);
    expect(globalThis.CanvasPattern).toBe(window.CanvasPattern);
    expect(globalThis.CanvasRenderingContext2D).toBe(window.CanvasRenderingContext2D);
    expect(globalThis.ImageData).toBe(window.ImageData);
    expect(globalThis.TextMetrics).toBe(window.TextMetrics);
    expect(globalThis.FileList).toBe(window.FileList);
    expect(globalThis.UIEvent).toBe(window.UIEvent);
    expect(globalThis.WheelEvent).toBe(window.WheelEvent);
    expect(globalThis.DragEvent).toBe(window.DragEvent);
    expect(globalThis.KeyboardEvent).toBe(window.KeyboardEvent);
    expect(globalThis.InputEvent).toBe(window.InputEvent);
    expect(globalThis.FocusEvent).toBe(window.FocusEvent);
    expect(globalThis.SubmitEvent).toBe(window.SubmitEvent);
    expect(globalThis.ErrorEvent).toBe(window.ErrorEvent);
    expect(globalThis.HashChangeEvent).toBe(window.HashChangeEvent);
    expect(globalThis.MessageEvent).toBe(window.MessageEvent);
    expect(globalThis.PointerEvent).toBe(window.PointerEvent);
    expect(globalThis.PopStateEvent).toBe(window.PopStateEvent);
    expect(globalThis.ProgressEvent).toBe(window.ProgressEvent);
    expect(globalThis.PageTransitionEvent).toBe(window.PageTransitionEvent);
    expect(globalThis.StorageEvent).toBe(window.StorageEvent);
    expect(globalThis.Touch).toBe(window.Touch);
    expect(globalThis.TouchEvent).toBe(window.TouchEvent);
    expect(globalThis.TextEvent).toBe(window.TextEvent);
    expect((globalThis as typeof globalThis & { TimeEvent: unknown }).TimeEvent).toBe(
      window.TimeEvent
    );
    expect(globalThis.TrackEvent).toBe(window.TrackEvent);
    expect(globalThis.TransitionEvent).toBe(window.TransitionEvent);
    expect(globalThis.WebGLContextEvent).toBe(window.WebGLContextEvent);
    expect(globalThis.ResizeObserver).toBe(window.ResizeObserver);
    expect(globalThis.ResizeObserverEntry).toBe(window.ResizeObserverEntry);
    expect(globalThis.ResizeObserverSize).toBe(window.ResizeObserverSize);
    expect(globalThis.IntersectionObserver).toBe(window.IntersectionObserver);
    expect(globalThis.IntersectionObserverEntry).toBe(window.IntersectionObserverEntry);
    expect(globalThis.Selection).toBe(window.Selection);
    expect(globalThis.ShadowRoot).toBe(window.ShadowRoot);
    expect(globalThis.DOMException).toBe(window.DOMException);
    expect(globalThis.DOMMatrix).toBe(window.DOMMatrix);
    expect(globalThis.DOMMatrixReadOnly).toBe(window.DOMMatrixReadOnly);
    expect(globalThis.DOMRect).toBe(window.DOMRect);
    expect(globalThis.DOMRectList).toBe(window.DOMRectList);
    expect(globalThis.DOMRectReadOnly).toBe(window.DOMRectReadOnly);
    expect(globalThis.DOMTokenList).toBe(window.DOMTokenList);
    expect(globalThis.CSS).toBe(window.CSS);
    expect(globalThis.CSSConditionRule).toBe(window.CSSConditionRule);
    expect(globalThis.CSSContainerRule).toBe(window.CSSContainerRule);
    expect(globalThis.CSSFontFaceRule).toBe(window.CSSFontFaceRule);
    expect(globalThis.CSSGroupingRule).toBe(window.CSSGroupingRule);
    expect(globalThis.CSSKeyframeRule).toBe(window.CSSKeyframeRule);
    expect(globalThis.CSSKeyframesRule).toBe(window.CSSKeyframesRule);
    expect(globalThis.CSSMediaRule).toBe(window.CSSMediaRule);
    expect(globalThis.CSSRule).toBe(window.CSSRule);
    expect(globalThis.CSSStyleDeclaration).toBe(window.CSSStyleDeclaration);
    expect(globalThis.CSSStyleRule).toBe(window.CSSStyleRule);
    expect(globalThis.CSSStyleSheet).toBe(window.CSSStyleSheet);
    expect(globalThis.CSSKeywordValue).toBe(window.CSSKeywordValue);
    expect(globalThis.CSSStyleValue).toBe(window.CSSStyleValue);
    expect(globalThis.CSSSupportsRule).toBe(window.CSSSupportsRule);
    expect(globalThis.CSSUnitValue).toBe(window.CSSUnitValue);
    expect(globalThis.CSSScopeRule).toBe(window.CSSScopeRule);
    expect(globalThis.StylePropertyMap).toBe(window.StylePropertyMap);
    expect(globalThis.StylePropertyMapReadOnly).toBe(window.StylePropertyMapReadOnly);
    expect(globalThis.ElementInternals).toBe(window.ElementInternals);
    expect(globalThis.getComputedStyle(globalThis.document.body).display).toBe("block");
    expect(globalThis.getSelection()).toBe(window.getSelection());
    expect(globalThis.matchMedia("(min-width: 1px)")).toBeInstanceOf(window.MediaQueryList);
    expect(globalThis.setTimeout).toBeTypeOf("function");
    expect(globalThis.clearTimeout).toBeTypeOf("function");
    expect(globalThis.requestAnimationFrame).toBeTypeOf("function");
    expect(globalThis.cancelAnimationFrame).toBeTypeOf("function");
    expect(window.globalThis).toBe(window);
    expect(globalThis.self).toBe(window);
    expect("GLOBAL" in globalThis).toBe(true);
    expect("root" in globalThis).toBe(true);
    expect(globalThis.location).toBe(window.location);
    expect(globalThis.history).toBe(window.history);
    expect(globalThis.navigator).toBe(window.navigator);
    expect(globalThis.OverconstrainedError).toBe(window.OverconstrainedError);
    expect(globalThis.screen).toBe(window.screen);
    expect(globalThis.innerWidth).toBe(window.innerWidth);
    expect(globalThis.innerHeight).toBe(window.innerHeight);
    expect(globalThis.devicePixelRatio).toBe(1);
    expect(globalThis.FormData).toBe(window.FormData);
    expect(globalThis.Range).toBe(window.Range);
    expect(globalThis.History).toBe(window.History);
    expect(globalThis.Screen).toBe(window.Screen);
    expect((globalThis as typeof globalThis & { ScreenDetailed: unknown }).ScreenDetailed).toBe(
      window.ScreenDetailed
    );
    expect((globalThis as typeof globalThis & { ScreenDetails: unknown }).ScreenDetails).toBe(
      window.ScreenDetails
    );
    expect(globalThis.ScreenOrientation).toBe(window.ScreenOrientation);
    expect(globalThis.Permissions).toBe(window.Permissions);
    expect(globalThis.PermissionStatus).toBe(window.PermissionStatus);
    expect(globalThis.Plugin).toBe(window.Plugin);
    expect(globalThis.PluginArray).toBe(window.PluginArray);
    expect(globalThis.MimeType).toBe(window.MimeType);
    expect(globalThis.MimeTypeArray).toBe(window.MimeTypeArray);
    expect(globalThis.MediaQueryList).toBe(window.MediaQueryList);
    expect(globalThis.MediaQueryListEvent).toBe(window.MediaQueryListEvent);
    expect(globalThis.MediaList).toBe(window.MediaList);
    expect(globalThis.NamedNodeMap).toBe(window.NamedNodeMap);
    expect(globalThis.NodeFilter).toBe(window.NodeFilter);
    expect(globalThis.NodeIterator).toBe(window.NodeIterator);
    expect(globalThis.ValidityState).toBe(window.ValidityState);
    expect(globalThis.TreeWalker).toBe(window.TreeWalker);
    expect(globalThis.DOMParser).toBe(window.DOMParser);
    expect(globalThis.XMLSerializer).toBe(window.XMLSerializer);
    expect(globalThis.XMLHttpRequestEventTarget).toBe(window.XMLHttpRequestEventTarget);
    expect(globalThis.HTMLCanvasElement).toBe(window.HTMLCanvasElement);
    expect(globalThis.HTMLFormElement).toBe(window.HTMLFormElement);
    expect(globalThis.HTMLIFrameElement).toBe(window.HTMLIFrameElement);
    expect(globalThis.HTMLHtmlElement).toBe(window.HTMLHtmlElement);
    expect(globalThis.HTMLBodyElement).toBe(window.HTMLBodyElement);
    expect(globalThis.HTMLTemplateElement).toBe(window.HTMLTemplateElement);
    expect(globalThis.HTMLCollection).toBe(window.HTMLCollection);
    expect(globalThis.NodeList).toBe(window.NodeList);
    expect(globalThis.MouseEvent).toBe(window.MouseEvent);
    const globalRecord = globalThis as typeof globalThis & Record<string, unknown>;
    const windowRecord = window as unknown as Record<string, unknown>;
    for (const name of nativeDomGlobalNames) {
      if (
        name in windowRecord &&
        ![
          "cancelAnimationFrame",
          "clearInterval",
          "clearTimeout",
          "getComputedStyle",
          "getSelection",
          "matchMedia",
          "queueMicrotask",
          "requestAnimationFrame",
          "requestIdleCallback",
          "cancelIdleCallback",
          "setInterval",
          "setTimeout"
        ].includes(name)
      ) {
        expect(globalRecord[name]).toBe(windowRecord[name]);
      }
    }
    expect(globalThis.document.body).toBeInstanceOf(globalThis.HTMLElement);

    globalThis.requestAnimationFrame = () => 1;
    expect(globalThis.requestAnimationFrame(() => {})).toBe(1);
  });

  it("installs location as a non-configurable accessor that navigates", () => {
    const window = register({ url: "https://example.test/start" });
    const descriptor = Object.getOwnPropertyDescriptor(globalThis, "location")!;
    expect(descriptor.configurable).toBe(false);
    expect(globalThis.location).toBe(window.location);
    expect(() => Object.defineProperty(globalThis, "location", { value: {} })).toThrow(TypeError);
    expect(Reflect.deleteProperty(globalThis, "location")).toBe(false);
    (globalThis as { location: unknown }).location = "#next";
    expect(window.location.href).toBe("https://example.test/start#next");

    // The global keeps the accessor after unregister, unset, and the next register
    // points it at its own window.
    unregister();
    expect(globalThis.location).toBeUndefined();
    const next = register({ url: "https://example.test/other" });
    expect(globalThis.location).toBe(next.location);
    expect(Object.getOwnPropertyDescriptor(globalThis, "location")!.get).toBe(descriptor.get);
  });

  it("leaves Node's own globals in place when unregister() runs without a live register()", () => {
    const own = { setTimeout, Event, Blob, URL, fetch };
    register();
    expect(globalThis.Event).not.toBe(own.Event);
    unregister();
    unregister();
    for (const [name, value] of Object.entries(own)) {
      expect((globalThis as Record<string, unknown>)[name], name).toBe(value);
    }
  });

  it("undoes a register() from another copy of the module", async () => {
    const own = Event;
    register();
    // A second instance of the module, as after vi.resetModules().
    // @ts-expect-error -- the query makes a separate module; TypeScript doesn't resolve it.
    const copy = (await import("./register-globals.js?copy")) as {
      unregister: typeof unregister;
    };
    copy.unregister();
    expect(globalThis.Event).toBe(own);
    expect("document" in globalThis).toBe(false);
  });

  it("keeps the viewport globals live through setViewport and resetWindow", () => {
    const window = register();
    const global = globalThis as unknown as Record<string, unknown>;
    const viewport = () =>
      ["innerWidth", "innerHeight", "outerWidth", "outerHeight", "devicePixelRatio"].map(
        (name) => global[name]
      );
    expect(viewport()).toEqual([1024, 768, 1024, 768, 1]);
    happyDOMApiOf(window)!.setViewport({ width: 500, height: 400, devicePixelRatio: 2 });
    expect(viewport()).toEqual([500, 400, 500, 400, 2]);
    resetWindow(window);
    expect(viewport()).toEqual([1024, 768, 1024, 768, 1]);
    // [Replaceable]: the assignment reaches the window, as on a browser's global, and
    // shadows its value; the viewport stays.
    global.innerWidth = 300;
    expect([global.innerWidth, window.innerWidth]).toEqual([300, 300]);
    expect(window.matchMedia("(min-width: 1000px)").matches).toBe(true);
    unregister();
    expect("innerWidth" in globalThis).toBe(false);
  });

  it("can unregister globals", () => {
    register();
    unregister();

    expect("window" in globalThis).toBe(false);
    expect("document" in globalThis).toBe(false);
    expect("self" in globalThis).toBe(false);
    expect("history" in globalThis).toBe(false);
    expect("screen" in globalThis).toBe(false);
    expect("innerWidth" in globalThis).toBe(false);
    expect("NamedNodeMap" in globalThis).toBe(false);
    expect("ResizeObserver" in globalThis).toBe(false);
    expect("IntersectionObserver" in globalThis).toBe(false);
    expect("Selection" in globalThis).toBe(false);
    expect("requestAnimationFrame" in globalThis).toBe(false);
  });
});
