import { Window as HappyWindow } from "happy-dom";
import { expect } from "vite-plus/test";
import { Window as NativeWindow } from "@native-dom/runtime";

// Selected compatibility checks derived from happy-dom's MIT-licensed suite.
// Upstream: https://github.com/capricorn86/happy-dom
// Pinned commit: cd6f87ff6bcf9636294272e49c8265d12d8439ec

export type WindowLike = {
  AbortController: any;
  Blob: any;
  CustomEvent: any;
  document: any;
  ClipboardEvent: any;
  CSSMediaRule: any;
  CSSRule: any;
  CSSStyleRule: any;
  CSSStyleSheet: any;
  CustomElementRegistry: any;
  customElements: any;
  DataTransfer: any;
  DOMParser: any;
  Event: any;
  fetch: any;
  File: any;
  FocusEvent: any;
  FormData: any;
  Headers: any;
  getComputedStyle: any;
  HTMLElement: any;
  HTMLImageElement: any;
  HTMLLinkElement: any;
  HTMLScriptElement: any;
  HTMLStyleElement: any;
  HTMLTableCellElement: any;
  HTMLTableElement: any;
  HTMLTableRowElement: any;
  HTMLTableSectionElement: any;
  Image: any;
  InputEvent: any;
  KeyboardEvent: any;
  MouseEvent: any;
  MutationObserver: any;
  navigator: any;
  Node: any;
  NodeFilter: any;
  PointerEvent: any;
  Request: any;
  Response: any;
  ShadowRoot: any;
  SubmitEvent: any;
  Touch: any;
  TouchEvent: any;
  UIEvent: any;
  URL: any;
  URLSearchParams: any;
  XMLSerializer: any;
};

export function createNativeWindow(html = ""): WindowLike {
  return new NativeWindow(html) as WindowLike;
}

export function createHappyWindow(html = ""): WindowLike {
  const window = new HappyWindow() as unknown as WindowLike;
  window.document.body.innerHTML = html;
  return window;
}

export function compareWithHappyDom<T>(scenario: (window: WindowLike) => T): void {
  expect(scenario(createNativeWindow())).toEqual(scenario(createHappyWindow()));
}

export async function compareWithHappyDomAsync<T>(
  scenario: (window: WindowLike) => T | Promise<T>
): Promise<void> {
  expect(await scenario(createNativeWindow())).toEqual(await scenario(createHappyWindow()));
}
