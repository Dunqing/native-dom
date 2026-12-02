// MathMLElement: every MathML element.
import { Element } from "../dom/element.js";
import { nonceDescriptor } from "../html/html-element.js";

export class MathMLElement extends Element {}

Object.defineProperty(MathMLElement.prototype, "nonce", nonceDescriptor);
