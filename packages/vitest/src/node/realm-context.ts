import { constants, createContext, type Context } from "node:vm";

// Vitest 5's Node environment supplies the host globals missing from a new context.
// A DONT_CONTEXTIFY context is already its own global. Accessors can materialize
// properties directly on it, without going through Node's global interceptors.
const special = new Set(["GLOBAL", "root", "global", "Buffer", "ArrayBuffer", "Uint8Array"]);
let globals: [string, PropertyDescriptor][] | undefined;

export function createRealmContext() {
  const context = createContext(constants.DONT_CONTEXTIFY);
  globals ??= Object.entries(Object.getOwnPropertyDescriptors(globalThis)).filter(
    ([key]) => !special.has(key)
  );
  let target: Context | undefined = context;
  for (const [key, descriptor] of globals) {
    if (Object.hasOwn(context, key)) continue;
    if (!descriptor.configurable) {
      Object.defineProperty(context, key, descriptor);
      continue;
    }
    // Reading some of Node's globals eagerly can throw (localStorage without
    // a storage file). As in Vitest, resolve on first use, and shadow writes.
    const install = (value: unknown, writable: boolean) => {
      // A callback can still read a restored lazy global after teardown.
      if (target)
        Object.defineProperty(target, key, {
          configurable: true,
          enumerable: descriptor.enumerable,
          value,
          writable
        });
    };
    Object.defineProperty(context, key, {
      configurable: true,
      enumerable: descriptor.enumerable,
      get() {
        const value = Reflect.get(globalThis, key);
        install(value, descriptor.writable === true || descriptor.set !== undefined);
        return value;
      },
      set(value) {
        install(value, true);
      }
    });
  }
  context.global = context;
  context.Buffer = Buffer;
  context.ArrayBuffer = ArrayBuffer;
  context.Uint8Array = Uint8Array;
  return {
    getVmContext: () => target!,
    teardown() {
      target = undefined;
    }
  };
}
