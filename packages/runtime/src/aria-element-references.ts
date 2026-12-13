// ARIAMixin's element reference properties, such as ariaLabelledByElements,
// as the HTML Standard reflects element references: an explicitly set
// element counts while it is a descendant of one of the element's
// shadow-including ancestors; otherwise the content attribute's IDs are
// looked up in the element's tree. Elements and ElementInternals share this.

import { beginPrototypeSetup } from "./prototype-setup.js";
import { getAttributeOf, removeAttributeOf, setAttributeOf } from "./attribute-access.js";
import type { Element, Node } from "./index.js";

// Chromium 158's properties (it has ariaActionsElements, for aria-actions) and
// ariaOwnsElements, which the HTML Standard and WPT have and Chromium doesn't reflect yet.
export const ariaElementReferencePropertyNames = [
  "ariaActionsElements",
  "ariaActiveDescendantElement",
  "ariaControlsElements",
  "ariaDescribedByElements",
  "ariaDetailsElements",
  "ariaErrorMessageElements",
  "ariaFlowToElements",
  "ariaLabelledByElements",
  "ariaOwnsElements"
] as const;

export type AriaElementReferenceProperty = (typeof ariaElementReferencePropertyNames)[number];

/** The aria-* attribute a property reflects: ariaLabelledByElements reflects aria-labelledby. */
export function ariaElementReferenceAttribute(property: AriaElementReferenceProperty): string {
  return `aria-${property
    .slice(4)
    .replace(/Elements?$/, "")
    .toLowerCase()}`;
}

export function isSingleElementReference(property: AriaElementReferenceProperty): boolean {
  return property === "ariaActiveDescendantElement";
}

/** Explicitly set attr-elements, held weakly as the HTML Standard says. */
export type ExplicitElementReferences = readonly WeakRef<Element>[];

/**
 * Converts a setter's value: an Element for the single reference, a sequence
 * of Elements for the others, or null.
 */
export function elementReferencesFromValue(
  value: unknown,
  property: AriaElementReferenceProperty
): Element[] | null {
  if (value === null || value === undefined) {
    return null;
  }
  if (isSingleElementReference(property)) {
    assertElement(value, property);
    return [value];
  }
  if (
    typeof value !== "object" ||
    typeof (value as Iterable<unknown>)[Symbol.iterator] !== "function"
  ) {
    throw new TypeError(
      `Failed to set '${property}': The provided value cannot be converted to a sequence.`
    );
  }
  const elements: Element[] = [];
  for (const item of value as Iterable<unknown>) {
    assertElement(item, property);
    elements.push(item);
  }
  return elements;
}

function assertElement(value: unknown, property: string): asserts value is Element {
  if (typeof value !== "object" || value === null || (value as Node).nodeType !== 1) {
    throw new TypeError(
      `Failed to set '${property}': The provided value is not of type 'Element'.`
    );
  }
}

/**
 * Whether `candidate` is a descendant of one of `element`'s shadow-including
 * ancestors: its tree's root is a shadow-including inclusive ancestor of
 * `element`, and it is not that root.
 */
export function isValidExplicitElementReference(element: Element, candidate: Element): boolean {
  const root = candidate.getRootNode();
  if (root === candidate) {
    return false;
  }
  let node: Node = element;
  for (;;) {
    const elementRoot = node.getRootNode();
    if (elementRoot === root) {
      return true;
    }
    const host = (elementRoot as { host?: unknown }).host;
    if (elementRoot.nodeType !== 11 || !host) {
      return false;
    }
    node = host as Node;
  }
}

function shadowIncludingRoot(node: Node): Node {
  let root = node.getRootNode();
  for (;;) {
    const host = (root as { host?: unknown }).host;
    if (root.nodeType !== 11 || !host) {
      return root;
    }
    root = (host as Node).getRootNode();
  }
}

/**
 * ElementInternals' rule (whatwg/html#8932, tentative in WPT): an explicitly
 * set element counts while it shares the target's shadow-including root, so
 * the custom element's own shadow tree and other shadow trees count too.
 */
export function sharesShadowIncludingRoot(element: Element, candidate: Element): boolean {
  return shadowIncludingRoot(candidate) === shadowIncludingRoot(element);
}

/** The explicitly set elements still alive and in scope for `element`. */
export function explicitElementReferences(
  element: Element,
  references: ExplicitElementReferences,
  inScope: (element: Element, candidate: Element) => boolean = isValidExplicitElementReference
): Element[] {
  const elements: Element[] = [];
  for (const reference of references) {
    const candidate = reference.deref();
    if (candidate && inScope(element, candidate)) {
      elements.push(candidate);
    }
  }
  return elements;
}

/** The first element in `element`'s tree, in tree order, whose ID is `id`. */
function elementByIdInTree(element: Element, id: string): Element | null {
  const root = element.getRootNode() as Node & {
    getElementById?: (id: string) => Element | null;
    getAttribute?: (name: string) => string | null;
    querySelectorAll?: (selectors: string) => Iterable<Element>;
  };
  if (typeof root.getElementById === "function") {
    return root.getElementById(id);
  }
  // A disconnected subtree's root is an element.
  if (root.getAttribute?.("id") === id) {
    return root as unknown as Element;
  }
  for (const candidate of root.querySelectorAll?.("[id]") ?? []) {
    if (getAttributeOf(candidate, "id") === id) {
      return candidate;
    }
  }
  return null;
}

interface ElementReferenceState {
  /** The explicitly set elements, and the attribute value the setter left. */
  explicit: { references: ExplicitElementReferences; attributeValue: string } | null;
  /** The frozen array a getter last returned, kept while its contents stay the same. */
  cached: readonly Element[] | null;
}

const elementReferenceStates = new WeakMap<object, Map<string, ElementReferenceState>>();
export let hasAnyAriaReferenceStates = false;

function stateFor(owner: object, property: string): ElementReferenceState {
  let states = elementReferenceStates.get(owner);
  if (!states) {
    states = new Map();
    elementReferenceStates.set(owner, states);
    hasAnyAriaReferenceStates = true;
  }
  let state = states.get(property);
  if (!state) {
    state = { explicit: null, cached: null };
    states.set(property, state);
  }
  return state;
}

/**
 * Returns `elements` as the frozen array the getter returns: the cached one
 * while its contents are the same, so `el.prop === el.prop` holds.
 */
export function cachedFrozenElements(
  owner: object,
  property: string,
  elements: Element[] | null
): readonly Element[] | null {
  const state = stateFor(owner, property);
  if (elements === null) {
    state.cached = null;
    return null;
  }
  const cached = state.cached;
  if (
    cached &&
    cached.length === elements.length &&
    cached.every((element, index) => element === elements[index])
  ) {
    return cached;
  }
  state.cached = Object.freeze(elements);
  return state.cached;
}

/** The attr-associated elements of `element` for `property`, or null. */
function elementAssociatedElements(
  element: Element,
  property: AriaElementReferenceProperty
): Element[] | null {
  const attribute = ariaElementReferenceAttribute(property);
  const value = getAttributeOf(element, attribute);
  const state = stateFor(element, property);
  // Changing or removing the content attribute drops the explicitly set elements.
  if (state.explicit && value !== state.explicit.attributeValue) {
    state.explicit = null;
  }
  if (state.explicit) {
    return explicitElementReferences(element, state.explicit.references);
  }
  if (value === null) {
    return null;
  }
  const ids = isSingleElementReference(property) ? [value] : value.split(/[\t\n\f\r ]+/);
  const elements: Element[] = [];
  for (const id of ids) {
    if (id === "") {
      continue;
    }
    const found = elementByIdInTree(element, id);
    if (found) {
      elements.push(found);
    }
  }
  return elements;
}

const ariaReferenceAttributeProperties = new Map<string, string>(
  ariaElementReferencePropertyNames.map((property) => [
    ariaElementReferenceAttribute(property),
    property
  ])
);

/**
 * The attribute change steps for an element reference attribute: setting or removing the
 * content attribute, even to its current value, drops the explicitly set elements.
 */
export function ariaReferenceAttributeChanged(element: Element, attribute: string): void {
  if (!hasAnyAriaReferenceStates) {
    return;
  }
  const property = ariaReferenceAttributeProperties.get(attribute);
  if (property === undefined) {
    return;
  }
  const state = elementReferenceStates.get(element)?.get(property);
  if (state) {
    state.explicit = null;
  }
}

/** Installs the element reference properties on Element.prototype. */
export function installAriaElementReferenceProperties(prototype: object): void {
  beginPrototypeSetup(prototype);
  for (const property of ariaElementReferencePropertyNames) {
    const attribute = ariaElementReferenceAttribute(property);
    const single = isSingleElementReference(property);
    Object.defineProperty(prototype, property, {
      configurable: true,
      enumerable: true,
      get(this: Element): Element | readonly Element[] | null {
        const elements = elementAssociatedElements(this, property);
        if (single) {
          return elements?.[0] ?? null;
        }
        return cachedFrozenElements(this, property, elements);
      },
      set(this: Element, value: unknown) {
        const elements = elementReferencesFromValue(value, property);
        const state = stateFor(this, property);
        if (elements === null) {
          state.explicit = null;
          removeAttributeOf(this, attribute);
          return;
        }
        // Chromium sets the content attribute to the empty string.
        state.explicit = null;
        setAttributeOf(this, attribute, "");
        state.explicit = {
          references: elements.map((element) => new WeakRef(element)),
          attributeValue: ""
        };
      }
    });
  }
}
