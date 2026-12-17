// The window's `crypto`: one object per window over Node's Web Crypto, created on the
// window's first `crypto` read, with a `getRandomValues` that serves small requests from a
// pool of CSPRNG bytes.
//
// Node's getRandomValues calls randomFillSync for every request, about 1.2-1.6 us even for
// 16 bytes. CKEditor's uid() makes one call per emitter and view
// (`getRandomValues(new Uint32Array(4))`), as do nanoid's and uuid's browser builds per id:
// on Trilium's 8 heaviest CKEditor files that was 1.6 s (3.0%) of worker CPU, against about
// 0.2 s in Chromium (t843, f97a5d5). Copying from a 4 KiB pool filled by one randomFillSync
// costs about 0.13 us per 16-byte call (Node 22.23.5): uid() went from 1.63-1.67 s to
// 0.32-0.34 s of those files' worker CPU, profiled against b9b0ec6 with the same release
// binding. Every byte comes from randomFillSync and is handed out once: the offset only moves
// forward, and a refill drops the unused tail.
//
// Node's own crypto object is shared by every file in a worker, so it is left as it is; tests
// that patch this one patch only their window's. Node's methods check that `this` is Node's
// object, so the methods here call them on it, and calls on any other `this` go to Node's
// methods unchanged, which reject them as before.

type NodeCrypto = typeof import("node:crypto");

const poolSize = 4096;
// Larger requests go to Node's getRandomValues, which also checks the 65,536-byte limit.
const pooledMaxBytes = 256;

let nodeCrypto: NodeCrypto | undefined;
let pool: Uint8Array | undefined;
let poolOffset = poolSize;

// Loaded on the first crypto read: node:crypto and Node's Web Crypto cost a few ms, and most
// test files never read crypto (performance.md, "Don't touch Node's lazy globals").
function loadNodeCrypto(): NodeCrypto {
  return (nodeCrypto ??= process.getBuiltinModule("node:crypto"));
}

const typedArrayPrototype = Object.getPrototypeOf(Uint8Array.prototype) as object;
const getDescriptor = (name: PropertyKey) =>
  Object.getOwnPropertyDescriptor(typedArrayPrototype, name)!.get!;
// These read internal slots, so a subclass or another realm's array can't change the answers.
const typedArrayTag = getDescriptor(Symbol.toStringTag) as (this: unknown) => string | undefined;
const typedArrayBuffer = getDescriptor("buffer") as (this: unknown) => ArrayBufferLike;
const typedArrayByteOffset = getDescriptor("byteOffset") as (this: unknown) => number;
const typedArrayByteLength = getDescriptor("byteLength") as (this: unknown) => number;

// Web Crypto's integer types. Node rejects the others with a TypeMismatchError.
const integerArrayTags: ReadonlySet<string> = new Set([
  "Int8Array",
  "Uint8Array",
  "Uint8ClampedArray",
  "Int16Array",
  "Uint16Array",
  "Int32Array",
  "Uint32Array",
  "BigInt64Array",
  "BigUint64Array"
]);

/**
 * Fills a small integer typed array from the pool and returns true, or returns false for
 * Node to handle the request (and its errors).
 */
function fillFromPool(array: unknown): boolean {
  const tag = typedArrayTag.call(array);
  if (tag === undefined || !integerArrayTags.has(tag)) return false;
  // A detached buffer reads as 0 bytes; Node throws for it.
  const length = typedArrayByteLength.call(array);
  if (length === 0 || length > pooledMaxBytes) return false;
  if (poolOffset + length > poolSize) {
    pool ??= new Uint8Array(poolSize);
    loadNodeCrypto().randomFillSync(pool);
    poolOffset = 0;
  }
  const target = new Uint8Array(
    typedArrayBuffer.call(array),
    typedArrayByteOffset.call(array),
    length
  );
  target.set(pool!.subarray(poolOffset, poolOffset + length));
  poolOffset += length;
  return true;
}

/**
 * Creates a window's `crypto`: an object whose prototype has Node's Crypto members, calling
 * them on Node's crypto object, and inherits from Node's `Crypto.prototype`, so `instanceof
 * Crypto` and `Object.prototype.toString` give what they give for Node's.
 */
export function createWindowCrypto(): Crypto {
  const host = loadNodeCrypto().webcrypto as unknown as Crypto;
  const hostPrototype = Object.getPrototypeOf(host) as object;
  const prototype = Object.create(hostPrototype) as object;
  const crypto = Object.create(prototype) as Crypto;
  const descriptors = Object.getOwnPropertyDescriptors(hostPrototype);
  for (const name of Reflect.ownKeys(descriptors)) {
    const descriptor = descriptors[name as string]!;
    const { value, get } = descriptor;
    if (name === "constructor") continue;
    if (typeof value === "function") {
      const method = value as (...args: unknown[]) => unknown;
      descriptor.value = forward(method, function (this: unknown, ...args: unknown[]) {
        return Reflect.apply(method, this === crypto ? host : this, args);
      });
    } else if (typeof get === "function") {
      descriptor.get = forward(get, function (this: unknown) {
        return Reflect.apply(get, this === crypto ? host : this, []);
      });
    } else {
      continue;
    }
    Object.defineProperty(prototype, name, descriptor);
  }
  const hostGetRandomValues = (hostPrototype as Crypto).getRandomValues;
  Object.defineProperty(prototype, "getRandomValues", {
    ...descriptors.getRandomValues,
    value: forward(hostGetRandomValues, function (this: unknown, ...args: unknown[]): unknown {
      if (this === crypto && args.length > 0 && fillFromPool(args[0])) return args[0];
      return Reflect.apply(hostGetRandomValues, this === crypto ? host : this, args);
    })
  });
  return crypto;
}

// Gives `wrapper` the name and length of the Node function it stands for.
function forward<T extends (...args: never[]) => unknown>(
  original: (...args: never[]) => unknown,
  wrapper: T
): T {
  Object.defineProperty(wrapper, "name", { value: original.name, configurable: true });
  Object.defineProperty(wrapper, "length", { value: original.length, configurable: true });
  return wrapper;
}
