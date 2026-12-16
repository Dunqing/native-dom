// Running connected script elements.
import { childTextContent } from "./form-controls.js";
import { HTMLCollection } from "../collections.js";
import { Event, trustedEvent } from "../events/event.js";
import type { NodeId } from "../node-id.js";
import { HAPPY_DOM_API } from "../internal-symbols.js";
import { asciiLowercase } from "../element-names.js";
import { getAttributeOf, hasAttributeOf } from "../attribute-access.js";
import { evaluateScriptSymbol } from "../dom/node-helpers.js";
import type { Node } from "../dom/node.js";
import { Document, DocumentFragment, Element, HTMLScriptElement } from "../index.js";

const startedScripts = new WeakSet<HTMLScriptElement>();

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

// Chromium 158 strips these characters around script MIME types and legacy
// event attributes. String.trim() would also accept e.g. non-breaking spaces.
function scriptKeyword(value: string): string {
  const space = /[\t\n\v\f\r \u1680\u2000-\u200a\u2028\u205f\u3000]/;
  let start = 0;
  let end = value.length;
  while (start < end && space.test(value.charAt(start))) start++;
  while (end > start && space.test(value.charAt(end - 1))) end--;
  return asciiLowercase(value.slice(start, end));
}

function matchesScriptEvent(script: HTMLScriptElement): boolean {
  const target = getAttributeOf(script, "for");
  const event = getAttributeOf(script, "event");
  if (target === null || event === null) return true;
  const name = scriptKeyword(event);
  return scriptKeyword(target) === "window" && (name === "onload" || name === "onload()");
}

function prepareDynamicScript(script: HTMLScriptElement): string {
  const type = getAttributeOf(script, "type");
  const language = type === null ? getAttributeOf(script, "language") : null;
  // An explicitly empty type defaults to classic, even with a language.
  const mime = type
    ? scriptKeyword(type)
    : language
      ? "text/" + asciiLowercase(language)
      : "text/javascript";
  const classic =
    /^(?:(?:application|text)\/(?:x-)?(?:java|ecma)script|text\/(?:javascript1\.[0-5]|jscript|livescript))$/.test(
      mime
    );
  if (
    !classic &&
    !(type && /^(module|importmap|speculationrules|webbundle)$/.test(asciiLowercase(type)))
  ) {
    return "";
  }

  // Only direct text children are source. Never execute a nested data block.
  const external = hasAttributeOf(script, "src");
  const text = external ? "" : childTextContent(script);
  if (!external && !text) return "";

  // Preparation consumes recognized scripts even when execution is skipped.
  // Removing src, nomodule or type must not enable fallback text on reinsertion.
  startedScripts.add(script);
  if (!classic || external || hasAttributeOf(script, "nomodule") || !matchesScriptEvent(script)) {
    return "";
  }
  return text;
}

function prepareOptInScript(script: HTMLScriptElement): string {
  const type = script.type.trim().toLowerCase();
  if (
    type &&
    type !== "text/javascript" &&
    type !== "application/javascript" &&
    type !== "text/ecmascript" &&
    type !== "application/ecmascript"
  ) {
    return "";
  }
  const text = script.src ? "" : script.textContent;
  if (text) startedScripts.add(script);
  return text;
}

function runConnectedScript(script: HTMLScriptElement, browser = false): void {
  if (startedScripts.has(script) || !script.isConnected) {
    return;
  }
  const document = script.ownerDocument;
  const window = document?._associatedWindow;
  if (!window || (!browser && !scriptEvaluationEnabledForDocument(document))) {
    return;
  }
  const text = browser ? prepareDynamicScript(script) : prepareOptInScript(script);
  if (!text) return;

  const previous = document.currentScript;
  document._setCurrentScript(script.getRootNode() === document ? script : null);
  try {
    window[evaluateScriptSymbol](text);
    if (!browser) script.dispatchEvent(trustedEvent(new Event("load")));
  } catch (error) {
    if (browser) window.reportError(error);
    else script.dispatchEvent(trustedEvent(new Event("error")));
  } finally {
    document._setCurrentScript(previous);
  }
}
