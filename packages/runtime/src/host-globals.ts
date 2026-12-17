// Host classes a Window takes from Node that Node itself loads on first
// access. Node defines these globals as lazy data properties: the first read,
// or the first Object.getOwnPropertyDescriptor, loads their module. Headers,
// Request, Response, WebSocket, FormData and MessageEvent share undici, about
// 20 ms per process, which was most of a fresh Window's cost; the streams and
// message ports and Web Crypto take 1-3 ms each. A window exposes them as accessors that read
// the host's value on first access and then become plain data properties, so
// a test file that never uses them never loads them. Test environments leave
// the host's global alone where the window's value would be the same
// (`isUntouchedHostGlobal`), and never read the names below on the host
// global, since reading one is what loads it.
import { createWindowCrypto } from "./platform/crypto.js";
import { hostFetchBody, linkGlobalHostFormData } from "./platform/form-data.js";
import { createRequestConstructor } from "./window-options.js";

/**
 * Node globals whose first read loads a module (Node 22-26; Node 26 adds
 * undici's CloseEvent and ErrorEvent).
 */
export const hostLazyGlobalNames: ReadonlySet<string> = new Set([
  "BroadcastChannel",
  "ByteLengthQueuingStrategy",
  "CloseEvent",
  "CompressionStream",
  "CountQueuingStrategy",
  "Crypto",
  "CryptoKey",
  "DecompressionStream",
  "ErrorEvent",
  "FormData",
  "Headers",
  "MessageChannel",
  "MessageEvent",
  "MessagePort",
  "Navigator",
  "QuotaExceededError",
  "ReadableByteStreamController",
  "ReadableStream",
  "ReadableStreamBYOBReader",
  "ReadableStreamBYOBRequest",
  "ReadableStreamDefaultController",
  "ReadableStreamDefaultReader",
  "Request",
  "Response",
  "Storage",
  "SubtleCrypto",
  "TextDecoderStream",
  "TextEncoderStream",
  "TransformStream",
  "TransformStreamDefaultController",
  "WebSocket",
  "WritableStream",
  "WritableStreamDefaultController",
  "WritableStreamDefaultWriter",
  "crypto"
]);

type HostGlobalWindow = { location: { href: string } };

function lazyHostDescriptor(
  name: string,
  create: (window: HostGlobalWindow) => unknown
): PropertyDescriptor {
  function define(target: object, value: unknown): void {
    Object.defineProperty(target, name, {
      configurable: true,
      enumerable: true,
      value,
      writable: true
    });
  }
  const get = function (this: HostGlobalWindow): unknown {
    const value = create(this);
    define(this, value);
    return value;
  };
  return {
    configurable: true,
    enumerable: true,
    get,
    set(this: object, value: unknown) {
      define(this, value);
    }
  };
}

function hostValue(name: string): (window: HostGlobalWindow) => unknown {
  return () => (globalThis as Record<string, unknown>)[name];
}

// Reading Request or Response has loaded undici, so Node's FormData costs nothing now, and
// a FormData body reaches them only through this read (form-data.ts, linkHostFormData).
function withHostFormData(
  create: (window: HostGlobalWindow) => unknown
): (window: HostGlobalWindow) => unknown {
  return (window) => {
    const value = create(window);
    linkGlobalHostFormData();
    return value;
  };
}

// Node's Response, taking a FormData made before the link as its multipart encoding
// (form-data.ts). A proxy keeps Response.prototype, so instanceof still matches the
// Responses fetch() returns.
function hostResponse(): unknown {
  const Host = (globalThis as { Response?: unknown }).Response;
  if (typeof Host !== "function") return Host;
  const Response: object = new Proxy(Host, {
    construct(target, args, newTarget): object {
      if (args.length > 0) args[0] = hostFetchBody(args[0]);
      return Reflect.construct(target, args, newTarget === Response ? target : newTarget);
    }
  });
  return Response;
}

/** The host values a Window reads on first access. */
export const windowLazyHostProperties: PropertyDescriptorMap = {
  Headers: lazyHostDescriptor("Headers", hostValue("Headers")),
  // Resolves relative URLs against the window's location.
  Request: lazyHostDescriptor(
    "Request",
    withHostFormData((window) => createRequestConstructor(window.location))
  ),
  Response: lazyHostDescriptor("Response", withHostFormData(hostResponse)),
  BroadcastChannel: lazyHostDescriptor("BroadcastChannel", hostValue("BroadcastChannel")),
  MessageChannel: lazyHostDescriptor("MessageChannel", hostValue("MessageChannel")),
  MessagePort: lazyHostDescriptor("MessagePort", hostValue("MessagePort")),
  WebSocket: lazyHostDescriptor("WebSocket", hostValue("WebSocket")),
  ReadableStream: lazyHostDescriptor("ReadableStream", hostValue("ReadableStream")),
  WritableStream: lazyHostDescriptor("WritableStream", hostValue("WritableStream")),
  TransformStream: lazyHostDescriptor("TransformStream", hostValue("TransformStream")),
  // Vitest's global list has Crypto, so without it here the global's Crypto was undefined.
  Crypto: lazyHostDescriptor("Crypto", hostValue("Crypto"))
};

/**
 * Applied to each Window in its constructor: the host properties above, and `crypto`, the
 * window's own object over Node's (platform/crypto.ts), created on first read. Test
 * environments install `crypto` on the global like the window's other members.
 */
export const windowLazyProperties: PropertyDescriptorMap = {
  ...windowLazyHostProperties,
  crypto: lazyHostDescriptor("crypto", createWindowCrypto)
};

/**
 * Whether `window[name]` is still a host class the window has not read yet:
 * the global of the same realm already holds that class (or, for Request,
 * Node's own Request, which resolves relative URLs against the global origin a
 * test environment sets), so an environment that installs the window on that
 * global can leave the host's property as it is.
 */
export function isUntouchedHostGlobal(window: object, name: string): boolean {
  // Setup checks every window key. Only the lazy properties need a descriptor lookup.
  return (
    Object.hasOwn(windowLazyHostProperties, name) &&
    Object.getOwnPropertyDescriptor(window, name)?.get === windowLazyHostProperties[name]!.get
  );
}
