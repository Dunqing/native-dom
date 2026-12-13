import { reportException } from "./events/event.js";
import { recordOperation, runtimeStats } from "./stats.js";
import { LINK_PARENT } from "./tree-links.js";
import type { Document, Node } from "./index.js";
import { documentOf, NODE_DOCUMENT, NODE_ID } from "./internal-symbols.js";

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

/** Options as observe() normalized them: every flag present, the filter as given. */
interface RegistrationOptions {
  readonly childList: boolean;
  readonly attributes: boolean;
  readonly characterData: boolean;
  readonly subtree: boolean;
  readonly attributeOldValue: boolean;
  readonly characterDataOldValue: boolean;
  readonly attributeFilter: readonly string[] | null;
}

/** A registered observer (DOM): an observer and its options, on one node. */
export interface Registration {
  readonly observer: MutationObserver;
  options: RegistrationOptions;
}

/** A node's registered observer list, and the weak reference its document lists it by. */
export interface NodeRegistrations {
  readonly ref: WeakRef<Node>;
  readonly list: Registration[];
  /** The node's native id, its key in its document's list. */
  id: number;
}

// Registrations live with the node they observe, as the DOM's registered observer lists do:
// the node keeps its observers alive, an observer holds its nodes only weakly, and a dropped
// node takes its observers with it. Each document lists its registered nodes (weakly, by
// native id) in `_mutationObservedNodes`, which is null while it has none: that is the check
// every mutation path makes, so observers of one document cost another nothing.
//
// A transient registered observer, which a node removed from an observed subtree gets until
// the next delivery, is kept as the registration it copies, under the node's native id in
// its document's `_mutationTransients`; the observer holds the node strongly until then, as
// Chromium does, so a removal costs no weak reference.
const registrationsByNode = new WeakMap<Node, NodeRegistrations>();

/** Whether a mutation of a node of `document` may queue a record for some observer. */
export function hasMutationObservers(document: Document): boolean {
  if (runtimeStats.enabled) {
    recordOperation("observerChecks");
  }
  return document._mutationObservedNodes !== null || document._mutationTransients !== null;
}

/** Whether an attribute mutation of a node of `document` may queue a record for some observer. */
export function hasAttributeMutationObservers(document: Document): boolean {
  if (runtimeStats.enabled) {
    recordOperation("observerChecks");
  }
  if (document._mutationObservedNodes === null && document._mutationTransients === null) {
    return false;
  }
  let mask = document._mutationMask;
  if (mask === -1) {
    mask = computeMutationMask(document);
  }
  return (mask & MASK_ATTRIBUTES) !== 0;
}

/**
 * Whether a mutation of `node`, while it has no parent, may be recorded: a node without
 * ancestors is seen only by its own registrations, transient ones included.
 */
export function mayObserveParentlessNode(node: Node): boolean {
  return (
    registrationsByNode.has(node) ||
    documentOf(node)._mutationTransients?.has(node._nativeId) === true
  );
}

function addRegistration(node: Node, registration: Registration): WeakRef<Node> {
  const document = documentOf(node);
  let entry = registrationsByNode.get(node);
  if (entry === undefined) {
    entry = { ref: new WeakRef(node), list: [], id: node._nativeId };
    registrationsByNode.set(node, entry);
    listObservedNode(document, node._nativeId, entry);
  }
  entry.list.push(registration);
  document._mutationMask = -1;
  return entry.ref;
}

// The size past which a document's list is pruned of collected nodes again, per document.
const prunedAt = new WeakMap<Document, number>();
// The first size at which a list of weakly held nodes is pruned.
const PRUNE_MIN = 64;

function listObservedNode(document: Document, id: number, entry: NodeRegistrations): void {
  // Only the weak reference: an entry must not keep the node's observers alive.
  const observed = (document._mutationObservedNodes ??= new Map());
  entry.id = id;
  observed.set(id, entry.ref);
  // Matching by ancestors never visits most entries, so drop collected nodes as it grows.
  if (observed.size > (prunedAt.get(document) ?? PRUNE_MIN)) {
    for (const [key, ref] of observed) {
      if (ref.deref() === undefined) {
        observed.delete(key);
      }
    }
    prunedAt.set(document, Math.max(PRUNE_MIN, observed.size * 2));
  }
}

/** Removes `observer`'s registrations of `node`. */
function removeObserverRegistrations(node: Node, observer: MutationObserver): void {
  const entry = registrationsByNode.get(node);
  if (entry === undefined) {
    return;
  }
  const list = entry.list;
  for (let index = list.length - 1; index >= 0; index--) {
    if (list[index].observer === observer) {
      list.splice(index, 1);
    }
  }
  if (list.length === 0) {
    registrationsByNode.delete(node);
    unlistObservedNode(documentOf(node), entry.id);
  } else {
    documentOf(node)._mutationMask = -1;
  }
}

function unlistObservedNode(document: Document, id: number): void {
  const observed = document._mutationObservedNodes;
  if (observed === null) {
    return;
  }
  observed.delete(id);
  if (observed.size === 0) {
    document._mutationObservedNodes = null;
  }
  document._mutationMask = -1;
}

/**
 * Moves `node`'s registrations to the list of `to`, the document adopting it, where its
 * native id becomes `id`. Called before the wrapper takes the new id.
 */
export function adoptMutationRegistrations(
  node: Node,
  from: Document,
  to: Document,
  id: number
): void {
  if (from === to) {
    return;
  }
  const entry = registrationsByNode.get(node);
  if (entry !== undefined) {
    unlistObservedNode(from, entry.id);
    listObservedNode(to, id, entry);
  }
  const sources = from._mutationTransients?.get(node._nativeId);
  if (sources !== undefined) {
    deleteTransients(from, node._nativeId);
    (to._mutationTransients ??= new Map()).set(id, sources);
    to._mutationMask = -1;
  }
  from._mutationMask = -1;
  to._mutationMask = -1;
}

function deleteTransients(document: Document, id: number): void {
  const transients = document._mutationTransients!;
  transients.delete(id);
  if (transients.size === 0) {
    document._mutationTransients = null;
  }
  document._mutationMask = -1;
}

// Observers with records to deliver, in creation order, and whether a microtask will deliver
// them: one checkpoint delivers every observer, as Chromium's DeliverMutations does (the DOM
// Standard orders them by when they got their first record instead).
let pendingObservers: MutationObserver[] = [];
let deliveryQueued = false;
let observersCreated = 0;
// The DOM Standard's signal slots: per document with signaled slots, a step that takes them
// before the observers are called back and returns what fires their slotchange events after.
let slotChangeSteps: (() => (() => void) | null)[] = [];
// Records an operation holds back to queue in another order (see characterDataRecordsFirst).
let heldRecords: { observer: MutationObserver; record: MutationRecord }[] | null = null;

/**
 * Runs `operation` and queues the records it makes with its characterData records first,
 * as Chromium's splitText() queues the record for the shortened data before the one for
 * the inserted node (the DOM Standard inserts first). Chromium-specific.
 */
export function characterDataRecordsFirst(operation: () => void): void {
  const outer = heldRecords;
  const held: { observer: MutationObserver; record: MutationRecord }[] = [];
  heldRecords = held;
  try {
    operation();
  } finally {
    heldRecords = outer;
    for (const { observer, record } of held) {
      if (record.type === "characterData") {
        observer._push(record);
      }
    }
    for (const { observer, record } of held) {
      if (record.type !== "characterData") {
        observer._push(record);
      }
    }
  }
}

export class MutationObserver {
  readonly #callback: MutationCallback;
  readonly #order = ++observersCreated;
  // The nodes this observer has registrations on, held weakly (the DOM's node list). Only
  // disconnect() reads it, so it's pruned of collected nodes as it grows (see #pruneNodes).
  readonly #nodes = new Set<WeakRef<Node>>();
  #nodesPrunedAt = PRUNE_MIN;
  // The nodes it has transient registrations on, until its next delivery.
  #transientNodes: Node[] = [];
  #records: MutationRecord[] = [];
  #pending = false;

  constructor(callback: MutationCallback) {
    if (typeof callback !== "function") {
      throw new TypeError(
        "Failed to construct 'MutationObserver': parameter 1 is not of type 'Function'."
      );
    }
    this.#callback = callback;
  }

  observe(target: Node, options?: MutationObserverInit): void {
    const isNode = typeof target === "object" && target !== null && NODE_DOCUMENT in target;
    // An Attr (not a Node subclass here) is observable but never a record's target.
    if (!isNode && (target as { nodeType?: unknown } | null)?.nodeType !== 2) {
      throw new TypeError(
        "Failed to execute 'observe' on 'MutationObserver': parameter 1 is not of type 'Node'."
      );
    }
    const normalized = normalizeMutationObserverOptions(options);
    if (!isNode) {
      return;
    }
    let existing: Registration | undefined;
    for (const registration of registrationsByNode.get(target)?.list ?? []) {
      if (registration.observer === this) {
        existing = registration;
        break;
      }
    }
    if (existing !== undefined) {
      if (this.#transientNodes.length > 0) {
        this.#removeTransients(existing);
      }
      existing.options = normalized;
      documentOf(target)._mutationMask = -1;
      return;
    }
    const nodes = this.#nodes;
    nodes.add(addRegistration(target, { observer: this, options: normalized }));
    if (nodes.size > this.#nodesPrunedAt) {
      this.#pruneNodes();
    }
  }

  /**
   * Drops the collected nodes from #nodes. An observer that observes many short-lived nodes
   * and is never disconnected would otherwise keep a reference for each, where Chromium's
   * weak set lets GC clear them; pruning again only once the set doubles keeps it linear.
   */
  #pruneNodes(): void {
    const nodes = this.#nodes;
    for (const ref of nodes) {
      if (ref.deref() === undefined) {
        nodes.delete(ref);
      }
    }
    this.#nodesPrunedAt = Math.max(PRUNE_MIN, nodes.size * 2);
  }

  disconnect(): void {
    for (const ref of this.#nodes) {
      const node = ref.deref();
      if (node !== undefined) {
        removeObserverRegistrations(node, this);
      }
    }
    this.#nodes.clear();
    this.#removeTransients();
    this.#records = [];
  }

  takeRecords(): MutationRecord[] {
    const records = this.#records;
    this.#records = [];
    return records;
  }

  /** @internal Adds a transient registered observer to `node`, copied from `source`. */
  _addTransient(node: Node, source: Registration): void {
    const document = documentOf(node);
    const transients = (document._mutationTransients ??= new Map());
    const id = node._nativeId;
    const sources = transients.get(id);
    if (sources === undefined) {
      transients.set(id, [source]);
    } else if (sources.includes(source)) {
      // One per node and source, as Chromium keeps them: a node removed again and again
      // before a checkpoint doesn't pile them up.
      return;
    } else {
      sources.push(source);
    }
    this.#transientNodes.push(node);
    document._mutationMask = -1;
    // Pending even without a record, so the next checkpoint removes the registration, as
    // Chromium's SetHasTransientRegistration() does.
    this.#activate();
  }

  /**
   * Removes this observer's transient registrations, or only those copied from `source`
   * (observe() again on a registered node).
   */
  #removeTransients(source?: Registration): void {
    const nodes = this.#transientNodes;
    if (nodes.length === 0) {
      return;
    }
    let kept: Node[] | null = null;
    for (const node of nodes) {
      const document = documentOf(node);
      const id = node._nativeId;
      const sources = document._mutationTransients?.get(id);
      if (sources === undefined) {
        continue;
      }
      let remaining = false;
      for (let index = sources.length - 1; index >= 0; index--) {
        const registration = sources[index];
        if (registration.observer !== this) {
          continue;
        }
        if (source === undefined || registration === source) {
          sources.splice(index, 1);
        } else {
          remaining = true;
        }
      }
      if (sources.length === 0) {
        deleteTransients(document, id);
      } else {
        document._mutationMask = -1;
      }
      if (remaining) {
        (kept ??= []).push(node);
      }
    }
    this.#transientNodes = kept ?? [];
  }

  /** @internal Queues a record for this observer's next callback. */
  _push(record: MutationRecord): void {
    if (heldRecords !== null) {
      heldRecords.push({ observer: this, record });
      return;
    }
    this.#records.push(record);
    this.#activate();
  }

  /** Puts this observer on the pending list, for the next checkpoint to deliver. */
  #activate(): void {
    if (this.#pending) {
      return;
    }
    this.#pending = true;
    // Kept in creation order; new observers usually come last.
    let index = pendingObservers.length;
    while (index > 0 && pendingObservers[index - 1].#order > this.#order) {
      index--;
    }
    pendingObservers.splice(index, 0, this);
    queueDelivery();
  }

  /** @internal Leaves the pending list, which a delivery just took. */
  _unpend(): void {
    this.#pending = false;
  }

  /** @internal The DOM's notify mutation observers steps for this observer. */
  _deliver(): void {
    const records = this.#records;
    this.#records = [];
    this.#removeTransients();
    if (records.length === 0) {
      return;
    }
    try {
      this.#callback(records, this);
    } catch (error) {
      reportCallbackError(records[0].target, error);
    }
  }
}

/**
 * Queues a mutation observer microtask that runs `take`, a document's signal slots step (see
 * slotChangeSteps), unless one is queued.
 */
export function queueSlotChangeSteps(take: () => (() => void) | null): void {
  slotChangeSteps.push(take);
  queueDelivery();
}

function queueDelivery(): void {
  if (!deliveryQueued) {
    deliveryQueued = true;
    queueMicrotask(notifyMutationObservers);
  }
}

function notifyMutationObservers(): void {
  deliveryQueued = false;
  const observers = pendingObservers;
  pendingObservers = [];
  // Slots signaled from here on, by the callbacks, fire at the next checkpoint.
  let fireSlotChanges: (() => void)[] | null = null;
  if (slotChangeSteps.length > 0) {
    const steps = slotChangeSteps;
    slotChangeSteps = [];
    for (const step of steps) {
      const fire = step();
      if (fire !== null) {
        (fireSlotChanges ??= []).push(fire);
      }
    }
  }
  // A record queued during a callback makes its observer pending again, for the next
  // checkpoint, even one still to be called back in this one.
  for (const observer of observers) {
    observer._unpend();
  }
  for (const observer of observers) {
    observer._deliver();
  }
  if (fireSlotChanges !== null) {
    for (const fire of fireSlotChanges) {
      fire();
    }
  }
}

/** Reports what a callback threw to its target's window, as Chromium does, and goes on. */
function reportCallbackError(target: Node, error: unknown): void {
  try {
    reportException(target, error);
  } catch (unreported) {
    // No window to report to (or the host rethrew): let the host see it after this checkpoint.
    queueMicrotask(() => {
      throw unreported;
    });
  }
}

/** Disconnects every observer with a registration on a node of `document`, as its window closes. */
export function disconnectMutationObserversForDocument(document: Document): void {
  const observers = new Set<MutationObserver>();
  for (const sources of document._mutationTransients?.values() ?? []) {
    for (const registration of sources) {
      observers.add(registration.observer);
    }
  }
  for (const ref of document._mutationObservedNodes?.values() ?? []) {
    const node = ref.deref();
    const list = (node && registrationsByNode.get(node)?.list) ?? [];
    for (const registration of list) {
      observers.add(registration.observer);
    }
  }
  for (const observer of observers) {
    observer.disconnect();
  }
}

function normalizeMutationObserverOptions(options?: MutationObserverInit): RegistrationOptions {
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

  // As in the DOM standard, a present attributeOldValue or attributeFilter (even false)
  // turns on attributes, and a present characterDataOldValue turns on characterData.
  const attributes = Boolean(
    options.attributes ??
    (options.attributeOldValue !== undefined || options.attributeFilter !== undefined)
  );
  const characterData = Boolean(
    options.characterData ?? options.characterDataOldValue !== undefined
  );
  const normalized: RegistrationOptions = {
    childList: Boolean(options.childList),
    attributes,
    characterData,
    subtree: Boolean(options.subtree),
    attributeOldValue: Boolean(options.attributeOldValue),
    characterDataOldValue: Boolean(options.characterDataOldValue),
    // Matched against local names as given: setAttribute() lowercases HTML names, not this.
    attributeFilter: options.attributeFilter?.map((name) => String(name)) ?? null
  };

  if (!normalized.childList && !normalized.attributes && !normalized.characterData) {
    throw new TypeError(
      "Failed to execute 'observe' on 'MutationObserver': The options object must set at least one of 'attributes', 'characterData', or 'childList' to true."
    );
  }

  return normalized;
}

// The observers one mutation interests and whether each wants the old value, in the order
// found. Matching runs no page code, so one pair of lists serves every mutation.
// They are filled by index up to their counts, not truncated, so matching allocates nothing,
// and cleared after use, so they keep no observer alive.
const interestedObservers: (MutationObserver | null)[] = [];
const interestedOldValue: boolean[] = [];
let interestedCount = 0;
// The subtree registrations above a removal, which its removed nodes get transient copies of.
const transientSources: (Registration | null)[] = [];
let transientCount = 0;

// With one registered node, matching checks it directly; with more, one walk up the target's
// ancestors finds them all, so transient registrations piling up on nodes removed before a
// checkpoint don't make each mutation cost more.
const SCAN_LIMIT = 1;
// The registration lists an ancestor walk found, and whether each is the target's own.
const walkedLists: (Registration[] | null)[] = [];
const walkedIsTarget: boolean[] = [];
let walkedCount = 0;

/**
 * The DOM's queue a mutation record steps up to building records: fills the interested
 * lists for a mutation of `type` on `target` and returns how many observers it interests.
 * With `removing`, also collects the subtree registrations of `target`'s inclusive
 * ancestors into `transientSources`.
 */
const MASK_CHILD_LIST = 1;
const MASK_ATTRIBUTES = 2;
const MASK_CHARACTER_DATA = 4;
const MASK_SUBTREE = 8;

function computeMutationMask(document: Document): number {
  let mask = 0;
  let singleId = -1;
  let singleRef: WeakRef<Node> | null = null;
  let singleSubtree = false;
  let liveObserved = 0;
  const observed = document._mutationObservedNodes;
  if (observed !== null) {
    for (const [id, ref] of observed) {
      const node = ref.deref();
      const list = node === undefined ? undefined : registrationsByNode.get(node)?.list;
      if (list === undefined) {
        observed.delete(id);
        continue;
      }
      liveObserved++;
      let nodeSubtree = false;
      for (let i = 0; i < list.length; i++) {
        const opts = list[i].options;
        if (opts.childList) mask |= MASK_CHILD_LIST;
        if (opts.attributes) mask |= MASK_ATTRIBUTES;
        if (opts.characterData) mask |= MASK_CHARACTER_DATA;
        if (opts.subtree) {
          mask |= MASK_SUBTREE;
          nodeSubtree = true;
        }
      }
      if (liveObserved === 1) {
        singleId = id;
        singleRef = ref;
        singleSubtree = nodeSubtree;
      }
    }
    if (observed.size === 0) {
      document._mutationObservedNodes = null;
    }
  }
  const transients = document._mutationTransients;
  if (transients !== null) {
    for (const sources of transients.values()) {
      for (let i = 0; i < sources.length; i++) {
        const opts = sources[i].options;
        if (opts.childList) mask |= MASK_CHILD_LIST;
        if (opts.attributes) mask |= MASK_ATTRIBUTES;
        if (opts.characterData) mask |= MASK_CHARACTER_DATA;
        if (opts.subtree) mask |= MASK_SUBTREE;
      }
    }
  }
  if (transients === null && liveObserved === 1) {
    document._mutationSingleId = singleId;
    document._mutationSingleRef = singleRef;
    document._mutationSingleSubtree = singleSubtree;
  } else {
    document._mutationSingleId = -1;
    document._mutationSingleRef = null;
    document._mutationSingleSubtree = false;
  }
  document._mutationMask = mask;
  return mask;
}

function collectInterestedObservers(
  target: Node,
  type: MutationRecordType,
  attributeName: string | null,
  attributeNamespace: string | null,
  removing: boolean
): number {
  interestedCount = 0;
  transientCount = 0;
  const document = documentOf(target);
  const observed = document._mutationObservedNodes;
  const transients = document._mutationTransients;
  if (observed === null && transients === null) {
    return 0;
  }
  let mask = document._mutationMask;
  if (mask === -1) {
    mask = computeMutationMask(document);
  }
  if (type === "attributes") {
    if ((mask & MASK_ATTRIBUTES) === 0) {
      return 0;
    }
  } else if (type === "childList") {
    if ((mask & (removing ? MASK_CHILD_LIST | MASK_SUBTREE : MASK_CHILD_LIST)) === 0) {
      return 0;
    }
  } else if ((mask & MASK_CHARACTER_DATA) === 0) {
    return 0;
  }
  if ((mask & MASK_SUBTREE) === 0) {
    const targetId = (target as unknown as { [NODE_ID]: number })[NODE_ID];
    const ref = observed?.get(targetId);
    if (ref !== undefined) {
      const node = ref.deref();
      const list = node === undefined ? undefined : registrationsByNode.get(node)?.list;
      if (list === undefined) {
        observed!.delete(targetId);
        if (observed!.size === 0) {
          document._mutationObservedNodes = null;
          document._mutationMask = 0;
          document._mutationSingleId = -1;
          document._mutationSingleRef = null;
          document._mutationSingleSubtree = false;
        }
      } else if (node === target) {
        considerRegistrations(list, true, type, attributeName, attributeNamespace, removing);
      }
    }
    return interestedCount;
  }
  const singleRef = transients === null ? document._mutationSingleRef : null;
  if (singleRef !== null) {
    const node = singleRef.deref();
    const list = node === undefined ? undefined : registrationsByNode.get(node)?.list;
    if (node === undefined || list === undefined) {
      observed?.delete(document._mutationSingleId);
      if (observed !== null && observed.size === 0) {
        document._mutationObservedNodes = null;
      }
      document._mutationMask = -1;
      document._mutationSingleId = -1;
      document._mutationSingleRef = null;
      document._mutationSingleSubtree = false;
      return 0;
    }
    if (node === target) {
      considerRegistrations(list, true, type, attributeName, attributeNamespace, removing);
    } else if (document._mutationSingleSubtree && isInclusiveAncestor(document, node, target)) {
      considerRegistrations(list, false, type, attributeName, attributeNamespace, removing);
    }
    return interestedCount;
  }
  if (
    (transients !== null || observed!.size > SCAN_LIMIT) &&
    walkAncestors(document, observed, transients, target)
  ) {
    for (let index = 0; index < walkedCount; index++) {
      const list = walkedLists[index]!;
      walkedLists[index] = null;
      considerRegistrations(
        list,
        walkedIsTarget[index],
        type,
        attributeName,
        attributeNamespace,
        removing
      );
    }
  } else {
    // One registered node and no transients, or no ancestor list: check each listed node.
    if (observed !== null) {
      for (const [id, ref] of observed) {
        const node = ref.deref();
        const list = node === undefined ? undefined : registrationsByNode.get(node)?.list;
        if (node === undefined || list === undefined) {
          // Collected with its registrations; drop it from the document's list.
          observed.delete(id);
          continue;
        }
        if (node === target) {
          considerRegistrations(list, true, type, attributeName, attributeNamespace, removing);
        } else if (hasSubtreeRegistration(list) && isInclusiveAncestor(document, node, target)) {
          considerRegistrations(list, false, type, attributeName, attributeNamespace, removing);
        }
      }
    }
    if (transients !== null) {
      // Transient registrations copy subtree ones, and their observers hold the nodes.
      for (const [id, sources] of transients) {
        const node = document._existingWrapper(id);
        if (node === undefined) {
          continue;
        }
        if (node === target || isInclusiveAncestor(document, node, target)) {
          considerRegistrations(
            sources,
            node === target,
            type,
            attributeName,
            attributeNamespace,
            removing
          );
        }
      }
    }
  }
  if (observed !== null && observed.size === 0) {
    document._mutationObservedNodes = null;
  }
  return interestedCount;
}

/** Clears the interested and transient lists after use. */
function releaseScratch(): void {
  for (let index = 0; index < interestedCount; index++) {
    interestedObservers[index] = null;
  }
  for (let index = 0; index < transientCount; index++) {
    transientSources[index] = null;
  }
  interestedCount = 0;
  transientCount = 0;
}

function hasSubtreeRegistration(list: Registration[]): boolean {
  for (let index = 0; index < list.length; index++) {
    if (list[index].options.subtree) {
      return true;
    }
  }
  return false;
}

/**
 * Collects the registration lists, transient ones included, on `target`'s inclusive
 * ancestors into `walkedLists`, reading parents from the link mirror or, where it can't
 * answer, the native ancestor list; false (and nothing collected) if neither can.
 */
function walkAncestors(
  document: Document,
  observed: Map<number, WeakRef<Node>> | null,
  transients: Map<number, Registration[]> | null,
  target: Node
): boolean {
  walkedCount = 0;
  const links = document._links;
  let id: number = target._nativeId;
  for (let isTarget = true; ; isTarget = false) {
    collectListsOf(observed, transients, id, isTarget);
    const parent = links.read(id, LINK_PARENT);
    if (parent === null) {
      return true;
    }
    if (parent === undefined) {
      break;
    }
    id = parent;
  }
  // The mirror ran out: start over from the native ancestor list.
  for (let index = 0; index < walkedCount; index++) {
    walkedLists[index] = null;
  }
  walkedCount = 0;
  let ancestors: Set<number>;
  try {
    ancestors = ancestorIdSetFor(document, target);
  } catch {
    return false;
  }
  const targetId = target._nativeId;
  collectListsOf(observed, transients, targetId, true);
  for (const ancestor of ancestors) {
    if (ancestor !== targetId) {
      collectListsOf(observed, transients, ancestor, false);
    }
  }
  return true;
}

function collectListsOf(
  observed: Map<number, WeakRef<Node>> | null,
  transients: Map<number, Registration[]> | null,
  id: number,
  isTarget: boolean
): void {
  const ref = observed?.get(id);
  if (ref !== undefined) {
    const node = ref.deref();
    const list = node === undefined ? undefined : registrationsByNode.get(node)?.list;
    if (list === undefined) {
      observed!.delete(id);
    } else {
      walkedLists[walkedCount] = list;
      walkedIsTarget[walkedCount++] = isTarget;
    }
  }
  const sources = transients?.get(id);
  if (sources !== undefined) {
    walkedLists[walkedCount] = sources;
    walkedIsTarget[walkedCount++] = isTarget;
  }
}

/** Adds the observers of `list`, on `target` itself or an ancestor, that want this record. */
function considerRegistrations(
  list: Registration[],
  isTarget: boolean,
  type: MutationRecordType,
  attributeName: string | null,
  attributeNamespace: string | null,
  removing: boolean
): void {
  for (let index = 0; index < list.length; index++) {
    const registration = list[index];
    const options = registration.options;
    if (!isTarget && !options.subtree) {
      continue;
    }
    if (removing && options.subtree) {
      transientSources[transientCount++] = registration;
    }
    let wantsOldValue: boolean;
    if (type === "childList") {
      if (!options.childList) {
        continue;
      }
      wantsOldValue = false;
    } else if (type === "attributes") {
      if (
        !options.attributes ||
        (options.attributeFilter !== null &&
          (attributeNamespace !== null ||
            attributeName === null ||
            !options.attributeFilter.includes(attributeName)))
      ) {
        continue;
      }
      wantsOldValue = options.attributeOldValue;
    } else {
      if (!options.characterData) {
        continue;
      }
      wantsOldValue = options.characterDataOldValue;
    }
    const observer = registration.observer;
    let at = 0;
    while (at < interestedCount && interestedObservers[at] !== observer) {
      at++;
    }
    if (at === interestedCount) {
      interestedObservers[interestedCount] = observer;
      interestedOldValue[interestedCount++] = wantsOldValue;
    } else if (wantsOldValue) {
      interestedOldValue[at] = true;
    }
  }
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

/**
 * Plans the records for changing the attribute `localName` (in `namespace`) on `target`, or
 * returns null if no observer wants one.
 */
export function planAttributeMutation(
  target: Node,
  localName: string,
  namespace: string | null = null
): AttributeMutationPlan | null {
  const count = collectInterestedObservers(target, "attributes", localName, namespace, false);
  if (count === 0) {
    releaseScratch();
    return null;
  }
  // Copied: custom element callbacks may run (and mutate) before the plan is delivered.
  const observers = interestedObservers.slice(0, count) as MutationObserver[];
  const keepsOldValue = interestedOldValue.slice(0, count);
  releaseScratch();
  return { observers, keepsOldValue, needsOldValue: keepsOldValue.includes(true) };
}

/** Queues the planned attribute records. */
export function deliverAttributeMutation(
  plan: AttributeMutationPlan,
  target: Node,
  localName: string,
  oldValue: string | null,
  namespace: string | null = null
): void {
  for (let index = 0; index < plan.observers.length; index++) {
    plan.observers[index]._push(
      new MutationRecord({
        type: "attributes",
        target,
        addedNodes: [],
        removedNodes: [],
        attributeName: localName,
        attributeNamespace: namespace,
        oldValue: plan.keepsOldValue[index] ? oldValue : null
      })
    );
  }
}

/**
 * Queues a mutation record for each observer interested in it; a record is built only for
 * those. A childList record's removed nodes get transient registrations for the subtree
 * observers above them, which see the removed subtree until their next delivery.
 */
export function notifyMutation(record: {
  type: MutationRecordType;
  target: Node;
  addedNodes: readonly Node[];
  removedNodes: readonly Node[];
  attributeName: string | null;
  attributeNamespace?: string | null;
  oldValue: string | null;
  previousSibling?: Node | null;
  nextSibling?: Node | null;
}): void {
  const removing = record.type === "childList" && record.removedNodes.length > 0;
  const count = collectInterestedObservers(
    record.target,
    record.type,
    record.attributeName,
    record.attributeNamespace ?? null,
    removing
  );
  // Neither step runs page code or matches again, so the scratch lists stay as collected.
  if (removing && transientCount > 0) {
    for (const removed of record.removedNodes) {
      for (let index = 0; index < transientCount; index++) {
        const source = transientSources[index]!;
        source.observer._addTransient(removed, source);
      }
    }
  }
  for (let index = 0; index < count; index++) {
    interestedObservers[index]!._push(
      new MutationRecord({
        type: record.type,
        target: record.target,
        addedNodes: record.addedNodes,
        removedNodes: record.removedNodes,
        attributeName: record.attributeName,
        attributeNamespace: record.attributeNamespace ?? null,
        oldValue: interestedOldValue[index] ? record.oldValue : null,
        previousSibling: record.previousSibling ?? null,
        nextSibling: record.nextSibling ?? null
      })
    );
  }
  releaseScratch();
}

/** Whether `candidate` is an inclusive ancestor of `target`, both nodes of `document`. */
function isInclusiveAncestor(document: Document, candidate: Node, target: Node): boolean {
  if (candidate === target) {
    return true;
  }
  if (documentOf(candidate) !== document) {
    return candidate.contains(target);
  }
  // A short walk over the link mirror costs less than the native ancestor list.
  const linked = document._links.isInclusiveAncestor(candidate._nativeId, target._nativeId);
  if (linked !== undefined) {
    return linked;
  }
  try {
    return ancestorIdSetFor(document, target).has(candidate._nativeId);
  } catch {
    return candidate.contains(target);
  }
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
