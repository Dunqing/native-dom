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
  return htmlElementState.get(option)?.selected ?? option.hasAttribute("selected");
}
