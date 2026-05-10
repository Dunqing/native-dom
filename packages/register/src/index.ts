import { Comment, Document, Element, HTMLElement, Node, Text, Window } from "@native-dom/runtime";

export function register(): Window {
  const window = new Window();
  installGlobal("window", window);
  installGlobal("document", window.document);
  installGlobal("Node", Node);
  installGlobal("Element", Element);
  installGlobal("HTMLElement", HTMLElement);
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
    "HTMLElement",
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

