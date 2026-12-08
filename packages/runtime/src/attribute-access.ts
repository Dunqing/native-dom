// Reflected IDL attributes, such as `canvas.width` or `input.disabled`, read
// and change content attributes through the DOM's own attribute algorithms,
// never through the overridable setAttribute() and getAttribute() methods: a
// page or test that replaces or spies on those methods does not change what
// the reflected properties do, as in browsers. These call the
// implementations Element.prototype defined, captured once it exists.

interface AttributeMethods {
  getAttribute(this: unknown, name: string): string | null;
  getAttributeNS(this: unknown, namespace: string | null, localName: string): string | null;
  hasAttribute(this: unknown, name: string): boolean;
  removeAttribute(this: unknown, name: string): void;
  setAttribute(this: unknown, name: string, value: string): void;
}

let methods: AttributeMethods | null = null;

/** Captures Element.prototype's attribute methods; called once Element is defined. */
export function captureAttributeMethods(prototype: AttributeMethods): void {
  methods = {
    getAttribute: prototype.getAttribute,
    getAttributeNS: prototype.getAttributeNS,
    hasAttribute: prototype.hasAttribute,
    removeAttribute: prototype.removeAttribute,
    setAttribute: prototype.setAttribute
  };
}

function captured(): AttributeMethods {
  if (!methods) {
    throw new Error("Element attribute methods are not captured yet");
  }
  return methods;
}

export function getAttributeOf(element: object, name: string): string | null {
  return captured().getAttribute.call(element, name);
}

/** The value of the attribute named `localName` in `namespace` (null for no namespace). */
export function getAttributeNSOf(
  element: object,
  namespace: string | null,
  localName: string
): string | null {
  return captured().getAttributeNS.call(element, namespace, localName);
}

export function hasAttributeOf(element: object, name: string): boolean {
  return captured().hasAttribute.call(element, name);
}

export function removeAttributeOf(element: object, name: string): void {
  captured().removeAttribute.call(element, name);
}

export function setAttributeOf(element: object, name: string, value: string): void {
  captured().setAttribute.call(element, name, value);
}
