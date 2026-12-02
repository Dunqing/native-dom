// Running connected script elements.
import { HTMLCollection } from "../collections.js";
import { Event } from "../events/event.js";
import type { NodeId } from "../node-id.js";
import { HAPPY_DOM_API } from "../internal-symbols.js";
import { HTMLScriptElement } from "../index.js";
import { evaluateScriptSymbol } from "../dom/node-helpers.js";
import type { Node } from "../dom/node.js";
import { Document, DocumentFragment, Element } from "../index.js";

const evaluatedScriptElements = new WeakSet<HTMLScriptElement>();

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

export function scriptElementsInSubtree(node: Node): HTMLScriptElement[] {
  const scripts: HTMLScriptElement[] = [];
  if (node instanceof HTMLScriptElement) {
    scripts.push(node);
  }
  if (node instanceof Element || node instanceof Document || node instanceof DocumentFragment) {
    for (const script of node.querySelectorAll("script")) {
      scripts.push(script as HTMLScriptElement);
    }
  }
  return scripts;
}

export function runConnectedScripts(scripts: readonly HTMLScriptElement[]): void {
  if (scripts.length === 0) {
    return;
  }
  for (const script of scripts) {
    runConnectedScript(script);
  }
}

export function scriptEvaluationEnabledForNode(node: Node): boolean {
  const document = node instanceof Document ? node : node.ownerDocument;
  return document !== null && scriptEvaluationEnabledForDocument(document);
}

export function scriptEvaluationEnabledForDocument(document: Document): boolean {
  const settings = document._associatedWindow[HAPPY_DOM_API]?.settings;
  return Boolean(settings?.enableJavaScriptEvaluation) && !settings.disableJavaScriptEvaluation;
}

function runConnectedScript(script: HTMLScriptElement): void {
  if (evaluatedScriptElements.has(script) || !script.isConnected) {
    return;
  }
  const window = script.ownerDocument?._associatedWindow;
  if (!window) {
    return;
  }
  const settings = window[HAPPY_DOM_API]?.settings;
  if (!settings?.enableJavaScriptEvaluation || settings.disableJavaScriptEvaluation) {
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
  if (script.src || !script.textContent) {
    return;
  }

  evaluatedScriptElements.add(script);
  script.ownerDocument._setCurrentScript(script);
  try {
    window[evaluateScriptSymbol](script.textContent);
    script.dispatchEvent(new Event("load"));
  } catch {
    script.dispatchEvent(new Event("error"));
  } finally {
    script.ownerDocument._setCurrentScript(null);
  }
}
