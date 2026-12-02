// Grouping content: div, p, pre, hr, lists and menu.
import { getAttributeOf, hasAttributeOf, setAttributeOf } from "../attribute-access.js";
import { defineHTMLElementForwarders, HTMLElement } from "./html-element.js";
import { toggleBooleanAttribute } from "../html-helpers.js";
import { reflectedLong, toIDLLong } from "../idl-reflection.js";

export class HTMLDivElement extends HTMLElement {}

export class HTMLHRElement extends HTMLElement {}

export class HTMLDListElement extends HTMLElement {}

export class HTMLMenuElement extends HTMLElement {}

export class HTMLParagraphElement extends HTMLElement {}

export class HTMLPreElement extends HTMLElement {}

export class HTMLOListElement extends HTMLElement {
  get reversed(): boolean {
    return hasAttributeOf(this, "reversed");
  }

  set reversed(value: boolean) {
    toggleBooleanAttribute(this, "reversed", value);
  }

  get start(): number {
    return reflectedLong(getAttributeOf(this, "start"), 1);
  }

  set start(value: number) {
    setAttributeOf(this, "start", String(toIDLLong(value)));
  }

  get type(): string {
    return getAttributeOf(this, "type") ?? "";
  }

  set type(value: string) {
    setAttributeOf(this, "type", String(value));
  }
}

export class HTMLLIElement extends HTMLElement {}

defineHTMLElementForwarders(HTMLLIElement.prototype, ["type"]);

export class HTMLUListElement extends HTMLElement {}

defineHTMLElementForwarders(HTMLUListElement.prototype, ["type"]);

Object.defineProperty(HTMLLIElement.prototype, "value", {
  configurable: true,
  enumerable: true,
  get(this: HTMLElement): number {
    return reflectedLong(getAttributeOf(this, "value"), 0);
  },
  set(this: HTMLElement, value: unknown): void {
    setAttributeOf(this, "value", String(toIDLLong(value)));
  }
});
