// Gives each interface a window exposes a Symbol.toStringTag naming it, as Web
// IDL does, so Object.prototype.toString reports "[object TreeWalker]" rather
// than "[object Object]". A prototype is tagged only when its current tag is
// wrong, so dynamic tags, such as EventTarget's (the nearest interface's name) or an
// element's local name, keep working for subclasses.
//
// Most interfaces are module-level classes shared by every window, so the
// first window tags them. A few are made per window (DOMParser,
// DocumentFragment, FileReader, XMLHttpRequest, ...): the second window finds
// which names those are, and later windows check only them.
import { EventTarget, noteExposedInterface } from "./events/event.js";
import { hostLazyGlobalNames } from "./host-globals.js";

let firstWindowValues: Map<string, unknown> | undefined;
let perWindowNames: string[] | undefined;

export function installInterfaceTags(window: object, host: object = globalThis): void {
  const own = window as Record<string, unknown>;
  if (perWindowNames) {
    for (const name of perWindowNames) {
      tagInterface(name, own[name]);
    }
    return;
  }
  const names = Object.keys(window).filter((name) => {
    const first = name.charCodeAt(0);
    return first >= 65 && first <= 90;
  });
  if (!firstWindowValues) {
    firstWindowValues = new Map();
    for (const name of names) {
      const value = Object.getOwnPropertyDescriptor(window, name)?.value as unknown;
      firstWindowValues.set(name, value);
      // Host built-ins such as Date or URL already behave as the host defines.
      // Node's lazy globals are not read here: reading one loads its module.
      // The window's accessors for them are host classes, already tagged, and
      // its own classes of those names (FormData, MessageEvent) get tagged.
      if (
        value !== undefined &&
        (hostLazyGlobalNames.has(name) || value !== (host as Record<string, unknown>)[name])
      ) {
        tagInterface(name, value);
      }
    }
    return;
  }
  perWindowNames = names.filter(
    (name) => Object.getOwnPropertyDescriptor(window, name)?.value !== firstWindowValues!.get(name)
  );
  firstWindowValues = undefined;
  for (const name of perWindowNames) {
    tagInterface(name, own[name]);
  }
}

function tagInterface(name: string, value: unknown): void {
  if (typeof value !== "function") {
    return;
  }
  const prototype = (value as { prototype?: unknown }).prototype;
  // Legacy factories (Image, Audio, Option) share another interface's
  // prototype; aliases (GamepadEvent = Event) name another class.
  if (
    typeof prototype !== "object" ||
    prototype === null ||
    (prototype as { constructor?: unknown }).constructor !== value ||
    !sameInterfaceName(value as { name: string }, name)
  ) {
    return;
  }
  if (prototype instanceof EventTarget) {
    noteExposedInterface(name);
  }
  let current: string | undefined;
  try {
    current = Object.prototype.toString.call(prototype);
  } catch {
    // A tag getter that needs an instance.
  }
  if (current !== `[object ${name}]`) {
    Object.defineProperty(prototype, Symbol.toStringTag, { configurable: true, value: name });
  }
}

// Per-window classes carry a "Window" prefix, such as WindowDocumentFragment.
function sameInterfaceName(constructor: { name: string }, name: string): boolean {
  return constructor.name === name || constructor.name === `Window${name}`;
}
