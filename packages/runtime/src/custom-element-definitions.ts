// The definition each custom element constructor was defined with. CustomElementRegistry
// (custom-elements.ts) records it; element construction and the lifecycle callbacks
// (custom-element-lifecycle.ts) read it. It has a module of its own so that those two
// modules don't import each other.
import type {
  CustomElementConstructor,
  CustomElementDefinition,
  CustomElementRegistry
} from "./custom-elements.js";
import type { Document } from "./index.js";

const constructorDefinitions = new WeakMap<
  CustomElementConstructor,
  { definition: CustomElementDefinition; registry: CustomElementRegistry }
>();

/** The definition `constructor` was defined with, and the document of its registry. */
export function definitionForConstructor(
  constructor: unknown
): { definition: CustomElementDefinition; document: Document | null } | undefined {
  const entry =
    typeof constructor === "function"
      ? constructorDefinitions.get(constructor as CustomElementConstructor)
      : undefined;
  return entry && { definition: entry.definition, document: entry.registry._document() };
}

/** Records that `constructor` was defined by `registry` with `definition`. */
export function setConstructorDefinition(
  constructor: CustomElementConstructor,
  definition: CustomElementDefinition,
  registry: CustomElementRegistry
): void {
  // Direct construction resolves only global definitions. A scoped definition
  // is selected by the active construction stack, even for a shared constructor.
  if (registry._document()) {
    constructorDefinitions.set(constructor, { definition, registry });
  }
  anyCustomElementDefinitions = true;
}

/** Whether any registry has defined a custom element, so DOM operations may enqueue reactions. */
let anyCustomElementDefinitions = false;

export function customElementsDefined(): boolean {
  return anyCustomElementDefinitions;
}

// The definition of each element in the "custom" state, as the HTML Standard's element
// keeps its custom element definition: the callbacks come from it wherever the element
// moves (another document, one without a registry), without a registry lookup by name.
const elementDefinitions = new WeakMap<object, CustomElementDefinition>();

/** The definition of `element` if its custom element state is "custom", else undefined. */
export function customElementDefinitionOf(element: object): CustomElementDefinition | undefined {
  return elementDefinitions.get(element);
}

/** Records that `element` is now a custom element with `definition`. */
export function setCustomElementDefinition(
  element: object,
  definition: CustomElementDefinition
): void {
  elementDefinitions.set(element, definition);
}
