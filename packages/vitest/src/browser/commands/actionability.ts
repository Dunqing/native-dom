import {
  type ActionOptions,
  ActionTimeoutError,
  actionTimeout,
  type SelectorArg,
  waitForSelector
} from "./locate.js";
import { deepElementFromPoint, hasLayout } from "../input/pointer.js";
import { type InputTicket, inputTurn, realNow, retryWait } from "./support.js";

export { deepElementFromPoint, hasLayout };

// Playwright's actionability checks (packages/injected/src/injectedScript.ts
// and roleUtils.ts in Playwright): "visible" on the element itself, "enabled"
// and "editable" on the element retargeted to the enclosing button or the
// control of the enclosing label.
type ActionState = "visible" | "enabled" | "editable";

export function retarget(el: Element): Element {
  if (el.matches("input, textarea, select") || (el as any).isContentEditable) return el;
  const target = el.closest("button, [role=button], [role=checkbox], [role=radio]") ?? el;
  if (
    !target.matches(
      "a, input, textarea, button, select, [role=link], [role=button], [role=checkbox], [role=radio]"
    ) &&
    !(target as any).isContentEditable
  ) {
    const control = (target.closest("label") as HTMLLabelElement | null)?.control;
    if (control) return control;
  }
  return target;
}

const parentOrHost = (el: Element): Element | null =>
  el.parentElement ?? ((el.parentNode as ShadowRoot | null)?.host as Element | undefined) ?? null;

/** The element's box when it's visible (a display:contents element's: true), else null. */
function visibleBox(el: Element): DOMRect | true | null {
  const style = getComputedStyle(el);
  if (style.display === "contents") {
    for (const child of el.children) if (visibleBox(child)) return true;
    return null;
  }
  if ((el as any).checkVisibility?.() === false || style.visibility !== "visible") return null;
  const r = el.getBoundingClientRect();
  return r.width > 0 && r.height > 0 ? r : null;
}

// The roles whose aria-disabled Playwright reads (kAriaDisabledRoles), and an
// element's role: its explicit role, else the implicit role of the elements
// actions target.
const ariaDisabledRoles = new Set(
  "application button composite gridcell group input link menuitem scrollbar separator tab checkbox columnheader combobox grid listbox menu menubar menuitemcheckbox menuitemradio option radio radiogroup row rowheader searchbox select slider spinbutton switch tablist textbox toolbar tree treegrid treeitem".split(
    " "
  )
);
const inputRoles: Record<string, string> = {
  button: "button",
  image: "button",
  reset: "button",
  submit: "button",
  checkbox: "checkbox",
  radio: "radio",
  range: "slider",
  number: "spinbutton",
  search: "searchbox"
};
function roleOf(el: Element): string {
  const explicit = el.getAttribute("role")?.trim().split(/\s+/)[0];
  if (explicit) return explicit;
  switch (el.localName) {
    case "button":
      return "button";
    case "a":
    case "area":
      return el.hasAttribute("href") ? "link" : "";
    case "input":
      return inputRoles[(el as HTMLInputElement).type] ?? "textbox";
    case "textarea":
      return "textbox";
    case "select":
      return (el as HTMLSelectElement).multiple || (el as HTMLSelectElement).size > 1
        ? "listbox"
        : "combobox";
    case "option":
      return "option";
    case "fieldset":
    case "optgroup":
    case "details":
      return "group";
    default:
      return "";
  }
}

function isDisabled(el: Element): boolean {
  if (/^(BUTTON|INPUT|SELECT|TEXTAREA|OPTION|OPTGROUP)$/.test(el.tagName)) {
    if (el.hasAttribute("disabled")) return true;
    if (el.tagName === "OPTION" && el.closest("optgroup[disabled]")) return true;
    const fieldset = el.closest("fieldset[disabled]");
    const legend = fieldset?.querySelector(":scope > legend");
    if (fieldset && (!legend || !legend.contains(el))) return true;
  }
  if (!ariaDisabledRoles.has(roleOf(el))) return false;
  for (let n: Element | null = el; n; n = parentOrHost(n)) {
    const value = (n.getAttribute("aria-disabled") ?? "").toLowerCase();
    if (value === "true") return true;
    if (value === "false") return false;
  }
  return false;
}

// The roles whose aria-readonly Playwright reads (kAriaReadonlyRoles); other elements, a
// contenteditable without a role among them, are editable whatever their aria-readonly.
const ariaReadonlyRoles = new Set(
  "checkbox combobox grid gridcell listbox radiogroup slider spinbutton textbox columnheader rowheader searchbox switch treegrid".split(
    " "
  )
);

/** Why `el` fails `state` (other than visible), or null when it passes. */
function missingState(el: Element, state: Exclude<ActionState, "visible">): string | null {
  const target = retarget(el);
  if (isDisabled(target)) return "element is not enabled";
  if (state === "editable") {
    const readonly = /^(INPUT|TEXTAREA|SELECT)$/.test(target.tagName)
      ? target.hasAttribute("readonly")
      : ariaReadonlyRoles.has(roleOf(target)) && target.getAttribute("aria-readonly") === "true";
    if (readonly) return "element is not editable";
  }
  return null;
}

export { isDisabled };

// Playwright scrolls the target into view before acting (DOM.scrollIntoViewIfNeeded,
// Chromium's CenterIfNeeded on every scroll container around it: a fully visible box
// stays, a partly visible one comes in at the nearer edge, a hidden one is centered).
// Only the viewport is checked up front; scroll containers between the element and the
// viewport are scrolled after a hit test misses, so the common path doesn't walk them.
function viewportClips(el: Element, box: DOMRect | true | null): boolean {
  const r = box && box !== true ? box : el.getBoundingClientRect();
  const root = el.ownerDocument.documentElement;
  return r.top < 0 || r.left < 0 || r.bottom > root.clientHeight || r.right > root.clientWidth;
}

function revealIfNeeded(el: Element) {
  if (typeof (el as any).scrollIntoViewIfNeeded === "function")
    (el as any).scrollIntoViewIfNeeded();
  else el.scrollIntoView({ block: "center", inline: "center" });
}

// The scroll alignments Playwright cycles through when a pointer action retries
// (_retryPointerAction): retry n scrolls with forceScrollOptions[n % 4], where undefined
// is the CenterIfNeeded scroll above.
const forceScrollOptions: (ScrollIntoViewOptions | undefined)[] = [
  undefined,
  { block: "end", inline: "end" },
  { block: "center", inline: "center" },
  { block: "start", inline: "start" }
];

// Playwright checks the hit against the element retargeted to the enclosing button or
// link (retarget(node, "button-link")), so a click on a link's cover or a button's icon
// is received by the link or button.
function hitTargetOf(el: Element): Element {
  if (el.matches("input, textarea, select") || (el as any).isContentEditable) return el;
  return el.closest("button, [role=button], a, [role=link]") ?? el;
}

/** Why the action can't happen at `point`, or null when the element receives it there. */
export function missedHit(el: Element, point: ActionPoint | null, force: boolean | undefined) {
  if (!point) return "element is outside of the viewport";
  // Chromium: while the page holds the pointer lock, Playwright's hit check sees the root
  // element receive its probe, so only forced actions go through (to the lock element).
  if (!force && (el.ownerDocument as any).pointerLockElement)
    return "html intercepts pointer events";
  if (!force && !hitsElement(hitTargetOf(el), point.target))
    return `${point.target.localName} intercepts pointer events`;
  return null;
}

/**
 * Waits, as a Playwright action does, until the located element passes
 * `states` and, with `hit`, receives pointer events at the action point (it or
 * a descendant is hit there, as when an overlay drops pointer-events:none at
 * the end of its enter animation). Throws once the action timeout passes.
 * `force` skips the checks, as in Playwright.
 */
export async function actionable(
  action: string,
  selector: SelectorArg,
  states: ActionState[],
  options: ActionOptions | undefined,
  hit = false,
  deadline = realNow() + actionTimeout(options)
): Promise<{ element: Element; point: ActionPoint | null }> {
  const timeout = actionTimeout(options);
  // Pointer-action retries (a point outside the viewport or an intercepted hit), which
  // pick the scroll alignment as Playwright's do; waiting for a state doesn't count.
  let pointerRetry = 0;
  for (let attempt = 0; ; attempt++) {
    const element = await waitForSelector(selector, Math.max(0, deadline - realNow()), {
      action,
      timeout
    });
    const layout = hasLayout(element.ownerDocument);
    let reason: string | null = null;
    // The visible check's box, which the viewport check reuses (nothing ran in between).
    let box: DOMRect | true | null = null;
    if (!options?.force) {
      for (const state of states) {
        if (state === "visible") {
          if (!layout) continue;
          box = visibleBox(element);
          reason = box ? null : "element is not visible";
        } else reason = missingState(element, state);
        if (reason) break;
      }
    }
    let point: ActionPoint | null = null;
    if (!reason && hit && layout) {
      const forced = forceScrollOptions[pointerRetry % forceScrollOptions.length];
      let revealed = false;
      if (forced) element.scrollIntoView(forced);
      else if (viewportClips(element, box)) {
        revealIfNeeded(element);
        revealed = true;
      }
      point = pointAt(element, options?.position);
      reason = missedHit(element, point, options?.force);
      if (reason && !forced && !revealed) {
        // A scroll container may clip the element: scroll it, as Chromium's
        // scrollIntoViewIfNeeded does, and look again.
        revealIfNeeded(element);
        point = pointAt(element, options?.position);
        reason = missedHit(element, point, options?.force);
      }
      if (reason) pointerRetry++;
    }
    if (!reason) return { element, point };
    if (realNow() >= deadline) throw new ActionTimeoutError(action, timeout, reason);
    await retryWait(attempt, deadline);
  }
}

/**
 * Waits until `selector`'s element can take a pointer action (actionable()), then runs
 * `act` in the action's input turn (inputTurn()) at the action point taken there.
 * Input that ran while the action waited for its turn may have moved, covered or
 * replaced the element. When the check fails then, the action gives up the turn and
 * waits again, within the same timeout, as Playwright's hit check retries it.
 */
export async function actInTurn<T>(
  ticket: InputTicket,
  action: string,
  selector: SelectorArg,
  states: ActionState[],
  options: ActionOptions | undefined,
  act: (element: Element, point: ActionPoint | null) => Promise<T>
): Promise<T> {
  const timeout = actionTimeout(options);
  const deadline = realNow() + timeout;
  for (let missed = 0; ; missed++) {
    ticket.start();
    const found = await actionable(action, selector, states, options, true, deadline);
    const done = await inputTurn<{ acted: true; result: T } | { acted: false; reason: string }>(
      ticket,
      async () => {
        const { element } = found;
        if (!found.point) return { acted: true, result: await act(element, null) };
        const point = pointAt(element, options?.position);
        const reason = element.isConnected
          ? missedHit(element, point, options?.force)
          : "element is not attached to the DOM";
        return reason
          ? { acted: false, reason }
          : { acted: true, result: await act(element, point) };
      }
    );
    if (done.acted) return done.result;
    if (realNow() >= deadline) throw new ActionTimeoutError(action, timeout, done.reason);
    await retryWait(missed, deadline);
  }
}

export interface ActionPoint {
  target: Element;
  coords: { clientX: number; clientY: number; x: number; y: number };
}

/**
 * Where Playwright would act on `el`, and the element hit there: the middle of its
 * first content box (_clickablePoint: the first of its quads clipped to the viewport
 * that keeps an area of at least 1 px², so a link that wraps is clicked on its first
 * line), or `position` from its top-left. null when no box is in the viewport.
 */
export function pointAt(el: Element, position?: { x: number; y: number }): ActionPoint | null {
  const doc = el.ownerDocument as any;
  let clientX: number;
  let clientY: number;
  if (position) {
    // Playwright measures `position` from the padding box's top-left corner.
    const r = el.getBoundingClientRect();
    if (!r.width && !r.height) return null;
    clientX = r.left + el.clientLeft + position.x;
    clientY = r.top + el.clientTop + position.y;
  } else {
    const box = firstContentBox(el);
    if (!box) return null;
    clientX = (box.left + box.right) / 2;
    clientY = (box.top + box.bottom) / 2;
  }
  const hit = deepElementFromPoint(doc, clientX, clientY);
  if (!hit) return null;
  return { target: hit, coords: { clientX, clientY, x: clientX, y: clientY } };
}

const atomicInline = /^inline-(block|flex|grid|table)$/;

// DOM.getContentQuads: an inline box's quads are per fragment, and an inline without a
// box of its own (no border, padding or background, as for a <label> around a checkbox)
// starts with its first child's: Chromium clicks the checkbox there, not the text. The
// inline's own fragments follow, so a zero-size first child (a hidden 0x0 checkbox, an
// empty image) falls through to the text.
function contentRects(el: Element): ArrayLike<DOMRect> {
  const rects = el.getClientRects();
  const first = el.firstElementChild;
  if (!first || rects.length === 0) return rects;
  for (let n = el.firstChild; n && n !== first; n = n.nextSibling) {
    if (n.nodeType === 3 && /\S/.test(n.nodeValue!)) return rects;
  }
  const style = getComputedStyle(el);
  if (style.display !== "inline" || !culled(style)) return rects;
  const childStyle = getComputedStyle(first);
  if (
    !atomicInline.test(childStyle.display) &&
    !(replaced(first) && childStyle.display === "inline")
  )
    return rects;
  const childRects = first.getClientRects();
  return childRects.length ? [...Array.from(childRects), ...Array.from(rects)] : rects;
}

const replaced = (el: Element) =>
  /^(input|button|select|textarea|img|video|canvas|iframe|object|embed|svg|meter|progress)$/.test(
    el.localName
  );

const culled = (style: CSSStyleDeclaration) =>
  style.backgroundColor === "rgba(0, 0, 0, 0)" &&
  style.backgroundImage === "none" &&
  !parseFloat(style.paddingLeft) &&
  !parseFloat(style.paddingTop) &&
  !parseFloat(style.borderLeftWidth) &&
  !parseFloat(style.borderTopWidth);

/** The first of `el`'s content boxes clipped to the viewport with an area of 1 px² or more. */
function firstContentBox(el: Element) {
  const root = el.ownerDocument.documentElement;
  const width = root.clientWidth;
  const height = root.clientHeight;
  const rects = contentRects(el);
  for (let i = 0; i < rects.length; i++) {
    const r = rects[i];
    const left = Math.min(Math.max(r.left, 0), width);
    const right = Math.min(Math.max(r.right, 0), width);
    const top = Math.min(Math.max(r.top, 0), height);
    const bottom = Math.min(Math.max(r.bottom, 0), height);
    if ((right - left) * (bottom - top) > 0.99) return { left, right, top, bottom };
  }
  return null;
}

/** Whether `hit` is `el` or inside it, in the flat tree (slots, open shadow roots). */
export function hitsElement(el: Element, hit: Element): boolean {
  for (let n: any = hit; n; n = n.assignedSlot ?? n.parentNode ?? n.host) {
    if (n === el) return true;
  }
  return false;
}
