import { beginPrototypeSetup } from "../prototype-setup.js";
import { getAttributeOf, setAttributeOf } from "../attribute-access.js";
import { DOMMatrix } from "../layout/dom-matrix.js";
import { hasNativeLayout } from "../layout/layout.js";
import * as svgGeometry from "./geometry.js";
import type { Element as RuntimeElement } from "../index.js";
import { DOMRect } from "../layout/geometry.js";
import { cachedCollection } from "../collections.js";
import { DOMException } from "../errors.js";
import { ILLEGAL_CONSTRUCTOR_SYMBOL } from "../internal-symbols.js";
import {
  access,
  SVGAnimatedLength,
  SVGAnimatedString,
  SVGAnimatedNumber,
  SVGAnimatedLengthList,
  SVGAnimatedBoolean,
  SVGAnimatedInteger,
  SVGAnimatedNumberList,
  SVGStringList,
  SVGAnimatedEnumeration,
  numberValue,
  formatNumber,
  SVGNumber,
  SVGLength
} from "./values.js";
import type { AttributeHost, AttributeAccess } from "./values.js";
import {
  SVGAnimatedAngle,
  SVGAnimatedRect,
  SVGPoint,
  SVGPointList,
  SVGAngle,
  SVGRect
} from "./coordinates.js";
import {
  SVGAnimatedPreserveAspectRatio,
  SVGAnimatedTransformList,
  enumOptions,
  SVGMatrix,
  SVGTransform
} from "./transforms.js";

const lengthProperties = new Set([
  "cx",
  "cy",
  "fr",
  "fx",
  "fy",
  "height",
  "markerHeight",
  "markerWidth",
  "r",
  "refX",
  "refY",
  "rx",
  "ry",
  "startOffset",
  "textLength",
  "width",
  "x1",
  "x2",
  "y1",
  "y2"
]);

const numberProperties = new Set([
  "amplitude",
  "azimuth",
  "baseFrequencyX",
  "baseFrequencyY",
  "bias",
  "diffuseConstant",
  "divisor",
  "elevation",
  "exponent",
  "intercept",
  "k1",
  "k2",
  "k3",
  "k4",
  "kernelUnitLengthX",
  "kernelUnitLengthY",
  "limitingConeAngle",
  "offset",
  "pathLength",
  "pointsAtX",
  "pointsAtY",
  "pointsAtZ",
  "radiusX",
  "radiusY",
  "scale",
  "seed",
  "slope",
  "specularConstant",
  "specularExponent",
  "stdDeviationX",
  "stdDeviationY",
  "surfaceScale",
  "z"
]);

const integerProperties = new Set(["numOctaves", "orderX", "orderY", "targetX", "targetY"]);
const numberListProperties = new Set(["kernelMatrix", "rotate", "tableValues", "values"]);
const stringProperties = new Map([
  ["href", "href"],
  ["in1", "in"],
  ["in2", "in2"],
  ["result", "result"],
  ["target", "target"]
]);
const stringListProperties = new Set(["requiredExtensions", "systemLanguage"]);
const enumProperties = new Set([
  "clipPathUnits",
  "edgeMode",
  "filterUnits",
  "gradientUnits",
  "lengthAdjust",
  "markerUnits",
  "maskContentUnits",
  "maskUnits",
  "method",
  "mode",
  "operator",
  "orientType",
  "patternContentUnits",
  "patternUnits",
  "primitiveUnits",
  "side",
  "spacing",
  "spreadMethod",
  "stitchTiles",
  "type",
  "xChannelSelector",
  "yChannelSelector"
]);

// The members of each SVG element interface, as Chromium 158 places them
// (SVGAElement's DOMString members, type among them, are defined in elements.ts). The
// accessors and methods below are defined once on a holder and copied to the
// interfaces that have them, so an element exposes only its own interface's
// members ("x" in a <g> is false) and SVGGElement.prototype has getBBox.
export const SVG_INTERFACE_MEMBERS: Record<string, readonly string[]> = {
  SVGAElement: [
    "target",
    "download",
    "ping",
    "rel",
    "relList",
    "referrerPolicy",
    "hreflang",
    "href"
  ],
  SVGAnimationElement: [
    "targetElement",
    "onbegin",
    "onend",
    "onrepeat",
    "requiredExtensions",
    "systemLanguage",
    "beginElement",
    "beginElementAt",
    "endElement",
    "endElementAt",
    "getCurrentTime",
    "getSimpleDuration",
    "getStartTime"
  ],
  SVGCircleElement: ["cx", "cy", "r"],
  SVGClipPathElement: ["clipPathUnits", "transform"],
  SVGComponentTransferFunctionElement: [
    "type",
    "tableValues",
    "slope",
    "intercept",
    "amplitude",
    "exponent",
    "offset"
  ],
  SVGEllipseElement: ["cx", "cy", "rx", "ry"],
  SVGFEBlendElement: ["in1", "in2", "mode", "x", "y", "width", "height", "result"],
  SVGFEColorMatrixElement: ["in1", "type", "values", "x", "y", "width", "height", "result"],
  SVGFEComponentTransferElement: ["in1", "x", "y", "width", "height", "result"],
  SVGFECompositeElement: [
    "in2",
    "in1",
    "operator",
    "k1",
    "k2",
    "k3",
    "k4",
    "x",
    "y",
    "width",
    "height",
    "result"
  ],
  SVGFEConvolveMatrixElement: [
    "in1",
    "orderX",
    "orderY",
    "kernelMatrix",
    "divisor",
    "bias",
    "targetX",
    "targetY",
    "edgeMode",
    "kernelUnitLengthX",
    "kernelUnitLengthY",
    "preserveAlpha",
    "x",
    "y",
    "width",
    "height",
    "result"
  ],
  SVGFEDiffuseLightingElement: [
    "in1",
    "surfaceScale",
    "diffuseConstant",
    "kernelUnitLengthX",
    "kernelUnitLengthY",
    "x",
    "y",
    "width",
    "height",
    "result"
  ],
  SVGFEDisplacementMapElement: [
    "in1",
    "in2",
    "scale",
    "xChannelSelector",
    "yChannelSelector",
    "x",
    "y",
    "width",
    "height",
    "result"
  ],
  SVGFEDistantLightElement: ["azimuth", "elevation"],
  SVGFEDropShadowElement: [
    "in1",
    "dx",
    "dy",
    "stdDeviationX",
    "stdDeviationY",
    "x",
    "y",
    "width",
    "height",
    "result",
    "setStdDeviation"
  ],
  SVGFEFloodElement: ["x", "y", "width", "height", "result"],
  SVGFEGaussianBlurElement: [
    "in1",
    "stdDeviationX",
    "stdDeviationY",
    "x",
    "y",
    "width",
    "height",
    "result",
    "setStdDeviation"
  ],
  SVGFEImageElement: ["preserveAspectRatio", "x", "y", "width", "height", "result", "href"],
  SVGFEMergeElement: ["x", "y", "width", "height", "result"],
  SVGFEMergeNodeElement: ["in1"],
  SVGFEMorphologyElement: [
    "in1",
    "operator",
    "radiusX",
    "radiusY",
    "x",
    "y",
    "width",
    "height",
    "result"
  ],
  SVGFEOffsetElement: ["in1", "dx", "dy", "x", "y", "width", "height", "result"],
  SVGFEPointLightElement: ["x", "y", "z"],
  SVGFESpecularLightingElement: [
    "in1",
    "surfaceScale",
    "specularConstant",
    "specularExponent",
    "kernelUnitLengthX",
    "kernelUnitLengthY",
    "x",
    "y",
    "width",
    "height",
    "result"
  ],
  SVGFESpotLightElement: [
    "x",
    "y",
    "z",
    "pointsAtX",
    "pointsAtY",
    "pointsAtZ",
    "specularExponent",
    "limitingConeAngle"
  ],
  SVGFETileElement: ["in1", "x", "y", "width", "height", "result"],
  SVGFETurbulenceElement: [
    "baseFrequencyX",
    "baseFrequencyY",
    "numOctaves",
    "seed",
    "stitchTiles",
    "type",
    "x",
    "y",
    "width",
    "height",
    "result"
  ],
  SVGFilterElement: ["filterUnits", "primitiveUnits", "x", "y", "width", "height", "href"],
  SVGForeignObjectElement: ["x", "y", "width", "height"],
  SVGGeometryElement: [
    "pathLength",
    "getPointAtLength",
    "getTotalLength",
    "isPointInFill",
    "isPointInStroke"
  ],
  SVGGradientElement: ["gradientUnits", "gradientTransform", "spreadMethod", "href"],
  SVGGraphicsElement: [
    "transform",
    "nearestViewportElement",
    "farthestViewportElement",
    "requiredExtensions",
    "systemLanguage",
    "getBBox",
    "getCTM",
    "getScreenCTM"
  ],
  SVGImageElement: [
    "x",
    "y",
    "width",
    "height",
    "preserveAspectRatio",
    "decoding",
    "crossOrigin",
    "href",
    "decode"
  ],
  SVGLineElement: ["x1", "y1", "x2", "y2"],
  SVGLinearGradientElement: ["x1", "y1", "x2", "y2"],
  SVGMPathElement: ["href"],
  SVGMarkerElement: [
    "refX",
    "refY",
    "markerUnits",
    "markerWidth",
    "markerHeight",
    "orientType",
    "orientAngle",
    "viewBox",
    "preserveAspectRatio",
    "setOrientToAngle",
    "setOrientToAuto"
  ],
  SVGMaskElement: [
    "maskUnits",
    "maskContentUnits",
    "x",
    "y",
    "width",
    "height",
    "requiredExtensions",
    "systemLanguage"
  ],
  SVGPatternElement: [
    "patternUnits",
    "patternContentUnits",
    "patternTransform",
    "x",
    "y",
    "width",
    "height",
    "viewBox",
    "preserveAspectRatio",
    "href",
    "requiredExtensions",
    "systemLanguage"
  ],
  SVGPolygonElement: ["points", "animatedPoints"],
  SVGPolylineElement: ["points", "animatedPoints"],
  SVGRadialGradientElement: ["cx", "cy", "r", "fx", "fy", "fr"],
  SVGRectElement: ["x", "y", "width", "height", "rx", "ry"],
  SVGSVGElement: [
    "x",
    "y",
    "width",
    "height",
    "currentScale",
    "currentTranslate",
    "viewBox",
    "preserveAspectRatio",
    "zoomAndPan",
    "animationsPaused",
    "checkEnclosure",
    "checkIntersection",
    "createSVGAngle",
    "createSVGLength",
    "createSVGMatrix",
    "createSVGNumber",
    "createSVGPoint",
    "createSVGRect",
    "createSVGTransform",
    "createSVGTransformFromMatrix",
    "deselectAll",
    "forceRedraw",
    "getCurrentTime",
    "getElementById",
    "getEnclosureList",
    "getIntersectionList",
    "pauseAnimations",
    "setCurrentTime",
    "suspendRedraw",
    "unpauseAnimations",
    "unsuspendRedraw",
    "unsuspendRedrawAll"
  ],
  SVGScriptElement: ["href"],
  SVGStopElement: ["offset"],
  SVGSymbolElement: ["viewBox", "preserveAspectRatio"],
  SVGTextContentElement: [
    "textLength",
    "lengthAdjust",
    "getCharNumAtPosition",
    "getComputedTextLength",
    "getEndPositionOfChar",
    "getExtentOfChar",
    "getNumberOfChars",
    "getRotationOfChar",
    "getStartPositionOfChar",
    "getSubStringLength",
    "selectSubString"
  ],
  SVGTextPathElement: ["startOffset", "method", "spacing", "href", "side"],
  SVGTextPositioningElement: ["x", "y", "dx", "dy", "rotate"],
  SVGUseElement: ["x", "y", "width", "height", "href"],
  SVGViewElement: ["viewBox", "preserveAspectRatio", "zoomAndPan"]
};

/** Web IDL constants of the SVG interfaces, as Chromium 158 defines them. */
export const SVG_CONSTANTS: Record<string, Record<string, number>> = {
  SVGAngle: {
    SVG_ANGLETYPE_UNKNOWN: 0,
    SVG_ANGLETYPE_UNSPECIFIED: 1,
    SVG_ANGLETYPE_DEG: 2,
    SVG_ANGLETYPE_RAD: 3,
    SVG_ANGLETYPE_GRAD: 4
  },
  SVGComponentTransferFunctionElement: {
    SVG_FECOMPONENTTRANSFER_TYPE_UNKNOWN: 0,
    SVG_FECOMPONENTTRANSFER_TYPE_IDENTITY: 1,
    SVG_FECOMPONENTTRANSFER_TYPE_TABLE: 2,
    SVG_FECOMPONENTTRANSFER_TYPE_DISCRETE: 3,
    SVG_FECOMPONENTTRANSFER_TYPE_LINEAR: 4,
    SVG_FECOMPONENTTRANSFER_TYPE_GAMMA: 5
  },
  SVGFEBlendElement: {
    SVG_FEBLEND_MODE_UNKNOWN: 0,
    SVG_FEBLEND_MODE_NORMAL: 1,
    SVG_FEBLEND_MODE_MULTIPLY: 2,
    SVG_FEBLEND_MODE_SCREEN: 3,
    SVG_FEBLEND_MODE_DARKEN: 4,
    SVG_FEBLEND_MODE_LIGHTEN: 5,
    SVG_FEBLEND_MODE_OVERLAY: 6,
    SVG_FEBLEND_MODE_COLOR_DODGE: 7,
    SVG_FEBLEND_MODE_COLOR_BURN: 8,
    SVG_FEBLEND_MODE_HARD_LIGHT: 9,
    SVG_FEBLEND_MODE_SOFT_LIGHT: 10,
    SVG_FEBLEND_MODE_DIFFERENCE: 11,
    SVG_FEBLEND_MODE_EXCLUSION: 12,
    SVG_FEBLEND_MODE_HUE: 13,
    SVG_FEBLEND_MODE_SATURATION: 14,
    SVG_FEBLEND_MODE_COLOR: 15,
    SVG_FEBLEND_MODE_LUMINOSITY: 16
  },
  SVGFEColorMatrixElement: {
    SVG_FECOLORMATRIX_TYPE_UNKNOWN: 0,
    SVG_FECOLORMATRIX_TYPE_MATRIX: 1,
    SVG_FECOLORMATRIX_TYPE_SATURATE: 2,
    SVG_FECOLORMATRIX_TYPE_HUEROTATE: 3,
    SVG_FECOLORMATRIX_TYPE_LUMINANCETOALPHA: 4
  },
  SVGFECompositeElement: {
    SVG_FECOMPOSITE_OPERATOR_UNKNOWN: 0,
    SVG_FECOMPOSITE_OPERATOR_OVER: 1,
    SVG_FECOMPOSITE_OPERATOR_IN: 2,
    SVG_FECOMPOSITE_OPERATOR_OUT: 3,
    SVG_FECOMPOSITE_OPERATOR_ATOP: 4,
    SVG_FECOMPOSITE_OPERATOR_XOR: 5,
    SVG_FECOMPOSITE_OPERATOR_ARITHMETIC: 6
  },
  SVGFEConvolveMatrixElement: {
    SVG_EDGEMODE_UNKNOWN: 0,
    SVG_EDGEMODE_DUPLICATE: 1,
    SVG_EDGEMODE_WRAP: 2,
    SVG_EDGEMODE_NONE: 3
  },
  SVGFEDisplacementMapElement: {
    SVG_CHANNEL_UNKNOWN: 0,
    SVG_CHANNEL_R: 1,
    SVG_CHANNEL_G: 2,
    SVG_CHANNEL_B: 3,
    SVG_CHANNEL_A: 4
  },
  SVGFEMorphologyElement: {
    SVG_MORPHOLOGY_OPERATOR_UNKNOWN: 0,
    SVG_MORPHOLOGY_OPERATOR_ERODE: 1,
    SVG_MORPHOLOGY_OPERATOR_DILATE: 2
  },
  SVGFETurbulenceElement: {
    SVG_TURBULENCE_TYPE_UNKNOWN: 0,
    SVG_TURBULENCE_TYPE_FRACTALNOISE: 1,
    SVG_TURBULENCE_TYPE_TURBULENCE: 2,
    SVG_STITCHTYPE_UNKNOWN: 0,
    SVG_STITCHTYPE_STITCH: 1,
    SVG_STITCHTYPE_NOSTITCH: 2
  },
  SVGGradientElement: {
    SVG_SPREADMETHOD_UNKNOWN: 0,
    SVG_SPREADMETHOD_PAD: 1,
    SVG_SPREADMETHOD_REFLECT: 2,
    SVG_SPREADMETHOD_REPEAT: 3
  },
  SVGLength: {
    SVG_LENGTHTYPE_UNKNOWN: 0,
    SVG_LENGTHTYPE_NUMBER: 1,
    SVG_LENGTHTYPE_PERCENTAGE: 2,
    SVG_LENGTHTYPE_EMS: 3,
    SVG_LENGTHTYPE_EXS: 4,
    SVG_LENGTHTYPE_PX: 5,
    SVG_LENGTHTYPE_CM: 6,
    SVG_LENGTHTYPE_MM: 7,
    SVG_LENGTHTYPE_IN: 8,
    SVG_LENGTHTYPE_PT: 9,
    SVG_LENGTHTYPE_PC: 10
  },
  SVGMarkerElement: {
    SVG_MARKERUNITS_UNKNOWN: 0,
    SVG_MARKERUNITS_USERSPACEONUSE: 1,
    SVG_MARKERUNITS_STROKEWIDTH: 2,
    SVG_MARKER_ORIENT_UNKNOWN: 0,
    SVG_MARKER_ORIENT_AUTO: 1,
    SVG_MARKER_ORIENT_ANGLE: 2
  },
  SVGPreserveAspectRatio: {
    SVG_PRESERVEASPECTRATIO_UNKNOWN: 0,
    SVG_PRESERVEASPECTRATIO_NONE: 1,
    SVG_PRESERVEASPECTRATIO_XMINYMIN: 2,
    SVG_PRESERVEASPECTRATIO_XMIDYMIN: 3,
    SVG_PRESERVEASPECTRATIO_XMAXYMIN: 4,
    SVG_PRESERVEASPECTRATIO_XMINYMID: 5,
    SVG_PRESERVEASPECTRATIO_XMIDYMID: 6,
    SVG_PRESERVEASPECTRATIO_XMAXYMID: 7,
    SVG_PRESERVEASPECTRATIO_XMINYMAX: 8,
    SVG_PRESERVEASPECTRATIO_XMIDYMAX: 9,
    SVG_PRESERVEASPECTRATIO_XMAXYMAX: 10,
    SVG_MEETORSLICE_UNKNOWN: 0,
    SVG_MEETORSLICE_MEET: 1,
    SVG_MEETORSLICE_SLICE: 2
  },
  SVGSVGElement: {
    SVG_ZOOMANDPAN_UNKNOWN: 0,
    SVG_ZOOMANDPAN_DISABLE: 1,
    SVG_ZOOMANDPAN_MAGNIFY: 2
  },
  SVGTextContentElement: {
    LENGTHADJUST_UNKNOWN: 0,
    LENGTHADJUST_SPACING: 1,
    LENGTHADJUST_SPACINGANDGLYPHS: 2
  },
  SVGTextPathElement: {
    TEXTPATH_METHODTYPE_UNKNOWN: 0,
    TEXTPATH_METHODTYPE_ALIGN: 1,
    TEXTPATH_METHODTYPE_STRETCH: 2,
    TEXTPATH_SPACINGTYPE_UNKNOWN: 0,
    TEXTPATH_SPACINGTYPE_AUTO: 1,
    TEXTPATH_SPACINGTYPE_EXACT: 2,
    TEXTPATH_SIDETYPE_UNKNOWN: 0,
    TEXTPATH_SIDETYPE_LEFT: 1,
    TEXTPATH_SIDETYPE_RIGHT: 2
  },
  SVGTransform: {
    SVG_TRANSFORM_UNKNOWN: 0,
    SVG_TRANSFORM_MATRIX: 1,
    SVG_TRANSFORM_TRANSLATE: 2,
    SVG_TRANSFORM_SCALE: 3,
    SVG_TRANSFORM_ROTATE: 4,
    SVG_TRANSFORM_SKEWX: 5,
    SVG_TRANSFORM_SKEWY: 6
  },
  SVGUnitTypes: {
    SVG_UNIT_TYPE_UNKNOWN: 0,
    SVG_UNIT_TYPE_USERSPACEONUSE: 1,
    SVG_UNIT_TYPE_OBJECTBOUNDINGBOX: 2
  },
  SVGViewElement: {
    SVG_ZOOMANDPAN_UNKNOWN: 0,
    SVG_ZOOMANDPAN_DISABLE: 1,
    SVG_ZOOMANDPAN_MAGNIFY: 2
  }
};

/** Defines `constants` on an interface object and its prototype, as Web IDL does. */
export function defineSVGConstants(
  constructor: { prototype: object },
  constants: Record<string, number>
): void {
  beginPrototypeSetup(constructor.prototype);
  for (const name of Object.keys(constants)) {
    const descriptor = {
      configurable: false,
      enumerable: true,
      writable: false,
      value: constants[name]
    };
    Object.defineProperty(constructor, name, descriptor);
    Object.defineProperty(constructor.prototype, name, descriptor);
  }
}

/**
 * Installs the SVG element members: SVGElement's own on its prototype, the
 * others on the interfaces SVG_INTERFACE_MEMBERS names, and the constants.
 */
export function installSVGElementAccessors(
  svgElementPrototype: object,
  interfaces: Record<string, { prototype: object }>
): void {
  const holder: Record<string, unknown> = {};
  // Switch holder to dictionary mode before ~150 defineProperty calls to avoid O(N^2) descriptor copies.
  beginPrototypeSetup(holder);
  defineSVGMembers(holder);
  for (const name of ["ownerSVGElement", "viewportElement", "tabIndex"]) {
    Object.defineProperty(
      svgElementPrototype,
      name,
      Object.getOwnPropertyDescriptor(holder, name)!
    );
  }
  const enumerableDescriptors = new Map<string, PropertyDescriptor>();
  for (const name of Object.keys(SVG_INTERFACE_MEMBERS)) {
    const members = SVG_INTERFACE_MEMBERS[name]!;
    const prototype = interfaces[name].prototype;
    beginPrototypeSetup(prototype);
    for (let index = 0; index < members.length; index++) {
      const member = members[index]!;
      let descriptor = enumerableDescriptors.get(member);
      if (descriptor === undefined) {
        const raw = Object.getOwnPropertyDescriptor(holder, member);
        if (!raw) {
          continue;
        }
        descriptor = raw.enumerable ? raw : { ...raw, enumerable: true };
        enumerableDescriptors.set(member, descriptor);
      }
      if (!Object.prototype.hasOwnProperty.call(prototype, member)) {
        Object.defineProperty(prototype, member, descriptor);
      }
    }
  }
  for (const name of Object.keys(SVG_CONSTANTS)) {
    const constructor = interfaces[name];
    if (constructor) {
      defineSVGConstants(constructor, SVG_CONSTANTS[name]!);
    }
  }
}

function defineSVGMembers(prototype: object): void {
  for (const property of lengthProperties) {
    defineGetter(prototype, property, (host) => animatedLength(host, property));
  }
  for (const property of numberProperties) {
    defineGetter(prototype, property, (host) => animatedNumber(host, property));
  }
  for (const property of integerProperties) {
    defineGetter(prototype, property, (host) => animatedInteger(host, property));
  }
  for (const property of numberListProperties) {
    defineGetter(prototype, property, (host) => animatedNumberList(host, property));
  }
  for (const [property, attribute] of stringProperties) {
    defineGetter(prototype, property, (host) => animatedString(host, property, attribute));
  }
  for (const property of stringListProperties) {
    defineGetter(prototype, property, (host) => svgStringList(host, property));
  }
  for (const property of enumProperties) {
    defineGetter(prototype, property, (host) => animatedEnumeration(host, property));
  }
  defineGetter(prototype, "dx", (host) =>
    isSVGTextPositioning(host) ? animatedLengthList(host, "dx") : animatedNumber(host, "dx")
  );
  defineGetter(prototype, "dy", (host) =>
    isSVGTextPositioning(host) ? animatedLengthList(host, "dy") : animatedNumber(host, "dy")
  );
  defineGetter(prototype, "x", (host) =>
    isSVGTextPositioning(host)
      ? animatedLengthList(host, "x")
      : isSVGPointLight(host)
        ? animatedNumber(host, "x")
        : animatedLength(host, "x")
  );
  defineGetter(prototype, "y", (host) =>
    isSVGTextPositioning(host)
      ? animatedLengthList(host, "y")
      : isSVGPointLight(host)
        ? animatedNumber(host, "y")
        : animatedLength(host, "y")
  );
  defineGetter(prototype, "preserveAlpha", (host) => animatedBoolean(host, "preserveAlpha"));
  for (const [property, Value, attribute] of attributeValueProperties) {
    defineGetter(prototype, property, (host) =>
      animated(host, `svg:${property}`, Value, attribute)
    );
  }
  defineGetter(prototype, "currentTranslate", (host) =>
    cachedCollection(host, "svg:currentTranslate", () => new SVGPoint(ILLEGAL_CONSTRUCTOR_SYMBOL))
  );
  defineGetter(prototype, "animatedPoints", (host) =>
    cachedCollection(
      host,
      "svg:animatedPoints",
      () =>
        new SVGPointList(ILLEGAL_CONSTRUCTOR_SYMBOL, null, {
          ...access(host, "points"),
          readOnly: true
        })
    )
  );
  defineCurrentScale(prototype);
  defineSVGElementProperties(prototype);
  defineSVGEventProperties(prototype);
  defineSVGMethods(prototype);
  defineSVGAdditions(prototype);
}

const SVG_NAMESPACE = "http://www.w3.org/2000/svg";

function isOuterOrInnerSVG(element: AttributeHost | null): boolean {
  return (
    element?.localName === "svg" &&
    (element as { namespaceURI?: string }).namespaceURI === SVG_NAMESPACE
  );
}

/** Members added for Chromium 158's interfaces: viewport elements, animation and redraw stubs, zoomAndPan, setOrientToAngle. */
function defineSVGAdditions(prototype: object): void {
  const getters: Record<string, (host: AttributeHost) => unknown> = {
    nearestViewportElement(host) {
      let parent = host.parentElement ?? null;
      while (parent && !isOuterOrInnerSVG(parent)) {
        parent = parent.parentElement ?? null;
      }
      return parent;
    },
    farthestViewportElement(host) {
      let farthest: AttributeHost | null = null;
      for (let parent = host.parentElement ?? null; parent; parent = parent.parentElement ?? null) {
        if (isOuterOrInnerSVG(parent)) {
          farthest = parent;
        }
      }
      return farthest;
    },
    targetElement(host) {
      const href = getAttributeOf(host, "href") ?? getAttributeOf(host, "xlink:href");
      if (href !== null) {
        return href.startsWith("#")
          ? ((
              host.ownerDocument as { getElementById?(id: string): AttributeHost | null } | null
            )?.getElementById?.(href.slice(1)) ?? null)
          : null;
      }
      return host.parentElement ?? null;
    }
  };
  for (const [name, get] of Object.entries(getters)) {
    defineGetter(prototype, name, get);
  }
  // Chromium keeps a set zoomAndPan apart from the attribute (an invalid value
  // reads back as 0) and reads the attribute until one is set.
  const zoomAndPan = new WeakMap<object, number>();
  Object.defineProperty(prototype, "zoomAndPan", {
    configurable: true,
    enumerable: true,
    get() {
      const set = zoomAndPan.get(this);
      if (set !== undefined) {
        return set;
      }
      const value = getAttributeOf(this, "zoomAndPan");
      return value === null || value === "magnify" ? 2 : value === "disable" ? 1 : 0;
    },
    set(value: number) {
      const number = Number(value) & 0xffff;
      zoomAndPan.set(this, number === 1 || number === 2 ? number : 0);
    }
  });
  Object.assign(prototype, {
    // Animations don't run, so these do nothing; Chromium's start at 0.
    beginElement() {},
    beginElementAt(_offset: number) {},
    endElement() {},
    endElementAt(_offset: number) {},
    getStartTime() {
      return 0;
    },
    getSimpleDuration() {
      const duration = clockValueSeconds(getAttributeOf(this, "dur"));
      if (duration === null) {
        throw new DOMException(
          "Failed to execute 'getSimpleDuration' on 'SVGAnimationElement': No simple duration defined.",
          "NotSupportedError"
        );
      }
      return duration;
    },
    // Chromium's redraw methods are no-ops; suspendRedraw returns 1.
    suspendRedraw(_timeout: number) {
      return 1;
    },
    unsuspendRedraw(_id: number) {},
    unsuspendRedrawAll() {},
    forceRedraw() {},
    animationsPaused() {
      return false;
    },
    setOrientToAngle(angle: unknown) {
      if (!(angle instanceof SVGAngle)) {
        throw new TypeError(
          "Failed to execute 'setOrientToAngle' on 'SVGMarkerElement': parameter 1 is not of type 'SVGAngle'."
        );
      }
      setAttributeOf(this, "orient", angle.valueAsString);
    }
  });
}

/** An SMIL clock value ("2s", "500ms", "0:01:30", "1.5"), in seconds, or null. */
function clockValueSeconds(value: string | null): number | null {
  const text = value?.trim() ?? "";
  const timecount = /^(\d+(?:\.\d+)?)(h|min|s|ms)?$/.exec(text);
  if (timecount) {
    const scale = { h: 3600, min: 60, s: 1, ms: 0.001 }[timecount[2] ?? "s"] ?? 1;
    return Number(timecount[1]) * scale;
  }
  const clock = /^(?:(\d+):)?(\d{2}):(\d{2}(?:\.\d+)?)$/.exec(text);
  if (clock) {
    return Number(clock[1] ?? 0) * 3600 + Number(clock[2]) * 60 + Number(clock[3]);
  }
  return null;
}

function defineGetter(
  prototype: object,
  property: string,
  get: (host: AttributeHost) => unknown
): void {
  if (Object.prototype.hasOwnProperty.call(prototype, property)) {
    return;
  }
  Object.defineProperty(prototype, property, {
    configurable: true,
    enumerable: true,
    get() {
      return get(this as AttributeHost);
    }
  });
}

type SVGValueConstructor<T> = new (symbol: symbol, window: null, access: AttributeAccess) => T;

/**
 * The object an SVG attribute's IDL getter returns, created once per element and key. SVG
 * keys start with "svg:", so they share the element's collection table without meeting
 * its other keys.
 */
function animated<T extends object>(
  host: AttributeHost,
  key: string,
  Value: SVGValueConstructor<T>,
  attribute: string
): T {
  return cachedCollection(
    host,
    key,
    () => new Value(ILLEGAL_CONSTRUCTOR_SYMBOL, null, access(host, attribute))
  );
}

/** Members whose objects read and write one attribute: [property, constructor, attribute]. */
const attributeValueProperties: ReadonlyArray<
  readonly [string, SVGValueConstructor<object>, string]
> = [
  ["orientAngle", SVGAnimatedAngle, "orient"],
  ["preserveAspectRatio", SVGAnimatedPreserveAspectRatio, "preserveAspectRatio"],
  ["viewBox", SVGAnimatedRect, "viewBox"],
  ["points", SVGPointList, "points"],
  ["transform", SVGAnimatedTransformList, "transform"],
  ["gradientTransform", SVGAnimatedTransformList, "gradientTransform"],
  ["patternTransform", SVGAnimatedTransformList, "patternTransform"]
];

function animatedLength(host: AttributeHost, property: string): SVGAnimatedLength {
  return cachedCollection(
    host,
    `svg:length:${property}`,
    () => new SVGAnimatedLength(ILLEGAL_CONSTRUCTOR_SYMBOL, null, lengthAccess(host, property))
  );
}

// prettier-ignore
const X_LENGTHS = new Set([
  "x", "x1", "x2", "cx", "rx", "dx", "fx", "refX", "width", "markerWidth", "textLength",
  "startOffset"
]);
// prettier-ignore
const Y_LENGTHS = new Set(["y", "y1", "y2", "cy", "ry", "dy", "fy", "refY", "height", "markerHeight"]);

/**
 * A length attribute's access, with what its relative lengths resolve against: percentages
 * take the viewport's width or height as Chromium's SVGLengthMode names them, else its
 * normalized diagonal.
 */
function lengthAccess(host: AttributeHost, attribute: string): AttributeAccess {
  const axis = X_LENGTHS.has(attribute) ? "x" : Y_LENGTHS.has(attribute) ? "y" : "d";
  return {
    ...access(host, attribute),
    lengthContext: { element: host as unknown as RuntimeElement, axis }
  };
}

function animatedString(
  host: AttributeHost,
  property: string,
  attribute: string
): SVGAnimatedString {
  return cachedCollection(
    host,
    `svg:string:${property}`,
    () =>
      new SVGAnimatedString(
        ILLEGAL_CONSTRUCTOR_SYMBOL,
        null,
        attribute === "href" ? hrefAccess(host) : access(host, attribute)
      )
  );
}

/**
 * SVG 2's `href` reflects the `href` attribute, or the deprecated `xlink:href` when only
 * that one is present.
 */
function hrefAccess(host: AttributeHost): AttributeAccess {
  return {
    getAttribute: () => getAttributeOf(host, "href") ?? getAttributeOf(host, "xlink:href"),
    setAttribute: (value) =>
      setAttributeOf(
        host,
        getAttributeOf(host, "href") === null && getAttributeOf(host, "xlink:href") !== null
          ? "xlink:href"
          : "href",
        value
      )
  };
}

/** The defaults of SVGAnimatedNumber members that aren't 0. */
const numberDefaults: Readonly<Record<string, number>> = {
  amplitude: 1,
  exponent: 1,
  slope: 1,
  specularConstant: 1,
  specularExponent: 1,
  surfaceScale: 1,
  stdDeviationX: 2,
  stdDeviationY: 2
};

function animatedNumber(host: AttributeHost, property: string): SVGAnimatedNumber {
  return cachedCollection(
    host,
    `svg:number:${property}`,
    () =>
      new SVGAnimatedNumber(ILLEGAL_CONSTRUCTOR_SYMBOL, null, {
        ...access(host, property),
        defaultValue: numberDefaults[property] ?? 0
      })
  );
}

function animatedLengthList(host: AttributeHost, property: string): SVGAnimatedLengthList {
  return cachedCollection(
    host,
    `svg:length-list:${property}`,
    () => new SVGAnimatedLengthList(ILLEGAL_CONSTRUCTOR_SYMBOL, null, lengthAccess(host, property))
  );
}

function animatedBoolean(host: AttributeHost, property: string): SVGAnimatedBoolean {
  return animated(host, `svg:boolean:${property}`, SVGAnimatedBoolean, property);
}

function animatedInteger(host: AttributeHost, property: string): SVGAnimatedInteger {
  return animated(host, `svg:integer:${property}`, SVGAnimatedInteger, property);
}

function animatedNumberList(host: AttributeHost, property: string): SVGAnimatedNumberList {
  return animated(host, `svg:number-list:${property}`, SVGAnimatedNumberList, property);
}

function svgStringList(host: AttributeHost, property: string): SVGStringList {
  return animated(host, `svg:string-list:${property}`, SVGStringList, property);
}

function animatedEnumeration(host: AttributeHost, property: string): SVGAnimatedEnumeration {
  return cachedCollection(
    host,
    `svg:enum:${property}`,
    () => new SVGAnimatedEnumeration(ILLEGAL_CONSTRUCTOR_SYMBOL, null, enumOptions(host, property))
  );
}

function defineCurrentScale(prototype: object): void {
  const scale = new WeakMap<object, number>();
  Object.defineProperty(prototype, "currentScale", {
    configurable: true,
    enumerable: true,
    get() {
      return scale.get(this) ?? 1;
    },
    set(value: number) {
      const parsed = numberValue(value, Number.NaN);
      if (Number.isNaN(parsed)) {
        throw new TypeError(
          "Failed to set the 'currentScale' property on 'SVGSVGElement': The provided float value is non-finite."
        );
      }
      scale.set(this, parsed < 1 ? 1 : parsed);
    }
  });
}

function defineSVGElementProperties(prototype: object): void {
  Object.defineProperty(prototype, "ownerSVGElement", {
    configurable: true,
    enumerable: true,
    get() {
      return closestSVGAncestor(this as unknown as AttributeHost);
    }
  });
  Object.defineProperty(prototype, "viewportElement", {
    configurable: true,
    enumerable: true,
    get() {
      return closestSVGAncestor(this as unknown as AttributeHost);
    }
  });
  Object.defineProperty(prototype, "tabIndex", {
    configurable: true,
    enumerable: true,
    get() {
      // An SVG a is focusable by default, as in Chromium; a missing or
      // invalid tabindex gives that default.
      const host = this as unknown as AttributeHost & { localName: string };
      const parsed = /^[\t\n\f\r ]*([-+]?\d+)/.exec(getAttributeOf(host, "tabindex") ?? "");
      return parsed ? Number(parsed[1]) : host.localName === "a" ? 0 : -1;
    },
    set(value: number) {
      if (Number(value) === -1) {
        (this as unknown as AttributeHost).removeAttribute?.("tabindex");
      } else {
        setAttributeOf(this, "tabindex", String(Number(value)));
      }
    }
  });
}

function defineSVGEventProperties(prototype: object): void {
  for (const event of ["begin", "end", "repeat"]) {
    Object.defineProperty(prototype, `on${event}`, {
      configurable: true,
      enumerable: true,
      get() {
        return svgEventHandler(this as unknown as AttributeHost, event);
      },
      set(listener: ((event: unknown) => void) | null) {
        const handlers = eventHandlersFor(this as object);
        if (typeof listener === "function") {
          handlers.set(event, listener);
          (this as unknown as AttributeHost).addEventListener?.(event, listener);
        } else {
          handlers.delete(event);
        }
      }
    });
  }
}

function svgEventHandler(host: AttributeHost, event: string): ((event: unknown) => void) | null {
  const handlers = eventHandlersFor(host as object);
  const stored = handlers.get(event);
  if (stored) {
    return stored;
  }
  const source = getAttributeOf(host, `on${event}`);
  if (source === null) {
    return null;
  }
  const handler = (domEvent: unknown) => {
    const windowObject = host.ownerDocument?.defaultView ?? {};
    new Function("event", "window", source).call(host, domEvent, windowObject);
  };
  handlers.set(event, handler);
  return handler;
}

function eventHandlersFor(host: object): Map<string, (event: unknown) => void> {
  return cachedCollection(host, "svg:eventHandlers", () => new Map());
}

function defineSVGMethods(prototype: object): void {
  Object.assign(prototype, {
    pauseAnimations() {},
    unpauseAnimations() {},
    getCurrentTime() {
      return 0;
    },
    setCurrentTime(_time: number) {},
    setOrientToAuto() {
      setAttributeOf(this, "orient", "auto");
    },
    setStdDeviation(x: number, y: number) {
      setAttributeOf(this, "stdDeviationX", formatNumber(numberValue(x)));
      setAttributeOf(this, "stdDeviationY", formatNumber(numberValue(y)));
    },
    getNumberOfChars() {
      return 0;
    },
    getComputedTextLength() {
      return withGeometry(
        this,
        () => 0,
        (element) => svgGeometry.textLength(element)
      );
    },
    getSubStringLength() {
      return 0;
    },
    getStartPositionOfChar() {
      return new SVGPoint(ILLEGAL_CONSTRUCTOR_SYMBOL);
    },
    getEndPositionOfChar() {
      return new SVGPoint(ILLEGAL_CONSTRUCTOR_SYMBOL);
    },
    getExtentOfChar() {
      return new SVGRect(ILLEGAL_CONSTRUCTOR_SYMBOL);
    },
    getRotationOfChar() {
      return 0;
    },
    getCharNumAtPosition() {
      return 0;
    },
    getIntersectionList() {
      return (this as unknown as AttributeHost).querySelectorAll?.("__native_dom_no_match__") ?? [];
    },
    getEnclosureList() {
      return (this as unknown as AttributeHost).querySelectorAll?.("__native_dom_no_match__") ?? [];
    },
    getElementById(id: string) {
      return (this as unknown as AttributeHost).querySelector?.(`#${String(id)}`) ?? null;
    },
    checkIntersection() {
      return false;
    },
    checkEnclosure() {
      return false;
    },
    isPointInFill(point?: { x?: number; y?: number }) {
      return withGeometry(
        this,
        () => false,
        (element) => svgGeometry.pointInFill(element, Number(point?.x ?? 0), Number(point?.y ?? 0))
      );
    },
    isPointInStroke(point?: { x?: number; y?: number }) {
      return withGeometry(
        this,
        () => false,
        (element) =>
          svgGeometry.pointInStroke(element, Number(point?.x ?? 0), Number(point?.y ?? 0))
      );
    },
    getTotalLength() {
      const element = lengthGeometry(this);
      return element ? svgGeometry.totalLength(element) : 0;
    },
    getPointAtLength(distance: number) {
      const point = new SVGPoint(ILLEGAL_CONSTRUCTOR_SYMBOL);
      const element = lengthGeometry(this);
      if (element) [point.x, point.y] = svgGeometry.pointAtLength(element, Number(distance));
      return point;
    },
    getBBox() {
      return withGeometry(
        this,
        () => new DOMRect(),
        (element) => {
          const b = svgGeometry.bbox(element);
          return b ? new DOMRect(b.minX, b.minY, b.maxX - b.minX, b.maxY - b.minY) : new DOMRect();
        }
      );
    },
    getCTM() {
      return withGeometry(
        this,
        () => new DOMMatrix(),
        (element) => matrixOf(svgGeometry.ctm(element))
      );
    },
    getScreenCTM() {
      return withGeometry(
        this,
        () => new DOMMatrix(),
        (element) => {
          const m = svgGeometry.screenCtm(element);
          return m ? matrixOf(m) : new DOMMatrix();
        }
      );
    },
    deselectAll() {},
    decode() {
      return Promise.resolve();
    },
    createSVGNumber() {
      return new SVGNumber(ILLEGAL_CONSTRUCTOR_SYMBOL);
    },
    createSVGLength() {
      return new SVGLength(ILLEGAL_CONSTRUCTOR_SYMBOL);
    },
    createSVGAngle() {
      return new SVGAngle(ILLEGAL_CONSTRUCTOR_SYMBOL);
    },
    createSVGPoint() {
      return new SVGPoint(ILLEGAL_CONSTRUCTOR_SYMBOL);
    },
    createSVGMatrix() {
      return new SVGMatrix(ILLEGAL_CONSTRUCTOR_SYMBOL);
    },
    createSVGRect() {
      return new SVGRect(ILLEGAL_CONSTRUCTOR_SYMBOL);
    },
    createSVGTransform() {
      return new SVGTransform(ILLEGAL_CONSTRUCTOR_SYMBOL);
    },
    createSVGTransformFromMatrix(matrix: SVGMatrix) {
      return new SVGTransform(ILLEGAL_CONSTRUCTOR_SYMBOL, null, matrix);
    }
  });
  Object.defineProperty(prototype, "crossOrigin", {
    configurable: true,
    enumerable: true,
    get() {
      return getAttributeOf(this, "crossorigin");
    },
    set(value: string | null) {
      setAttributeOf(this, "crossorigin", String(value));
    }
  });
  Object.defineProperty(prototype, "decoding", {
    configurable: true,
    enumerable: true,
    get() {
      const value = getAttributeOf(this, "decoding");
      return value === "sync" || value === "async" || value === "auto"
        ? value
        : value
          ? "auto"
          : "sync";
    },
    set(value: string) {
      setAttributeOf(this, "decoding", String(value));
    }
  });
}

function isSVGPointLight(host: AttributeHost): boolean {
  const localName = host.localName?.toLowerCase();
  return localName === "fepointlight" || localName === "fespotlight";
}

function isSVGTextPositioning(host: AttributeHost): boolean {
  const localName = host.localName?.toLowerCase();
  return localName === "text" || localName === "tspan" || localName === "textpath";
}

function closestSVGAncestor(host: AttributeHost): AttributeHost | null {
  let parent = host.parentElement ?? null;
  while (parent) {
    if (parent.localName?.toLowerCase() === "svg") {
      return parent;
    }
    parent = parent.parentElement ?? null;
  }
  return null;
}

function lengthGeometry(host: unknown): RuntimeElement | null {
  const element = host as RuntimeElement;
  return (element.isConnected || element.localName === "path") && hasNativeLayout(element)
    ? element
    : null;
}

/** Real SVG geometry needs native layout (for the outer <svg>'s box); stubs otherwise. */
function withGeometry<T>(host: unknown, stub: () => T, real: (element: RuntimeElement) => T): T {
  const element = host as RuntimeElement;
  return element.isConnected && hasNativeLayout(element) ? real(element) : stub();
}

function matrixOf([a, b, c, d, e, f]: svgGeometry.Matrix): DOMMatrix {
  return new DOMMatrix([a, b, c, d, e, f]);
}
