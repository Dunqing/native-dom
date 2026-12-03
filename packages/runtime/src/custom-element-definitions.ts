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
  constructorDefinitions.set(constructor, { definition, registry });
}
