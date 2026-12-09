import { afterAll, describe, expect, it } from "vite-plus/test";
// The runtime first: its modules import each other in a cycle that starts at index.js.
import { EventTarget, Window } from "./index.js";
import { hostLazyGlobalNames } from "./host-globals.js";
import {
  exposedEventTargetNames,
  perWindowInterfaceNames,
  taggedInterfaceNames
} from "./interface-tags.js";

// interface-tags.ts tags the first window's interfaces from fixed lists rather than finding
// them on the window. These tests find them the old way; when one fails, its diff names the
// entries to add to or remove from interface-tags.ts.

type Interface = { name: string; prototype: object };

/** The window's interfaces: its own classes named after their window property. */
function interfacesOf(window: Window): Map<string, Interface> {
  const interfaces = new Map<string, Interface>();
  for (const name of Object.keys(window)) {
    const first = name.charCodeAt(0);
    if (first < 65 || first > 90) {
      continue;
    }
    const value = Object.getOwnPropertyDescriptor(window, name)?.value as unknown;
    // Host built-ins such as Date or URL behave as the host defines them.
    if (
      typeof value !== "function" ||
      (!hostLazyGlobalNames.has(name) && value === (globalThis as Record<string, unknown>)[name])
    ) {
      continue;
    }
    const prototype = (value as Interface).prototype as { constructor?: unknown } | undefined;
    // Legacy factories (Image) share another interface's prototype; aliases name another class.
    if (
      typeof prototype !== "object" ||
      prototype === null ||
      prototype.constructor !== value ||
      (value.name !== name && value.name !== `Window${name}`)
    ) {
      continue;
    }
    interfaces.set(name, value as Interface);
  }
  return interfaces;
}

function tagOf(object: object): string | undefined {
  try {
    return Object.prototype.toString.call(object);
  } catch {
    // A tag getter that needs an instance.
    return undefined;
  }
}

describe("interface tags", () => {
  const window = new Window();
  const interfaces = interfacesOf(window);
  afterAll(() => window.close());

  it("reports each interface's name through Object.prototype.toString", () => {
    const wrong = [...interfaces]
      .filter(([name, value]) => tagOf(value.prototype) !== `[object ${name}]`)
      .map(([name]) => name);
    expect(wrong).toEqual([]);
  });

  it("tags only the prototypes whose tag would be wrong", () => {
    const needed: string[] = [];
    for (const [name, value] of interfaces) {
      const own = Object.getOwnPropertyDescriptor(value.prototype, Symbol.toStringTag);
      if (!own || !("value" in own)) {
        continue;
      }
      Reflect.deleteProperty(value.prototype, Symbol.toStringTag);
      if (tagOf(value.prototype) !== `[object ${name}]`) {
        needed.push(name);
      }
      Object.defineProperty(value.prototype, Symbol.toStringTag, own);
    }
    // Interfaces whose classes define their own tag aren't listed.
    expect(taggedInterfaceNames.filter((name) => !needed.includes(name))).toEqual([]);
    for (const name of taggedInterfaceNames) {
      const own = Object.getOwnPropertyDescriptor(
        interfaces.get(name)!.prototype,
        Symbol.toStringTag
      );
      expect(own, name).toEqual({
        configurable: true,
        enumerable: false,
        value: name,
        writable: false
      });
    }
  });

  it("lists the EventTarget interfaces the window exposes", () => {
    const exposed = [...interfaces]
      .filter(([, value]) => value.prototype instanceof EventTarget)
      .map(([name]) => name)
      .sort();
    expect(exposed).toEqual(exposedEventTargetNames);
  });

  it("lists the interfaces each window makes its own", () => {
    const other = new Window();
    const perWindow = Object.keys(window)
      .filter(
        (name) =>
          /^[A-Z]/.test(name) &&
          Object.getOwnPropertyDescriptor(window, name)?.value !==
            Object.getOwnPropertyDescriptor(other, name)?.value
      )
      .sort();
    expect(perWindow).toEqual(perWindowInterfaceNames);
    // Each window tags its own.
    expect(Object.prototype.toString.call(new other.DOMParser())).toBe("[object DOMParser]");
    other.close();
  });
});
