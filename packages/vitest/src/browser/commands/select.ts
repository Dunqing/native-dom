// Playwright's selectOption.

/**
 * The options Playwright's selectOption picks: each option matching a wanted value (its
 * value or label, or the option element itself), only the first for a single select.
 * Null while a wanted value has no enabled option (Playwright waits for one).
 */
export function optionsToSelect(
  select: HTMLSelectElement,
  wanted: (string | Element)[]
): HTMLOptionElement[] | null {
  let remaining = wanted.slice();
  const chosen: HTMLOptionElement[] = [];
  const matches = (option: HTMLOptionElement, value: string | Element) =>
    typeof value === "string" ? option.value === value || option.label === value : option === value;
  for (const option of select.options) {
    if (!remaining.some((value) => matches(option, value))) continue;
    if (option.disabled || (option.parentElement as HTMLOptGroupElement | null)?.disabled) {
      return null;
    }
    chosen.push(option);
    if (!select.multiple) {
      remaining = [];
      break;
    }
    remaining = remaining.filter((value) => !matches(option, value));
  }
  return remaining.length ? null : chosen;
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
