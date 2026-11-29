// Tree links read straight from native-core's mirror (`document/link_mirror.rs`), so
// `parentNode`, `firstChild`, `nextSibling` and similar getters cost no napi call
// (docs/design/performance.md, "Count napi calls first").
//
// The mirror is chunks of 1024 nodes, six `u32`s per node: parent, first child, last child,
// previous sibling, next sibling, and a shadow root's host. A value is the linked node's id, 0
// for none, or 0xffffffff when the id doesn't fit and the native call must answer. Each chunk
// is a `Uint32Array` over the store's memory, which the store writes on every link change,
// so nothing here is ever stale or needs invalidating. A node id's low 24 bits are its slot
// index plus one and the bits above them its slot's generation (`NodeId::to_js_number`);
// ids of 2^31 and up aren't mirrored.
//
// `hold` marks every node the runtime keeps a wrapper for, `pin` every node whose id it keeps
// without one, and `setGrouped` the wrappers it holds weakly, in a second set of chunks, three
// bits per node (`heldChunk`). native-core
// frees removed subtrees with no marks, and the runtime clears a wrapper mark once a
// detached tree's wrappers are collected (docs/design/node-lifetime.md).
import type { NativeDocument } from "@native-dom/native-core";

export const LINK_PARENT = 0;
export const LINK_FIRST_CHILD = 1;
export const LINK_LAST_CHILD = 2;
export const LINK_PREVIOUS_SIBLING = 3;
export const LINK_NEXT_SIBLING = 4;
const LINK_HOST = 5;

const CHUNK_SHIFT = 10;
const CHUNK_MASK = (1 << CHUNK_SHIFT) - 1;
const SLOTS = 6;
const UNKNOWN = 0xffffffff;
const MAX_CONNECTED_WALK = 12;

const MAX_MIRRORED_ID = 0x7fffffff;
/** Words of wrapper marks per held chunk; pin marks follow them. */
const HELD_WORDS = (1 << CHUNK_SHIFT) >>> 5;
const INDEX_MASK = 0xffffff;

type LinkSource = Pick<NativeDocument, "linkChunk"> &
  Partial<Pick<NativeDocument, "enableNodeFreeing" | "heldChunk">>;

export class TreeLinks {
  readonly #native: LinkSource;
  readonly #documentNodeId: number;
  readonly #chunks: (Uint32Array | undefined)[] = [];
  readonly #held: (Uint32Array | undefined)[] = [];
  /** False when the runtime gave no chunk (no external buffers): every read misses. */
  #available = true;

  constructor(native: LinkSource, documentNodeId: number) {
    this.#native = native;
    this.#documentNodeId = documentNodeId;
    // Created with the store, before any wrapper: once the marks are known to work, every
    // node the runtime keeps is marked, so the store may free the others.
    if (native.heldChunk !== undefined && this.#loadHeld(0) !== undefined) {
      native.enableNodeFreeing?.();
    }
  }

  /**
   * Marks `id` as kept by the runtime (a wrapper, or an id stored past the current call), so
   * native-core never frees it. Cheap enough for every wrapper: one bit set.
   */
  hold(id: number): void {
    if (id > MAX_MIRRORED_ID) {
      return;
    }
    const index = (id & INDEX_MASK) - 1;
    const held = this.#held[index >>> CHUNK_SHIFT] ?? this.#loadHeld(index >>> CHUNK_SHIFT);
    if (held !== undefined) {
      held[(index & CHUNK_MASK) >>> 5] |= 1 << (index & 31);
    }
  }

  /**
   * Marks `id` as kept by the runtime without a wrapper, for good: a static list's or an
   * event path's id. Unlike a wrapper mark, nothing clears it.
   */
  pin(id: number): void {
    if (id > MAX_MIRRORED_ID) {
      return;
    }
    const index = (id & INDEX_MASK) - 1;
    const held = this.#held[index >>> CHUNK_SHIFT] ?? this.#loadHeld(index >>> CHUNK_SHIFT);
    if (held !== undefined) {
      held[HELD_WORDS + ((index & CHUNK_MASK) >>> 5)] |= 1 << (index & 31);
    }
  }

  /**
   * Marks or unmarks `id` as a wrapper the document holds weakly, in a group, so native-core's
   * sweep skips its tree (wrapper-groups.ts).
   */
  setGrouped(id: number, grouped: boolean): void {
    if (id > MAX_MIRRORED_ID) {
      return;
    }
    const index = (id & INDEX_MASK) - 1;
    const held = this.#held[index >>> CHUNK_SHIFT] ?? this.#loadHeld(index >>> CHUNK_SHIFT);
    if (held !== undefined) {
      const word = 2 * HELD_WORDS + ((index & CHUNK_MASK) >>> 5);
      held[word] = grouped ? held[word]! | (1 << (index & 31)) : held[word]! & ~(1 << (index & 31));
    }
  }

  /** `pin` for each id of a list the runtime keeps. */
  pinAll(ids: ArrayLike<number>): void {
    for (let i = 0; i < ids.length; i++) {
      this.pin(ids[i]!);
    }
  }

  /** Whether freeing is on: the store frees what the runtime doesn't mark. */
  get freeing(): boolean {
    return this.#held.length > 0;
  }

  /** The node linked from `id` in `slot`, null for none, undefined when native must answer. */
  read(id: number, slot: number): number | null | undefined {
    if (id > MAX_MIRRORED_ID) {
      return undefined;
    }
    const index = (id & INDEX_MASK) - 1;
    const chunk = this.#chunks[index >>> CHUNK_SHIFT] ?? this.#load(index >>> CHUNK_SHIFT);
    if (chunk === undefined) {
      return undefined;
    }
    const value = chunk[(index & CHUNK_MASK) * SLOTS + slot]!;
    return value === 0 ? null : value === UNKNOWN ? undefined : value;
  }

  /**
   * The parent of `id`, or a shadow root's host: 0 when it has neither, undefined when
   * native must answer.
   */
  parentOrHost(id: number): number | undefined {
    if (id > MAX_MIRRORED_ID) {
      return undefined;
    }
    const index = (id & INDEX_MASK) - 1;
    const chunk = this.#chunks[index >>> CHUNK_SHIFT] ?? this.#load(index >>> CHUNK_SHIFT);
    if (chunk === undefined) {
      return undefined;
    }
    const base = (index & CHUNK_MASK) * SLOTS;
    let next = chunk[base + LINK_PARENT]!;
    if (next === 0) {
      next = chunk[base + LINK_HOST]!;
    }
    return next === UNKNOWN ? undefined : next;
  }

  /**
   * Whether `id`'s shadow-including root is the document; undefined when native must answer.
   * Each ancestor costs a few nanoseconds here, so past `MAX_CONNECTED_WALK` of them the
   * native walk, one call for any depth, is cheaper.
   */
  isConnected(id: number): boolean | undefined {
    const chunks = this.#chunks;
    let current = id;
    for (let depth = 0; depth < MAX_CONNECTED_WALK; depth++) {
      if (current > MAX_MIRRORED_ID) {
        return undefined;
      }
      const index = (current & INDEX_MASK) - 1;
      const chunk = chunks[index >>> CHUNK_SHIFT] ?? this.#load(index >>> CHUNK_SHIFT);
      if (chunk === undefined) {
        return undefined;
      }
      const base = (index & CHUNK_MASK) * SLOTS;
      let next = chunk[base + LINK_PARENT]!;
      if (next === 0) {
        next = chunk[base + LINK_HOST]!;
        if (next === 0) {
          return current === this.#documentNodeId;
        }
      }
      if (next === UNKNOWN) {
        return undefined;
      }
      current = next;
    }
    return undefined;
  }

  #loadHeld(chunk: number): Uint32Array | undefined {
    const array = this.#native.heldChunk?.(chunk) ?? undefined;
    if (array === undefined) {
      return undefined;
    }
    while (this.#held.length < chunk) {
      this.#held.push(undefined);
    }
    this.#held[chunk] = array;
    return array;
  }

  #load(chunk: number): Uint32Array | undefined {
    if (!this.#available) {
      return undefined;
    }
    const array = this.#native.linkChunk(chunk);
    if (array == null) {
      this.#available = false;
      return undefined;
    }
    while (this.#chunks.length < chunk) {
      this.#chunks.push(undefined);
    }
    this.#chunks[chunk] = array;
    return array;
  }
}
