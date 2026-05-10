import { createRequire } from "node:module";
import type { NativeDocument as NativeDocumentBinding } from "@native-dom/native-core";

const require = createRequire(import.meta.url);
const nativeCore = require("@native-dom/native-core") as typeof import("@native-dom/native-core");
const { parseHtmlDocumentNative } = nativeCore;

export type NodeId = number;
type Listener = (event: Event) => void;

export class Window {
  readonly document: Document;
  readonly Node = Node;
  readonly Element = Element;
  readonly HTMLElement = HTMLElement;
  readonly Document = Document;
  readonly Event = Event;
  readonly MouseEvent = MouseEvent;

  constructor(html = "") {
    this.document = new Document(this, html);
  }
}

export class Event {
  readonly type: string;
  readonly bubbles: boolean;
  readonly cancelable: boolean;
  target: EventTarget | null = null;
  currentTarget: EventTarget | null = null;
  eventPhase = 0;
  defaultPrevented = false;
  #stopped = false;

  constructor(type: string, init: EventInit = {}) {
    this.type = type;
    this.bubbles = init.bubbles ?? false;
    this.cancelable = init.cancelable ?? false;
  }

  stopPropagation(): void {
    this.#stopped = true;
  }

  preventDefault(): void {
    if (this.cancelable) {
      this.defaultPrevented = true;
    }
  }

  get _propagationStopped(): boolean {
    return this.#stopped;
  }
}

export class MouseEvent extends Event {}

export class EventTarget {
  #listeners = new Map<string, Set<Listener>>();

  addEventListener(type: string, listener: Listener | null): void {
    if (!listener) {
      return;
    }
    let listeners = this.#listeners.get(type);
    if (!listeners) {
      listeners = new Set();
      this.#listeners.set(type, listeners);
    }
    listeners.add(listener);
  }

  removeEventListener(type: string, listener: Listener | null): void {
    if (!listener) {
      return;
    }
    this.#listeners.get(type)?.delete(listener);
  }

  dispatchEvent(event: Event): boolean {
    if (!(event instanceof Event)) {
      throw new TypeError("dispatchEvent() argument must be an Event");
    }

    event.target = this;
    const path = event.bubbles && this instanceof Node ? this._eventPath() : [this];
    for (const current of path) {
      event.currentTarget = current;
      event.eventPhase = current === this ? 2 : 3;
      current._invoke(event);
      if (event._propagationStopped) {
        break;
      }
    }
    event.currentTarget = null;
    event.eventPhase = 0;
    return !event.defaultPrevented;
  }

  _invoke(event: Event): void {
    for (const listener of this.#listeners.get(event.type) ?? []) {
      listener.call(this, event);
    }
  }
}

export class Node extends EventTarget {
  protected readonly _document: Document;
  protected readonly _id: NodeId;

  constructor(document: Document, id: NodeId) {
    super();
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

  get parentNode(): Node | null {
    const id = this._document._native.parentNode(this._id);
    return id == null ? null : this._document._wrap(id);
  }

  get firstChild(): Node | null {
    const id = this._document._native.firstChild(this._id);
    return id == null ? null : this._document._wrap(id);
  }

  get lastChild(): Node | null {
    const id = this._document._native.lastChild(this._id);
    return id == null ? null : this._document._wrap(id);
  }

  get nextSibling(): Node | null {
    const id = this._document._native.nextSibling(this._id);
    return id == null ? null : this._document._wrap(id);
  }

  get previousSibling(): Node | null {
    const id = this._document._native.previousSibling(this._id);
    return id == null ? null : this._document._wrap(id);
  }

  get childNodes(): NativeNodeList<Node> {
    return new NativeNodeList(this._document, this._document._native.childNodes(this._id));
  }

  appendChild<T extends Node>(child: T): T {
    this.#assertSameDocument(child);
    this._document._native.appendChild(this._id, child._nativeId);
    return child;
  }

  insertBefore<T extends Node>(child: T, referenceNode: Node | null): T {
    this.#assertSameDocument(child);
    if (referenceNode) {
      this.#assertSameDocument(referenceNode);
    }
    this._document._native.insertBefore(
      this._id,
      child._nativeId,
      referenceNode?._nativeId ?? null
    );
    return child;
  }

  removeChild<T extends Node>(child: T): T {
    this.#assertSameDocument(child);
    this._document._native.removeChild(this._id, child._nativeId);
    return child;
  }

  replaceChild<T extends Node>(newChild: Node, oldChild: T): T {
    this.#assertSameDocument(newChild);
    this.#assertSameDocument(oldChild);
    this._document._native.replaceChild(this._id, newChild._nativeId, oldChild._nativeId);
    return oldChild;
  }

  _eventPath(): EventTarget[] {
    const path: EventTarget[] = [this];
    let current: Node | null = this.parentNode;
    while (current) {
      path.push(current);
      current = current.parentNode;
    }
    return path;
  }

  get _nativeId(): NodeId {
    return this._id;
  }

  #assertSameDocument(node: Node): void {
    if (node._document !== this._document) {
      throw new Error("Cross-document node mutations are not implemented");
    }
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
  get children(): NativeNodeList<Element> {
    return new NativeNodeList(this._document, this._document._native.elementChildren(this._id));
  }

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

export class HTMLElement extends Element {
  click(): void {
    this.dispatchEvent(new MouseEvent("click", { bubbles: true, cancelable: true }));
  }
}

export interface EventInit {
  bubbles?: boolean;
  cancelable?: boolean;
}

export interface MouseEventInit extends EventInit {}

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
