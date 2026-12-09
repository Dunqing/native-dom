/**
 * Switches an interface prototype to dictionary mode before members are added to it one
 * by one. V8 copies a fast-mode prototype's whole property table on every addition (about
 * 24 bytes per member already there); in dictionary mode an addition is one table entry.
 * V8 makes the prototype fast again once a property access site has used it a few times.
 * Not observable: own keys, their order and descriptors are the same either way. On a
 * prototype already in dictionary mode a call only adds and deletes the property.
 * docs/design/performance.md ("Runtime load").
 */
export function beginPrototypeSetup(prototype: object): void {
  // Defined, not assigned: an assignment's inline cache makes a dictionary-mode prototype
  // fast first (V8 already switches a prototype that a subclass extends).
  Object.defineProperty(prototype, "__nativeDomDictionaryMode", {
    configurable: true,
    value: true
  });
  delete (prototype as Record<string, unknown>).__nativeDomDictionaryMode;
}
