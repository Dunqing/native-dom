import {
  constructCustomElementOrReport,
  customElementFailed,
  notifyCustomElementExistingAttributes
} from "./custom-element-lifecycle.js";
import { markCustomElementCandidateSubtree } from "./custom-element-candidates.js";
import type { CustomElementDefinition } from "./custom-elements.js";
import { asciiLowercase, isKnownHTMLElementName } from "./element-names.js";
import {
  HTMLAnchorElement,
  HTMLAreaElement,
  HTMLAudioElement,
  HTMLBaseElement,
  HTMLBRElement,
  HTMLDivElement,
  HTMLHeadElement,
  HTMLHeadingElement,
  HTMLHRElement,
  HTMLDListElement,
  HTMLMenuElement,
  HTMLDirectoryElement,
  HTMLFontElement,
  HTMLFrameElement,
  HTMLFrameSetElement,
  HTMLMarqueeElement,
  HTMLParagraphElement,
  HTMLPictureElement,
  HTMLPreElement,
  HTMLSpanElement,
  HTMLBodyElement,
  HTMLButtonElement,
  HTMLCanvasElement,
  HTMLDataElement,
  HTMLDataListElement,
  HTMLDetailsElement,
  HTMLDialogElement,
  HTMLFieldSetElement,
  HTMLFormElement,
  HTMLHtmlElement,
  HTMLIFrameElement,
  HTMLImageElement,
  HTMLInputElement,
  HTMLLabelElement,
  HTMLLegendElement,
  HTMLLIElement,
  HTMLLinkElement,
  HTMLMapElement,
  HTMLMetaElement,
  HTMLMeterElement,
  HTMLModElement,
  HTMLObjectElement,
  HTMLOListElement,
  HTMLOptGroupElement,
  HTMLOptionElement,
  HTMLOutputElement,
  HTMLParamElement,
  HTMLProgressElement,
  HTMLQuoteElement,
  HTMLScriptElement,
  HTMLSelectElement,
  HTMLSlotElement,
  HTMLSourceElement,
  HTMLStyleElement,
  HTMLTableCaptionElement,
  HTMLTableCellElement,
  HTMLTableColElement,
  HTMLTableElement,
  HTMLTableRowElement,
  HTMLTableSectionElement,
  HTMLTemplateElement,
  HTMLTextAreaElement,
  HTMLTimeElement,
  HTMLTitleElement,
  HTMLTrackElement,
  HTMLUListElement,
  HTMLUnknownElement,
  HTMLVideoElement,
  HTMLElement,
  HTMLEmbedElement,
  SVGElement,
  SVGAElement,
  SVGAnimateElement,
  SVGAnimateMotionElement,
  SVGAnimateTransformElement,
  SVGCircleElement,
  SVGClipPathElement,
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
  SVGTextElement,
  SVGTextPathElement,
  SVGTitleElement,
  SVGUseElement,
  SVGViewElement,
  type Document
} from "./index.js";
import type { NodeId } from "./node-id.js";

export function createHTMLElementWrapper(
  document: Document,
  id: NodeId,
  nodeName: string
): HTMLElement {
  return (
    createCustomElementWrapper(document, id, nodeName) ??
    createBuiltinHTMLElementWrapper(document, id, nodeName)
  );
}

/** createElement already resolved its registry. Never retry with the global one. */
export function createBuiltinHTMLElementWrapper(
  document: Document,
  id: NodeId,
  nodeName: string
): HTMLElement {
  switch (nodeName) {
    case "DIV":
      return new HTMLDivElement(document, id, nodeName);
    case "SPAN":
      return new HTMLSpanElement(document, id, nodeName);
    case "P":
      return new HTMLParagraphElement(document, id, nodeName);
    case "BR":
      return new HTMLBRElement(document, id, nodeName);
    case "H1":
    case "H2":
    case "H3":
    case "H4":
    case "H5":
    case "H6":
      return new HTMLHeadingElement(document, id, nodeName);
    case "HEAD":
      return new HTMLHeadElement(document, id, nodeName);
    case "HR":
      return new HTMLHRElement(document, id, nodeName);
    case "DL":
      return new HTMLDListElement(document, id, nodeName);
    case "MENU":
      return new HTMLMenuElement(document, id, nodeName);
    case "DIR":
      return new HTMLDirectoryElement(document, id, nodeName);
    case "FONT":
      return new HTMLFontElement(document, id, nodeName);
    case "FRAME":
      return new HTMLFrameElement(document, id, nodeName);
    case "FRAMESET":
      return new HTMLFrameSetElement(document, id, nodeName);
    case "MARQUEE":
      return new HTMLMarqueeElement(document, id, nodeName);
    case "PICTURE":
      return new HTMLPictureElement(document, id, nodeName);
    case "PRE":
    case "LISTING":
    case "XMP":
      return new HTMLPreElement(document, id, nodeName);
    case "A":
      return new HTMLAnchorElement(document, id, nodeName);
    case "AREA":
      return new HTMLAreaElement(document, id, nodeName);
    case "AUDIO":
      return new HTMLAudioElement(document, id, nodeName);
    case "BASE":
      return new HTMLBaseElement(document, id, nodeName);
    case "BLOCKQUOTE":
    case "Q":
      return new HTMLQuoteElement(document, id, nodeName);
    case "BUTTON":
      return new HTMLButtonElement(document, id, nodeName);
    case "CANVAS":
      return new HTMLCanvasElement(document, id, nodeName);
    case "CAPTION":
      return new HTMLTableCaptionElement(document, id, nodeName);
    case "COL":
    case "COLGROUP":
      return new HTMLTableColElement(document, id, nodeName);
    case "DATA":
      return new HTMLDataElement(document, id, nodeName);
    case "DATALIST":
      return new HTMLDataListElement(document, id, nodeName);
    case "DETAILS":
      return new HTMLDetailsElement(document, id, nodeName);
    case "DEL":
    case "INS":
      return new HTMLModElement(document, id, nodeName);
    case "DIALOG":
      return new HTMLDialogElement(document, id, nodeName);
    case "EMBED":
      return new HTMLEmbedElement(document, id, nodeName);
    case "FIELDSET":
      return new HTMLFieldSetElement(document, id, nodeName);
    case "FORM":
      return new HTMLFormElement(document, id, nodeName);
    case "HTML":
      return new HTMLHtmlElement(document, id, nodeName);
    case "BODY":
      return new HTMLBodyElement(document, id, nodeName);
    case "IMG":
      return new HTMLImageElement(document, id, nodeName);
    case "IFRAME":
      return new HTMLIFrameElement(document, id, nodeName);
    case "INPUT":
      return new HTMLInputElement(document, id, nodeName);
    case "LABEL":
      return new HTMLLabelElement(document, id, nodeName);
    case "LEGEND":
      return new HTMLLegendElement(document, id, nodeName);
    case "LI":
      return new HTMLLIElement(document, id, nodeName);
    case "LINK":
      return new HTMLLinkElement(document, id, nodeName);
    case "MAP":
      return new HTMLMapElement(document, id, nodeName);
    case "META":
      return new HTMLMetaElement(document, id, nodeName);
    case "METER":
      return new HTMLMeterElement(document, id, nodeName);
    case "OBJECT":
      return new HTMLObjectElement(document, id, nodeName);
    case "OL":
      return new HTMLOListElement(document, id, nodeName);
    case "OPTGROUP":
      return new HTMLOptGroupElement(document, id, nodeName);
    case "OPTION":
      return new HTMLOptionElement(document, id, nodeName);
    case "OUTPUT":
      return new HTMLOutputElement(document, id, nodeName);
    case "PARAM":
      return new HTMLParamElement(document, id, nodeName);
    case "PROGRESS":
      return new HTMLProgressElement(document, id, nodeName);
    case "SCRIPT":
      return new HTMLScriptElement(document, id, nodeName);
    case "SELECT":
      return new HTMLSelectElement(document, id, nodeName);
    case "SLOT":
      return new HTMLSlotElement(document, id, nodeName);
    case "SOURCE":
      return new HTMLSourceElement(document, id, nodeName);
    case "STYLE":
      return new HTMLStyleElement(document, id, nodeName);
    case "TABLE":
      return new HTMLTableElement(document, id, nodeName);
    case "TBODY":
    case "TFOOT":
    case "THEAD":
      return new HTMLTableSectionElement(document, id, nodeName);
    case "TD":
    case "TH":
      return new HTMLTableCellElement(document, id, nodeName);
    case "TEMPLATE":
      return new HTMLTemplateElement(document, id, nodeName);
    case "TIME":
      return new HTMLTimeElement(document, id, nodeName);
    case "TITLE":
      return new HTMLTitleElement(document, id, nodeName);
    case "TRACK":
      return new HTMLTrackElement(document, id, nodeName);
    case "TR":
      return new HTMLTableRowElement(document, id, nodeName);
    case "TEXTAREA":
      return new HTMLTextAreaElement(document, id, nodeName);
    case "UL":
      return new HTMLUListElement(document, id, nodeName);
    case "VIDEO":
      return new HTMLVideoElement(document, id, nodeName);
    default: {
      if (!nodeName.includes("-")) {
        return isKnownHTMLElementName(nodeName)
          ? new HTMLElement(document, id, nodeName)
          : new HTMLUnknownElement(document, id, nodeName);
      }
      // A custom element not constructed here (undefined, in template
      // contents, or failed) is upgraded once inserted where it can be.
      const element = new HTMLElement(document, id, nodeName);
      markCustomElementCandidateSubtree(element);
      return element;
    }
  }
}

function createCustomElementWrapper(
  document: Document,
  id: NodeId,
  nodeName: string
): HTMLElement | null {
  if (
    document._customElementConstructionSuppressed > 0 ||
    !document._hasCustomElementDefinitions()
  ) {
    return null;
  }
  const registry = document.customElementRegistry;
  if (!registry) return null;
  // Only a customized built-in definition applies to a name without a hyphen.
  if (!nodeName.includes("-") && !registry._hasCustomizedBuiltIns()) {
    return null;
  }
  const localName = asciiLowercase(nodeName);
  const isValue = document._native.getAttribute(id, "is");
  const definitionName = isValue ?? localName;
  if (!definitionName.includes("-")) {
    return null;
  }
  const definition: CustomElementDefinition | undefined = registry._definitionFor(definitionName);
  if (
    !definition ||
    (isValue ? definition.extends !== localName : definition.extends !== undefined) ||
    customElementFailed(document, id) ||
    document._native.isInTemplateContents(id)
  ) {
    return null;
  }
  const element = constructCustomElementOrReport(document, id, nodeName, definition);
  // The parser appends a created element's attributes after its constructor
  // (innerHTML's fragment parser upgrades it on insertion, which enqueues the
  // same callbacks), so attributeChangedCallback runs for each observed one.
  if (element) {
    notifyCustomElementExistingAttributes(element);
  }
  return element;
}

// The interface of each SVG element, by local name (case-sensitive: a
// "clippath" is a plain SVGElement), as Chromium 158 has them.
// Built on first use: this module loads before index.ts defines the classes.
let svgElementInterfaces: Map<string, typeof SVGElement> | undefined;
let svgElementInterfacesByLowercase: Map<string, typeof SVGElement> | undefined;
const svgElementInterfaceEntries = (): [string, typeof SVGElement][] => [
  ["a", SVGAElement],
  ["animate", SVGAnimateElement],
  ["animateMotion", SVGAnimateMotionElement],
  ["animateTransform", SVGAnimateTransformElement],
  ["circle", SVGCircleElement],
  ["clipPath", SVGClipPathElement],
  ["defs", SVGDefsElement],
  ["desc", SVGDescElement],
  ["ellipse", SVGEllipseElement],
  ["feBlend", SVGFEBlendElement],
  ["feColorMatrix", SVGFEColorMatrixElement],
  ["feComponentTransfer", SVGFEComponentTransferElement],
  ["feComposite", SVGFECompositeElement],
  ["feConvolveMatrix", SVGFEConvolveMatrixElement],
  ["feDiffuseLighting", SVGFEDiffuseLightingElement],
  ["feDisplacementMap", SVGFEDisplacementMapElement],
  ["feDistantLight", SVGFEDistantLightElement],
  ["feDropShadow", SVGFEDropShadowElement],
  ["feFlood", SVGFEFloodElement],
  ["feFuncA", SVGFEFuncAElement],
  ["feFuncB", SVGFEFuncBElement],
  ["feFuncG", SVGFEFuncGElement],
  ["feFuncR", SVGFEFuncRElement],
  ["feGaussianBlur", SVGFEGaussianBlurElement],
  ["feImage", SVGFEImageElement],
  ["feMerge", SVGFEMergeElement],
  ["feMergeNode", SVGFEMergeNodeElement],
  ["feMorphology", SVGFEMorphologyElement],
  ["feOffset", SVGFEOffsetElement],
  ["fePointLight", SVGFEPointLightElement],
  ["feSpecularLighting", SVGFESpecularLightingElement],
  ["feSpotLight", SVGFESpotLightElement],
  ["feTile", SVGFETileElement],
  ["feTurbulence", SVGFETurbulenceElement],
  ["filter", SVGFilterElement],
  ["foreignObject", SVGForeignObjectElement],
  ["g", SVGGElement],
  ["image", SVGImageElement],
  ["line", SVGLineElement],
  ["linearGradient", SVGLinearGradientElement],
  ["marker", SVGMarkerElement],
  ["mask", SVGMaskElement],
  ["metadata", SVGMetadataElement],
  ["mpath", SVGMPathElement],
  ["path", SVGPathElement],
  ["pattern", SVGPatternElement],
  ["polygon", SVGPolygonElement],
  ["polyline", SVGPolylineElement],
  ["radialGradient", SVGRadialGradientElement],
  ["rect", SVGRectElement],
  ["script", SVGScriptElement],
  ["set", SVGSetElement],
  ["stop", SVGStopElement],
  ["style", SVGStyleElement],
  ["svg", SVGSVGElement],
  ["switch", SVGSwitchElement],
  ["symbol", SVGSymbolElement],
  ["text", SVGTextElement],
  ["textPath", SVGTextPathElement],
  ["title", SVGTitleElement],
  ["tspan", SVGTSpanElement],
  ["use", SVGUseElement],
  ["view", SVGViewElement]
];

export function createSVGElementWrapper(
  document: Document,
  id: NodeId,
  nodeName: string
): SVGElement {
  // A name createElementNS recorded matches case-sensitively; a parsed
  // element's (clipPath, which the parser adjusts) by its lowercase form.
  const recorded = document._recordedLocalName(id);
  svgElementInterfaces ??= new Map(svgElementInterfaceEntries());
  svgElementInterfacesByLowercase ??= new Map(
    svgElementInterfaceEntries().map(([name, value]) => [asciiLowercase(name), value])
  );
  const Interface =
    (recorded === undefined
      ? svgElementInterfacesByLowercase.get(asciiLowercase(nodeName))
      : svgElementInterfaces.get(recorded)) ?? SVGElement;
  return new Interface(document, id, nodeName);
}
