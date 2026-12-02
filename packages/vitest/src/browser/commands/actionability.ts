import {
  type ActionOptions,
  ActionTimeoutError,
  actionTimeout,
  type SelectorArg,
  waitForSelector
} from "./locate.js";
import { realNow, sleep } from "./support.js";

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

function isVisible(el: Element): boolean {
  const style = getComputedStyle(el);
  if (style.display === "contents") {
    for (const child of el.children) if (isVisible(child)) return true;
    return false;
  }
  if ((el as any).checkVisibility?.() === false || style.visibility !== "visible") return false;
  const r = el.getBoundingClientRect();
  return r.width > 0 && r.height > 0;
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

/** Why `el` fails `state`, or null when it passes. */
function missingState(el: Element, state: ActionState): string | null {
  if (state === "visible") return isVisible(el) ? null : "element is not visible";
  const target = retarget(el);
  if (isDisabled(target)) return "element is not enabled";
  if (state === "editable") {
    const readonly = /^(INPUT|TEXTAREA|SELECT)$/.test(target.tagName)
      ? target.hasAttribute("readonly")
      : target.getAttribute("aria-readonly") === "true";
    if (readonly) return "element is not editable";
  }
  return null;
}

// Without the layout feature (this repository's gate binding) nothing has a
// box, so the visible and hit-target checks are skipped and actions go to the
// located element.
const hasLayout = (doc: Document) => doc.documentElement.getBoundingClientRect().width > 0;

// Playwright scrolls the target into view before acting (DOM.scrollIntoViewIfNeeded):
// Chromium leaves a fully visible element alone and centers any other.
function scrollIntoViewIfNeeded(el: Element) {
  const r = el.getBoundingClientRect();
  const root = el.ownerDocument.documentElement;
  if (r.top >= 0 && r.left >= 0 && r.bottom <= root.clientHeight && r.right <= root.clientWidth) {
    return;
  }
  el.scrollIntoView({ block: "center", inline: "center" });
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
  hit = false
): Promise<{ element: Element; point: ReturnType<typeof pointAt> }> {
  const timeout = actionTimeout(options);
  const deadline = realNow() + timeout;
  const delays = [0, 20, 100, 100, 500];
  for (let attempt = 0; ; attempt++) {
    const element = await waitForSelector(selector, Math.max(0, deadline - realNow()), {
      action,
      timeout
    });
    const layout = hasLayout(element.ownerDocument);
    let reason: string | null = null;
    if (!options?.force) {
      for (const state of states) {
        if (state === "visible" && !layout) continue;
        reason = missingState(element, state);
        if (reason) break;
      }
    }
    let point: ReturnType<typeof pointAt> = null;
    if (!reason && hit && layout) {
      scrollIntoViewIfNeeded(element);
      point = pointAt(element, options?.position);
      if (!point) reason = "element is not visible";
      else if (!options?.force && !hitsElement(element, point.target))
        reason = `${point.target.localName} intercepts pointer events`;
    }
    if (!reason) return { element, point };
    if (realNow() >= deadline) throw new ActionTimeoutError(action, timeout, reason);
    await sleep(Math.min(delays[attempt] ?? 500, Math.max(0, deadline - realNow())));
  }
}

// Act at the element's center (or `position` from its top-left), as Playwright
// does, on the element hit there, with clientX/clientY set.
/** The topmost element at a point through open shadow roots, as Playwright hits it. */
export function deepElementFromPoint(doc: any, x: number, y: number): Element | null {
  let hit: Element | null = doc.elementFromPoint?.(x, y) ?? null;
  while (hit?.shadowRoot) {
    const inner: Element | null = hit.shadowRoot.elementFromPoint?.(x, y) ?? null;
    if (!inner || inner === hit) break;
    hit = inner;
  }
  return hit;
}

/**
 * Where Playwright would act on `el`: its center, or `position` from its
 * top-left, and the element hit there. null for an element without a box.
 */
export function pointAt(el: Element, position?: { x: number; y: number }) {
  const doc = el.ownerDocument as any;
  const r = el.getBoundingClientRect();
  if (!r.width && !r.height) return null;
  // Playwright measures `position` from the padding box's top-left corner.
  const clientX = position ? r.left + el.clientLeft + position.x : r.left + r.width / 2;
  const clientY = position ? r.top + el.clientTop + position.y : r.top + r.height / 2;
  const hit = deepElementFromPoint(doc, clientX, clientY);
  if (!hit) return null;
  return { target: hit, coords: { clientX, clientY, x: clientX, y: clientY } };
}

/** Whether `hit` is `el` or inside it, in the flat tree (slots, open shadow roots). */
export function hitsElement(el: Element, hit: Element): boolean {
  for (let n: any = hit; n; n = n.assignedSlot ?? n.parentNode ?? n.host) {
    if (n === el) return true;
  }
  return false;
}
