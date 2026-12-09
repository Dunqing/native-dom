// SVG element interfaces, as Chromium 158 has them; wrapper-factory.ts picks one per local name.
import type { NativeDocument as NativeDocumentBinding } from "@native-dom/native-core";
import { getAttributeOf, setAttributeOf } from "../attribute-access.js";
import { DOMTokenList } from "../attributes.js";
import { Element } from "../dom/element.js";
import { datasetDescriptor, nonceDescriptor } from "../html/html-element.js";
import { createOwnedStyleSheet, type CSSStyleSheet } from "../css/cssom.js";
import { nextStyleOwnerOrder } from "../html/document-metadata.js";
import { VALID_REFERRER_POLICIES } from "../html-constants.js";
import { defineReflectedAttributes } from "../idl-reflection.js";
import { flushPendingElementInit } from "../pending-element-init.js";
import { installSVGElementAccessors } from "./members.js";
import { SVGAngle, SVGUnitTypes } from "./coordinates.js";
import { SVGLength } from "./values.js";
import { SVGPreserveAspectRatio, SVGTransform } from "./transforms.js";
import { NODE_DOCUMENT, NODE_ID, CREATION_ORDER } from "../internal-symbols.js";

export class SVGElement extends Element {}

// SVG element interfaces, with Chromium 158's inheritance; installSVGElementAccessors
// puts each one's members on its prototype.
export class SVGGraphicsElement extends SVGElement {}

export class SVGAElement extends SVGGraphicsElement {}

export class SVGAnimationElement extends SVGElement {}

export class SVGAnimateElement extends SVGAnimationElement {}

export class SVGAnimateMotionElement extends SVGAnimationElement {}

export class SVGAnimateTransformElement extends SVGAnimationElement {}

export class SVGGeometryElement extends SVGGraphicsElement {}

export class SVGCircleElement extends SVGGeometryElement {}

export class SVGClipPathElement extends SVGElement {}

export class SVGComponentTransferFunctionElement extends SVGElement {}

export class SVGDefsElement extends SVGGraphicsElement {}

export class SVGDescElement extends SVGElement {}

export class SVGEllipseElement extends SVGGeometryElement {}

export class SVGFEBlendElement extends SVGElement {}

export class SVGFEColorMatrixElement extends SVGElement {}

export class SVGFEComponentTransferElement extends SVGElement {}

export class SVGFECompositeElement extends SVGElement {}

export class SVGFEConvolveMatrixElement extends SVGElement {}

export class SVGFEDiffuseLightingElement extends SVGElement {}

export class SVGFEDisplacementMapElement extends SVGElement {}

export class SVGFEDistantLightElement extends SVGElement {}

export class SVGFEDropShadowElement extends SVGElement {}

export class SVGFEFloodElement extends SVGElement {}

export class SVGFEFuncAElement extends SVGComponentTransferFunctionElement {}

export class SVGFEFuncBElement extends SVGComponentTransferFunctionElement {}

export class SVGFEFuncGElement extends SVGComponentTransferFunctionElement {}

export class SVGFEFuncRElement extends SVGComponentTransferFunctionElement {}

export class SVGFEGaussianBlurElement extends SVGElement {}

export class SVGFEImageElement extends SVGElement {}

export class SVGFEMergeElement extends SVGElement {}

export class SVGFEMergeNodeElement extends SVGElement {}

export class SVGFEMorphologyElement extends SVGElement {}

export class SVGFEOffsetElement extends SVGElement {}

export class SVGFEPointLightElement extends SVGElement {}

export class SVGFESpecularLightingElement extends SVGElement {}

export class SVGFESpotLightElement extends SVGElement {}

export class SVGFETileElement extends SVGElement {}

export class SVGFETurbulenceElement extends SVGElement {}

export class SVGFilterElement extends SVGElement {}

export class SVGForeignObjectElement extends SVGGraphicsElement {}

export class SVGGElement extends SVGGraphicsElement {}

export class SVGGradientElement extends SVGElement {}

export class SVGImageElement extends SVGGraphicsElement {}

export class SVGLineElement extends SVGGeometryElement {}

export class SVGLinearGradientElement extends SVGGradientElement {}

export class SVGMPathElement extends SVGElement {}

export class SVGMarkerElement extends SVGElement {}

export class SVGMaskElement extends SVGElement {}

export class SVGMetadataElement extends SVGElement {}

export class SVGPathElement extends SVGGeometryElement {}

export class SVGPatternElement extends SVGElement {}

export class SVGPolygonElement extends SVGGeometryElement {}

export class SVGPolylineElement extends SVGGeometryElement {}

export class SVGRadialGradientElement extends SVGGradientElement {}

export class SVGRectElement extends SVGGeometryElement {}

export class SVGSVGElement extends SVGGraphicsElement {}

export class SVGSetElement extends SVGAnimationElement {}

export class SVGStopElement extends SVGElement {}

export class SVGSwitchElement extends SVGGraphicsElement {}

export class SVGSymbolElement extends SVGGraphicsElement {}

export class SVGTextContentElement extends SVGGraphicsElement {}

export class SVGTextPositioningElement extends SVGTextContentElement {}

export class SVGTSpanElement extends SVGTextPositioningElement {}

export class SVGTextElement extends SVGTextPositioningElement {}

export class SVGTextPathElement extends SVGTextContentElement {}

export class SVGTitleElement extends SVGElement {}

export class SVGUseElement extends SVGGraphicsElement {}

export class SVGViewElement extends SVGElement {}

export class SVGStyleElement extends SVGElement {
  /** When the wrapper was made, which orders style sheets by owner (`activeSheets`). */
  readonly [CREATION_ORDER] = nextStyleOwnerOrder();
  #sheet: CSSStyleSheet | null = null;
  #sheetText = "";
  #sheetStamp = -1;
  #sheetStore: NativeDocumentBinding | null = null;

  get [Symbol.toStringTag](): string {
    return "SVGStyleElement";
  }

  get media(): string {
    return getAttributeOf(this, "media") ?? "all";
  }

  set media(value: string) {
    setAttributeOf(this, "media", String(value));
  }

  get type(): string {
    return getAttributeOf(this, "type") ?? "text/css";
  }

  set type(value: string) {
    setAttributeOf(this, "type", String(value));
  }

  get title(): string {
    return getAttributeOf(this, "title") ?? "";
  }

  set title(value: string) {
    setAttributeOf(this, "title", String(value));
  }

  // As in Chromium, `disabled` is the sheet's flag: false and ignored without a sheet.
  get disabled(): boolean {
    return this.sheet?.disabled ?? false;
  }

  set disabled(value: boolean) {
    const sheet = this.sheet;
    if (sheet) {
      sheet.disabled = Boolean(value);
    }
  }

  get sheet(): CSSStyleSheet | null {
    if (!this.isConnected) {
      return null;
    }
    this.#sheet ??= createOwnedStyleSheet("", this);
    // The text changes only with the element's children, so skip reading it
    // (all of a framework's stylesheet, often) after unrelated mutations.
    flushPendingElementInit(this);
    const store = this[NODE_DOCUMENT]._native;
    const stamp = store.childrenStamp(this[NODE_ID]);
    if (stamp !== this.#sheetStamp || store !== this.#sheetStore) {
      this.#sheetStamp = stamp;
      this.#sheetStore = store;
      const text = this.textContent;
      if (text !== this.#sheetText) {
        this.#sheet._replaceText(text);
        this.#sheetText = text;
      }
    }
    this.#sheet._syncOwnerAttributes(getAttributeOf(this, "media"), getAttributeOf(this, "title"));
    return this.#sheet;
  }
}

export class SVGScriptElement extends SVGElement {
  get [Symbol.toStringTag](): string {
    return "SVGScriptElement";
  }

  get type(): string {
    return getAttributeOf(this, "type") ?? "";
  }

  set type(value: string) {
    setAttributeOf(this, "type", String(value));
  }
}

installSVGElementAccessors(SVGElement.prototype, {
  SVGAElement,
  SVGAnimateElement,
  SVGAnimateMotionElement,
  SVGAnimateTransformElement,
  SVGAnimationElement,
  SVGCircleElement,
  SVGClipPathElement,
  SVGComponentTransferFunctionElement,
  SVGDefsElement,
  SVGDescElement,
  SVGEllipseElement,
  SVGFEBlendElement,
  SVGFEColorMatrixElement,
  SVGFEComponentTransferElement,
  SVGFECompositeElement,
  SVGFEConvolveMatrixElement,
  SVGFEDiffuseLightingElement,
  SVGFEDisplacementMapElement,
  SVGFEDistantLightElement,
  SVGFEDropShadowElement,
  SVGFEFloodElement,
  SVGFEFuncAElement,
  SVGFEFuncBElement,
  SVGFEFuncGElement,
  SVGFEFuncRElement,
  SVGFEGaussianBlurElement,
  SVGFEImageElement,
  SVGFEMergeElement,
  SVGFEMergeNodeElement,
  SVGFEMorphologyElement,
  SVGFEOffsetElement,
  SVGFEPointLightElement,
  SVGFESpecularLightingElement,
  SVGFESpotLightElement,
  SVGFETileElement,
  SVGFETurbulenceElement,
  SVGFilterElement,
  SVGForeignObjectElement,
  SVGGElement,
  SVGGeometryElement,
  SVGGradientElement,
  SVGGraphicsElement,
  SVGImageElement,
  SVGLineElement,
  SVGLinearGradientElement,
  SVGMPathElement,
  SVGMarkerElement,
  SVGMaskElement,
  SVGMetadataElement,
  SVGPathElement,
  SVGPatternElement,
  SVGPolygonElement,
  SVGPolylineElement,
  SVGRadialGradientElement,
  SVGRectElement,
  SVGSVGElement,
  SVGScriptElement,
  SVGSetElement,
  SVGStopElement,
  SVGStyleElement,
  SVGSwitchElement,
  SVGSymbolElement,
  SVGTSpanElement,
  SVGTextContentElement,
  SVGTextElement,
  SVGTextPathElement,
  SVGTextPositioningElement,
  SVGTitleElement,
  SVGUseElement,
  SVGViewElement,
  SVGAngle,
  SVGLength,
  SVGPreserveAspectRatio,
  SVGTransform,
  SVGUnitTypes
});

defineReflectedAttributes(SVGAElement.prototype, {
  download: "string",
  ping: "string",
  rel: "string",
  hreflang: "string",
  type: "string",
  referrerPolicy: {
    type: { keywords: [...VALID_REFERRER_POLICIES] },
    attribute: "referrerpolicy"
  }
});

Object.defineProperty(SVGAElement.prototype, "relList", {
  configurable: true,
  enumerable: true,
  get(this: SVGAElement): DOMTokenList {
    return cachedSVGRelList(this);
  },
  set(this: SVGAElement, value: unknown) {
    setAttributeOf(this, "rel", String(value));
  }
});

const svgRelLists = new WeakMap<SVGAElement, DOMTokenList>();

function cachedSVGRelList(element: SVGAElement): DOMTokenList {
  let list = svgRelLists.get(element);
  if (!list) {
    list = new DOMTokenList(element, "rel");
    svgRelLists.set(element, list);
  }
  return list;
}

Object.defineProperty(SVGElement.prototype, "nonce", nonceDescriptor);
Object.defineProperty(SVGElement.prototype, "dataset", datasetDescriptor);
