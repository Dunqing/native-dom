// MathMLElement: every MathML element.
import { Element, nonceDescriptor } from "../core.js";

export class MathMLElement extends Element {}

Object.defineProperty(MathMLElement.prototype, "nonce", nonceDescriptor);
