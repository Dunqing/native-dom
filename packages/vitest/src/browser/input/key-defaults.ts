// Chromium's keydown default actions on form controls, measured in Chromium 158 on Linux
// (Playwright's keyboard.press): arrows step a radio group, a single-row select, a range
// and a number input; Home, End, PageUp and PageDown move a range and a select; Escape
// clears a search field. Each changes the value only when there is somewhere to go, with
// Chromium's events: input and change (a number field fires a cancelable beforeinput
// first), search for Escape.

import { dispatchInput, userClick } from "./pointer.js";

const w = globalThis as any;
const HTML = "http://www.w3.org/1999/xhtml";

function inputOfType(element: Element, type: string): element is HTMLInputElement {
  return (
    element.localName === "input" &&
    element.namespaceURI === HTML &&
    (element as HTMLInputElement).type === type
  );
}

function fire(target: Element, type: "input" | "change" | "search"): void {
  // input is composed; change and search are not.
  dispatchInput(target, new w.Event(type, { bubbles: true, composed: type === "input" }));
}

function rtl(element: Element): boolean {
  return w.getComputedStyle?.(element).direction === "rtl";
}

/**
 * The default action of navigation key `key` (arrows, Home, End, PageUp, PageDown) on a
 * radio button, select, range or number input; true when `target` is one of them (the
 * key is used up, whether or not it changed anything).
 */
export function controlKeyDefault(
  target: Element,
  key: string,
  held: ReadonlySet<string>
): boolean {
  const control = held.has("Control");
  if (held.has("Alt") || held.has("Meta")) return false;
  if (inputOfType(target, "radio")) {
    // Control+Arrow doesn't step a radio group.
    if (control || !key.startsWith("Arrow")) return false;
    stepRadioGroup(target, key);
    return true;
  }
  if (target.localName === "select" && target.namespaceURI === HTML) {
    const select = target as HTMLSelectElement;
    if (select.multiple || select.size > 1) return false;
    // A modifier leaves a closed select as it is.
    if (held.size === 0) stepSelect(select, key);
    return true;
  }
  if (inputOfType(target, "range")) {
    stepRange(target, key);
    return true;
  }
  if (inputOfType(target, "number") && (key === "ArrowUp" || key === "ArrowDown")) {
    stepNumber(target, key === "ArrowUp");
    return true;
  }
  return false;
}

/** Escape in a search field with a value: clears it (input, then search). */
export function escapeDefault(target: Element): void {
  const input = target as HTMLInputElement;
  if (!inputOfType(target, "search") || !input.value || input.readOnly || input.disabled) return;
  input.value = "";
  fire(input, "input");
  fire(input, "search");
}

/**
 * An arrow on a radio button focuses and clicks (checks) the next radio of its group
 * that isn't disabled, wrapping: Down and Right forward, Up and Left back (Left and
 * Right swap in right-to-left text).
 */
function stepRadioGroup(radio: HTMLInputElement, key: string): void {
  if (!radio.name) return;
  const root = radio.getRootNode() as Document | ShadowRoot;
  const group = [...root.querySelectorAll("input")].filter(
    (other: HTMLInputElement) =>
      other.type === "radio" && other.name === radio.name && other.form === radio.form
  ) as HTMLInputElement[];
  let forward = key === "ArrowDown" || key === "ArrowRight";
  if ((key === "ArrowLeft" || key === "ArrowRight") && rtl(radio)) forward = !forward;
  const at = group.indexOf(radio);
  for (let step = 1; step < group.length; step++) {
    const next = group[(at + (forward ? step : group.length - step)) % group.length]!;
    if (!next.disabled) {
      next.focus();
      userClick(next);
      return;
    }
  }
}

/** Arrows, Home and End on a closed select: the next, previous, first or last enabled option. */
function stepSelect(select: HTMLSelectElement, key: string): void {
  const options = [...select.options] as HTMLOptionElement[];
  const enabled = (index: number) => !options[index]!.matches(":disabled");
  const current = select.selectedIndex;
  let next = -1;
  if (key === "ArrowDown" || key === "ArrowRight") {
    for (let i = current + 1; i < options.length && next === -1; i++) if (enabled(i)) next = i;
  } else if (key === "ArrowUp" || key === "ArrowLeft") {
    for (let i = current - 1; i >= 0 && next === -1; i--) if (enabled(i)) next = i;
  } else if (key === "Home") {
    next = options.findIndex((_, i) => enabled(i));
  } else if (key === "End") {
    for (let i = options.length - 1; i >= 0 && next === -1; i--) if (enabled(i)) next = i;
  }
  if (next === -1 || next === current) return;
  select.selectedIndex = next;
  fire(select, "input");
  fire(select, "change");
}

/**
 * A range input's keys: arrows one step (Right and Up up; Left and Right swap in
 * right-to-left text), PageUp and PageDown a tenth of the range or a step if larger,
 * Home and End the minimum and maximum. `step=any` steps a hundredth of the range.
 */
function stepRange(range: HTMLInputElement, key: string): void {
  if (range.disabled) return;
  const number = (value: string, fallback: number) => {
    const parsed = Number.parseFloat(value);
    return Number.isFinite(parsed) ? parsed : fallback;
  };
  const min = number(range.min, 0);
  const max = Math.max(min, number(range.max, 100));
  const stepAttribute = range.getAttribute("step");
  const step =
    stepAttribute?.trim().toLowerCase() === "any"
      ? (max - min) / 100
      : number(stepAttribute ?? "", 1) > 0
        ? number(stepAttribute ?? "", 1)
        : 1;
  const value = number(range.value, min);
  let up = key === "ArrowUp" || key === "ArrowRight";
  if ((key === "ArrowLeft" || key === "ArrowRight") && rtl(range)) up = !up;
  let next: number;
  if (key.startsWith("Arrow")) next = value + (up ? step : -step);
  else if (key === "PageUp" || key === "PageDown") {
    const big = Math.max((max - min) / 10, step);
    next = value + (key === "PageUp" ? big : -big);
  } else if (key === "Home") next = min;
  else if (key === "End") next = max;
  else return;
  const before = range.value;
  // The value's sanitization clamps it and snaps it to a step.
  range.value = String(Number(next.toFixed(12)));
  if (range.value === before) return;
  fire(range, "input");
  fire(range, "change");
}

/** ArrowUp and ArrowDown in a number field: stepUp() or stepDown(), with beforeinput first. */
function stepNumber(input: HTMLInputElement, up: boolean): void {
  if (input.readOnly || input.disabled) return;
  const before = input.value;
  try {
    if (up) input.stepUp();
    else input.stepDown();
  } catch {
    return;
  }
  const next = input.value;
  if (next === before) return;
  input.value = before;
  const beforeInput = new w.InputEvent("beforeinput", {
    bubbles: true,
    cancelable: true,
    composed: true,
    inputType: "insertText",
    data: next
  });
  if (!dispatchInput(input, beforeInput)) return;
  input.value = next;
  fire(input, "input");
  fire(input, "change");
}
