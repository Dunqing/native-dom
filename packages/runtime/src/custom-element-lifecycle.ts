import { getAttributeOf } from "./attribute-access.js";
import { DOMException } from "./errors.js";
import { definitionForConstructor } from "./custom-element-definitions.js";
import type { CustomElementConstructor, CustomElementDefinition } from "./custom-elements.js";
import { elementShadowRootSymbol } from "./element-symbols.js";
import {
  DocumentFragment,
  Element,
  HTMLElement,
  HTMLTemplateElement,
  Node,
  type Document
} from "./index.js";
import type { NodeId } from "./node-id.js";
import { customElementSubtreeMayHaveCandidates } from "./custom-element-candidates.js";
import { reportException } from "./events/event.js";
import { isDisabledFormElement, resyncUpgradedFormNamedProperties } from "./forms.js";
import { isFormAssociatedCustomElement } from "./element-internals.js";

interface CustomElementConstruction {
  readonly document: Document;
  readonly id: NodeId;
  readonly nodeName: string;
  readonly definition: CustomElementDefinition;
  /**
   * Whether this upgrades an existing element. Creating an autonomous custom
   * element runs the constructor as `new` would, without the construction stack.
   */
  readonly upgrade: boolean;
  /** The construction stack's AlreadyConstructed marker: super() already ran. */
  element: HTMLElement | null;
  /** The element an upgrade constructs: super() returns it, with the definition's prototype. */
  readonly previous: HTMLElement | null;
}

/**
 * How an element's custom element constructor runs: "upgrade" for an existing
 * element, "create" for createElement(), which checks and returns what the
 * constructor returned, and "wrap" for a parsed element getting its wrapper.
 */
export type CustomElementConstructionKind = "upgrade" | "create" | "wrap";

let customElementConstruction: CustomElementConstruction | null = null;

export function currentCustomElementConstruction(): CustomElementConstruction | null {
  return customElementConstruction;
}

export function constructCustomElement(
  document: Document,
  id: NodeId,
  nodeName: string,
  definition: CustomElementDefinition,
  kind: CustomElementConstructionKind = "wrap",
  previous: HTMLElement | null = null
): HTMLElement {
  const previousConstruction = customElementConstruction;
  const construction: CustomElementConstruction = {
    document,
    id,
    nodeName,
    definition,
    // A customized built-in is created by upgrading the built-in element.
    upgrade: kind === "upgrade" || definition.extends !== undefined,
    element: null,
    previous
  };
  customElementConstruction = construction;
  // The constructor runs before super() stores the wrapper, and may remove the element.
  document._links.pinBriefly([id]);
  const restoreChain = previous ? skipNativeConstructors(definition.constructor, previous) : null;
  try {
    const result: unknown = new definition.constructor();
    if (construction.upgrade) {
      if (construction.element === null || result !== construction.element) {
        throw new TypeError(
          `The constructor of custom element "${definition.name}" did not return the element being constructed.`
        );
      }
    } else if (kind === "create") {
      checkCreatedCustomElement(result, document, definition);
      // createElement() returns what the constructor returned.
      if (result !== construction.element) {
        return result;
      }
    }
    const element = construction.element ?? (result as HTMLElement);
    document._storeWrapper(id, element);
    // The element is now in the "custom" state, which :defined matches. A
    // constructor that throws leaves it undefined, as a failed upgrade does.
    if (document._native.setCustomElementDefined(id)) {
      document._bumpMutationVersion(true, false);
    }
    return element;
  } finally {
    restoreChain?.();
    customElementConstruction = previousConstruction;
  }
}

/**
 * An upgrade constructs the existing element, which already ran the
 * constructors of its native class (HTMLButtonElement for a customized
 * built-in button) and initialized their fields; running them again would
 * initialize those private fields twice and reset their state. While the
 * constructor runs, the user class that extends the native class extends
 * HTMLElement directly, whose constructor returns the existing element.
 * Returns the function that restores the class, or null when nothing is
 * between the user's classes and HTMLElement (an autonomous custom element).
 */
function skipNativeConstructors(
  constructor: CustomElementConstructor,
  previous: HTMLElement
): (() => void) | null {
  const native: unknown = Reflect.getPrototypeOf(previous)?.constructor;
  if (native === HTMLElement) {
    return null;
  }
  for (
    let current: unknown = constructor;
    typeof current === "function";
    current = Reflect.getPrototypeOf(current)
  ) {
    const parent = Reflect.getPrototypeOf(current);
    if (parent === HTMLElement) {
      return null;
    }
    if (parent === native) {
      const target = current;
      Reflect.setPrototypeOf(target, HTMLElement);
      return () => Reflect.setPrototypeOf(target, parent);
    }
  }
  return null;
}

/**
 * The HTML Standard's checks on what an autonomous custom element's
 * constructor returned when an element is created synchronously.
 */
function checkCreatedCustomElement(
  result: unknown,
  document: Document,
  definition: CustomElementDefinition
): asserts result is HTMLElement {
  if (!(result instanceof HTMLElement)) {
    throw new TypeError(
      `The constructor of custom element "${definition.name}" did not return an HTMLElement.`
    );
  }
  const problem = result.hasAttributes()
    ? "has attributes"
    : result.hasChildNodes()
      ? "has children"
      : result.parentNode !== null
        ? "has a parent"
        : result.ownerDocument !== document
          ? "belongs to another document"
          : result.localName !== definition.name
            ? "has a different local name"
            : null;
  if (problem !== null) {
    throw new DOMException(
      `The result of constructing custom element "${definition.name}" ${problem}.`,
      "NotSupportedError"
    );
  }
}

// Elements whose constructor threw, by document: their custom element state
// is "failed", so no later define(), upgrade() or insertion runs it again.
const failedCustomElements = new WeakMap<Document, Set<NodeId>>();

export function customElementFailed(document: Document, id: NodeId): boolean {
  return failedCustomElements.get(document)?.has(id) ?? false;
}

/**
 * Constructs the element for `definition`, or, when the constructor throws,
 * reports the exception and marks the element failed, as the HTML Standard's
 * upgrade and create-an-element do. Returns null then.
 */
export function constructCustomElementOrReport(
  document: Document,
  id: NodeId,
  nodeName: string,
  definition: CustomElementDefinition,
  kind: CustomElementConstructionKind = "wrap",
  previous: HTMLElement | null = null
): HTMLElement | null {
  try {
    return constructCustomElement(document, id, nodeName, definition, kind, previous);
  } catch (error) {
    let failed = failedCustomElements.get(document);
    if (!failed) {
      failed = new Set();
      failedCustomElements.set(document, failed);
    }
    failed.add(id);
    if (document._native.setCustomElementFailed(id)) {
      document._bumpMutationVersion(true, false);
    }
    reportException(document.defaultView ?? document._associatedWindow, error);
    return null;
  }
}

/**
 * The registry custom elements at `id` are looked up in: none for a document
 * without a browsing context (one from DOMParser) or inside template
 * contents, as in Chromium, so nothing there is upgraded.
 */
export function customElementRegistryAt(document: Document, id: NodeId) {
  if (!document._hasCustomElementDefinitions() || document._native.isInTemplateContents(id)) {
    return null;
  }
  return document._associatedWindow.customElements;
}

function customElementDefinitionFor(element: Element): CustomElementDefinition | undefined {
  const document = element.ownerDocument;
  const registry = document && customElementRegistryAt(document, element._nativeId);
  if (typeof registry?._definitionFor !== "function") {
    return undefined;
  }
  // Look up a custom element definition: an autonomous definition named by the
  // local name wins over a customized built-in named by the is value.
  if (element.localName.includes("-")) {
    const autonomous = registry._definitionFor(element.localName);
    if (autonomous && autonomous.extends === undefined) {
      return autonomous;
    }
  }
  const definitionName = customElementDefinitionNameFor(element);
  if (!definitionName) {
    return undefined;
  }
  const definition = registry._definitionFor(definitionName);
  if (!definition) {
    return undefined;
  }
  return definition.extends === element.localName ? definition : undefined;
}

function customElementDefinitionNameFor(element: Element): string | null {
  const isValue =
    (element as unknown as Record<symbol, unknown>)[elementIsValueSymbol] ??
    getAttributeOf(element, "is");
  if (isValue !== null && isValue !== undefined) {
    const name = String(isValue).toLowerCase();
    return name.includes("-") ? name : null;
  }
  return element.localName.includes("-") ? element.localName : null;
}

const pendingCustomElementUpgrades = new WeakMap<HTMLElement, () => void>();
// Entries in `pendingCustomElementUpgrades`, so removal can skip its subtree walk when there
// are none. A queued callback holds its element, so entries leave only by these deletes.
let pendingCustomElementUpgradeCount = 0;

function deletePendingCustomElementUpgrade(element: HTMLElement): void {
  if (pendingCustomElementUpgrades.delete(element)) {
    pendingCustomElementUpgradeCount--;
  }
}
const elementIsValueSymbol = Symbol.for("isValue");

export function queueCustomElementUpgradesInSubtree(node: Node, forceScan = false): void {
  if (!(node instanceof Element) && !(node instanceof DocumentFragment) && !forceScan) {
    return;
  }
  if (!forceScan && !customElementSubtreeMayHaveCandidates(node)) {
    return;
  }
  const document = ownerDocumentForCustomElementScan(node);
  if (!document) {
    return;
  }
  const candidateIds = forceScan
    ? document._native
        .documentOrderIds(node._nativeId)
        .filter((id) => document._native.nodeType(id) === Node.ELEMENT_NODE)
    : (document._native.customElementCandidateIds(node._nativeId) ?? []);
  for (const id of candidateIds) {
    queueCustomElementUpgrade(wrapWithoutConstruction(document, id));
  }
}

/**
 * Wraps `id` as an un-upgraded element. Without this, the first wrap of an
 * element whose name is already defined would run its constructor directly,
 * and the scan would then see it as upgraded and skip the upgrade reaction
 * that enqueues connectedCallback.
 */
function wrapWithoutConstruction(document: Document, id: NodeId): Node {
  document._customElementConstructionSuppressed++;
  try {
    return document._wrap(id);
  } finally {
    document._customElementConstructionSuppressed--;
  }
}

function queueCustomElementUpgrade(node: Node): void {
  if (!(node instanceof HTMLElement) || !node.isConnected) {
    return;
  }
  const document = node.ownerDocument;
  if (
    !document ||
    document._withoutBrowsingContext ||
    customElementFailed(document, node._nativeId)
  ) {
    return;
  }
  const registry = document._associatedWindow.customElements;
  if (
    typeof registry?._definitionFor !== "function" ||
    typeof registry?._enqueueUpgrade !== "function"
  ) {
    return;
  }
  const definitionName = customElementDefinitionNameFor(node);
  if (!definitionName) {
    return;
  }
  const existingDefinition = registry._definitionFor(definitionName);
  if (existingDefinition) {
    if (node instanceof existingDefinition.constructor) {
      return;
    }
    upgradeCustomElement(node);
    return;
  }
  if (pendingCustomElementUpgrades.has(node)) {
    return;
  }
  const callback = () => upgradeCustomElement(node);
  pendingCustomElementUpgrades.set(node, callback);
  pendingCustomElementUpgradeCount++;
  registry._enqueueUpgrade(definitionName, callback);
}

export function cancelCustomElementUpgradesInSubtree(node: Node): void {
  if (pendingCustomElementUpgradeCount === 0) {
    return;
  }
  cancelCustomElementUpgrade(node);
  for (const child of node.childNodes) {
    cancelCustomElementUpgradesInSubtree(child);
  }
}

function cancelCustomElementUpgrade(node: Node): void {
  if (!(node instanceof HTMLElement)) {
    return;
  }
  const callback = pendingCustomElementUpgrades.get(node);
  if (!callback) {
    return;
  }
  deletePendingCustomElementUpgrade(node);
  const registry = node.ownerDocument?._associatedWindow.customElements;
  if (typeof registry?._cancelUpgrade === "function") {
    const definitionName = customElementDefinitionNameFor(node);
    if (definitionName) {
      registry._cancelUpgrade(definitionName, callback);
    }
  }
}

export function upgradeCustomElementsInSubtree(node: Node): void {
  const document = ownerDocumentForCustomElementScan(node);
  if (!document) {
    return;
  }
  const ids =
    node instanceof Element || node instanceof DocumentFragment
      ? document._native
          .documentOrderIds(node._nativeId)
          .filter((id) => document._native.nodeType(id) === Node.ELEMENT_NODE)
      : [];
  // Each is wrapped in turn, after constructors that may remove the others have run.
  document._holdIds(ids);
  if (node instanceof HTMLElement) {
    upgradeCustomElement(node, false);
  }
  for (const id of ids) {
    const candidate = wrapWithoutConstruction(document, id);
    if (candidate instanceof HTMLElement) {
      upgradeCustomElement(candidate, false);
    }
  }
}

function ownerDocumentForCustomElementScan(node: Node): Document | null {
  return node.nodeType === Node.DOCUMENT_NODE ? (node as unknown as Document) : node.ownerDocument;
}

function upgradeCustomElement(element: HTMLElement, requireConnected = true): void {
  deletePendingCustomElementUpgrade(element);
  if (requireConnected && !element.isConnected) {
    return;
  }
  if (element.ownerDocument && customElementFailed(element.ownerDocument, element._nativeId)) {
    return;
  }
  const definition = customElementDefinitionFor(element);
  if (!definition) {
    return;
  }
  if (definition.extends === undefined && !element.localName.includes("-")) {
    return;
  }
  if (definition.extends !== undefined && definition.extends !== element.localName) {
    return;
  }
  if (element instanceof definition.constructor) {
    return;
  }
  const upgraded = constructCustomElementOrReport(
    element.ownerDocument!,
    element._nativeId,
    element.nodeName,
    definition,
    "upgrade",
    element
  );
  // A failed upgrade leaves the element "failed", with the definition's
  // prototype if super() ran, as in Chromium; it gets no callbacks.
  if (!upgraded) {
    return;
  }
  resyncUpgradedFormNamedProperties(upgraded);
  // The upgrade enqueued attributeChangedCallback for each attribute the
  // element already had, ahead of connectedCallback; they run after the
  // constructor, as reactions do.
  notifyCustomElementExistingAttributes(upgraded);
  if (upgraded.isConnected) {
    notifyCustomElementConnected(upgraded);
  } else {
    // A connected upgrade checks the disabled state through its connectedCallback.
    syncFormDisabledState(upgraded);
  }
}

/**
 * Runs attributeChangedCallback for each observed attribute `element` already
 * has, after its constructor: an upgrade enqueues them, and a parsed element
 * gets its attributes appended once it is created.
 */
export function notifyCustomElementExistingAttributes(element: HTMLElement): void {
  const definition = customElementDefinitionFor(element);
  if (!definition?.observedAttributes.length || !element.hasAttributes()) {
    return;
  }
  // A snapshot: a callback that changes attributes runs its own reaction.
  for (const attribute of Array.from(element.attributes)) {
    notifyCustomElementAttributeChanged(
      element,
      attribute.localName,
      null,
      attribute.value,
      attribute.namespaceURI
    );
  }
}

/** The node moveBefore() is moving, whose reactions are move reactions. */
let movingNode: Node | null = null;

/** Runs `move` as moveBefore() of `node`, which keeps its state. */
export function runAsMove<T>(node: Node, move: () => T): T {
  const previous = movingNode;
  movingNode = node;
  try {
    return move();
  } finally {
    movingNode = previous;
  }
}

export function notifyCustomElementReparented(
  node: Node,
  oldParent: Node | null,
  wasConnected: boolean
): void {
  // Inserting a node that has a parent removes it first, even when it goes back to
  // the same place (insertBefore(x, x), appendChild(lastChild)): it is disconnected
  // and connected again.
  const removedFirst = oldParent !== null;
  const isConnected = node.isConnected;
  if (!wasConnected && !isConnected) {
    return;
  }
  if (!subtreeMayHaveCustomElements(node)) {
    return;
  }
  if (node === movingNode && wasConnected && isConnected) {
    notifyCustomElementMoved(node);
    return;
  }
  if (wasConnected && (removedFirst || !isConnected)) {
    walkDisconnected(node);
  }
  if (isConnected && (!wasConnected || removedFirst)) {
    walkConnected(node);
  }
}

/**
 * Whether `node`'s shadow-including inclusive descendants may hold a custom
 * element: an element with a `-` in its local name or an `is` value. Only
 * those can be custom elements, so the callback walks below skip the many
 * subtrees (text, comments, plain markup) without one: one native call
 * instead of a wrapper, a child list and native lookups per node.
 */
function subtreeMayHaveCustomElements(node: Node): boolean {
  const nodeType = node.nodeType;
  if (nodeType !== Node.ELEMENT_NODE && node.firstChild === null) {
    return false;
  }
  const document = node.ownerDocument;
  // Adoption leaves a host's shadow root in the old document's store, so the
  // native check can't see it in a document that adopted custom elements.
  return (
    document === null ||
    document._hasAdoptedCustomElements ||
    document._native.hasCustomElementCandidate(node._nativeId)
  );
}

/** Whether `element` could be a custom element: one with a valid custom element name or an `is` value. */
function isCustomElementCandidate(element: Element): boolean {
  return element.localName.includes("-") || customElementDefinitionNameFor(element) !== null;
}

/**
 * A connected move: each custom element runs its connectedMoveCallback, or
 * its disconnected and connected callbacks if it has none.
 */
function notifyCustomElementMoved(node: Node): void {
  if (node instanceof Element) {
    notifyElementMoved(node);
  }
  for (const child of node.childNodes) {
    notifyCustomElementMoved(child);
  }
}

function notifyElementMoved(element: Element): void {
  if (!isCustomElementCandidate(element)) {
    return;
  }
  const definition = customElementDefinitionFor(element);
  if (definition && !isCustomElement(element, definition)) {
    return;
  }
  const callback =
    definition?.connectedMoveCallback ??
    (definition
      ? undefined
      : (element as HTMLElement & { connectedMoveCallback?: () => void }).connectedMoveCallback);
  if (typeof callback === "function") {
    invokeCustomElementCallback(element, callback);
  } else {
    notifyElementCallback(element, "disconnected");
    notifyElementCallback(element, "connected");
  }
}

/** Runs one element's own connected or disconnected callback, not its subtree's. */
function notifyElementCallback(element: Element, kind: "connected" | "disconnected"): void {
  // As in Chromium, an element that can't be a custom element has no
  // callbacks, whatever properties it has.
  if (!isCustomElementCandidate(element)) {
    return;
  }
  const definition = customElementDefinitionFor(element);
  if (definition && !isCustomElement(element, definition)) {
    return;
  }
  const own = element as HTMLElement & {
    connectedCallback?: () => unknown;
    disconnectedCallback?: () => void;
  };
  const callback =
    kind === "connected"
      ? (definition?.connectedCallback ?? own.connectedCallback)
      : (definition?.disconnectedCallback ?? own.disconnectedCallback);
  if (typeof callback === "function") {
    const result = invokeCustomElementCallback(element, callback);
    if (kind === "connected" && result !== undefined) {
      const window = element.ownerDocument?._associatedWindow;
      const trackAsyncTask = window?._trackAsyncTask;
      if (typeof trackAsyncTask === "function") {
        trackAsyncTask.call(window, result);
      }
    }
  }
  // Insertion into or removal from a disabled fieldset can change the disabled state.
  if (definition?.formAssociated) {
    syncFormDisabledState(element);
  }
}

/**
 * Runs a custom element reaction callback. As the HTML Standard's "invoke custom
 * element reactions" does, an exception is reported, not thrown: the DOM
 * operation that queued the reaction goes on, and the remaining reactions run.
 * Returns what the callback returned, or undefined when it threw.
 */
function invokeCustomElementCallback(
  element: Element,
  callback: (this: HTMLElement, ...args: never[]) => unknown,
  ...args: unknown[]
): unknown {
  try {
    return (callback as (...args: unknown[]) => unknown).apply(element, args);
  } catch (error) {
    const document = element.ownerDocument;
    if (document) {
      reportException(document._associatedWindow, error);
    }
    return undefined;
  }
}

/** Calls `visit` for `node`'s shadow-including children: its shadow root, then its children. */
function forEachShadowIncludingChild(node: Node, visit: (child: Node) => void): void {
  if (node instanceof Element) {
    const shadowRoot = (node as unknown as Record<symbol, unknown>)[elementShadowRootSymbol];
    if (shadowRoot instanceof Node) {
      visit(shadowRoot);
    }
    // Template contents are not descendants.
    if (node instanceof HTMLTemplateElement) {
      return;
    }
  }
  for (const child of node.childNodes) {
    visit(child);
  }
}

// An element whose custom element state isn't "custom" (an un-upgraded or
// failed one) has no callbacks: one moved out of template contents is
// upgraded on insertion, and the upgrade runs its connectedCallback.
export function notifyCustomElementConnected(node: Node): void {
  if (subtreeMayHaveCustomElements(node)) {
    walkConnected(node);
  }
}

export function notifyCustomElementDisconnected(node: Node): void {
  if (subtreeMayHaveCustomElements(node)) {
    walkDisconnected(node);
  }
}

function walkConnected(node: Node): void {
  if (node instanceof Element) {
    notifyElementCallback(node, "connected");
  }
  forEachShadowIncludingChild(node, walkConnected);
}

function walkDisconnected(node: Node): void {
  if (node instanceof Element) {
    notifyElementCallback(node, "disconnected");
  }
  forEachShadowIncludingChild(node, walkDisconnected);
}

/**
 * Runs adoptedCallback(oldDocument, newDocument) for the custom elements among
 * `node`'s shadow-including inclusive descendants, in tree order, as adopting
 * a node does. Only elements in the "custom" state have callbacks.
 */
export function notifyCustomElementAdopted(
  node: Node,
  oldDocument: Document,
  newDocument: Document
): void {
  if (node instanceof Element) {
    const definition = definitionForConstructor(node.constructor)?.definition;
    const callback = definition?.adoptedCallback;
    if (typeof callback === "function" && isCustomElement(node, definition!)) {
      try {
        callback.call(node as HTMLElement, oldDocument, newDocument);
      } catch (error) {
        reportException(newDocument._associatedWindow, error);
      }
    }
  }
  forEachShadowIncludingChild(node, (child) =>
    notifyCustomElementAdopted(child, oldDocument, newDocument)
  );
}

/**
 * Whether `element`'s custom element state is "custom", the only state in
 * which it gets callbacks. An un-upgraded element (a clone or an import
 * before its upgrade), an element whose upgrade constructor is still running,
 * and one whose upgrade failed after super() (which keeps the definition's
 * prototype) are not.
 */
function isCustomElement(element: Element, definition: CustomElementDefinition): boolean {
  if (!(element instanceof definition.constructor)) {
    return false;
  }
  const construction = customElementConstruction;
  if (construction?.upgrade && construction.element === element) {
    return false;
  }
  const document = element.ownerDocument;
  return !(document && customElementFailed(document, element._nativeId));
}

/** Runs attributeChangedCallback(localName, oldValue, newValue, namespace). */
export function notifyCustomElementAttributeChanged(
  element: Element,
  name: string,
  oldValue: string | null,
  newValue: string | null,
  namespace: string | null = null
): void {
  if (name === "disabled" && namespace === null) {
    notifyDisabledAttributeChanged(element);
  }
  const definition = customElementDefinitionFor(element);
  if (!definition?.observedAttributes.includes(name) || !isCustomElement(element, definition)) {
    return;
  }
  const callback = definition.attributeChangedCallback;
  if (typeof callback === "function") {
    invokeCustomElementCallback(element, callback, name, oldValue, newValue, namespace);
  }
}

/**
 * The disabled state each form-associated custom element last reported through
 * formDisabledCallback; absent means enabled.
 */
const reportedFormDisabledStates = new WeakMap<HTMLElement, boolean>();

/**
 * Runs formDisabledCallback(disabled) when a `disabled` attribute change on the
 * element, or on a fieldset around it, changed whether it is disabled.
 */
function notifyDisabledAttributeChanged(element: Element): void {
  if (element.localName.includes("-")) {
    syncFormDisabledState(element);
  } else if (
    element.localName === "fieldset" &&
    element.ownerDocument?._hasCustomElementDefinitions() &&
    subtreeMayHaveCustomElements(element)
  ) {
    for (const descendant of Array.from(element.getElementsByTagName("*"))) {
      if (descendant.localName.includes("-")) {
        syncFormDisabledState(descendant);
      }
    }
  }
}

/**
 * Runs formDisabledCallback when a form-associated custom element's disabled state
 * differs from the one it last reported (HTML: its own `disabled` attribute or a
 * disabled fieldset ancestor), as Chromium does from
 * ListedElement::DisabledStateMightBeChanged.
 */
function syncFormDisabledState(element: Element): void {
  if (!(element instanceof HTMLElement) || !isFormAssociatedCustomElement(element)) {
    return;
  }
  const definition = customElementDefinitionFor(element);
  if (!definition?.formAssociated || !isCustomElement(element, definition)) {
    return;
  }
  const disabled = isDisabledFormElement(element);
  if ((reportedFormDisabledStates.get(element) ?? false) === disabled) {
    return;
  }
  reportedFormDisabledStates.set(element, disabled);
  const callback = definition.formCallbacks.formDisabledCallback;
  if (typeof callback !== "function") {
    return;
  }
  try {
    callback.call(element, disabled);
  } catch (error) {
    reportException(element.ownerDocument!._associatedWindow, error);
  }
}

/** Runs a form-associated custom element's formResetCallback, as form.reset() does. */
export function notifyCustomElementFormReset(element: HTMLElement): void {
  if (!isFormAssociatedCustomElement(element)) {
    return;
  }
  const definition = customElementDefinitionFor(element);
  if (!definition?.formAssociated || !isCustomElement(element, definition)) {
    return;
  }
  const callback = definition.formCallbacks.formResetCallback;
  if (typeof callback !== "function") {
    return;
  }
  try {
    callback.call(element);
  } catch (error) {
    reportException(element.ownerDocument!._associatedWindow, error);
  }
}
