import {
  Comment,
  CSSStyleDeclaration,
  CustomEvent,
  Document,
  DocumentFragment,
  Element,
  Event,
  EventTarget,
  HTMLElement,
  MutationObserver,
  MouseEvent,
  Node,
  Text,
  Window
} from "@native-dom/runtime";

export function register(): Window {
  const window = new Window();
  installGlobal("window", window);
  installGlobal("document", window.document);
  installGlobal("Node", Node);
  installGlobal("Element", Element);
  installGlobal("Event", Event);
  installGlobal("EventTarget", EventTarget);
  installGlobal("CustomEvent", CustomEvent);
  installGlobal("MutationObserver", MutationObserver);
  installGlobal("CSSStyleDeclaration", CSSStyleDeclaration);
  installGlobal("getComputedStyle", window.getComputedStyle.bind(window));
  installGlobal("HTMLElement", HTMLElement);
  installGlobal("DocumentFragment", DocumentFragment);
  installGlobal("HTMLButtonElement", HTMLElement);
  installGlobal("HTMLFormElement", HTMLElement);
  installGlobal("HTMLIFrameElement", HTMLElement);
  installGlobal("HTMLInputElement", HTMLElement);
  installGlobal("HTMLOptionElement", HTMLElement);
  installGlobal("HTMLSelectElement", HTMLElement);
  installGlobal("HTMLTextAreaElement", HTMLElement);
  installGlobal("MouseEvent", MouseEvent);
  installGlobal("Document", Document);
  installGlobal("Text", Text);
  installGlobal("Comment", Comment);
  return window;
}

export function unregister(): void {
  for (const name of [
    "window",
    "document",
    "Node",
    "Element",
    "Event",
    "EventTarget",
    "CustomEvent",
    "MutationObserver",
    "CSSStyleDeclaration",
    "getComputedStyle",
    "HTMLElement",
    "DocumentFragment",
    "HTMLButtonElement",
    "HTMLFormElement",
    "HTMLIFrameElement",
    "HTMLInputElement",
    "HTMLOptionElement",
    "HTMLSelectElement",
    "HTMLTextAreaElement",
    "MouseEvent",
    "Document",
    "Text",
    "Comment"
  ]) {
    Reflect.deleteProperty(globalThis, name);
  }
}

function installGlobal(name: string, value: unknown): void {
  Object.defineProperty(globalThis, name, {
    configurable: true,
    value
  });
}
