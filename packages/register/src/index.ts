import {
  Comment,
  CSSStyleDeclaration,
  CustomEvent,
  Document,
  DocumentFragment,
  DOMException,
  DOMParser,
  Element,
  Event,
  EventTarget,
  FocusEvent,
  FormData,
  HTMLElement,
  InputEvent,
  KeyboardEvent,
  Location,
  MutationObserver,
  MouseEvent,
  Navigator,
  Node,
  Range,
  SubmitEvent,
  Text,
  UIEvent,
  ValidityState,
  Window,
  XMLSerializer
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
  installGlobal("UIEvent", UIEvent);
  installGlobal("KeyboardEvent", KeyboardEvent);
  installGlobal("InputEvent", InputEvent);
  installGlobal("FocusEvent", FocusEvent);
  installGlobal("SubmitEvent", SubmitEvent);
  installGlobal("DOMException", DOMException);
  installGlobal("MutationObserver", MutationObserver);
  installGlobal("CSSStyleDeclaration", CSSStyleDeclaration);
  installGlobal("getComputedStyle", window.getComputedStyle.bind(window));
  installGlobal("self", window.self);
  installGlobal("location", window.location);
  installGlobal("navigator", window.navigator);
  installGlobal("FormData", FormData);
  installGlobal("Location", Location);
  installGlobal("Navigator", Navigator);
  installGlobal("Range", Range);
  installGlobal("ValidityState", ValidityState);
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
  installGlobal("DOMParser", DOMParser);
  installGlobal("Text", Text);
  installGlobal("Comment", Comment);
  installGlobal("XMLSerializer", XMLSerializer);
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
    "UIEvent",
    "KeyboardEvent",
    "InputEvent",
    "FocusEvent",
    "SubmitEvent",
    "DOMException",
    "MutationObserver",
    "CSSStyleDeclaration",
    "getComputedStyle",
    "self",
    "location",
    "navigator",
    "FormData",
    "Location",
    "Navigator",
    "Range",
    "ValidityState",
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
    "DOMParser",
    "Text",
    "Comment",
    "XMLSerializer"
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
