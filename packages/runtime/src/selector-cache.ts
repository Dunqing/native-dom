import type { NodeId } from "./index.js";

/**
 * Results of selectors evaluated against single nodes, valid for one mutation version. Entries
 * are keyed by selector and then by node id, so a lookup builds no string key and an entry
 * allocates no record. Storing a result for a newer version drops every older entry.
 */
export class SelectorResultCache<T> {
  #version = -1;
  readonly #bySelector = new Map<string, Map<NodeId, T>>();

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
