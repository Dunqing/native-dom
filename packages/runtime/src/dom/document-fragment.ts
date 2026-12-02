// DocumentFragment.
import { activeDocument } from "../character-data-utils.js";
import { type HTMLCollection, NativeNodeList } from "../collections.js";
import type { NodeIdRange } from "../query-results.js";
import {
  notifyCustomElementConnected,
  notifyCustomElementDisconnected
} from "../custom-element-lifecycle.js";
import type { NodeId } from "../node-id.js";
import { hasMutationObservers } from "../mutation.js";
import { invalidSelectorError, normalizeSelectorForMethod } from "./node-helpers.js";
import { Node } from "./node.js";
import type { Element } from "./element.js";
import { liveElementChildren } from "../html/script-running.js";
import { Document } from "../index.js";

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

  get innerHTML(): string {
    return this._document._native.serializeChildren(this._id);
  }

  set innerHTML(html: string) {
    this._setInnerHTMLWithContext(html, "div");
  }

  _setInnerHTMLWithContext(html: string, contextName: string): void {
    if (!hasMutationObservers()) {
      const wasConnected = this.isConnected;
      const previousChildren = wasConnected ? [...this.childNodes] : [];
      this._document._native.setInnerHtmlWithContext(this._id, html, contextName);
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
      return;
    }
    while (this.firstChild) {
      this._removeChild(this.firstChild);
    }
    this._appendChild(
      this._document._wrap(
        this._document._native.createHtmlFragment(String(html), contextName)
      ) as DocumentFragment
    );
  }

  querySelector(selector: string): Element | null {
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
    return new NativeNodeList(this._document, result);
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
