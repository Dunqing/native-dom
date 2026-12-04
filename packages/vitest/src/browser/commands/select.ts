// Playwright's selectOption.
import { isDisabled } from "./actionability.js";

// Playwright's normalizeWhiteSpace, with which it also matches option labels.
const normalizeWhiteSpace = (text: string) =>
  text
    .replace(/[\u200b\u00ad]/g, "")
    .trim()
    .replace(/\s+/g, " ");

/**
 * The options Playwright's selectOption picks: each option matching a wanted value (its
 * value or label, white space normalized, or the option element itself), only the first
 * for a single select. Otherwise why Playwright waits: a wanted value has no option, or
 * matches one that isn't enabled (disabled, or aria-disabled as Playwright reads it).
 */
export function optionsToSelect(
  select: HTMLSelectElement,
  wanted: (string | Element)[]
): HTMLOptionElement[] | string {
  let remaining = wanted.slice();
  const chosen: HTMLOptionElement[] = [];
  for (const option of select.options) {
    const label = normalizeWhiteSpace(option.label);
    const matches = (value: string | Element) =>
      typeof value === "string"
        ? option.value === value || option.label === value || normalizeWhiteSpace(value) === label
        : option === value;
    if (!remaining.some(matches)) continue;
    if (isDisabled(option)) return "option being selected is not enabled";
    chosen.push(option);
    if (!select.multiple) {
      remaining = [];
      break;
    }
    remaining = remaining.filter((value) => !matches(value));
  }
  return remaining.length ? "did not find some options" : chosen;
}

// As Playwright's injected selectOptions: clear the selection (its `select.value =
// undefined`), select the options, then input and change, even when the selection is
// what it was.
export function selectOptions(select: HTMLSelectElement, chosen: HTMLOptionElement[]) {
  for (const option of select.options) option.selected = false;
  for (const option of chosen) option.selected = true;
  const EventCtor = (globalThis as any).Event;
  select.dispatchEvent(new EventCtor("input", { bubbles: true, composed: true }));
  select.dispatchEvent(new EventCtor("change", { bubbles: true }));
}
