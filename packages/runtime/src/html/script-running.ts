// Running connected script elements.
import { childTextContent } from "./form-controls.js";
import { HTMLCollection } from "../collections.js";
import { Event } from "../events/event.js";
import type { NodeId } from "../node-id.js";
import { HAPPY_DOM_API } from "../internal-symbols.js";
import { hasAttributeOf } from "../attribute-access.js";
import { evaluateScriptSymbol } from "../dom/node-helpers.js";
import type { Node } from "../dom/node.js";
import { Document, DocumentFragment, Element, HTMLScriptElement } from "../index.js";

const evaluatedScriptElements = new WeakSet<HTMLScriptElement>();

// Only the browser plugin's test document runs dynamically created scripts. Marking
// createElement results keeps parsed markup inert even if moved or reconnected.
// Use the native insertion walk rather than searching every inserted subtree.
const dynamicScripts = new WeakMap<Document, WeakSet<Element>>();

export function enableDynamicScripts(document: Document): void {
  dynamicScripts.set(document, new WeakSet());
}

export function noteCreatedScript(document: Document, element: Element): void {
  dynamicScripts.get(document)?.add(element);
}

export function runDynamicScript(document: Document, element: Element): void {
  if (
    dynamicScripts.get(document)?.has(element) &&
    element.ownerDocument === document &&
    element instanceof HTMLScriptElement &&
    !document._associatedWindow.closed
  ) {
    runConnectedScript(element, true);
  }
}

/** The live `children` collection of `owner`, which follows it if it is adopted. */
export function liveElementChildren(
  owner: Element | Document | DocumentFragment,
  ids: () => readonly NodeId[]
): HTMLCollection<Element> {
  return new HTMLCollection(owner.ownerDocument ?? (owner as Document), ids, undefined, {
    treeOnly: true,
    owner
  });
}

// The explicit Window setting runs scripts after the other insertion steps.
// The native walk includes shadow trees. The old subtree query only reached
// scripts in the insertion parent's own tree.
export function runOptInScripts(parent: Node, document: Document, steps: readonly Element[]): void {
  if (!scriptEvaluationEnabledForDocument(document)) {
    return;
  }
  for (const element of steps) {
    if (element instanceof HTMLScriptElement && element.getRootNode() === parent.getRootNode()) {
      runConnectedScript(element);
    }
  }
}

function scriptEvaluationEnabledForDocument(document: Document): boolean {
  const settings = document._associatedWindow[HAPPY_DOM_API]?.settings;
  return Boolean(settings?.enableJavaScriptEvaluation) && !settings.disableJavaScriptEvaluation;
}

function runConnectedScript(script: HTMLScriptElement, browser = false): void {
  if (evaluatedScriptElements.has(script) || !script.isConnected) {
    return;
  }
  const document = script.ownerDocument;
  const window = document?._associatedWindow;
  if (!window || (!browser && !scriptEvaluationEnabledForDocument(document))) {
    return;
  }
  const type = script.type.trim().toLowerCase();
  if (
    type &&
    type !== "text/javascript" &&
    type !== "application/javascript" &&
    type !== "text/ecmascript" &&
    type !== "application/ecmascript"
  ) {
    return;
  }
  if (browser ? hasAttributeOf(script, "src") || script.noModule : script.src) {
    return;
  }
  // Only direct text children are source. For example, a nested data block
  // must never become part of an outer script's executable code.
  const text = browser ? childTextContent(script) : script.textContent;
  if (!text) {
    return;
  }

  evaluatedScriptElements.add(script);
  const previous = document.currentScript;
  document._setCurrentScript(script.getRootNode() === document ? script : null);
  try {
    window[evaluateScriptSymbol](text);
    if (!browser) script.dispatchEvent(new Event("load"));
  } catch (error) {
    if (browser) window.reportError(error);
    else script.dispatchEvent(new Event("error"));
  } finally {
    document._setCurrentScript(previous);
  }
}
