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

function notCaptured(): never {
  throw new Error("Element attribute methods are not captured yet");
}

// Module-level, so each reflected read or write makes one call.
let getAttribute: AttributeMethods["getAttribute"] = notCaptured;
let getAttributeNS: AttributeMethods["getAttributeNS"] = notCaptured;
let hasAttribute: AttributeMethods["hasAttribute"] = notCaptured;
let removeAttribute: AttributeMethods["removeAttribute"] = notCaptured;
let setAttribute: AttributeMethods["setAttribute"] = notCaptured;

/** Captures Element.prototype's attribute methods; called once Element is defined. */
export function captureAttributeMethods(prototype: AttributeMethods): void {
  getAttribute = prototype.getAttribute;
  getAttributeNS = prototype.getAttributeNS;
  hasAttribute = prototype.hasAttribute;
  removeAttribute = prototype.removeAttribute;
  setAttribute = prototype.setAttribute;
}

export function getAttributeOf(element: object, name: string): string | null {
  return getAttribute.call(element, name);
}

/** The value of the attribute named `localName` in `namespace` (null for no namespace). */
export function getAttributeNSOf(
  element: object,
  namespace: string | null,
  localName: string
): string | null {
  return getAttributeNS.call(element, namespace, localName);
}

export function hasAttributeOf(element: object, name: string): boolean {
  return hasAttribute.call(element, name);
}

export function removeAttributeOf(element: object, name: string): void {
  removeAttribute.call(element, name);
}

export function setAttributeOf(element: object, name: string, value: string): void {
  setAttribute.call(element, name, value);
}

// The DOM core loads before its HTML subclasses. Capture the canvas's private
// reset step here so attribute changes need no public or overridable hook.
export let resetCanvasBitmap: (element: object) => void;
export function captureCanvasReset(reset: typeof resetCanvasBitmap): void {
  resetCanvasBitmap = reset;
}
