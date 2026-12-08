// window.structuredClone: the host's (Node's) structured clone, with the geometry interfaces
// serializable as in Chromium. Node's clone copies a DOMRect, DOMPoint, DOMQuad or DOMMatrix
// as a plain object of its own properties, and their values live in private fields, so the
// copy is empty. The host clone keeps the original's shape (one copy per original object),
// so walking both graphs side by side finds each such copy and puts a real clone in its place.
//
// The walk never calls the message's getters: it reads only own data properties and map and
// set entries. A geometry object that only a getter returns, or that sits in an array's
// non-index property, stays the host's empty copy. A getter that changes the message while
// the host clones it can make the walk pair a copy with the changed value (Chromium copies
// what it read); only a geometry object read that way is affected.
import { cloneMatrix } from "../layout/dom-matrix.js";
import { cloneGeometry } from "../layout/geometry.js";

const hostStructuredClone = globalThis.structuredClone;
const toStringTag = Object.prototype.toString;
const ownDescriptor = Object.getOwnPropertyDescriptor;
const mapEntries = Map.prototype.entries;
const mapSize = ownDescriptor(Map.prototype, "size")!.get!;
const setValues = Set.prototype.values;
const setSize = ownDescriptor(Set.prototype, "size")!.get!;

function structuredClone(value: unknown, options?: StructuredSerializeOptions): unknown {
  if (arguments.length === 0) {
    throw new TypeError(
      "Failed to execute 'structuredClone' on 'Window': 1 argument required, but only 0 present."
    );
  }
  const clone: unknown = hostStructuredClone(value, options);
  if (typeof clone !== "object" || clone === null) {
    return clone;
  }
  return restore(value as object, clone, { visited: new Set(), copies: new Map() });
}

// Chromium's length: one required argument.
Object.defineProperty(structuredClone, "length", { value: 1 });

export { structuredClone };

/**
 * The originals the walk has reached, and the clone of each geometry object among them. The
 * host clone has one copy per original, so an original reached again needs nothing more.
 */
interface Seen {
  visited: Set<object>;
  copies: Map<object, object>;
}

const objectPrototype = Object.prototype;

/**
 * `clone` (the host's copy of `original`) with each copy of a geometry object in it replaced
 * by a real clone. Only plain objects, arrays, maps, sets and errors (their cause) can hold
 * one; other copies (dates, buffers, ...) are returned as they are.
 */
function restore(original: object, clone: object, seen: Seen): object {
  const { visited } = seen;
  const count = visited.size;
  visited.add(original);
  if (visited.size === count) {
    return seen.copies.get(original) ?? clone;
  }
  const tag = toStringTag.call(clone);
  if (tag === "[object Object]") {
    // An object literal's copy (the common case) is no geometry object; skip the brand checks.
    if (Object.getPrototypeOf(original) !== objectPrototype) {
      const geometry = cloneGeometry(original) ?? cloneMatrix(original);
      if (geometry !== undefined) {
        seen.copies.set(original, geometry);
        return geometry;
      }
    }
    const record = clone as Record<string, unknown>;
    for (const key of Object.keys(record)) {
      restoreProperty(original, record, key, seen);
    }
  } else if (tag === "[object Array]") {
    const array = clone as unknown[];
    for (let index = 0; index < array.length; index++) {
      const child = array[index];
      if (typeof child === "object" && child !== null) {
        restoreProperty(original, array as unknown as Record<string, unknown>, index, seen);
      }
    }
  } else if (tag === "[object Map]") {
    restoreMap(original, clone as Map<unknown, unknown>, seen);
  } else if (tag === "[object Set]") {
    restoreSet(original, clone as Set<unknown>, seen);
  } else if (tag === "[object Error]") {
    if (Object.hasOwn(clone, "cause")) {
      restoreProperty(original, clone as Record<string, unknown>, "cause", seen);
    }
  }
  return clone;
}

/** Restores `clone[key]` from the original's own data property of that name. */
function restoreProperty(
  original: object,
  clone: Record<string | number, unknown>,
  key: string | number,
  seen: Seen
): void {
  const child = clone[key];
  if (typeof child !== "object" || child === null) {
    return;
  }
  const source = ownDescriptor(original, key)?.value;
  if (typeof source === "object" && source !== null) {
    const replaced = restore(source, child, seen);
    if (replaced !== child) {
      clone[key] = replaced;
    }
  }
}

function restoreMap(original: object, map: Map<unknown, unknown>, seen: Seen): void {
  if (!isSized(mapSize, original, map.size)) {
    return;
  }
  const sources = mapEntries.call(original as Map<unknown, unknown>);
  const entries: [unknown, unknown][] = [];
  let changed = false;
  for (const [key, entry] of map) {
    const [sourceKey, sourceEntry] = sources.next().value as [unknown, unknown];
    const newKey = restoreValue(sourceKey, key, seen);
    const newEntry = restoreValue(sourceEntry, entry, seen);
    changed ||= newKey !== key || newEntry !== entry;
    entries.push([newKey, newEntry]);
  }
  if (changed) {
    map.clear();
    for (const [key, entry] of entries) {
      map.set(key, entry);
    }
  }
}

function restoreSet(original: object, set: Set<unknown>, seen: Seen): void {
  if (!isSized(setSize, original, set.size)) {
    return;
  }
  const sources = setValues.call(original as Set<unknown>);
  const members: unknown[] = [];
  let changed = false;
  for (const member of set) {
    const newMember = restoreValue(sources.next().value, member, seen);
    changed ||= newMember !== member;
    members.push(newMember);
  }
  if (changed) {
    set.clear();
    for (const member of members) {
      set.add(member);
    }
  }
}

/**
 * Whether `original` is a map (or set) of `size` entries. A getter the host clone ran can
 * have replaced or changed it; then its entries don't pair with the clone's.
 */
function isSized(size: (this: object) => number, original: object, expected: number): boolean {
  try {
    return size.call(original) === expected;
  } catch {
    return false;
  }
}

function restoreValue(original: unknown, clone: unknown, seen: Seen): unknown {
  return typeof clone === "object" &&
    clone !== null &&
    typeof original === "object" &&
    original !== null
    ? restore(original, clone, seen)
    : clone;
}
