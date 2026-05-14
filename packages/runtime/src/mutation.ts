import { recordOperation, runtimeStats } from "./stats.js";
import type { Document, Node } from "./index.js";

export type MutationRecordType = "attributes" | "characterData" | "childList";

export interface MutationObserverInit {
  attributes?: boolean;
  attributeFilter?: string[];
  attributeOldValue?: boolean;
  characterData?: boolean;
  characterDataOldValue?: boolean;
  childList?: boolean;
  subtree?: boolean;
}

export class MutationRecord {
  readonly type: MutationRecordType;
  readonly target: Node;
  readonly addedNodes: readonly Node[];
  readonly removedNodes: readonly Node[];
  readonly attributeName: string | null;
  readonly attributeNamespace: string | null;
  readonly oldValue: string | null;
  readonly previousSibling: Node | null;
  readonly nextSibling: Node | null;

  constructor(init: {
    type: MutationRecordType;
    target: Node;
    addedNodes: readonly Node[];
    removedNodes: readonly Node[];
    attributeName: string | null;
    attributeNamespace?: string | null;
    oldValue: string | null;
    previousSibling?: Node | null;
    nextSibling?: Node | null;
  }) {
    this.type = init.type;
    this.target = init.target;
    this.addedNodes = init.addedNodes;
    this.removedNodes = init.removedNodes;
    this.attributeName = init.attributeName;
    this.attributeNamespace = init.attributeNamespace ?? null;
    this.oldValue = init.oldValue;
    this.previousSibling = init.previousSibling ?? null;
    this.nextSibling = init.nextSibling ?? null;
  }
}

type MutationCallback = (records: MutationRecord[], observer: MutationObserver) => void;
type MutationAncestryMatcher = (target: Node) => boolean;

const mutationObservers = new Set<MutationObserver>();
let hasActiveMutationObservers = false;

export function hasMutationObservers(): boolean {
  if (runtimeStats.enabled) {
    recordOperation("observerChecks");
  }
  return hasActiveMutationObservers;
}

export class MutationObserver {
  readonly #callback: MutationCallback;
  readonly #observed = new Map<Node, MutationObserverInit>();
  #records: MutationRecord[] = [];
  #scheduled = false;

  constructor(callback: MutationCallback) {
    this.#callback = callback;
  }

  observe(target: Node, options?: MutationObserverInit): void {
    if (!target) {
      throw new TypeError(
        "Failed to execute 'observe' on 'MutationObserver': The first parameter \"target\" should be of type \"Node\"."
      );
    }
    this.#observed.set(target, normalizeMutationObserverOptions(options));
    mutationObservers.add(this);
    hasActiveMutationObservers = true;
  }

  disconnect(): void {
    this.#observed.clear();
    this.#records = [];
    mutationObservers.delete(this);
    hasActiveMutationObservers = mutationObservers.size > 0;
  }

  takeRecords(): MutationRecord[] {
    const records = this.#records;
    this.#records = [];
    return records;
  }

  _enqueue(record: MutationRecord, ancestryMatcher?: MutationAncestryMatcher): void {
    const matched = this.#matchingOptions(record, ancestryMatcher);
    if (!matched) {
      return;
    }

    this.#records.push(
      new MutationRecord({
        ...record,
        oldValue:
          (record.type === "attributes" && matched.attributeOldValue) ||
          (record.type === "characterData" && matched.characterDataOldValue)
            ? record.oldValue
            : null
      })
    );

    if (!this.#scheduled) {
      this.#scheduled = true;
      queueMicrotask(() => {
        this.#scheduled = false;
        const records = this.takeRecords();
        if (records.length > 0) {
          this.#callback(records, this);
        }
      });
    }
  }

  #matchingOptions(
    record: MutationRecord,
    ancestryMatcher?: MutationAncestryMatcher
  ): MutationObserverInit | null {
    for (const [target, options] of this.#observed) {
      if (
        record.target !== target &&
        !(options.subtree && (ancestryMatcher?.(target) ?? target.contains(record.target)))
      ) {
        continue;
      }
      if (record.type === "childList" && options.childList) {
        return options;
      }
      if (record.type === "attributes" && options.attributes) {
        if (
          options.attributeFilter &&
          (!record.attributeName || !options.attributeFilter.includes(record.attributeName))
        ) {
          continue;
        }
        return options;
      }
      if (record.type === "characterData" && options.characterData) {
        return options;
      }
    }
    return null;
  }

  _disconnectIfObservingDocument(document: Document): void {
    for (const target of this.#observed.keys()) {
      if (target === document || target.ownerDocument === document) {
        this.disconnect();
        return;
      }
    }
  }
}

export function disconnectMutationObserversForDocument(document: Document): void {
  for (const observer of mutationObservers) {
    observer._disconnectIfObservingDocument(document);
  }
}

function normalizeMutationObserverOptions(options?: MutationObserverInit): MutationObserverInit {
  if (!options) {
    throw new TypeError(
      "Failed to execute 'observe' on 'MutationObserver': The options object must set at least one of 'attributes', 'characterData', or 'childList' to true."
    );
  }

  if (options.attributeOldValue && options.attributes === false) {
    throw new TypeError(
      "Failed to execute 'observe' on 'MutationObserver': The options object may only set 'attributeOldValue' to true when 'attributes' is true or not present."
    );
  }
  if (options.attributeFilter && options.attributes === false) {
    throw new TypeError(
      "Failed to execute 'observe' on 'MutationObserver': The options object may only set 'attributeFilter' when 'attributes' is true or not present."
    );
  }
  if (options.characterDataOldValue && options.characterData === false) {
    throw new TypeError(
      "Failed to execute 'observe' on 'MutationObserver': The options object may only set 'characterDataOldValue' to true when 'characterData' is true or not present."
    );
  }

  const normalized: MutationObserverInit = {
    ...options,
    attributes:
      options.attributes ??
      (options.attributeOldValue || options.attributeFilter ? true : undefined),
    characterData: options.characterData ?? (options.characterDataOldValue ? true : undefined),
    attributeFilter: options.attributeFilter?.map((name) => name.toLowerCase())
  };

  if (!normalized.childList && !normalized.attributes && !normalized.characterData) {
    throw new TypeError(
      "Failed to execute 'observe' on 'MutationObserver': The options object must set at least one of 'attributes', 'characterData', or 'childList' to true."
    );
  }

  return normalized;
}

export function notifyMutation(record: {
  type: MutationRecordType;
  target: Node;
  addedNodes: readonly Node[];
  removedNodes: readonly Node[];
  attributeName: string | null;
  oldValue: string | null;
  previousSibling?: Node | null;
  nextSibling?: Node | null;
}): void {
  if (mutationObservers.size === 0) {
    return;
  }
  const mutationRecord = new MutationRecord(record);
  const ancestryMatcher = createMutationAncestryMatcher(record.target);
  for (const observer of mutationObservers) {
    observer._enqueue(mutationRecord, ancestryMatcher);
  }
}

function createMutationAncestryMatcher(target: Node): MutationAncestryMatcher {
  let ancestorIds: Set<number> | null = null;
  let canUseNativePath = true;

  return (candidate: Node) => {
    if (candidate === target) {
      return true;
    }
    if (!canUseNativePath) {
      return candidate.contains(target);
    }
    if (!ancestorIds) {
      const document = nativeDocumentForMutationTarget(target);
      if (!document) {
        canUseNativePath = false;
        return candidate.contains(target);
      }
      try {
        ancestorIds = new Set(document._native.ancestorPathIds(target._nativeId));
      } catch {
        canUseNativePath = false;
        return candidate.contains(target);
      }
    }
    return ancestorIds.has(candidate._nativeId);
  };
}

function nativeDocumentForMutationTarget(target: Node): Document | null {
  return target.ownerDocument ?? (hasNativeDocument(target) ? target : null);
}

function hasNativeDocument(target: Node): target is Document {
  return "_native" in target;
}
