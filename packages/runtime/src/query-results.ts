import { createRequire } from "node:module";
import type { NativeDocument as NativeDocumentBinding } from "@native-dom/native-core";
import type { NodeId } from "./node-id.js";
import { recordNativeCall, runtimeStats } from "./stats.js";

// Keep the CommonJS addon loader in Node when Vite evaluates a linked runtime.
const { compileSelector, releaseSelector } = createRequire(import.meta.url)(
  "@native-dom/native-core"
) as typeof import("@native-dom/native-core");

// Native code writes query results straight into JavaScript-owned Float64Arrays,
// without allocating a result array or converting each id at the boundary.
//
// - Singleton snapshots store the id inline and never retain a result page.
// - Result pages hold the other published results of querySelectorAll. A query
//   writes past the last published slot; only once it succeeded is the range
//   published, and published slots are never written again. A range is
//   therefore an immutable snapshot, valid for as long as a NodeList or cache
//   entry references it, and the page stays alive for as long as any of its
//   ranges does.
// - The scratch array serves internal queries whose ids are copied out before
//   the caller runs any other code, so a nested query cannot overwrite them.
// - Native code borrows an array only for the synchronous call that receives it,
//   and no JavaScript runs during that call. The arrays are created here over
//   plain ArrayBuffers and never exposed, so they cannot be shared, resized, or
//   detached.

/**
 * Slots per shared result page (4 KiB). A retained range keeps its whole page
 * alive, so this bounds what one live NodeList can retain.
 */
const PAGE_SLOTS = 512;
/** Results at least this long get a page of their own, sized to fit. */
const DEDICATED_PAGE_MIN_SLOTS = PAGE_SLOTS / 2;
/** Compiled selectors kept per thread before the oldest is released. */
const COMPILED_SELECTOR_LIMIT = 1024;

const Float64ArrayConstructor = Float64Array;
const EMPTY_PAGE = new Float64ArrayConstructor(0);
const SINGLE_SLOT = new Float64ArrayConstructor(1);

let page = EMPTY_PAGE;
let pageUsed = 0;
let scratch = EMPTY_PAGE;

/**
 * A published querySelectorAll result: a single inline id or the ids in
 * `page[offset, offset + length)`. The page stays private so code cannot write to it.
 */
export class NodeIdRange {
  readonly #ids: NodeId | Float64Array;
  readonly #offset: number;

  constructor(
    ids: NodeId | Float64Array,
    offset: number,
    readonly length: number,
    /** The document's mutation version when the query ran, for result caching. */
    readonly version: number
  ) {
    this.#ids = ids;
    this.#offset = offset;
  }

  /** The id at `position`, which must be an integer below `length`. */
  idAt(position: number): NodeId {
    const ids = this.#ids;
    return typeof ids === "number" ? ids : ids[this.#offset + position];
  }
}

const compiledSelectors = new Map<string, number>();
/**
 * What compiling each invalid selector threw. Libraries probe for support in a loop, such
 * as Floating UI's `matches(":modal")` inside try/catch on every position update, so a
 * failure is kept like a handle instead of compiled again.
 */
const invalidSelectors = new Map<string, unknown>();

/** The handle of `selector` compiled by native code; throws for invalid selectors. */
export function compiledSelector(selector: string): number {
  const handle = compiledSelectors.get(selector);
  return handle === undefined ? compileAndCacheSelector(selector) : handle;
}

function compileAndCacheSelector(selector: string): number {
  if (invalidSelectors.has(selector)) {
    throw invalidSelectors.get(selector);
  }
  if (runtimeStats.enabled) {
    recordNativeCall("compileSelector");
  }
  let handle: number;
  try {
    handle = compileSelector(selector);
  } catch (error) {
    if (invalidSelectors.size >= COMPILED_SELECTOR_LIMIT) {
      invalidSelectors.clear();
    }
    invalidSelectors.set(selector, error);
    throw error;
  }
  if (compiledSelectors.size >= COMPILED_SELECTOR_LIMIT) {
    // Release the oldest entry; handles are only held during a query.
    for (const [oldestSelector, oldestHandle] of compiledSelectors) {
      compiledSelectors.delete(oldestSelector);
      releaseSelector(oldestHandle);
      break;
    }
  }
  compiledSelectors.set(selector, handle);
  return handle;
}

/**
 * Runs querySelectorAll into a result page and publishes the range.
 * `expectedLength`, such as the length of this query's previous result, picks
 * the page up front so a large result usually needs one native call.
 */
export function querySelectorAllRange(
  native: NativeDocumentBinding,
  rootId: NodeId,
  selector: number,
  version: number,
  expectedLength: number
): NodeIdRange {
  const remaining = page.length - pageUsed;
  let target = page;
  if (remaining === 0 && expectedLength <= 1) {
    // A singleton fits without creating a page, even on the first query.
    target = SINGLE_SLOT;
  } else if (expectedLength > remaining) {
    target = pageWithRoomFor(expectedLength);
  }
  let offset = target === page ? pageUsed : 0;
  let count = native.querySelectorAllInto(rootId, selector, target, offset, target.length - offset);
  if (count === 0) {
    return new NodeIdRange(EMPTY_PAGE, 0, 0, version);
  }
  if (count === 1) {
    // Do not consume a slot or keep a whole page alive for one id.
    return new NodeIdRange(target[offset], 0, 1, version);
  }
  if (count > target.length - offset || (target !== page && count < DEDICATED_PAGE_MIN_SLOTS)) {
    // Nothing was published, so make room (or drop an oversized page) and query
    // again. No JavaScript ran in between, so the result is unchanged.
    const expected = count;
    target = pageWithRoomFor(count);
    offset = target === page ? pageUsed : 0;
    count = native.querySelectorAllInto(rootId, selector, target, offset, count);
    if (count !== expected) {
      throw new Error("querySelectorAll results changed between two native calls");
    }
  }
  if (target === page) {
    pageUsed = offset + count;
  }
  return new NodeIdRange(target, offset, count, version);
}

/** A page of its own for a large result, or a shared page with room for `count` slots. */
function pageWithRoomFor(count: number): Float64Array<ArrayBuffer> {
  if (count >= DEDICATED_PAGE_MIN_SLOTS) {
    return new Float64ArrayConstructor(count);
  }
  if (count > page.length - pageUsed) {
    page = new Float64ArrayConstructor(PAGE_SLOTS);
    pageUsed = 0;
  }
  return page;
}

/** Runs querySelectorAll into the scratch array and copies the ids into a new array. */
export function querySelectorAllIds(
  native: NativeDocumentBinding,
  rootId: NodeId,
  selector: number
): NodeId[] {
  let count = native.querySelectorAllInto(rootId, selector, scratch, 0, scratch.length);
  if (count > scratch.length) {
    scratch = new Float64ArrayConstructor(Math.max(64, 2 ** Math.ceil(Math.log2(count))));
    count = native.querySelectorAllInto(rootId, selector, scratch, 0, scratch.length);
  }
  const ids: NodeId[] = [];
  for (let index = 0; index < count; index++) {
    ids.push(scratch[index]);
  }
  return ids;
}
