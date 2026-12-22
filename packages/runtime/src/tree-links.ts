// Tree links read straight from native-core's mirror (`document/link_mirror.rs`), so
// `parentNode`, `firstChild`, `nextSibling` and similar getters cost no napi call
// (docs/design/performance.md, "Count napi calls first").
//
// The mirror is chunks of 256 nodes, six `u32`s per node: parent, first child, last child,
// previous sibling, next sibling, and a shadow root's host. A value is the linked node's id, 0
// for none, or 0xffffffff when the id doesn't fit and the native call must answer. Each chunk
// is a `Uint32Array` over the store's memory, which the store writes on every link change,
// so nothing here is ever stale or needs invalidating. A node id's low 24 bits are its slot
// index plus one and the bits above them its slot's generation (`NodeId::to_js_number`);
// ids of 2^31 and up aren't mirrored.
//
// `hold` marks every node the runtime keeps a wrapper for, `pin` every node whose id it keeps
// without one (counted, and released when the list or event path keeping it is collected), and `setGrouped` the wrappers it holds weakly, in a second set of chunks, three
// bits per node (`heldChunk`). native-core
// frees removed subtrees with no marks, and the runtime clears a wrapper mark once a
// detached tree's wrappers are collected (docs/design/memory.md).
import type { NativeDocument } from "@native-dom/native-core";
import { MIRRORED_HTML_NAMES } from "./element-names.js";
import { hostQueueMicrotask } from "./window/host-timers.js";

export const LINK_PARENT = 0;
export const LINK_FIRST_CHILD = 1;
export const LINK_LAST_CHILD = 2;
export const LINK_PREVIOUS_SIBLING = 3;
export const LINK_NEXT_SIBLING = 4;
const LINK_HOST = 5;
const LINK_CHILD_COUNT = 6;
const LINK_FLAGS = 7;

export const FLAG_NODE_TYPE_MASK = 0x0f;
/** An element's namespace code (0 HTML, 1 SVG, 2 MathML, 3 other); 4 for other nodes. */
export const FLAG_NAMESPACE_MASK = 0x70;
/** `flags & HTML_ELEMENT_MASK` is 1 (an element, namespace code 0) for HTML elements only. */
export const HTML_ELEMENT_MASK = FLAG_NODE_TYPE_MASK | FLAG_NAMESPACE_MASK;
export const FLAG_HAS_ATTRIBUTES = 1 << 7;
export const FLAG_HAS_DISABLED_ATTR = 1 << 8;
export const FLAG_IS_ACTIVATION_TAG = 1 << 9;
export const FLAG_MAY_AFFECT_VISIBILITY = 1 << 11;
export const FLAG_MAY_AFFECT_POINTER_EVENTS = 1 << 12;
export const FLAG_MAY_AFFECT_OPACITY = 1 << 13;
export const FLAG_MAY_AFFECT_OVERFLOW = 1 << 14;
export const FLAG_UA_DISPLAY_BLOCK = 1 << 15;
export const FLAG_MAY_AFFECT_ANIMATION = 1 << 16;
export const FLAG_MAY_AFFECT_DIRECTION = 1 << 17;
export const FLAG_MAY_AFFECT_POSITION = 1 << 18;
export const FLAG_MAY_AFFECT_CONTAINING_BLOCK = 1 << 19;
export const FLAG_HAS_STYLE_ATTR = 1 << 20;
export const FLAG_MAY_AFFECT_BOX_MISC = 1 << 21;
export const FLAG_UA_DISPLAY_INLINE = 1 << 22;
export const FLAG_UA_DISPLAY_TABLE_PART = 1 << 23;

export const SHEET_CAP_MAY_HIDE = 1 << 0;
export const SHEET_CAP_MAY_ANIMATE = 1 << 1;
export const SHEET_CAP_MAY_POINTER_EVENTS = 1 << 2;
export const SHEET_CAP_SYNCED = 1 << 3;
export const SHEET_CAP_MAY_OPACITY = 1 << 4;
export const SHEET_CAP_MAY_OVERFLOW = 1 << 5;
export const SHEET_CAP_MAY_DIRECTION = 1 << 6;
export const SHEET_CAP_MAY_POSITION = 1 << 7;
export const SHEET_CAP_MAY_CONTAINING_BLOCK = 1 << 8;
export const SHEET_CAP_MAY_BOX_MISC = 1 << 9;
export const SHEET_CAP_MAY_FLOAT = 1 << 10;

const STATUS_MAY_HAVE_CHECKED = 0;
const STATUS_MAY_HAVE_EVENT_HANDLERS = 1;
const STATUS_MAY_HAVE_DISABLED = 2;
const STATUS_MAY_HAVE_FIELDSET = 3;
const STATUS_SHEET_OWNER_ATTRIBUTES = 4;
const STATUS_HAS_SHEET_OWNERS = 5;
const STATUS_SWEEP_DUE = 6;
const STATUS_MAY_ANIMATE = 7;
const STATUS_SHEET_CAPABILITIES = 8;
const STATUS_MAY_HAVE_CONTENTEDITABLE = 9;
const STATUS_SHEET_OWNER_TREE_EPOCH = 10;
const STATUS_MAY_HAVE_FORM = 11;

// 256-node chunks, matching `LINK_CHUNK_NODES` (link_mirror.rs): a small first chunk keeps
// a new document's first link read cheap (t847, docs/design/performance.md).
const CHUNK_SHIFT = 8;
const CHUNK_MASK = (1 << CHUNK_SHIFT) - 1;
const SLOTS_SHIFT = 3;
const UNKNOWN = 0xffffffff;
const MAX_CONNECTED_WALK = 12;

const MAX_MIRRORED_ID = 0x7fffffff;
/** Words of wrapper marks per held chunk; pin marks follow them. */
const HELD_WORDS = (1 << CHUNK_SHIFT) >>> 5;
const INDEX_MASK = 0xffffff;
/** Words of a link chunk and of a held chunk, as `link_mirror.rs` sizes them. */
const LINK_CHUNK_WORDS = (1 << CHUNK_SHIFT) << SLOTS_SHIFT;
/** Where a chunk's name codes start: one word per node after its link slots. Code `n` names
 * `MIRRORED_HTML_NAMES[n - 1]`; 0 means the runtime asks the store. */
const NAME_CODES_OFFSET = LINK_CHUNK_WORDS;
const MIRROR_CHUNK_WORDS = LINK_CHUNK_WORDS + (1 << CHUNK_SHIFT);
const HELD_CHUNK_WORDS = HELD_WORDS * 3;

const MAX_PIN_COUNT = 0xffff;

type LinkSource = Pick<NativeDocument, "linkChunk"> &
  Partial<Pick<NativeDocument, "enableNodeFreeing" | "heldChunk" | "releasePins">> & {
    statusChunk?(): Uint32Array | null;
  };

/** Ids the runtime pins: an array or a published query result range (`NodeIdRange`). */
export type PinnedIds = ArrayLike<number> | IdRange;

interface IdRange {
  readonly length: number;
  idAt(position: number): number;
}

function isIdRange(ids: PinnedIds): ids is IdRange {
  return typeof (ids as Partial<IdRange>).idAt === "function";
}

/**
 * The pin groups `pinForList` registered, for every store. One registry for the process,
 * never collected itself: with a registry per store, collected with its document while
 * its entries were due, every registry's cleanup in the process stopped for good about
 * half the time under CPU load (Node 22.23, runtime-node-lifetime.test.ts).
 */
const pinHolders = new FinalizationRegistry<{ links: TreeLinks; ids: Set<PinnedIds> }>(
  ({ links, ids }) => {
    for (const list of ids) {
      links.unpinAll(list);
    }
  }
);

/**
 * The pins static lists share: the lists made in one task at one mutation version (a
 * selector generator's queries, a test's reads between two updates) hold one group, which is
 * registered once and pins each id list once; its ids are unpinned once every one of those
 * lists is collected. A registration per list was most of a short querySelectorAll. A
 * group takes a bounded number of lists, so a long loop of queries in one task doesn't keep
 * every earlier result pinned while its last list lives.
 */
const LISTS_PER_PIN_GROUP = 64;

interface PinGroup {
  /** The id lists the group pinned, each once: at most `LISTS_PER_PIN_GROUP`. */
  readonly ids: Set<PinnedIds>;
}

export class TreeLinks {
  readonly #native: LinkSource;
  readonly #documentNodeId: number;
  readonly #chunks: (Uint32Array | undefined)[] = [];
  readonly #held: (Uint32Array | undefined)[] = [];
  /** Document-wide status words (`STATUS_*`), null when unavailable, undefined until loaded. */
  #status: Uint32Array | null | undefined = undefined;
  /** Whether script has held a template element (`noteTemplateContents`). */
  #templateContents = false;
  /** How many holders pin each node, by held chunk (`pin`). */
  readonly #pinCounts: (Uint16Array | undefined)[] = [];
  /** Ids whose last pin went, for one `releasePins` call. */
  #releasedPins: number[] = [];
  /** Lists `pinBriefly` pinned, unpinned at the next microtask checkpoint. */
  #unpinSoon: PinnedIds[] = [];
  #lastPinnedBriefly: PinnedIds | null = null;
  #unpinSoonSet: Set<PinnedIds> | null = null;
  #flushQueued = false;
  /**
   * The group static lists join (`pinForList`) until the mutation version changes, it is
   * full or the next microtask checkpoint: until then it stays pinned even if its lists are
   * gone, and after that only its lists keep it.
   */
  #listGroup: PinGroup | null = null;
  #listGroupVersion = -1;
  /** False when the runtime gave no chunk (no external buffers): every read misses. */
  #available = true;
  /**
   * Runs after each `releasePins` call once the document's window closed (`Window#close`
   * sets it): a closed document's detached trees have their wrappers grouped then, since
   * the sweep that would group them waits for new wrappers that rarely come. It must not
   * hold the document strongly: `pinHolders` holds TreeLinks until a list's cleanup runs.
   */
  afterReleasePins: (() => void) | null = null;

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
   * Marks `id` as kept by the runtime without a wrapper, counted: each `pin` needs an `unpin`
   * (or a pin group collected after `pinForList`) before native-core may free the node. A
   * slot whose count saturates stays pinned.
   */
  pin(id: number): void {
    if (id > MAX_MIRRORED_ID) {
      return;
    }
    const index = (id & INDEX_MASK) - 1;
    const chunk = index >>> CHUNK_SHIFT;
    const held = this.#held[chunk] ?? this.#loadHeld(chunk);
    if (held === undefined) {
      return;
    }
    const counts = (this.#pinCounts[chunk] ??= new Uint16Array(1 << CHUNK_SHIFT));
    const slot = index & CHUNK_MASK;
    const count = counts[slot]!;
    if (count === 0) {
      held[HELD_WORDS + (slot >>> 5)] |= 1 << (index & 31);
    }
    if (count !== MAX_PIN_COUNT) {
      counts[slot] = count + 1;
    }
  }

  /** Drops one `pin` of `id`; the last one clears its mark and tells native-core, batched. */
  unpin(id: number): void {
    if (id > MAX_MIRRORED_ID) {
      return;
    }
    const index = (id & INDEX_MASK) - 1;
    const chunk = index >>> CHUNK_SHIFT;
    const counts = this.#pinCounts[chunk];
    if (counts === undefined) {
      return;
    }
    const slot = index & CHUNK_MASK;
    const count = counts[slot]!;
    if (count === 0 || count === MAX_PIN_COUNT) {
      return;
    }
    counts[slot] = count - 1;
    if (count === 1) {
      const held = this.#held[chunk]!;
      held[HELD_WORDS + (slot >>> 5)] &= ~(1 << (index & 31));
      this.#scheduleFlush();
      this.#releasedPins.push(id);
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
  pinAll(ids: PinnedIds): void {
    if (this.#held.length === 0) {
      return;
    }
    if (isIdRange(ids)) {
      for (let i = 0; i < ids.length; i++) {
        this.pin(ids.idAt(i));
      }
    } else {
      for (let i = 0; i < ids.length; i++) {
        this.pin(ids[i]!);
      }
    }
  }

  /** `unpin` for each id of a list given to `pinAll`. */
  unpinAll(ids: PinnedIds): void {
    if (isIdRange(ids)) {
      for (let i = 0; i < ids.length; i++) {
        this.unpin(ids.idAt(i));
      }
    } else {
      for (let i = 0; i < ids.length; i++) {
        this.unpin(ids[i]!);
      }
    }
  }

  /**
   * Pins a static list's `ids` (at the document's mutation `version`) in the current group,
   * which the list keeps for its lifetime: the ids are unpinned once every list of the group
   * is collected. Returns null when nothing was pinned.
   */
  pinForList(ids: PinnedIds, version: number): object | null {
    if (this.#held.length === 0 || ids.length === 0) {
      return null;
    }
    let group = this.#listGroup;
    if (
      group === null ||
      this.#listGroupVersion !== version ||
      group.ids.size >= LISTS_PER_PIN_GROUP
    ) {
      group = { ids: new Set() };
      this.#listGroup = group;
      this.#listGroupVersion = version;
      pinHolders.register(group, { links: this, ids: group.ids });
      this.#scheduleFlush();
    }
    // Repeated queries at one version share their result range.
    if (!group.ids.has(ids)) {
      group.ids.add(ids);
      this.pinAll(ids);
    }
    return group;
  }

  /**
   * Pins `ids` until the current task's microtasks run, so they outlast the user code the
   * current call runs (constructors, event handlers): an id loop's or a construction's ids.
   */
  pinBriefly(ids: PinnedIds): void {
    if (this.#held.length === 0 || ids.length === 0) {
      return;
    }
    if (ids === this.#lastPinnedBriefly) {
      return;
    }
    if (this.#unpinSoon.length > 0) {
      const seen = (this.#unpinSoonSet ??= new Set(this.#unpinSoon));
      if (seen.has(ids)) {
        this.#lastPinnedBriefly = ids;
        return;
      }
      seen.add(ids);
    }
    this.#lastPinnedBriefly = ids;
    this.pinAll(ids);
    this.#scheduleFlush();
    this.#unpinSoon.push(ids);
  }

  #scheduleFlush(): void {
    if (!this.#flushQueued) {
      this.#flushQueued = true;
      hostQueueMicrotask(this.#flush);
    }
  }

  readonly #flush = (): void => {
    this.#listGroup = null;
    this.#lastPinnedBriefly = null;
    this.#unpinSoonSet = null;
    try {
      const soon = this.#unpinSoon;
      if (soon.length !== 0) {
        this.#unpinSoon = [];
        for (const ids of soon) {
          this.unpinAll(ids);
        }
      }
      const released = this.#releasedPins;
      if (released.length !== 0) {
        this.#releasedPins = [];
        this.#native.releasePins?.(Uint32Array.from(released));
        this.afterReleasePins?.();
      }
    } finally {
      this.#flushQueued = false;
    }
  };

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
    const value = chunk[((index & CHUNK_MASK) << SLOTS_SHIFT) + slot]!;
    return value === 0 ? null : value === UNKNOWN ? undefined : value;
  }

  /**
   * The node name of `id` from the chunk's name code, or undefined when the code is 0 (not an
   * HTML element the mirror names) or the chunk isn't mirrored.
   */
  htmlName(id: number): string | undefined {
    if (id > MAX_MIRRORED_ID) {
      return undefined;
    }
    const index = (id & INDEX_MASK) - 1;
    const chunk = this.#chunks[index >>> CHUNK_SHIFT] ?? this.#load(index >>> CHUNK_SHIFT);
    if (chunk === undefined) {
      return undefined;
    }
    const code = chunk[NAME_CODES_OFFSET + (index & CHUNK_MASK)]!;
    return code === 0 ? undefined : MIRRORED_HTML_NAMES[code - 1];
  }

  /** Direct child count of `id`, or undefined when native must answer. */
  childCount(id: number): number | undefined {
    if (id > MAX_MIRRORED_ID) {
      return undefined;
    }
    const index = (id & INDEX_MASK) - 1;
    const chunk = this.#chunks[index >>> CHUNK_SHIFT] ?? this.#load(index >>> CHUNK_SHIFT);
    return chunk === undefined
      ? undefined
      : chunk[((index & CHUNK_MASK) << SLOTS_SHIFT) + LINK_CHILD_COUNT]!;
  }

  /** Mirrored flags word of `id`, or undefined when native must answer. */
  flags(id: number): number | undefined {
    if (id > MAX_MIRRORED_ID) {
      return undefined;
    }
    const index = (id & INDEX_MASK) - 1;
    const chunk = this.#chunks[index >>> CHUNK_SHIFT] ?? this.#load(index >>> CHUNK_SHIFT);
    return chunk === undefined
      ? undefined
      : chunk[((index & CHUNK_MASK) << SLOTS_SHIFT) + LINK_FLAGS]!;
  }

  /**
   * Parent element id of `id`, null when parent is absent or non-element (Document /
   * ShadowRoot / DocumentFragment), or undefined when native must answer. Reuses the same
   * chunk lookup when `id` and its parent share a mirror chunk.
   */
  parentElementId(id: number): number | null | undefined {
    if (id > MAX_MIRRORED_ID) {
      return undefined;
    }
    const index = (id & INDEX_MASK) - 1;
    const chunkIndex = index >>> CHUNK_SHIFT;
    const chunk = this.#chunks[chunkIndex] ?? this.#load(chunkIndex);
    if (chunk === undefined) {
      return undefined;
    }
    const parent = chunk[(index & CHUNK_MASK) << SLOTS_SHIFT]!;
    if (parent === 0) {
      return null;
    }
    if (parent === UNKNOWN) {
      return undefined;
    }
    const parentIndex = (parent & INDEX_MASK) - 1;
    const parentChunkIndex = parentIndex >>> CHUNK_SHIFT;
    const parentChunk =
      parentChunkIndex === chunkIndex
        ? chunk
        : (this.#chunks[parentChunkIndex] ?? this.#load(parentChunkIndex));
    if (parentChunk === undefined) {
      return undefined;
    }
    const parentFlags = parentChunk[((parentIndex & CHUNK_MASK) << SLOTS_SHIFT) + LINK_FLAGS]!;
    return (parentFlags & FLAG_NODE_TYPE_MASK) === 1 ? parent : null;
  }

  /**
   * Walks parent links (and shadow host links when `composed` is true) to find the root
   * node id of `id`, or undefined when deeper than 64 steps or unmirrored.
   */
  rootNodeId(id: number, composed: boolean): number | undefined {
    let cur = id;
    let lastChunkIndex = -1;
    let chunk: Uint32Array | undefined;
    for (let steps = 0; steps < 64; steps++) {
      if (cur > MAX_MIRRORED_ID) {
        return undefined;
      }
      const index = (cur & INDEX_MASK) - 1;
      const chunkIndex = index >>> CHUNK_SHIFT;
      if (chunkIndex !== lastChunkIndex) {
        chunk = this.#chunks[chunkIndex] ?? this.#load(chunkIndex);
        if (chunk === undefined) {
          return undefined;
        }
        lastChunkIndex = chunkIndex;
      }
      const base = (index & CHUNK_MASK) << SLOTS_SHIFT;
      const parent = chunk![base]!;
      if (parent !== 0) {
        if (parent === UNKNOWN) {
          return undefined;
        }
        cur = parent;
        continue;
      }
      if (composed) {
        const host = chunk![base + LINK_HOST]!;
        if (host !== 0) {
          if (host === UNKNOWN) {
            return undefined;
          }
          cur = host;
          continue;
        }
      }
      return cur;
    }
    return undefined;
  }

  /**
   * Walks element ancestors from `id` (inclusive) looking for the first node whose
   * attribute Bloom bits intersect `bloomMask`. Returns that candidate NodeId, `null` when
   * no ancestor up to the tree root can possibly match, or `undefined` when unmirrored or
   * deeper than 64 steps.
   */
  closestBloomCandidate(id: number, bloomMask: number): number | null | undefined {
    let cur = id;
    let lastChunkIndex = -1;
    let chunk: Uint32Array | undefined;
    for (let steps = 0; steps < 64; steps++) {
      if (cur > MAX_MIRRORED_ID) {
        return undefined;
      }
      const index = (cur & INDEX_MASK) - 1;
      const chunkIndex = index >>> CHUNK_SHIFT;
      if (chunkIndex !== lastChunkIndex) {
        chunk = this.#chunks[chunkIndex] ?? this.#load(chunkIndex);
        if (chunk === undefined) {
          return undefined;
        }
        lastChunkIndex = chunkIndex;
      }
      const base = (index & CHUNK_MASK) << SLOTS_SHIFT;
      const flags = chunk![base + LINK_FLAGS]!;
      if ((flags & FLAG_NODE_TYPE_MASK) !== 1) {
        return null;
      }
      if ((flags & FLAG_HAS_ATTRIBUTES) !== 0 && (flags & bloomMask) !== 0) {
        return cur;
      }
      const parent = chunk![base]!;
      if (parent === 0) {
        return null;
      }
      if (parent === UNKNOWN) {
        return undefined;
      }
      cur = parent;
    }
    return undefined;
  }

  /** Whether `id` has no parent and no first child in one chunk lookup, or undefined if unknown. */
  isIsolated(id: number): boolean | undefined {
    if (id > MAX_MIRRORED_ID) {
      return undefined;
    }
    const index = (id & INDEX_MASK) - 1;
    const chunk = this.#chunks[index >>> CHUNK_SHIFT] ?? this.#load(index >>> CHUNK_SHIFT);
    if (chunk === undefined) {
      return undefined;
    }
    const base = (index & CHUNK_MASK) << SLOTS_SHIFT;
    const parent = chunk[base]!;
    if (parent !== 0) {
      return parent === UNKNOWN ? undefined : false;
    }
    const firstChild = chunk[base + 1]!;
    return firstChild === 0 ? true : firstChild === UNKNOWN ? undefined : false;
  }

  /** First element child of `id`, null for none, undefined when native must answer. */
  firstElementChild(id: number): number | null | undefined {
    let child = this.read(id, LINK_FIRST_CHILD);
    while (child !== null) {
      if (child === undefined) {
        return undefined;
      }
      const flags = this.flags(child);
      if (flags === undefined) {
        return undefined;
      }
      if ((flags & FLAG_NODE_TYPE_MASK) === 1) {
        return child;
      }
      child = this.read(child, LINK_NEXT_SIBLING);
    }
    return null;
  }

  /** Last element child of `id`, null for none, undefined when native must answer. */
  lastElementChild(id: number): number | null | undefined {
    let child = this.read(id, LINK_LAST_CHILD);
    while (child !== null) {
      if (child === undefined) {
        return undefined;
      }
      const flags = this.flags(child);
      if (flags === undefined) {
        return undefined;
      }
      if ((flags & FLAG_NODE_TYPE_MASK) === 1) {
        return child;
      }
      child = this.read(child, LINK_PREVIOUS_SIBLING);
    }
    return null;
  }

  /** Next element sibling of `id`, null for none, undefined when native must answer. */
  nextElementSibling(id: number): number | null | undefined {
    let sibling = this.read(id, LINK_NEXT_SIBLING);
    while (sibling !== null) {
      if (sibling === undefined) {
        return undefined;
      }
      const flags = this.flags(sibling);
      if (flags === undefined) {
        return undefined;
      }
      if ((flags & FLAG_NODE_TYPE_MASK) === 1) {
        return sibling;
      }
      sibling = this.read(sibling, LINK_NEXT_SIBLING);
    }
    return null;
  }

  /** Previous element sibling of `id`, null for none, undefined when native must answer. */
  previousElementSibling(id: number): number | null | undefined {
    let sibling = this.read(id, LINK_PREVIOUS_SIBLING);
    while (sibling !== null) {
      if (sibling === undefined) {
        return undefined;
      }
      const flags = this.flags(sibling);
      if (flags === undefined) {
        return undefined;
      }
      if ((flags & FLAG_NODE_TYPE_MASK) === 1) {
        return sibling;
      }
      sibling = this.read(sibling, LINK_PREVIOUS_SIBLING);
    }
    return null;
  }

  /** Number of element children of `id`, or undefined when native must answer. */
  childElementCount(id: number): number | undefined {
    let count = 0;
    let child = this.read(id, LINK_FIRST_CHILD);
    while (child !== null) {
      if (child === undefined) {
        return undefined;
      }
      const flags = this.flags(child);
      if (flags === undefined) {
        return undefined;
      }
      if ((flags & FLAG_NODE_TYPE_MASK) === 1) {
        count++;
      }
      child = this.read(child, LINK_NEXT_SIBLING);
    }
    return count;
  }

  /** Element children of `id` in order, or undefined when native must answer. */
  elementChildIds(id: number): number[] | undefined {
    const ids: number[] = [];
    let child = this.read(id, LINK_FIRST_CHILD);
    while (child !== null) {
      if (child === undefined) {
        return undefined;
      }
      const flags = this.flags(child);
      if (flags === undefined) {
        return undefined;
      }
      if ((flags & FLAG_NODE_TYPE_MASK) === 1) {
        ids.push(child);
      }
      child = this.read(child, LINK_NEXT_SIBLING);
    }
    return ids;
  }

  #statusChunk(): Uint32Array | null {
    let status = this.#status;
    if (status === undefined) {
      status = this.#available ? (this.#native.statusChunk?.() ?? null) : null;
      this.#status = status;
    }
    return status;
  }

  mayHaveChecked(): boolean | undefined {
    const status = this.#statusChunk();
    return status === null ? undefined : status[STATUS_MAY_HAVE_CHECKED]! !== 0;
  }

  mayHaveEventHandlers(): boolean | undefined {
    const status = this.#statusChunk();
    return status === null ? undefined : status[STATUS_MAY_HAVE_EVENT_HANDLERS]! !== 0;
  }

  mayHaveDisabled(): boolean | undefined {
    const status = this.#statusChunk();
    return status === null ? undefined : status[STATUS_MAY_HAVE_DISABLED]! !== 0;
  }

  mayHaveFieldset(): boolean | undefined {
    const status = this.#statusChunk();
    return status === null ? undefined : status[STATUS_MAY_HAVE_FIELDSET]! !== 0;
  }

  sheetOwnerAttributes(): number | undefined {
    const status = this.#statusChunk();
    return status === null ? undefined : status[STATUS_SHEET_OWNER_ATTRIBUTES]!;
  }

  hasSheetOwners(): boolean | undefined {
    const status = this.#statusChunk();
    return status === null ? undefined : status[STATUS_HAS_SHEET_OWNERS]! !== 0;
  }

  sweepDue(): boolean | undefined {
    const status = this.#statusChunk();
    return status === null ? undefined : status[STATUS_SWEEP_DUE]! !== 0;
  }

  mayAnimate(): boolean | undefined {
    const status = this.#statusChunk();
    return status === null ? undefined : status[STATUS_MAY_ANIMATE]! !== 0;
  }

  sheetCapabilities(): number | undefined {
    const status = this.#statusChunk();
    return status === null ? undefined : status[STATUS_SHEET_CAPABILITIES]!;
  }

  mayHaveContentEditable(): boolean | undefined {
    const status = this.#statusChunk();
    return status === null || status.length <= STATUS_MAY_HAVE_CONTENTEDITABLE
      ? undefined
      : status[STATUS_MAY_HAVE_CONTENTEDITABLE]! !== 0;
  }

  sheetOwnerTreeEpoch(): number | undefined {
    const status = this.#statusChunk();
    return status === null || status.length <= STATUS_SHEET_OWNER_TREE_EPOCH
      ? undefined
      : status[STATUS_SHEET_OWNER_TREE_EPOCH]!;
  }

  mayHaveForm(): boolean | undefined {
    const status = this.#statusChunk();
    return status === null || status.length <= STATUS_MAY_HAVE_FORM
      ? undefined
      : status[STATUS_MAY_HAVE_FORM]! !== 0;
  }

  /**
   * The children of `id` in order, or undefined when native must answer. A short walk
   * here costs less than the array a native call builds (about 130 ns per element).
   */
  childIds(id: number): number[] | undefined {
    const ids: number[] = [];
    let child = this.read(id, LINK_FIRST_CHILD);
    while (child !== null) {
      if (child === undefined) {
        return undefined;
      }
      ids.push(child);
      child = this.read(child, LINK_NEXT_SIBLING);
    }
    return ids;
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
    const base = (index & CHUNK_MASK) << SLOTS_SHIFT;
    let next = chunk[base + LINK_PARENT]!;
    if (next === 0) {
      next = chunk[base + LINK_HOST]!;
    }
    return next === UNKNOWN ? undefined : next;
  }

  /**
   * `id` and its ancestors, from `id` up to its root, without crossing a shadow root's host;
   * undefined when native must answer (`ancestorPathIds`). A walk here costs a few
   * nanoseconds per ancestor against the array a native call builds.
   */
  ancestorIds(id: number): number[] | undefined {
    const ids = [id];
    let current: number | null | undefined = this.read(id, LINK_PARENT);
    while (current !== null) {
      if (current === undefined) {
        return undefined;
      }
      ids.push(current);
      current = this.read(current, LINK_PARENT);
    }
    return ids;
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
      const base = (index & CHUNK_MASK) << SLOTS_SHIFT;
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

  /**
   * Whether `ancestor` is `id` or one of its ancestors, crossing shadow roots to their
   * hosts, as `hostIncludingContains`; undefined when native must answer. Like
   * `isConnected`, it walks at most `MAX_CONNECTED_WALK` ancestors.
   */
  isHostIncludingInclusiveAncestor(ancestor: number, id: number): boolean | undefined {
    return this.#isInclusiveAncestor(ancestor, id, true);
  }

  /**
   * Notes that script holds a template element: its contents are a fragment whose host is
   * the template, which the mirror doesn't record. From then on a host-including walk that
   * ends at a detached root leaves the answer to native, which crosses into the template,
   * so `template.content.appendChild(template)` throws instead of making a cycle.
   */
  noteTemplateContents(): void {
    this.#templateContents = true;
  }

  /** Only a held template can have exposed its contents to script. */
  mayHaveTemplateContents(): boolean {
    return this.#templateContents;
  }

  /**
   * Whether `id` has no children and no template contents: the mirror records no first
   * child, and script holds no template element (only a held one can be the node asked
   * about). The caller rules out a shadow root. False when the mirror can't tell.
   */
  isChildlessOutsideTemplates(id: number): boolean {
    return !this.#templateContents && this.read(id, LINK_FIRST_CHILD) === null;
  }

  /** Whether `ancestor` is `id` or one of its ancestors; undefined when native must answer. */
  isInclusiveAncestor(ancestor: number, id: number): boolean | undefined {
    return this.#isInclusiveAncestor(ancestor, id, false);
  }

  #isInclusiveAncestor(ancestor: number, id: number, crossHosts: boolean): boolean | undefined {
    const chunks = this.#chunks;
    let current = id;
    for (let depth = 0; depth < MAX_CONNECTED_WALK; depth++) {
      if (current === ancestor) {
        return true;
      }
      if (current > MAX_MIRRORED_ID) {
        return undefined;
      }
      const index = (current & INDEX_MASK) - 1;
      const chunk = chunks[index >>> CHUNK_SHIFT] ?? this.#load(index >>> CHUNK_SHIFT);
      if (chunk === undefined) {
        return undefined;
      }
      const base = (index & CHUNK_MASK) << SLOTS_SHIFT;
      let next = chunk[base + LINK_PARENT]!;
      if (next === 0 && crossHosts) {
        next = chunk[base + LINK_HOST]!;
        if (next === 0 && this.#templateContents && current !== this.#documentNodeId) {
          return undefined;
        }
      }
      if (next === 0) {
        return false;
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
    checkChunkLength(array, HELD_CHUNK_WORDS, "held");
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
    checkChunkLength(array, MIRROR_CHUNK_WORDS, "link");
    while (this.#chunks.length < chunk) {
      this.#chunks.push(undefined);
    }
    this.#chunks[chunk] = array;
    return array;
  }
}

/**
 * Throws when a chunk's length isn't the one this runtime reads. A binding from another commit
 * can size chunks differently (266deb57 went from 1024 to 256 nodes), and the runtime would then
 * read links and write held marks at the wrong nodes without any error (t851). Runs once per
 * loaded chunk, not per read.
 */
function checkChunkLength(array: Uint32Array, expected: number, kind: string): void {
  if (array.length !== expected) {
    throw new Error(
      `native-dom: @native-dom/runtime and its @native-dom/native-core binding don't match: ` +
        `a ${kind} chunk has ${array.length} words where this runtime reads ${expected}. ` +
        `Install the runtime and native-core built from the same commit.`
    );
  }
}
