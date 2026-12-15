// Chromium's keydown default actions on form controls, measured in Chromium 158 on Linux
// (Playwright's keyboard.press): arrows step a radio group, a single-row select, a range
// and a number input; Home, End, PageUp and PageDown move a range and a select; Escape
// clears a search field. Each changes the value only when there is somewhere to go, with
// Chromium's events: input and change (a number field fires a cancelable beforeinput
// first), search for Escape.

import { ancestors, dispatchInput, lastPressNode, userClick } from "./pointer.js";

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

// Chromium's keyboard scroll steps (ScrollableArea): a line is 40px, a page 87.5% of the
// scroller's visible size, truncated to whole pixels.
const LINE_STEP = 40;
const PAGE_FRACTION = 0.875;

/**
 * The scroll a navigation key with no modifiers makes outside text controls and editing
 * hosts, as Chromium's ScrollManager::LogicalScroll: from the focused element, or with
 * none (`target` is the body) the last press's target, it scrolls the first scroll
 * container up the chain that can still move that way, or else the viewport. Arrows
 * move a line, PageUp and PageDown a page, Home and End to the start and end. The scroll
 * is instant: Chromium animates it.
 */
export function keyboardScroll(target: Element, key: string): void {
  const doc = target.ownerDocument;
  const view = doc?.defaultView;
  if (!doc || !view) return;
  const focused = target !== doc.body && target !== doc.documentElement ? target : null;
  const pressed = lastPressNode();
  const start = focused ?? (pressed?.isConnected && pressed.ownerDocument === doc ? pressed : null);
  const vertical = key !== "ArrowLeft" && key !== "ArrowRight";
  const forward =
    key === "ArrowDown" || key === "ArrowRight" || key === "PageDown" || key === "End";
  const root = doc.scrollingElement ?? doc.documentElement;
  const overflowOf = (element: Element) => {
    const style = view.getComputedStyle(element);
    return vertical ? style.overflowY : style.overflowX;
  };
  // The body's overflow goes to the viewport when the root's is visible (CSS Overflow),
  // and then the body isn't a scroll container of its own.
  const rootOverflow = overflowOf(doc.documentElement);
  const bodyPropagates = rootOverflow === "visible" && doc.body?.localName === "body";
  const viewportOverflow = bodyPropagates ? overflowOf(doc.body) : rootOverflow;
  const scrollers = start
    ? ancestors(start).filter((e) => e !== root && !(bodyPropagates && e === doc.body))
    : [];
  for (const scroller of [...scrollers, root]) {
    if (!scroller) continue;
    const isRoot = scroller === root;
    const overflow = isRoot ? viewportOverflow : overflowOf(scroller);
    const scrollable = isRoot
      ? overflow !== "hidden" && overflow !== "clip"
      : overflow === "auto" || overflow === "scroll";
    if (!scrollable) continue;
    const visible = vertical
      ? isRoot
        ? view.innerHeight
        : scroller.clientHeight
      : isRoot
        ? view.innerWidth
        : scroller.clientWidth;
    const extent = vertical ? scroller.scrollHeight : scroller.scrollWidth;
    const position = vertical ? scroller.scrollTop : scroller.scrollLeft;
    const max = Math.max(extent - visible, 0);
    if (forward ? position >= max : position <= 0) continue;
    let next: number;
    if (key === "Home" || key === "End") next = forward ? max : 0;
    else {
      const step = key.startsWith("Page")
        ? Math.max(Math.trunc(visible * PAGE_FRACTION), 1)
        : LINE_STEP;
      next = position + (forward ? step : -step);
    }
    const options = vertical ? { top: next } : { left: next };
    if (isRoot) view.scrollTo({ ...options, behavior: "instant" });
    else scroller.scrollTo({ ...options, behavior: "instant" });
    return;
  }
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
