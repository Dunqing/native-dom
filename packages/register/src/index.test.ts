import { afterEach, describe, expect, it } from "vite-plus/test";
import { register, unregister } from "./index.js";

describe("register", () => {
  afterEach(() => unregister());

  it("installs window, document, and DOM constructors", () => {
    const window = register();

    expect(globalThis.window).toBe(window);
    expect(globalThis.document).toBe(window.document);
    expect(globalThis.HTMLElement).toBe(window.HTMLElement);
    expect(globalThis.SVGElement).toBe(window.SVGElement);
    expect(globalThis.document.body).not.toBeInstanceOf(globalThis.SVGElement);
    expect(globalThis.DocumentFragment).toBe(window.DocumentFragment);
    expect(globalThis.Event).toBe(window.Event);
    expect(globalThis.MutationObserver).toBe(window.MutationObserver);
    expect(globalThis.CustomEvent).toBe(window.CustomEvent);
    expect(globalThis.DataTransfer).toBe(window.DataTransfer);
    expect(globalThis.DataTransferItem).toBe(window.DataTransferItem);
    expect(globalThis.DataTransferItemList).toBe(window.DataTransferItemList);
    expect(globalThis.FileList).toBe(window.FileList);
    expect(globalThis.UIEvent).toBe(window.UIEvent);
    expect(globalThis.KeyboardEvent).toBe(window.KeyboardEvent);
    expect(globalThis.InputEvent).toBe(window.InputEvent);
    expect(globalThis.FocusEvent).toBe(window.FocusEvent);
    expect(globalThis.SubmitEvent).toBe(window.SubmitEvent);
    expect(globalThis.PopStateEvent).toBe(window.PopStateEvent);
    expect(globalThis.ResizeObserver).toBe(window.ResizeObserver);
    expect(globalThis.IntersectionObserver).toBe(window.IntersectionObserver);
    expect(globalThis.IntersectionObserverEntry).toBe(window.IntersectionObserverEntry);
    expect(globalThis.Selection).toBe(window.Selection);
    expect(globalThis.DOMException).toBe(window.DOMException);
    expect(globalThis.DOMMatrix).toBe(window.DOMMatrix);
    expect(globalThis.DOMMatrixReadOnly).toBe(window.DOMMatrixReadOnly);
    expect(globalThis.DOMRect).toBe(window.DOMRect);
    expect(globalThis.DOMRectList).toBe(window.DOMRectList);
    expect(globalThis.DOMRectReadOnly).toBe(window.DOMRectReadOnly);
    expect(globalThis.CSSStyleDeclaration).toBe(window.CSSStyleDeclaration);
    expect(globalThis.getComputedStyle(globalThis.document.body).display).toBe("block");
    expect(globalThis.getSelection()).toBe(window.getSelection());
    expect(globalThis.matchMedia("(min-width: 1px)")).toBeInstanceOf(window.MediaQueryList);
    expect(globalThis.setTimeout).toBeTypeOf("function");
    expect(globalThis.clearTimeout).toBeTypeOf("function");
    expect(globalThis.requestAnimationFrame).toBeTypeOf("function");
    expect(globalThis.cancelAnimationFrame).toBeTypeOf("function");
    expect(globalThis.self).toBe(window);
    expect(globalThis.location).toBe(window.location);
    expect(globalThis.history).toBe(window.history);
    expect(globalThis.navigator).toBe(window.navigator);
    expect(globalThis.screen).toBe(window.screen);
    expect(globalThis.innerWidth).toBe(window.innerWidth);
    expect(globalThis.innerHeight).toBe(window.innerHeight);
    expect(globalThis.devicePixelRatio).toBe(1);
    expect(globalThis.FormData).toBe(window.FormData);
    expect(globalThis.Range).toBe(window.Range);
    expect(globalThis.History).toBe(window.History);
    expect(globalThis.Screen).toBe(window.Screen);
    expect(globalThis.ScreenOrientation).toBe(window.ScreenOrientation);
    expect(globalThis.MediaQueryList).toBe(window.MediaQueryList);
    expect(globalThis.MediaQueryListEvent).toBe(window.MediaQueryListEvent);
    expect(globalThis.NamedNodeMap).toBe(window.NamedNodeMap);
    expect(globalThis.NodeFilter).toBe(window.NodeFilter);
    expect(globalThis.ValidityState).toBe(window.ValidityState);
    expect(globalThis.TreeWalker).toBe(window.TreeWalker);
    expect(globalThis.DOMParser).toBe(window.DOMParser);
    expect(globalThis.XMLSerializer).toBe(window.XMLSerializer);
    expect(globalThis.HTMLCanvasElement).toBe(window.HTMLCanvasElement);
    expect(globalThis.HTMLFormElement).toBe(window.HTMLFormElement);
    expect(globalThis.HTMLHtmlElement).toBe(window.HTMLHtmlElement);
    expect(globalThis.HTMLBodyElement).toBe(window.HTMLBodyElement);
    expect(globalThis.HTMLTemplateElement).toBe(window.HTMLTemplateElement);
    expect(globalThis.HTMLCollection).toBe(window.HTMLCollection);
    expect(globalThis.NodeList).toBe(window.NodeList);
    expect(globalThis.MouseEvent).toBe(window.MouseEvent);
    expect(globalThis.document.body).toBeInstanceOf(globalThis.HTMLElement);

    globalThis.requestAnimationFrame = () => 1;
    expect(globalThis.requestAnimationFrame(() => {})).toBe(1);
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
