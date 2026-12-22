// DocumentFragment.
import { loadParsedImages } from "../html/image-loading.js";
import { detailsCreated, noteParsedDetails } from "./details-groups.js";
import { activeDocument } from "../character-data-utils.js";
import { type HTMLCollection, NativeNodeList } from "../collections.js";
import type { NodeIdRange } from "../query-results.js";
import {
  associateParsedElements,
  notifyCustomElementChildrenParsed,
  notifyCustomElementConnected,
  notifyCustomElementDisconnected,
  withCustomElementReactions
} from "../custom-element-lifecycle.js";
import { customElementsDefined } from "../custom-element-definitions.js";
import type { NodeId } from "../node-id.js";
import { hasMutationObservers } from "../mutation.js";
import {
  invalidSelectorError,
  normalizeSelectorForMethod,
  requireArguments
} from "./node-helpers.js";
import { installNodeMixins, parentNodeMembers, Node } from "./node.js";
import type { Element } from "./element.js";
import { liveElementChildren } from "../html/script-running.js";
import { Document } from "../index.js";
import { removeActiveChildren } from "../events/active-state.js";
import { NODE_DOCUMENT, NODE_ID } from "../internal-symbols.js";

export class DocumentFragment extends Node {
  #children: HTMLCollection<Element> | null = null;

  constructor(document?: Document, id?: NodeId, nodeName: string | null = "#document-fragment") {
    if (document instanceof Document && id !== undefined) {
      super(document, id, nodeName);
      return;
    }
    const active = activeDocument();
    const fragmentId = active._native.createDocumentFragment();
    super(active, fragmentId, "#document-fragment");
    active._storeWrapper(fragmentId, this);
  }

  get children(): HTMLCollection<Element> {
    this.#children ??= liveElementChildren(
      this,
      () =>
        this[NODE_DOCUMENT]._links.elementChildIds(this[NODE_ID]) ??
        this[NODE_DOCUMENT]._native.elementChildren(this[NODE_ID])
    );
    return this.#children;
  }

  get childElementCount(): number {
    const document = this[NODE_DOCUMENT];
    return (
      document._links.childElementCount(this[NODE_ID]) ??
      document._native.childElementCount(this[NODE_ID])
    );
  }

  get firstElementChild(): Element | null {
    const document = this[NODE_DOCUMENT];
    const id = document._links.firstElementChild(this[NODE_ID]);
    if (id === undefined) {
      const nativeId = document._native.firstElementChild(this[NODE_ID]);
      return nativeId == null ? null : (document._wrap(nativeId) as Element);
    }
    return id === null ? null : (document._wrap(id) as Element);
  }

  get lastElementChild(): Element | null {
    const document = this[NODE_DOCUMENT];
    const id = document._links.lastElementChild(this[NODE_ID]);
    if (id === undefined) {
      const nativeId = document._native.lastElementChild(this[NODE_ID]);
      return nativeId == null ? null : (document._wrap(nativeId) as Element);
    }
    return id === null ? null : (document._wrap(id) as Element);
  }

  /**
   * The children's markup. A DocumentFragment has no innerHTML (Chromium); ShadowRoot's
   * and a template's read this.
   */
  _serializeChildren(): string {
    const document = this[NODE_DOCUMENT];
    if (document._hasDirtyStyles()) {
      document._flushDirtyStyles();
    }
    return document._native.serializeChildren(this[NODE_ID]);
  }

  /**
   * Replaces the children with `html` parsed in the context of element `contextId` (a
   * template's contents in the template's, a shadow root's in its host's), or of a `div`
   * when null.
   */
  _setInnerHTMLWithContext(html: string, contextId: NodeId | null): void {
    if (customElementsDefined()) {
      withCustomElementReactions(() => this.#setInnerHTMLWithContext(html, contextId));
      return;
    }
    this.#setInnerHTMLWithContext(html, contextId);
  }

  #setInnerHTMLWithContext(html: string, contextId: NodeId | null): void {
    // A pressed element among the old children stops being :active.
    removeActiveChildren(this);
    const namespace =
      contextId === null ? undefined : this[NODE_DOCUMENT]._fragmentContextNamespace(contextId);
    if (!hasMutationObservers(this[NODE_DOCUMENT])) {
      const wasConnected = this.isConnected;
      const previousChildren = wasConnected ? [...this.childNodes] : [];
      this[NODE_DOCUMENT]._native.setInnerHtmlWithContext(
        this[NODE_ID],
        html,
        contextId,
        namespace
      );
      if (namespace !== undefined) {
        this[NODE_DOCUMENT]._recordParsedOtherNamespaces(this[NODE_ID], namespace);
      }
      if (this[NODE_DOCUMENT]._hasScopedRegistries) associateParsedElements(this);
      this[NODE_DOCUMENT]._bumpMutationVersion();
      const steps = this[NODE_DOCUMENT]._finishParsedInsertion(this[NODE_ID], null, null, html);
      for (const child of previousChildren) {
        notifyCustomElementDisconnected(child);
      }
      if (this[NODE_DOCUMENT]._hasScopedRegistries) {
        notifyCustomElementChildrenParsed(this, wasConnected);
      } else if (wasConnected) {
        for (const child of this.childNodes) {
          notifyCustomElementConnected(child);
        }
      }
      this[NODE_DOCUMENT]._runInsertionSteps(steps);
      return;
    }
    while (this.firstChild) {
      this._removeChild(this.firstChild);
    }
    const fragment = this[NODE_DOCUMENT]._wrap(
      this[NODE_DOCUMENT]._native.createHtmlFragment(html, contextId, namespace)
    ) as DocumentFragment;
    if (namespace !== undefined) {
      this[NODE_DOCUMENT]._recordParsedOtherNamespaces(fragment[NODE_ID], namespace);
    }
    if (this[NODE_DOCUMENT]._hasScopedRegistries) {
      associateParsedElements(this, fragment);
      if (!this.isConnected) notifyCustomElementChildrenParsed(fragment, false);
    }
    if (noteParsedDetails(this[NODE_DOCUMENT], html)) {
      detailsCreated(this[NODE_DOCUMENT], [fragment[NODE_ID]], false);
    }
    this._appendChild(fragment);
    loadParsedImages(this, html);
  }

  querySelector(selector: string): Element | null {
    if (arguments.length === 0) {
      requireArguments(0, 1, "querySelector", "DocumentFragment");
    }
    const normalizedSelector = normalizeSelectorForMethod(
      selector,
      "querySelector",
      "DocumentFragment"
    );
    let id: NodeId | null;
    try {
      id = this[NODE_DOCUMENT]._querySelector(this[NODE_ID], normalizedSelector);
    } catch {
      throw invalidSelectorError("querySelector", "DocumentFragment", normalizedSelector);
    }
    return id == null ? null : (this[NODE_DOCUMENT]._wrap(id) as Element);
  }

  querySelectorAll(selector: string): NativeNodeList<Element> {
    if (arguments.length === 0) {
      requireArguments(0, 1, "querySelectorAll", "DocumentFragment");
    }
    const normalizedSelector = normalizeSelectorForMethod(
      selector,
      "querySelectorAll",
      "DocumentFragment"
    );
    let result: NodeIdRange | readonly NodeId[];
    try {
      result = this[NODE_DOCUMENT]._querySelectorAllResult(this[NODE_ID], normalizedSelector);
    } catch {
      throw invalidSelectorError("querySelectorAll", "DocumentFragment", normalizedSelector);
    }
    return new NativeNodeList(this[NODE_DOCUMENT], result, undefined, { keep: this });
  }

  getElementById(id: string): Element | null {
    const value = String(id);
    if (value === "") {
      return null;
    }
    const nativeId = this[NODE_DOCUMENT]._native.elementById(this[NODE_ID], value);
    return nativeId == null ? null : (this[NODE_DOCUMENT]._wrap(nativeId) as Element);
  }
}

installNodeMixins(DocumentFragment.prototype, parentNodeMembers);
