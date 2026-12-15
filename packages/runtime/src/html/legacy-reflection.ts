// Loads after every element module (index.ts imports it last): the obsolete attributes
// several element interfaces reflect, then the members index.ts added after them, in the
// same order, so each prototype's properties keep their order.
import { setAttributeOf } from "../attribute-access.js";
import { DOMTokenList } from "../attributes.js";
import { defineReflectedAttributes, LEGACY_REFLECTED_ATTRIBUTES } from "../idl-reflection.js";
import { HTMLHtmlElement, HTMLLinkElement, HTMLMetaElement } from "./document-metadata.js";
import {
  HTMLAreaElement,
  HTMLEmbedElement,
  HTMLIFrameElement,
  HTMLImageElement,
  HTMLObjectElement,
  HTMLParamElement
} from "./embedded.js";
import {
  HTMLFormElement,
  HTMLInputElement,
  HTMLLegendElement,
  HTMLOptionElement,
  HTMLTextAreaElement
} from "./forms.js";
import {
  HTMLDivElement,
  HTMLDListElement,
  HTMLHRElement,
  HTMLMenuElement,
  HTMLOListElement,
  HTMLParagraphElement,
  HTMLPreElement,
  HTMLUListElement
} from "./grouping.js";
import {
  HTMLDirectoryElement,
  HTMLFontElement,
  HTMLFrameElement,
  HTMLFrameSetElement,
  HTMLMarqueeElement
} from "./obsolete.js";
import { HTMLScriptElement, HTMLTemplateElement } from "./scripting.js";
import { HTMLBodyElement, HTMLHeadingElement } from "./sections.js";
import {
  HTMLTableCaptionElement,
  HTMLTableCellElement,
  HTMLTableColElement,
  HTMLTableElement,
  HTMLTableRowElement,
  HTMLTableSectionElement
} from "./table.js";
import { HTMLAnchorElement, HTMLBRElement, HYPERLINK_REL_TOKENS } from "./text-level.js";

const legacyReflectingInterfaces: Record<
  keyof typeof LEGACY_REFLECTED_ATTRIBUTES,
  { prototype: object }
> = {
  HTMLAnchorElement,
  HTMLAreaElement,
  HTMLBodyElement,
  HTMLBRElement,
  HTMLTableCaptionElement,
  HTMLTableColElement,
  HTMLDirectoryElement,
  HTMLDivElement,
  HTMLDListElement,
  HTMLEmbedElement,
  HTMLFontElement,
  HTMLFormElement,
  HTMLFrameElement,
  HTMLFrameSetElement,
  HTMLHeadingElement,
  HTMLHRElement,
  HTMLHtmlElement,
  HTMLIFrameElement,
  HTMLImageElement,
  HTMLInputElement,
  HTMLLegendElement,
  HTMLLinkElement,
  HTMLMarqueeElement,
  HTMLMenuElement,
  HTMLMetaElement,
  HTMLObjectElement,
  HTMLOListElement,
  HTMLOptionElement,
  HTMLParagraphElement,
  HTMLParamElement,
  HTMLPreElement,
  HTMLScriptElement,
  HTMLTableElement,
  HTMLTableSectionElement,
  HTMLTableRowElement,
  HTMLTableCellElement,
  HTMLTemplateElement,
  HTMLTextAreaElement,
  HTMLUListElement
};

for (const name of Object.keys(LEGACY_REFLECTED_ATTRIBUTES)) {
  defineReflectedAttributes(
    legacyReflectingInterfaces[name].prototype,
    LEGACY_REFLECTED_ATTRIBUTES[name]!
  );
}

const formRelLists = new WeakMap<HTMLFormElement, DOMTokenList>();

Object.defineProperty(HTMLFormElement.prototype, "relList", {
  configurable: true,
  enumerable: true,
  get(this: HTMLFormElement): DOMTokenList {
    let list = formRelLists.get(this);
    if (!list) {
      list = new DOMTokenList(this, "rel", HYPERLINK_REL_TOKENS);
      formRelLists.set(this, list);
    }
    return list;
  },
  set(this: HTMLFormElement, value: unknown) {
    setAttributeOf(this, "rel", String(value));
  }
});

// No embedded document loads, so there is never an SVG document to return.
for (const { prototype } of [HTMLIFrameElement, HTMLEmbedElement, HTMLObjectElement]) {
  Object.defineProperty(prototype, "getSVGDocument", {
    configurable: true,
    enumerable: true,
    writable: true,
    value: function getSVGDocument(): null {
      return null;
    }
  });
}
