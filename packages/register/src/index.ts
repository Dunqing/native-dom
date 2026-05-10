import { Window } from "@native-dom/runtime";

export function register(): Window {
  const window = new Window();
  Object.defineProperty(globalThis, "window", {
    configurable: true,
    value: window
  });
  Object.defineProperty(globalThis, "document", {
    configurable: true,
    value: window.document
  });
  return window;
}

