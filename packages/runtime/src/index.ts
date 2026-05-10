import { createRequire } from "node:module";
import type { NativeDocument as NativeDocumentBinding } from "@native-dom/native-core";

const require = createRequire(import.meta.url);
const nativeCore = require("@native-dom/native-core") as typeof import("@native-dom/native-core");
const { parseHtmlDocumentNative } = nativeCore;

export type NodeId = number;

export class Window {
  readonly document: Document;
  readonly Node = Node;
  readonly Element = Element;
  readonly HTMLElement = HTMLElement;
  readonly Document = Document;

  constructor(html = "") {
    this.document = new Document(this, html);
  }
}

export class Node {
  protected readonly _document: Document;
  protected readonly _id: NodeId;

  constructor(document: Document, id: NodeId) {
    this._document = document;
    this._id = id;
  }

  get nodeName(): string {
    return this._document._native.nodeName(this._id);
  }

  get textContent(): string {
    return this._document._native.textContent(this._id);
  }

  set textContent(value: string) {
    this._document._native.setTextContent(this._id, value);
  }

  get ownerDocument(): Document {
    return this._document;
  }

  appendChild<T extends Node>(child: T): T {
    this._document._native.appendChild(this._id, child._nativeId);
    return child;
  }

  get _nativeId(): NodeId {
    return this._id;
  }
}

export class Document extends Node {
  readonly defaultView: Window;
  _native: NativeDocumentBinding;
  #wrappers = new Map<NodeId, Node>();

  constructor(defaultView: Window, html = "") {
    const native = parseHtmlDocumentNative(html);
    super(undefined as unknown as Document, native.documentNode());
    this.defaultView = defaultView;
    this._native = native;
    Object.defineProperty(this, "_document", {
      configurable: false,
      value: this
    });
  }

  get documentElement(): Element {
    return this._wrap(this._native.documentElement()) as Element;
  }

  get head(): Element {
    return this._wrap(this._native.head()) as Element;
  }

  get body(): HTMLElement {
    return this._wrap(this._native.body()) as HTMLElement;
  }

  querySelector(selector: string): Element | null {
    const id = this._native.querySelector(this._native.documentNode(), selector);
    return id == null ? null : (this._wrap(id) as Element);
  }

  querySelectorAll(selector: string): NativeNodeList<Element> {
    return new NativeNodeList(
      this,
      this._native.querySelectorAll(this._native.documentNode(), selector)
    );
  }

  getElementById(id: string): Element | null {
    return this.querySelector(`#${id}`);
  }

  createElement(localName: string): HTMLElement {
    return this._wrap(this._native.createElement(localName)) as HTMLElement;
  }

  createTextNode(value: string): Text {
    return this._wrap(this._native.createTextNode(value)) as Text;
  }

  _replaceWithHtml(html: string): void {
    this._native = parseHtmlDocumentNative(html);
    this.#wrappers = new Map();
    (this as unknown as { _id: NodeId })._id = this._native.documentNode();
  }

  _wrap(id: NodeId): Node {
    const existing = this.#wrappers.get(id);
    if (existing) {
      return existing;
    }

    const nodeName = this._native.nodeName(id);
    const wrapper =
      nodeName === "#text"
        ? new Text(this, id)
        : nodeName === "#comment"
          ? new Comment(this, id)
          : new HTMLElement(this, id);
    this.#wrappers.set(id, wrapper);
    return wrapper;
  }
}

export class Element extends Node {
  get innerHTML(): string {
    return this._document._native.serializeChildren(this._id);
  }

  set innerHTML(html: string) {
    if (this._id !== this._document.body._nativeId) {
      throw new Error("Only document.body.innerHTML is implemented in the MVP runtime");
    }
    this._document._replaceWithHtml(html);
  }

  get outerHTML(): string {
    return this._document._native.serializeNode(this._id);
  }

  get id(): string {
    return this.getAttribute("id") ?? "";
  }

  set id(value: string) {
    this.setAttribute("id", value);
  }

  get className(): string {
    return this.getAttribute("class") ?? "";
  }

  set className(value: string) {
    this.setAttribute("class", value);
  }

  setAttribute(name: string, value: string): void {
    this._document._native.setAttribute(this._id, name, value);
  }

  getAttribute(name: string): string | null {
    return this._document._native.getAttribute(this._id, name);
  }

  removeAttribute(name: string): void {
    this._document._native.removeAttribute(this._id, name);
  }

  querySelector(selector: string): Element | null {
    const id = this._document._native.querySelector(this._id, selector);
    return id == null ? null : (this._document._wrap(id) as Element);
  }

  querySelectorAll(selector: string): NativeNodeList<Element> {
    return new NativeNodeList(
      this._document,
      this._document._native.querySelectorAll(this._id, selector)
    );
  }
}

export class HTMLElement extends Element {}

export class Text extends Node {}

export class Comment extends Node {}

export class NativeNodeList<T extends Node = Node> {
  readonly #document: Document;
  readonly #ids: readonly NodeId[];

  constructor(document: Document, ids: readonly NodeId[]) {
    this.#document = document;
    this.#ids = ids;
  }

  get length(): number {
    return this.#ids.length;
  }

  item(index: number): T | null {
    const id = this.#ids[index];
    return id == null ? null : (this.#document._wrap(id) as T);
  }

  [Symbol.iterator](): Iterator<T> {
    let index = 0;
    return {
      next: (): IteratorResult<T> => {
        const value = this.item(index++);
        return value == null ? { done: true, value: undefined } : { done: false, value };
      }
    };
  }
}
