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
// Every node passed to observe(), never cleared. A node without a parent has no ancestors,
// so (with no transient registered observers) only an observer of the node itself sees
// its mutations.
const directlyObservedNodes = new WeakSet<Node>();

/**
 * Whether a mutation of `node`, while it has no parent, may be recorded: some observer is
 * active and `node` was itself passed to observe().
 */
export function mayObserveParentlessNode(node: Node): boolean {
  return hasActiveMutationObservers && directlyObservedNodes.has(node);
}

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
    directlyObservedNodes.add(target);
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

    const keepsOldValue =
      (record.type === "attributes" && matched.attributeOldValue) ||
      (record.type === "characterData" && matched.characterDataOldValue);
    this._push(copyRecord(record, keepsOldValue ? record.oldValue : null));
  }

  /** Queues a record for this observer's next callback. */
  _push(record: MutationRecord): void {
    this.#records.push(record);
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

  /** The registration that an attribute change on `target` would match. */
  _attributeOptions(
    target: Node,
    attributeName: string,
    ancestryMatcher: MutationAncestryMatcher
  ): MutationObserverInit | null {
    return this.#matchingOptions({ type: "attributes", target, attributeName }, ancestryMatcher);
  }

  #matchingOptions(
    record: Pick<MutationRecord, "type" | "target" | "attributeName">,
    ancestryMatcher?: MutationAncestryMatcher
  ): MutationObserverInit | null {
    for (const [target, options] of this.#observed) {
      // Check the options first: the ancestry check can cost a native call.
      const type = record.type;
      if (type === "childList") {
        if (!options.childList) {
          continue;
        }
      } else if (type === "attributes") {
        if (
          !options.attributes ||
          (options.attributeFilter &&
            (!record.attributeName || !options.attributeFilter.includes(record.attributeName)))
        ) {
          continue;
        }
      } else if (type !== "characterData" || !options.characterData) {
        continue;
      }
      if (
        record.target === target ||
        (options.subtree && (ancestryMatcher?.(target) ?? target.contains(record.target)))
      ) {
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
    // As in the DOM standard, a present attributeOldValue or attributeFilter (even false)
    // turns on attributes, and a present characterDataOldValue turns on characterData.
    attributes:
      options.attributes ??
      (options.attributeOldValue !== undefined || options.attributeFilter !== undefined
        ? true
        : undefined),
    characterData:
      options.characterData ?? (options.characterDataOldValue !== undefined ? true : undefined),
    attributeFilter: options.attributeFilter?.map((name) => name.toLowerCase())
  };

  if (!normalized.childList && !normalized.attributes && !normalized.characterData) {
    throw new TypeError(
      "Failed to execute 'observe' on 'MutationObserver': The options object must set at least one of 'attributes', 'characterData', or 'childList' to true."
    );
  }

  return normalized;
}

/** A record of its own for one observer, as each observer gets per the DOM. */
function copyRecord(record: MutationRecord, oldValue: string | null): MutationRecord {
  return new MutationRecord({
    type: record.type,
    target: record.target,
    addedNodes: record.addedNodes,
    removedNodes: record.removedNodes,
    attributeName: record.attributeName,
    attributeNamespace: record.attributeNamespace,
    oldValue,
    previousSibling: record.previousSibling,
    nextSibling: record.nextSibling
  });
}

/**
 * The observers an attribute change would notify, found before the change so
 * that the old value is read only when one of them asks for it.
 */
export interface AttributeMutationPlan {
  readonly observers: MutationObserver[];
  readonly keepsOldValue: boolean[];
  readonly needsOldValue: boolean;
}

/** Plans the records for changing attribute `attributeName` on `target`, or null if none. */
export function planAttributeMutation(
  target: Node,
  attributeName: string
): AttributeMutationPlan | null {
  if (mutationObservers.size === 0) {
    return null;
  }
  const ancestryMatcher = createMutationAncestryMatcher(target);
  let observers: MutationObserver[] | null = null;
  let keepsOldValue: boolean[] = [];
  let needsOldValue = false;
  for (const observer of mutationObservers) {
    const options = observer._attributeOptions(target, attributeName, ancestryMatcher);
    if (!options) {
      continue;
    }
    if (!observers) {
      observers = [];
      keepsOldValue = [];
    }
    observers.push(observer);
    const keeps = Boolean(options.attributeOldValue);
    keepsOldValue.push(keeps);
    needsOldValue ||= keeps;
  }
  return observers ? { observers, keepsOldValue, needsOldValue } : null;
}

/** Queues the planned attribute records, in observer order. */
export function deliverAttributeMutation(
  plan: AttributeMutationPlan,
  target: Node,
  attributeName: string,
  oldValue: string | null
): void {
  for (let index = 0; index < plan.observers.length; index++) {
    plan.observers[index]._push(
      new MutationRecord({
        type: "attributes",
        target,
        addedNodes: [],
        removedNodes: [],
        attributeName,
        oldValue: plan.keepsOldValue[index] ? oldValue : null
      })
    );
  }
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
      if ((candidate.ownerDocument ?? candidate) === document) {
        // A short walk over the link mirror costs less than the native ancestor list.
        const linked = document._links.isInclusiveAncestor(candidate._nativeId, target._nativeId);
        if (linked !== undefined) {
          return linked;
        }
      }
      try {
        ancestorIds = ancestorIdSetFor(document, target);
      } catch {
        canUseNativePath = false;
        return candidate.contains(target);
      }
    }
    return ancestorIds.has(candidate._nativeId);
  };
}

// Mutation records for the same target, such as a run of attribute writes,
// share one ancestor set until the tree changes.
const ancestorIdSets = new WeakMap<Node, { version: number; ids: Set<number> }>();

function ancestorIdSetFor(document: Document, target: Node): Set<number> {
  const version = document._treeVersion();
  const cached = ancestorIdSets.get(target);
  if (cached?.version === version) {
    return cached.ids;
  }
  const ids = new Set(document._native.ancestorPathIds(target._nativeId));
  ancestorIdSets.set(target, { version, ids });
  return ids;
}

function nativeDocumentForMutationTarget(target: Node): Document | null {
  return target.ownerDocument ?? (hasNativeDocument(target) ? target : null);
}

function hasNativeDocument(target: Node): target is Document {
  return "_native" in target;
}
