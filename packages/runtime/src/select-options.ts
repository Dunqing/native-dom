import { getAttributeOf, hasAttributeOf } from "./attribute-access.js";
import { htmlElementState, setSelectorFormState } from "./html-state.js";
import type { Document, Element } from "./index.js";
import { HTMLElement } from "./index.js";
import { HTML_NAMESPACE } from "./dom/node-helpers.js";
import { flushPendingElementInit } from "./pending-element-init.js";

export function syncOwnerSelectAfterOptionSelected(option: HTMLElement, selected: boolean): void {
  if (!selected) {
    return;
  }
  // The option's own select (not one around a datalist that holds it), and the multiple
  // attribute, not the page-overridable property.
  const select = ownerSelectOf(option);
  if (select === null) {
    return;
  }
  const options = optionElementsFor(select);
  setSelectorFormState(select, "selectedIndex", options.indexOf(option));
  if (!hasAttributeOf(select, "multiple")) {
    unselectOtherOptions(options, option);
  }
}

/**
 * Unselects the options other than `option` that are selected now: one without state or a
 * selected attribute is already unselected, and leaving it without state keeps it free to
 * follow a selected attribute set later, as an option whose dirtiness is false does.
 */
function unselectOtherOptions(options: readonly HTMLElement[], option: HTMLElement): void {
  for (const sibling of options) {
    if (sibling !== option && optionExplicitSelected(sibling)) {
      setSelectorFormState(sibling, "selected", false);
    }
  }
}

/**
 * The HTML Standard's step for a selected attribute added to an option whose dirtiness is
 * false (no selectedness set by script here): the option becomes selected, so in a single
 * select every other option is unselected. Runs after every change of an option's selected
 * attribute; a removal, or an option with selectedness set, changes nothing.
 */
export function optionSelectedAttributeChanged(option: Element): void {
  if (
    !(option instanceof HTMLElement) ||
    htmlElementState.get(option)?.selected != null ||
    !hasAttributeOf(option, "selected")
  ) {
    return;
  }
  const select = ownerSelectOf(option);
  if (!select || hasAttributeOf(select, "multiple")) {
    return;
  }
  unselectOtherOptions(optionElementsFor(select), option);
}

interface OptionListCache {
  /** The `_serial` of the document the list was read in, so an adopted select doesn't keep it. */
  readonly documentSerial: number;
  /** The tree version `options` was read at. */
  readonly treeVersion: number;
  readonly options: readonly HTMLElement[];
  /** The mutation version `selectedIndex` was computed at, or -1. */
  mutationVersion: number;
  selectedIndex: number;
}

/**
 * Each select's list of options, read again when the document's tree version moves, and its
 * single-select selected index, computed again when the mutation version moves (attribute
 * changes and selectedness changes, which setSelectorFormState mirrors to native-core and
 * counts as a mutation). Option loops (React's updateOptions, `option.selected` for each
 * option) otherwise rebuild the list for every option.
 */
const optionListCaches = new WeakMap<HTMLElement, OptionListCache>();

function optionListCacheFor(select: HTMLElement): OptionListCache | null {
  const document = select.ownerDocument;
  if (!document) {
    return null;
  }
  flushPendingElementInit(select);
  const treeVersion = document._treeVersion();
  let cache = optionListCaches.get(select);
  if (
    cache === undefined ||
    cache.treeVersion !== treeVersion ||
    cache.documentSerial !== document._serial
  ) {
    cache = {
      documentSerial: document._serial,
      treeVersion,
      options: document._native
        .optionElementIds(select._nativeId)
        .map((id) => document._wrap(id) as HTMLElement),
      mutationVersion: -1,
      selectedIndex: -1
    };
    optionListCaches.set(select, cache);
  }
  return cache;
}

/** `select`'s list of options. Shared and read-only: copy it before changing it. */
export function optionElementsFor(select: HTMLElement): readonly HTMLElement[] {
  return optionListCacheFor(select)?.options ?? [];
}

export function optionExplicitSelected(option: HTMLElement): boolean {
  return htmlElementState.get(option)?.selected ?? hasAttributeOf(option, "selected");
}

/**
 * The select whose list of options holds `option` (native-core's optionElementIds and
 * `stylo::forms::option_select`): its nearest select ancestor, unless a datalist, an
 * option, an hr or a second optgroup comes first. Chromium 158 lists
 * `select > div > option` too, and walks through same-named elements outside HTML.
 */
export function ownerSelectOf(option: HTMLElement): HTMLElement | null {
  let optgroups = 0;
  for (let parent = option.parentElement; parent; parent = parent.parentElement) {
    if (parent.namespaceURI !== HTML_NAMESPACE) {
      continue;
    }
    switch (parent.localName) {
      case "select":
        return parent instanceof HTMLElement ? parent : null;
      case "datalist":
      case "option":
      case "hr":
        return null;
      case "optgroup":
        if (++optgroups > 1) {
          return null;
        }
    }
  }
  return null;
}

/** select.size: the size attribute as a non-negative integer in a long's range, else 0. */
export function selectSize(select: HTMLElement): number {
  const value = sizeAttributeValue(select);
  return value <= 2147483647 ? value : 0;
}

/** The HTML Standard's display size: the size attribute, or 4 for a multiple select, else 1. */
export function selectDisplaySize(select: HTMLElement): number {
  const value = sizeAttributeValue(select);
  return value > 0 ? value : hasAttributeOf(select, "multiple") ? 4 : 1;
}

/** The size attribute parsed as a non-negative integer, or 0 when it isn't one. */
function sizeAttributeValue(select: HTMLElement): number {
  const size = /^[\t\n\f\r ]*\+?(\d+)/.exec(getAttributeOf(select, "size") ?? "");
  return size ? Number(size[1]) : 0;
}

/** An option is disabled by its own attribute or by a disabled parent optgroup. */
export function isOptionDisabled(option: HTMLElement): boolean {
  if (hasAttributeOf(option, "disabled")) {
    return true;
  }
  const parent = option.parentElement;
  return (
    parent?.localName === "optgroup" &&
    parent.namespaceURI === HTML_NAMESPACE &&
    hasAttributeOf(parent, "disabled")
  );
}

/**
 * The index of a single select's selected option, or -1: the first option
 * with selectedness; with none and a display size of 1, the first option
 * that isn't disabled, unless script cleared the selection. native-core's
 * `stylo::forms::selected_option` answers the same for `:checked`.
 *
 * Chromium keeps the most recently inserted selected option instead, which
 * needs the HTML Standard's insertion steps; reading selectedness lazily
 * can't tell insertion order. The first is right for a selected option
 * inserted before the others (WPT option-selectedness-wrapper.html) and
 * wrong for two parsed `<option selected>` (Chromium selects the second).
 */
export function selectedIndexOfSingleSelect(
  select: HTMLElement,
  options?: readonly HTMLElement[]
): number {
  const cache = optionListCacheFor(select);
  if (cache === null) {
    return computeSelectedIndexOfSingleSelect(select, options ?? []);
  }
  if (options !== undefined && options !== cache.options) {
    return computeSelectedIndexOfSingleSelect(select, options);
  }
  // optionListCacheFor() returns a cache for the select's current document.
  const mutationVersion = (select.ownerDocument as Document)._mutationVersion();
  if (cache.mutationVersion !== mutationVersion) {
    cache.selectedIndex = computeSelectedIndexOfSingleSelect(select, cache.options);
    cache.mutationVersion = mutationVersion;
  }
  return cache.selectedIndex;
}

function computeSelectedIndexOfSingleSelect(
  select: HTMLElement,
  options: readonly HTMLElement[]
): number {
  const selected = options.findIndex((option) => optionExplicitSelected(option));
  if (selected !== -1) {
    return selected;
  }
  if (htmlElementState.get(select)?.selectedIndex === -1 || selectDisplaySize(select) !== 1) {
    return -1;
  }
  return options.findIndex((option) => !isOptionDisabled(option));
}

/** Whether `option` is selected in its select (or by itself, outside one). */
export function optionSelectedness(option: HTMLElement): boolean {
  const select = ownerSelectOf(option);
  if (!select || hasAttributeOf(select, "multiple")) {
    return optionExplicitSelected(option);
  }
  return optionElementsFor(select)[selectedIndexOfSingleSelect(select)] === option;
}
