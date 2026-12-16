import type { HighlightRegistry } from "./highlight.js";
import { cssUnitFactory } from "./typed-om.js";

/** native-core's `styloSupports`: `CSS.supports()` as Stylo's `@supports` answers it. */
let styloSupports: ((conditionOrProperty: string, value?: string) => boolean) | null = null;

export function enableStyloSupports(
  supports: (conditionOrProperty: string, value?: string) => boolean
): void {
  styloSupports = supports;
}

/** highlight.ts's lookup of the active window's registry, set as it loads (an import here would be a cycle). */
let highlightRegistry: (() => HighlightRegistry) | null = null;

export function setHighlightRegistryResolver(resolver: () => HighlightRegistry): void {
  highlightRegistry = resolver;
}

export const CSS = {
  escape: cssEscape,
  get highlights(): HighlightRegistry {
    return highlightRegistry!();
  },
  supports(...args: [conditionText: string] | [property: string, value: string]): boolean {
    const count: number = args.length;
    if (count === 0) {
      throw new TypeError(
        "Failed to execute 'supports' on 'CSS': 1 argument required, but only 0 present."
      );
    }
    if (!styloSupports) {
      throw new Error("@native-dom/native-core was built without the stylo feature");
    }
    return count === 1
      ? styloSupports(String(args[0]))
      : styloSupports(String(args[0]), String(args[1]));
  },
  Hz: cssUnitFactory("Hz"),
  Q: cssUnitFactory("Q"),
  ch: cssUnitFactory("ch"),
  cm: cssUnitFactory("cm"),
  deg: cssUnitFactory("deg"),
  dpcm: cssUnitFactory("dpcm"),
  dpi: cssUnitFactory("dpi"),
  dppx: cssUnitFactory("dppx"),
  em: cssUnitFactory("em"),
  ex: cssUnitFactory("ex"),
  fr: cssUnitFactory("fr"),
  grad: cssUnitFactory("grad"),
  in: cssUnitFactory("in"),
  kHz: cssUnitFactory("kHz"),
  mm: cssUnitFactory("mm"),
  ms: cssUnitFactory("ms"),
  number: cssUnitFactory("number"),
  pc: cssUnitFactory("pc"),
  percent: cssUnitFactory("percent"),
  pt: cssUnitFactory("pt"),
  px: cssUnitFactory("px"),
  rad: cssUnitFactory("rad"),
  rem: cssUnitFactory("rem"),
  s: cssUnitFactory("s"),
  turn: cssUnitFactory("turn"),
  vh: cssUnitFactory("vh"),
  vmax: cssUnitFactory("vmax"),
  vmin: cssUnitFactory("vmin"),
  vw: cssUnitFactory("vw")
};

let cssMutationVersionCounter = 0;

/**
 * Attribute names that style resolution reads regardless of style sheets:
 * the style attribute and selectors' class and id, UA rules (hidden, open),
 * and pseudo-classes such as :disabled, :checked, :link, :placeholder-shown,
 * :read-only, :required, :valid, :lang, and :dir.
 */
const alwaysStyleRelevantAttributes = new Set([
  "style",
  "class",
  "id",
  "hidden",
  "open",
  "popover",
  "inert",
  "dir",
  "lang",
  "type",
  "disabled",
  "checked",
  "selected",
  "readonly",
  "required",
  "multiple",
  "placeholder",
  "href",
  "value",
  "min",
  "max",
  "step",
  "pattern",
  "minlength",
  "maxlength",
  "contenteditable",
  "slot"
]);

/**
 * Attributes Stylo maps to presentational hints (legacy HTML attributes and SVG
 * presentation attributes). The TypeScript cascade ignores them, so they count as
 * style-relevant only once `enablePresentationalHintAttributes` runs.
 */
const presentationalHintAttributes = [
  "align",
  "valign",
  "width",
  "height",
  "hspace",
  "vspace",
  "border",
  "bordercolor",
  "frameborder",
  "rules",
  "color",
  "face",
  "size",
  "noshade",
  "marginwidth",
  "marginheight",
  "leftmargin",
  "topmargin",
  "text",
  "background",
  "bgcolor",
  "cellspacing",
  "cellpadding",
  "nowrap",
  "wrap",
  "alignment-baseline",
  "baseline-shift",
  "clip-path",
  "cursor",
  "direction",
  "display",
  "fill",
  "fill-opacity",
  "fill-rule",
  "filter",
  "font-family",
  "font-size",
  "font-size-adjust",
  "font-stretch",
  "font-style",
  "font-variant",
  "font-weight",
  "image-rendering",
  "letter-spacing",
  "mask",
  "mask-type",
  "opacity",
  "overflow",
  "pointer-events",
  "stroke",
  "stroke-dasharray",
  "stroke-dashoffset",
  "stroke-linecap",
  "stroke-linejoin",
  "stroke-miterlimit",
  "stroke-opacity",
  "stroke-width",
  "text-decoration",
  "text-overflow",
  "text-rendering",
  "transform-origin",
  "unicode-bidi",
  "visibility",
  "white-space",
  "word-spacing",
  "writing-mode",
  "cx",
  "cy",
  "r",
  "rx",
  "ry",
  "x",
  "y",
  "d"
];

/** Treats presentational hint attributes as style-relevant (Stylo computes their hints). */
export function enablePresentationalHintAttributes(): void {
  for (const name of presentationalHintAttributes) {
    alwaysStyleRelevantAttributes.add(name);
  }
}

/**
 * Attribute names that appear in any selector seen so far, lowercased. It only
 * grows, so an attribute is treated as style-relevant once any style sheet has
 * selected on it.
 */
const selectorAttributeNames = new Set<string>();
const attributeSelectorNamePattern = /\[\s*(?:[\w*-]*\|)?([^\s~|^$*!=\]]+)/g;

/** Records the attribute names `selectorText`'s attribute selectors test. */
export function recordSelectorAttributeNames(selectorText: string): void {
  if (!selectorText.includes("[")) {
    return;
  }
  for (const match of selectorText.matchAll(attributeSelectorNamePattern)) {
    selectorAttributeNames.add(match[1].toLowerCase());
  }
}

/** Whether any selector seen so far tests attribute `lowerName` (already lowercased). */
export function hasSelectorAttributeName(lowerName: string): boolean {
  return selectorAttributeNames.size !== 0 && selectorAttributeNames.has(lowerName);
}

/**
 * Whether changing attribute `name` can change any element's computed style:
 * attributes the cascade always reads, and those some selector tests.
 * Pass `alreadyLowercase = true` when the caller already normalized `name` to lowercase.
 */
export function isStyleRelevantAttribute(
  name: string,
  element?: object,
  alreadyLowercase = false
): boolean {
  const lower = alreadyLowercase ? name : name.toLowerCase();
  return (
    alwaysStyleRelevantAttributes.has(lower) ||
    (selectorAttributeNames.size !== 0 && selectorAttributeNames.has(lower)) ||
    // A style sheet owner's media and title decide whether its sheet applies.
    ((lower === "media" || lower === "title") && element !== undefined && "sheet" in element) ||
    // A link's href and rel decide which sheet it has.
    ((lower === "href" || lower === "rel") &&
      (element as { localName?: string } | undefined)?.localName === "link") ||
    // A slot's name decides which elements it slots, and so their flat-tree styles.
    (lower === "name" && (element as { localName?: string } | undefined)?.localName === "slot")
  );
}

export function cssMutationVersion(): number {
  return cssMutationVersionCounter;
}

/**
 * Advances the CSS version after a CSSOM change. `source` is the changed sheet, or the
 * adopted sheet list that changed, when known.
 */
export function bumpCssMutationVersion(source?: object | null): void {
  cssMutationVersionCounter++;
  cssMutationListener?.(source);
}

// Called after each CSSOM change (rendering.ts: the change may start CSS transitions).
let cssMutationListener: ((source: object | null | undefined) => void) | null = null;

export function setCssMutationListener(
  listener: (source: object | null | undefined) => void
): void {
  cssMutationListener = listener;
}

// Whether CSS text that no element owns (insertRule, a constructed sheet, a rule's
// declarations) mentioned transitions or animations: it may apply to any document.
let cssomAnimationText = false;

/** Notes CSS text a CSSOM edit adds. */
export function noteCssomText(text: string): void {
  if (!cssomAnimationText && (text.includes("transition") || text.includes("animation"))) {
    cssomAnimationText = true;
  }
}

// The device settings native-core parses sheets with (rendering.ts's syncStyloMediaSettings),
// which parsing bakes into a sheet's media queries.
let parseMediaSettings = 0;

export function sheetsParseMediaSettings(): number {
  return parseMediaSettings;
}

export function setSheetsParseMediaSettings(settings: number): void {
  parseMediaSettings = settings;
}

/** Whether some CSSOM edit added text that mentions transitions or animations. */
export function cssomMayAnimate(): boolean {
  return cssomAnimationText;
}

export function cssEscape(value: unknown): string {
  const string = String(value);
  let result = "";
  for (let index = 0; index < string.length; index += 1) {
    const codeUnit = string.charCodeAt(index);
    const character = string.charAt(index);

    if (codeUnit === 0x0000) {
      result += "\uFFFD";
      continue;
    }
    if (
      (codeUnit >= 0x0001 && codeUnit <= 0x001f) ||
      codeUnit === 0x007f ||
      (index === 0 && codeUnit >= 0x0030 && codeUnit <= 0x0039) ||
      (index === 1 && codeUnit >= 0x0030 && codeUnit <= 0x0039 && string.charCodeAt(0) === 0x002d)
    ) {
      result += `\\${codeUnit.toString(16)} `;
      continue;
    }
    if (index === 0 && codeUnit === 0x002d && string.length === 1) {
      result += "\\-";
      continue;
    }
    if (
      codeUnit >= 0x0080 ||
      codeUnit === 0x002d ||
      codeUnit === 0x005f ||
      (codeUnit >= 0x0030 && codeUnit <= 0x0039) ||
      (codeUnit >= 0x0041 && codeUnit <= 0x005a) ||
      (codeUnit >= 0x0061 && codeUnit <= 0x007a)
    ) {
      result += character;
      continue;
    }
    result += `\\${character}`;
  }
  return result;
}
