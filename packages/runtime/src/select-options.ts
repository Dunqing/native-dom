import { getAttributeOf, hasAttributeOf } from "./attribute-access.js";
import { htmlElementState, setSelectorFormState } from "./html-state.js";
import { HTMLElement } from "./index.js";
import { flushPendingElementInit } from "./pending-element-init.js";

export function syncOwnerSelectAfterOptionSelected(option: HTMLElement, selected: boolean): void {
  const select = option.closest("select");
  if (!(select instanceof HTMLElement)) {
    return;
  }
  if (!selected) {
    return;
  }
  const options = [...(select.options ?? [])];
  const selectedIndex = options.indexOf(option);
  setSelectorFormState(select, "selectedIndex", selectedIndex);
  if (!select.multiple) {
    for (const sibling of options) {
      if (sibling !== option) {
        setSelectorFormState(sibling, "selected", false);
      }
    }
  }
}

export function optionElementsFor(select: HTMLElement): HTMLElement[] {
  const document = select.ownerDocument;
  if (!document) {
    return [];
  }
  flushPendingElementInit(select);
  return document._native
    .optionElementIds(select._nativeId)
    .map((id) => document._wrap(id) as HTMLElement);
}

export function optionExplicitSelected(option: HTMLElement): boolean {
  return htmlElementState.get(option)?.selected ?? hasAttributeOf(option, "selected");
}

/** The select an option belongs to: its parent, or its optgroup parent's parent. */
export function ownerSelectOf(option: HTMLElement): HTMLElement | null {
  let parent = option.parentElement;
  if (parent?.localName === "optgroup") {
    parent = parent.parentElement;
  }
  return parent instanceof HTMLElement && parent.localName === "select" ? parent : null;
}

/** select.size: the size attribute as a non-negative integer in a long's range, else 0. */
export function selectSize(select: HTMLElement): number {
  const size = /^[\t\n\f\r ]*\+?(\d+)/.exec(getAttributeOf(select, "size") ?? "");
  const value = size ? Number(size[1]) : 0;
  return value <= 2147483647 ? value : 0;
}

/** The HTML Standard's display size: the size attribute, or 4 for a multiple select, else 1. */
export function selectDisplaySize(select: HTMLElement): number {
  const size = /^[\t\n\f\r ]*\+?(\d+)/.exec(getAttributeOf(select, "size") ?? "");
  const value = size ? Number(size[1]) : 0;
  return value > 0 ? value : hasAttributeOf(select, "multiple") ? 4 : 1;
}

export function isOptionDisabled(option: HTMLElement): boolean {
  if (hasAttributeOf(option, "disabled")) {
    return true;
  }
  const parent = option.parentElement;
  return parent?.localName === "optgroup" && hasAttributeOf(parent, "disabled");
}

/**
 * The index of a single select's selected option, or -1: the first option
 * with selectedness; with none and a display size of 1, the first option
 * that isn't disabled, unless script cleared the selection.
 *
 * Chromium keeps the most recently inserted selected option instead, which
 * needs the HTML Standard's insertion steps; reading selectedness lazily
 * can't tell insertion order.
 */
export function selectedIndexOfSingleSelect(
  select: HTMLElement,
  options: readonly HTMLElement[] = optionElementsFor(select)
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
  const options = optionElementsFor(select);
  return options[selectedIndexOfSingleSelect(select, options)] === option;
}
