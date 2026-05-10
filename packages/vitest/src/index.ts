import type { Environment } from "vitest/runtime";
import { populateGlobal } from "vitest/runtime";
import { EventTarget, Window } from "@native-dom/runtime";

const hostCompatKeys = [
  "AbortController",
  "AbortSignal",
  "ArrayBuffer",
  "BigInt64Array",
  "BigUint64Array",
  "Blob",
  "BroadcastChannel",
  "Buffer",
  "DataView",
  "fetch",
  "File",
  "Float32Array",
  "Float64Array",
  "Headers",
  "Int8Array",
  "Int16Array",
  "Int32Array",
  "MessageChannel",
  "MessagePort",
  "Request",
  "Response",
  "SharedArrayBuffer",
  "structuredClone",
  "TextDecoder",
  "TextEncoder",
  "Uint8Array",
  "Uint8ClampedArray",
  "Uint16Array",
  "Uint32Array",
  "URL",
  "URLSearchParams",
  "WebSocket"
];

const additionalKeys = [
  ...hostCompatKeys,
  "DataTransfer",
  "DataTransferItemList",
  "FileList",
  "IntersectionObserver",
  "IntersectionObserverEntry",
  "MathMLElement",
  "MediaQueryList",
  "MediaQueryListEvent",
  "NamedNodeMap",
  "NodeFilter",
  "ResizeObserver",
  "ScreenOrientation",
  "Storage",
  "ValidityState",
  "CSSStyleDeclaration",
  "localStorage",
  "sessionStorage",
  "queueMicrotask",
  "setTimeout",
  "clearTimeout",
  "setInterval",
  "clearInterval",
  "requestAnimationFrame",
  "cancelAnimationFrame",
  "getSelection",
  "matchMedia"
];

const environment: Environment = {
  name: "native-dom",
  viteEnvironment: "client",
  setup(global) {
    const window = new Window("", "http://localhost:3000");
    const hostCompatValues = new Map<string, unknown>();

    for (const key of hostCompatKeys) {
      const value = (global as Record<string, unknown>)[key];
      if (typeof value !== "undefined") {
        hostCompatValues.set(key, value);
      }
    }

    for (const [key, value] of hostCompatValues) {
      const target = window as unknown as Record<string, unknown>;
      if (typeof target[key] === "undefined") {
        target[key] = value;
      }
    }

    const { keys, originals } = populateGlobal(global, window, {
      bindFunctions: true,
      additionalKeys
    });
    installGlobalEventTarget(global);
    keys.add("_invoke");

    return {
      teardown(global) {
        window.close();
        for (const key of keys) {
          Reflect.deleteProperty(global, key);
        }
        for (const [key, value] of originals) {
          Object.defineProperty(global, key, {
            configurable: true,
            writable: true,
            value
          });
        }
      }
    };
  }
};

export default environment;

function installGlobalEventTarget(global: Record<string, unknown>): void {
  const prototype = EventTarget.prototype as unknown as Record<string, unknown>;

  for (const key of ["addEventListener", "removeEventListener", "dispatchEvent", "_invoke"]) {
    Object.defineProperty(global, key, {
      configurable: true,
      writable: true,
      value: prototype[key]
    });
  }
}
