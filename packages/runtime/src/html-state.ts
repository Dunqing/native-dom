import { FileList } from "./platform/platform.js";
import type { Element, HTMLElement } from "./index.js";

export interface HTMLElementState {
  checked?: boolean | null;
  customValidityMessage?: string;
  /** A form-associated custom element's setValidity() set a flag. */
  customElementInvalid?: boolean;
  files?: FileList;
  height?: number;
  indeterminate?: boolean;
  /** A media element is playing, for `:playing` and `:paused`. */
  playing?: boolean;
  popoverTargetElement?: HTMLElement | null;
  commandForElement?: Element | null;
  returnValue?: string;
  selected?: boolean | null;
  selectedIndex?: number | null;
  selectionDirection?: SelectionDirection;
  selectionEnd?: number;
  selectionStart?: number;
  selectionValueLength?: number;
  rawEdit?: string;
  value?: string | null;
  /** The value last changed through an edit, which tooLong and tooShort apply to. */
  valueEditedByUser?: boolean;
  width?: number;
}

export type SelectionDirection = "backward" | "forward" | "none";

export const htmlElementState = new WeakMap<HTMLElement, HTMLElementState>();

/**
 * Elements whose state may have changed since Stylo last mirrored it (values,
 * indeterminate, custom validity). Tracked only when the binding computes styles with
 * Stylo; see `enableStyloControlTracking`.
 */
export const styloDirtyControls = new Set<HTMLElement>();

/** The flags native-core's `setControlState` takes for `state`. */
export function controlStateFlags(state: HTMLElementState | undefined): number {
  return (
    (state?.indeterminate ? 1 : 0) |
    (state?.customValidityMessage || state?.customElementInvalid ? 2 : 0) |
    (state?.valueEditedByUser ? 4 : 0) |
    (state?.playing ? 8 : 0) |
    (state?.rawEdit && state.value === "" ? 16 : 0)
  );
}
let styloTracksControls = false;

let onFirstDirtyControl: (() => void) | null = null;

export function enableStyloControlTracking(firstDirty?: () => void): void {
  styloTracksControls = true;
  onFirstDirtyControl = firstDirty ?? null;
}

export function getHTMLElementState(element: HTMLElement): HTMLElementState {
  if (styloTracksControls) {
    if (styloDirtyControls.size === 0) {
      onFirstDirtyControl?.();
    }
    styloDirtyControls.add(element);
  }
  let state = htmlElementState.get(element);
  if (!state) {
    state = {};
    htmlElementState.set(element, state);
  }
  return state;
}

type SelectorFormField = "checked" | "selected" | "selectedIndex";

export function setSelectorFormState<K extends SelectorFormField>(
  element: HTMLElement,
  field: K,
  value: HTMLElementState[K]
): void {
  const state = getHTMLElementState(element);
  const previous = state[field];
  state[field] = value;
  if (
    field === "selectedIndex"
      ? (previous === -1) !== (value === -1)
      : (previous ?? null) !== (value ?? null)
  ) {
    syncSelectorFormState(element);
  }
}

/** Mirrors only explicit overrides. Defaults still follow the native tree and attributes. */
export function syncSelectorFormState(element: HTMLElement): void {
  const state = htmlElementState.get(element);
  const document = element.ownerDocument;
  if (
    state &&
    document?._ownsWrapper(element) &&
    document._native.setSelectorFormState(
      element._nativeId,
      state.selectedIndex === -1,
      state.checked,
      state.selected
    )
  ) {
    // Style-relevant (:checked), but not a tree change: tree-keyed caches (option lists,
    // treeOnly collections, text contents) stay valid.
    document._bumpMutationVersion(true, false);
  }
}

export function htmlElementToStringTag(localName: string): string | null {
  return HTML_TO_STRING_TAGS.get(localName) ?? null;
}

const HTML_TO_STRING_TAGS = new Map<string, string>([
  ["a", "HTMLAnchorElement"],
  ["area", "HTMLAreaElement"],
  ["audio", "HTMLAudioElement"],
  ["base", "HTMLBaseElement"],
  ["blockquote", "HTMLQuoteElement"],
  ["body", "HTMLBodyElement"],
  ["br", "HTMLBRElement"],
  ["button", "HTMLButtonElement"],
  ["canvas", "HTMLCanvasElement"],
  ["caption", "HTMLTableCaptionElement"],
  ["col", "HTMLTableColElement"],
  ["colgroup", "HTMLTableColElement"],
  ["data", "HTMLDataElement"],
  ["datalist", "HTMLDataListElement"],
  ["del", "HTMLModElement"],
  ["details", "HTMLDetailsElement"],
  ["dialog", "HTMLDialogElement"],
  ["dir", "HTMLDirectoryElement"],
  ["div", "HTMLDivElement"],
  ["dl", "HTMLDListElement"],
  ["embed", "HTMLEmbedElement"],
  ["fieldset", "HTMLFieldSetElement"],
  ["font", "HTMLFontElement"],
  ["form", "HTMLFormElement"],
  ["frame", "HTMLFrameElement"],
  ["frameset", "HTMLFrameSetElement"],
  ["h1", "HTMLHeadingElement"],
  ["h2", "HTMLHeadingElement"],
  ["h3", "HTMLHeadingElement"],
  ["h4", "HTMLHeadingElement"],
  ["h5", "HTMLHeadingElement"],
  ["h6", "HTMLHeadingElement"],
  ["head", "HTMLHeadElement"],
  ["hr", "HTMLHRElement"],
  ["html", "HTMLHtmlElement"],
  ["iframe", "HTMLIFrameElement"],
  ["img", "HTMLImageElement"],
  ["input", "HTMLInputElement"],
  ["ins", "HTMLModElement"],
  ["label", "HTMLLabelElement"],
  ["legend", "HTMLLegendElement"],
  ["li", "HTMLLIElement"],
  ["link", "HTMLLinkElement"],
  ["listing", "HTMLPreElement"],
  ["map", "HTMLMapElement"],
  ["marquee", "HTMLMarqueeElement"],
  ["menu", "HTMLMenuElement"],
  ["meta", "HTMLMetaElement"],
  ["meter", "HTMLMeterElement"],
  ["object", "HTMLObjectElement"],
  ["ol", "HTMLOListElement"],
  ["optgroup", "HTMLOptGroupElement"],
  ["option", "HTMLOptionElement"],
  ["output", "HTMLOutputElement"],
  ["p", "HTMLParagraphElement"],
  ["param", "HTMLParamElement"],
  ["picture", "HTMLPictureElement"],
  ["pre", "HTMLPreElement"],
  ["progress", "HTMLProgressElement"],
  ["q", "HTMLQuoteElement"],
  ["script", "HTMLScriptElement"],
  ["select", "HTMLSelectElement"],
  ["slot", "HTMLSlotElement"],
  ["source", "HTMLSourceElement"],
  ["span", "HTMLSpanElement"],
  ["style", "HTMLStyleElement"],
  ["table", "HTMLTableElement"],
  ["tbody", "HTMLTableSectionElement"],
  ["td", "HTMLTableCellElement"],
  ["template", "HTMLTemplateElement"],
  ["textarea", "HTMLTextAreaElement"],
  ["tfoot", "HTMLTableSectionElement"],
  ["th", "HTMLTableCellElement"],
  ["thead", "HTMLTableSectionElement"],
  ["time", "HTMLTimeElement"],
  ["title", "HTMLTitleElement"],
  ["tr", "HTMLTableRowElement"],
  ["track", "HTMLTrackElement"],
  ["ul", "HTMLUListElement"],
  ["video", "HTMLVideoElement"],
  ["xmp", "HTMLPreElement"]
]);
