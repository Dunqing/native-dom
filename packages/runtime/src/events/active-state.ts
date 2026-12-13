// `:active`, which only the user's input sets (Chromium 158, measured with Playwright):
// - A pointer press of any button makes the hit element active with its flat-tree
//   ancestors and the control of each label among them, before pointerdown, disabled
//   controls included and whether or not pointerdown or mousedown is cancelled. A release
//   of any button clears every active element before pointerup, keyboard ones included.
// - Space on a focused button, summary or button-like input (button, submit, reset,
//   image, checkbox, radio, file, color) makes that element alone active once its keydown
//   went undisturbed; the keyup's default action clears it before the click. Blur clears
//   it on a <button>, checkbox or radio only; other inputs and summary stay active.
// - Removing or moving an active element (but for moveBefore()) drops it and its
//   subtree; its old ancestors stay active until release (Chromium's
//   ActiveChainNodeDetached moves the chain to the parent).
// The input comes from the browser-mode provider through the window's user-input hook.
import { isShadowIncludingInclusiveAncestor } from "../dom-utils.js";
import { HTML_NAMESPACE, assignedSlotFor } from "../dom/node-helpers.js";
import type { Document, Element, Node, ShadowRoot } from "../index.js";

interface ActiveState {
  // Every element :active matches.
  elements: Element[];
  // The pressed element of a pointer press, or the parent left when it was removed.
  pressed: Element | null;
}

const states = new WeakMap<Document, ActiveState>();
// Documents with active elements, so removals check nothing in the usual case.
let activeDocuments = 0;
// The document of the last pointer press, which the release clears.
let pressedDocument: WeakRef<Document> | null = null;

function update(document: Document, elements: Element[], pressed: Element | null): void {
  const state = states.get(document);
  const before = state?.elements ?? [];
  if (
    before.length === elements.length &&
    before.every((element, i) => element === elements[i]) &&
    (state?.pressed ?? null) === pressed
  ) {
    return;
  }
  if (elements.length === 0) {
    if (state) {
      states.delete(document);
      activeDocuments--;
    }
  } else if (state) {
    state.elements = elements;
    state.pressed = pressed;
  } else {
    states.set(document, { elements, pressed });
    activeDocuments++;
  }
  document._native.setSelectorActive?.(elements.map((element) => element._nativeId));
  // :active changes styles but not the tree, as focus does.
  document._bumpMutationVersion(true, false);
}

function flatTreeParent(node: Node): Node | null {
  // Closed shadow roots too: the flat tree goes through their slots.
  const slot = assignedSlotFor(node, false);
  if (slot) return slot;
  const parent = node.parentNode;
  return parent && parent.nodeType === 11 ? (parent as unknown as ShadowRoot).host : parent;
}

// In Chromium both :active and :hover include the flat-tree ancestors and
// the control of each label in the chain.
function pointerChain(target: Element): Element[] {
  const elements: Element[] = [];
  for (let node: Node | null = target; node; node = flatTreeParent(node)) {
    if (node.nodeType !== 1) continue;
    const element = node as Element;
    if (!elements.includes(element)) elements.push(element);
    if (element.localName === "label" && element.namespaceURI === HTML_NAMESPACE) {
      const control = (element as unknown as { control: Element | null }).control;
      if (control && !elements.includes(control)) elements.push(control);
    }
  }
  return elements;
}

const hoverChains = new WeakMap<Document, { target: Element | null; elements: Element[] }>();
let hoveredDocument: WeakRef<Document> | null = null;

function updateHover(document: Document, chain: Element[], target: Element | null = null): void {
  if (chain.length) {
    hoverChains.set(document, { target, elements: chain });
  } else {
    hoverChains.delete(document);
    hoveredDocument = null;
  }
  document._native.setSelectorHover?.(chain.map((element) => element._nativeId));
  document._bumpMutationVersion(true, false);
}

/** The mouse entered `target`, or the provider reset the pointer. */
export function pointerHover(target: Element | null): void {
  const previous = hoveredDocument?.deref();
  const document = target?.isConnected ? target.ownerDocument : null;
  if (previous && previous !== document) updateHover(previous, []);
  if (!document || !target || hoverChains.get(document)?.target === target) return;
  if (previous !== document) hoveredDocument = new WeakRef(document);
  updateHover(document, pointerChain(target), target);
}

/** The user pressed a pointer button over `target`: its active chain replaces any other. */
export function pointerActivePress(target: Element): void {
  const document = target.ownerDocument;
  if (!document || !target.isConnected) return;
  const elements = pointerChain(target);
  const previous = pressedDocument?.deref();
  if (previous && previous !== document) update(previous, [], null);
  pressedDocument = new WeakRef(document);
  update(document, elements, target);
}

/** The user released a pointer button: nothing is active. */
export function pointerActiveRelease(document: Document): void {
  const pressed = pressedDocument?.deref();
  pressedDocument = null;
  if (pressed && pressed !== document) update(pressed, [], null);
  update(document, [], null);
}

const SPACE_ACTIVE_INPUT_TYPES = new Set([
  "button",
  "submit",
  "reset",
  "image",
  "checkbox",
  "radio",
  "file",
  "color"
]);

/** Whether Space's keydown default action makes `element` active. */
export function spaceActivates(element: Element): boolean {
  if (element.namespaceURI !== HTML_NAMESPACE) return false;
  const name = element.localName;
  if (name === "button" || name === "summary") return true;
  return (
    name === "input" && SPACE_ACTIVE_INPUT_TYPES.has((element as unknown as { type: string }).type)
  );
}

/** Space's keydown default action on `element` (active) or its keyup's (inactive). */
export function keyboardActive(element: Element, active: boolean): void {
  const document = element.ownerDocument;
  if (!document) return;
  const state = states.get(document);
  const elements = state?.elements ?? [];
  if (active) {
    if (!element.isConnected || elements.includes(element)) return;
    update(document, [...elements, element], state?.pressed ?? null);
  } else if (elements.includes(element)) {
    update(
      document,
      elements.filter((e) => e !== element),
      state?.pressed ?? null
    );
  }
}

/** `element` lost focus: a <button>, checkbox or radio is no longer active. */
export function blurActive(element: Element): void {
  if (activeDocuments === 0 || element.namespaceURI !== HTML_NAMESPACE) return;
  const name = element.localName;
  const type = name === "input" ? (element as unknown as { type: string }).type : "";
  if (name === "button" || type === "checkbox" || type === "radio") {
    keyboardActive(element, false);
  }
}

/** Whether a document has a pressed or hovered chain to check on removal. */
export function hasActiveElements(): boolean {
  return activeDocuments !== 0 || hoveredDocument !== null;
}

/**
 * `node` is about to be removed or moved: active elements in its subtree stop being
 * active, and its parent takes the pressed element's place.
 */
export function removeActive(node: Node): void {
  if (!hasActiveElements()) return;
  const document = node.ownerDocument;
  if (!document || !node.isConnected) return;
  const hover = hoverChains.get(document)?.elements;
  // Chromium drops removed elements immediately. The old ancestors keep
  // matching :hover until the next pointer input. Forget the original
  // target so a move back over it re-evaluates the whole chain.
  if (hover && hover.some((element) => isShadowIncludingInclusiveAncestor(node, element))) {
    updateHover(
      document,
      hover.filter((element) => !isShadowIncludingInclusiveAncestor(node, element))
    );
  }
  const state = states.get(document);
  if (!state) return;
  const inside = (element: Element) => isShadowIncludingInclusiveAncestor(node, element);
  const kept = state.elements.filter((element) => !inside(element));
  if (kept.length === state.elements.length) return;
  let pressed = state.pressed;
  if (pressed && inside(pressed)) {
    const parent = node.parentNode;
    pressed =
      parent?.nodeType === 1
        ? (parent as Element)
        : parent?.nodeType === 11
          ? (parent as unknown as ShadowRoot).host
          : null;
  }
  update(document, kept, pressed);
}

/** removeActive for each of `parent`'s children. */
export function removeActiveChildren(parent: Node): void {
  if (!hasActiveElements()) return;
  for (let child = parent.firstChild; child; child = child.nextSibling) {
    removeActive(child);
  }
}
