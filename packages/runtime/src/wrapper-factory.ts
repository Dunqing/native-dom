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

// The interface of each HTML element with one of its own, by uppercase node
// name. Built on first use, once per realm: this module loads before index.ts
// defines the classes.
let htmlElementInterfaces: Map<string, typeof HTMLElement> | undefined;
const htmlElementInterfaceEntries = (): [string, typeof HTMLElement][] => [
  ["DIV", HTMLDivElement],
  ["SPAN", HTMLSpanElement],
  ["P", HTMLParagraphElement],
  ["BR", HTMLBRElement],
  ["H1", HTMLHeadingElement],
  ["H2", HTMLHeadingElement],
  ["H3", HTMLHeadingElement],
  ["H4", HTMLHeadingElement],
  ["H5", HTMLHeadingElement],
  ["H6", HTMLHeadingElement],
  ["HEAD", HTMLHeadElement],
  ["HR", HTMLHRElement],
  ["DL", HTMLDListElement],
  ["MENU", HTMLMenuElement],
  ["DIR", HTMLDirectoryElement],
  ["FONT", HTMLFontElement],
  ["FRAME", HTMLFrameElement],
  ["FRAMESET", HTMLFrameSetElement],
  ["MARQUEE", HTMLMarqueeElement],
  ["PICTURE", HTMLPictureElement],
  ["PRE", HTMLPreElement],
  ["LISTING", HTMLPreElement],
  ["XMP", HTMLPreElement],
  ["A", HTMLAnchorElement],
  ["AREA", HTMLAreaElement],
  ["AUDIO", HTMLAudioElement],
  ["BASE", HTMLBaseElement],
  ["BLOCKQUOTE", HTMLQuoteElement],
  ["Q", HTMLQuoteElement],
  ["BUTTON", HTMLButtonElement],
  ["CANVAS", HTMLCanvasElement],
  ["CAPTION", HTMLTableCaptionElement],
  ["COL", HTMLTableColElement],
  ["COLGROUP", HTMLTableColElement],
  ["DATA", HTMLDataElement],
  ["DATALIST", HTMLDataListElement],
  ["DETAILS", HTMLDetailsElement],
  ["DEL", HTMLModElement],
  ["INS", HTMLModElement],
  ["DIALOG", HTMLDialogElement],
  ["EMBED", HTMLEmbedElement],
  ["FIELDSET", HTMLFieldSetElement],
  ["FORM", HTMLFormElement],
  ["HTML", HTMLHtmlElement],
  ["BODY", HTMLBodyElement],
  ["IMG", HTMLImageElement],
  ["IFRAME", HTMLIFrameElement],
  ["INPUT", HTMLInputElement],
  ["LABEL", HTMLLabelElement],
  ["LEGEND", HTMLLegendElement],
  ["LI", HTMLLIElement],
  ["LINK", HTMLLinkElement],
  ["MAP", HTMLMapElement],
  ["META", HTMLMetaElement],
  ["METER", HTMLMeterElement],
  ["OBJECT", HTMLObjectElement],
  ["OL", HTMLOListElement],
  ["OPTGROUP", HTMLOptGroupElement],
  ["OPTION", HTMLOptionElement],
  ["OUTPUT", HTMLOutputElement],
  ["PARAM", HTMLParamElement],
  ["PROGRESS", HTMLProgressElement],
  ["SCRIPT", HTMLScriptElement],
  ["SELECT", HTMLSelectElement],
  ["SLOT", HTMLSlotElement],
  ["SOURCE", HTMLSourceElement],
  ["STYLE", HTMLStyleElement],
  ["TABLE", HTMLTableElement],
  ["TBODY", HTMLTableSectionElement],
  ["TFOOT", HTMLTableSectionElement],
  ["THEAD", HTMLTableSectionElement],
  ["TD", HTMLTableCellElement],
  ["TH", HTMLTableCellElement],
  ["TEMPLATE", HTMLTemplateElement],
  ["TIME", HTMLTimeElement],
  ["TITLE", HTMLTitleElement],
  ["TRACK", HTMLTrackElement],
  ["TR", HTMLTableRowElement],
  ["TEXTAREA", HTMLTextAreaElement],
  ["UL", HTMLUListElement],
  ["VIDEO", HTMLVideoElement]
];

/** createElement already resolved its registry. Never retry with the global one. */
export function createBuiltinHTMLElementWrapper(
  document: Document,
  id: NodeId,
  nodeName: string
): HTMLElement {
  // A Map from node name to interface instead of an 81-case string switch.
  // V8 builds a jump table only for Smi case labels (IsSwitchOptimizable,
  // src/interpreter/bytecode-generator.cc in V8 12.4 to 14.6); string cases
  // are a chain of strict-equality tests in order, and node names aren't
  // internalized, so each test compares strings: about 1.4 ns per case passed.
  // Constructing the wrapper included, on Node 22/24/26: LI (case 51) 65-75 ns
  // to 16-19, UL (case 80) 93-108 to 16-17, DIV (case 1) 12-17 to 15-22, a
  // Mantine-like mix of 32 tags 98-118 to 60-68. No screen counter changed,
  // and Mantine showed no difference within its noise (t684 on 38d3d32, see
  // docs/design/performance.md, "Look up element interfaces in a Map").
  htmlElementInterfaces ??= new Map(htmlElementInterfaceEntries());
  const Interface = htmlElementInterfaces.get(nodeName);
  if (Interface !== undefined) {
    return new Interface(document, id, nodeName);
  }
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
