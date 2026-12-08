// DocumentFragment.
import { loadParsedImages } from "../html/image-loading.js";
import { activeDocument } from "../character-data-utils.js";
import { type HTMLCollection, NativeNodeList } from "../collections.js";
import type { NodeIdRange } from "../query-results.js";
import {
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
    this.#children ??= liveElementChildren(this, () =>
      this._document._native.elementChildren(this._id)
    );
    return this.#children;
  }

  get childElementCount(): number {
    return this._document._native.childElementCount(this._id);
  }

  get firstElementChild(): Element | null {
    const id = this._document._native.firstElementChild(this._id);
    return id == null ? null : (this._document._wrap(id) as Element);
  }

  get lastElementChild(): Element | null {
    const id = this._document._native.lastElementChild(this._id);
    return id == null ? null : (this._document._wrap(id) as Element);
  }

  /**
   * The children's markup. A DocumentFragment has no innerHTML (Chromium); ShadowRoot's
   * and a template's read this.
   */
  _serializeChildren(): string {
    return this._document._native.serializeChildren(this._id);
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
      contextId === null ? undefined : this._document._fragmentContextNamespace(contextId);
    if (!hasMutationObservers(this._document)) {
      const wasConnected = this.isConnected;
      const previousChildren = wasConnected ? [...this.childNodes] : [];
      this._document._native.setInnerHtmlWithContext(this._id, html, contextId, namespace);
      if (namespace !== undefined) {
        this._document._recordParsedOtherNamespaces(this._id, namespace);
      }
      this._document._bumpMutationVersion();
      this._document._uncheckRadiosForInsertion(this._id, null, null);
      for (const child of previousChildren) {
        notifyCustomElementDisconnected(child);
      }
      if (wasConnected) {
        for (const child of this.childNodes) {
          notifyCustomElementConnected(child);
        }
      }
      loadParsedImages(this, html);
      return;
    }
    while (this.firstChild) {
      this._removeChild(this.firstChild);
    }
    const fragment = this._document._wrap(
      this._document._native.createHtmlFragment(html, contextId, namespace)
    ) as DocumentFragment;
    if (namespace !== undefined) {
      this._document._recordParsedOtherNamespaces(fragment._id, namespace);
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
      id = this._document._querySelector(this._id, normalizedSelector);
    } catch {
      throw invalidSelectorError("querySelector", "DocumentFragment", normalizedSelector);
    }
    return id == null ? null : (this._document._wrap(id) as Element);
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
      result = this._document._querySelectorAllResult(this._id, normalizedSelector);
    } catch {
      throw invalidSelectorError("querySelectorAll", "DocumentFragment", normalizedSelector);
    }
    return new NativeNodeList(this._document, result, undefined, { keep: this });
  }

  getElementById(id: string): Element | null {
    const value = String(id);
    if (value === "") {
      return null;
    }
    const nativeId = this._document._native.elementById(this._id, value);
    return nativeId == null ? null : (this._document._wrap(nativeId) as Element);
  }
}

installNodeMixins(DocumentFragment.prototype, parentNodeMembers);
