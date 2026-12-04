import type { NodeId } from "./node-id.js";

/**
 * Results of selectors evaluated against single nodes, valid for one mutation version. Entries
 * are keyed by selector and then by node id, so a lookup builds no string key and an entry
 * allocates no record. Storing a result for a newer version drops every older entry, and a
 * new selector past `maxSelectors` drops the others, as a read-only phase can try many.
 */
export class SelectorResultCache<T> {
  #version = -1;
  readonly #bySelector = new Map<string, Map<NodeId, T>>();
  readonly #maxSelectors: number;

  constructor(maxSelectors: number) {
    this.#maxSelectors = maxSelectors;
  }

  /** The result stored for `selector` and `id` at `version`, or undefined. */
  get(version: number, selector: string, id: NodeId): T | undefined {
    return version === this.#version ? this.#bySelector.get(selector)?.get(id) : undefined;
  }

  set(version: number, selector: string, id: NodeId, result: T): void {
    if (version !== this.#version) {
      this.#version = version;
      this.#bySelector.clear();
    }
    let byId = this.#bySelector.get(selector);
    if (!byId) {
      if (this.#bySelector.size >= this.#maxSelectors) {
        this.#bySelector.clear();
      }
      byId = new Map();
      this.#bySelector.set(selector, byId);
    }
    byId.set(id, result);
  }

  clear(): void {
    this.#version = -1;
    this.#bySelector.clear();
  }
}

const MATCH_SLOTS = 2048;

/**
 * Results of `matches()`, valid for one mutation version, in a fixed table indexed by the
 * compiled selector's handle and the node id. A lookup or store allocates nothing, and a new
 * version invalidates every slot by bumping a generation instead of rebuilding maps:
 * testing-library's role queries match each element against about a hundred selectors, so
 * most results are stored once and never read, and the per-selector maps of
 * `SelectorResultCache` cost as much as the native match. A collision overwrites the older
 * result. Each slot keeps its selector, since an evicted selector's handle can be reused.
 */
export class SelectorMatchCache {
  #version = -1;
  #generation = 0;
  #stamps: Uint32Array | null = null;
  #ids: Float64Array | null = null;
  #selectors: string[] = [];
  #results: Uint8Array | null = null;

  /** The result stored for `selector` (compiled to `handle`) and `id` at `version`, or undefined. */
  get(version: number, handle: number, selector: string, id: NodeId): boolean | undefined {
    const stamps = this.#stamps;
    if (version !== this.#version || stamps === null) {
      return undefined;
    }
    const slot = matchSlot(handle, id);
    return stamps[slot] === this.#generation &&
      this.#ids![slot] === id &&
      this.#selectors[slot] === selector
      ? this.#results![slot] === 1
      : undefined;
  }

  set(version: number, handle: number, selector: string, id: NodeId, result: boolean): void {
    let stamps = this.#stamps;
    if (stamps === null) {
      // Allocated on first use: most documents never call matches().
      stamps = this.#stamps = new Uint32Array(MATCH_SLOTS);
      this.#ids = new Float64Array(MATCH_SLOTS);
      this.#selectors = Array.from({ length: MATCH_SLOTS }, () => "");
      this.#results = new Uint8Array(MATCH_SLOTS);
    }
    if (version !== this.#version) {
      this.#version = version;
      if (++this.#generation === 0xffffffff) {
        stamps.fill(0);
        this.#generation = 1;
      }
    }
    const slot = matchSlot(handle, id);
    stamps[slot] = this.#generation;
    this.#ids![slot] = id;
    this.#selectors[slot] = selector;
    this.#results![slot] = result ? 1 : 0;
  }

  clear(): void {
    this.#version = -1;
  }
}

function matchSlot(handle: number, id: NodeId): number {
  return (Math.imul(handle, 0x9e3779b1) ^ id) & (MATCH_SLOTS - 1);
}
