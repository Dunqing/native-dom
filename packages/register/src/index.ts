import {
  Comment,
  Document,
  DocumentFragment,
  Element,
  Event,
  EventTarget,
  HTMLElement,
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
  installGlobal("HTMLElement", HTMLElement);
  installGlobal("DocumentFragment", DocumentFragment);
  installGlobal("HTMLIFrameElement", HTMLElement);
  installGlobal("HTMLInputElement", HTMLElement);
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
    "HTMLElement",
    "DocumentFragment",
    "HTMLIFrameElement",
    "HTMLInputElement",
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
