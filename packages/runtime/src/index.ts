import { createRequire } from "node:module";
import type { NativeDocument as NativeDocumentBinding } from "@native-dom/native-core";

const require = createRequire(import.meta.url);
const nativeCore = require("@native-dom/native-core") as typeof import("@native-dom/native-core");
const { parseHtmlDocumentNative } = nativeCore;

export type NodeId = number;
type Listener = (event: Event) => void;
type NodeInput = Node | string;

export class Window {
  readonly document: Document;
  readonly Node = Node;
  readonly Element = Element;
  readonly HTMLElement = HTMLElement;
  readonly DocumentFragment = DocumentFragment;
  readonly HTMLIFrameElement = HTMLElement;
  readonly HTMLInputElement = HTMLElement;
  readonly HTMLSelectElement = HTMLElement;
  readonly HTMLTextAreaElement = HTMLElement;
  readonly Document = Document;
  readonly Event = Event;
  readonly MouseEvent = MouseEvent;
  readonly MutationObserver = MutationObserver;
  readonly CSSStyleDeclaration = CSSStyleDeclaration;

  constructor(html = "") {
    this.document = new Document(this, html);
  }

  getComputedStyle(element: Element): CSSStyleDeclaration {
    if (element.hasAttribute("hidden")) {
      const style = new CSSStyleDeclaration();
      style.display = "none";
      return style;
    }
    return new CSSStyleDeclaration(element.getAttribute("style") ?? "");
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
  static readonly ELEMENT_NODE = 1;
  static readonly TEXT_NODE = 3;
  static readonly COMMENT_NODE = 8;
  static readonly DOCUMENT_NODE = 9;
  static readonly DOCUMENT_FRAGMENT_NODE = 11;

  readonly ELEMENT_NODE = Node.ELEMENT_NODE;
  readonly TEXT_NODE = Node.TEXT_NODE;
  readonly COMMENT_NODE = Node.COMMENT_NODE;
  readonly DOCUMENT_NODE = Node.DOCUMENT_NODE;
  readonly DOCUMENT_FRAGMENT_NODE = Node.DOCUMENT_FRAGMENT_NODE;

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

  get nodeType(): number {
    switch (this.nodeName) {
      case "#document":
        return 9;
      case "#document-fragment":
        return 11;
      case "#text":
        return 3;
      case "#comment":
        return 8;
      default:
        return 1;
    }
  }

  get nodeValue(): string | null {
    return this._document._native.nodeValue(this._id);
  }

  set nodeValue(value: string | null) {
    const oldValue = this.nodeValue;
    this._document._native.setNodeValue(this._id, value ?? "");
    if (this.nodeType === 3 || this.nodeType === 8) {
      notifyMutation({
        type: "characterData",
        target: this,
        addedNodes: [],
        removedNodes: [],
        attributeName: null,
        oldValue
      });
    }
  }

  get textContent(): string {
    if (this.nodeType === 8) {
      return this.nodeValue ?? "";
    }
    return this._document._native.textContent(this._id);
  }

  set textContent(value: string) {
    if (this.nodeType === 3 || this.nodeType === 8) {
      const oldValue = this.nodeValue;
      this._document._native.setNodeValue(this._id, value);
      notifyMutation({
        type: "characterData",
        target: this,
        addedNodes: [],
        removedNodes: [],
        attributeName: null,
        oldValue
      });
      return;
    }
    const removedNodes = [...this.childNodes];
    this._document._native.setTextContent(this._id, value);
    notifyMutation({
      type: "childList",
      target: this,
      addedNodes: [...this.childNodes],
      removedNodes,
      attributeName: null,
      oldValue: null
    });
  }

  get ownerDocument(): Document {
    return this._document;
  }

  get parentNode(): Node | null {
    const id = this._document._native.parentNode(this._id);
    return id == null ? null : this._document._wrap(id);
  }

  get parentElement(): Element | null {
    const parent = this.parentNode;
    return parent instanceof Element ? parent : null;
  }

  get isConnected(): boolean {
    let current: Node | null = this;
    while (current) {
      if (current === this._document) {
        return true;
      }
      current = current.parentNode;
    }
    return false;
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
    if (child instanceof DocumentFragment) {
      while (child.firstChild) {
        this.appendChild(child.firstChild);
      }
      return child;
    }
    this._document._native.appendChild(this._id, child._nativeId);
    notifyMutation({
      type: "childList",
      target: this,
      addedNodes: [child],
      removedNodes: [],
      attributeName: null,
      oldValue: null
    });
    return child;
  }

  append(...nodes: NodeInput[]): void {
    for (const node of nodes) {
      this.appendChild(this.#toNode(node));
    }
  }

  prepend(...nodes: NodeInput[]): void {
    const reference = this.firstChild;
    for (const node of nodes) {
      this.insertBefore(this.#toNode(node), reference);
    }
  }

  insertBefore<T extends Node>(child: T, referenceNode: Node | null): T {
    this.#assertSameDocument(child);
    if (referenceNode) {
      this.#assertSameDocument(referenceNode);
    }
    if (child instanceof DocumentFragment) {
      while (child.firstChild) {
        this.insertBefore(child.firstChild, referenceNode);
      }
      return child;
    }
    this._document._native.insertBefore(
      this._id,
      child._nativeId,
      referenceNode?._nativeId ?? null
    );
    notifyMutation({
      type: "childList",
      target: this,
      addedNodes: [child],
      removedNodes: [],
      attributeName: null,
      oldValue: null
    });
    return child;
  }

  removeChild<T extends Node>(child: T): T {
    this.#assertSameDocument(child);
    this._document._native.removeChild(this._id, child._nativeId);
    notifyMutation({
      type: "childList",
      target: this,
      addedNodes: [],
      removedNodes: [child],
      attributeName: null,
      oldValue: null
    });
    return child;
  }

  replaceChild<T extends Node>(newChild: Node, oldChild: T): T {
    this.#assertSameDocument(newChild);
    this.#assertSameDocument(oldChild);
    if (newChild instanceof DocumentFragment) {
      this.insertBefore(newChild, oldChild);
      this.removeChild(oldChild);
      return oldChild;
    }
    this._document._native.replaceChild(this._id, newChild._nativeId, oldChild._nativeId);
    notifyMutation({
      type: "childList",
      target: this,
      addedNodes: [newChild],
      removedNodes: [oldChild],
      attributeName: null,
      oldValue: null
    });
    return oldChild;
  }

  replaceChildren(...nodes: NodeInput[]): void {
    const removedNodes = [...this.childNodes];
    this._document._native.clearChildren(this._id);
    if (removedNodes.length > 0) {
      notifyMutation({
        type: "childList",
        target: this,
        addedNodes: [],
        removedNodes,
        attributeName: null,
        oldValue: null
      });
    }
    this.append(...nodes);
  }

  cloneNode(deep = false): Node {
    return this._document._wrap(this._document._native.cloneNode(this._id, deep));
  }

  contains(other: Node | null): boolean {
    if (!other || other._document !== this._document) {
      return false;
    }
    let current: Node | null = other;
    while (current) {
      if (current === this) {
        return true;
      }
      current = current.parentNode;
    }
    return false;
  }

  remove(): void {
    this.parentNode?.removeChild(this);
  }

  before(...nodes: NodeInput[]): void {
    const parent = this.parentNode;
    if (!parent) {
      return;
    }
    for (const node of nodes) {
      parent.insertBefore(this.#toNode(node), this);
    }
  }

  after(...nodes: NodeInput[]): void {
    const parent = this.parentNode;
    if (!parent) {
      return;
    }
    const reference = this.nextSibling;
    for (const node of nodes) {
      parent.insertBefore(this.#toNode(node), reference);
    }
  }

  replaceWith(...nodes: NodeInput[]): void {
    const parent = this.parentNode;
    if (!parent) {
      return;
    }
    for (const node of nodes) {
      parent.insertBefore(this.#toNode(node), this);
    }
    parent.removeChild(this);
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

  #toNode(node: NodeInput): Node {
    return typeof node === "string" ? this._document.createTextNode(node) : node;
  }
}

export interface Attr {
  name: string;
  value: string;
}

export type MutationRecordType = "attributes" | "characterData" | "childList";

export interface MutationObserverInit {
  attributes?: boolean;
  attributeFilter?: string[];
  attributeOldValue?: boolean;
  characterData?: boolean;
  characterDataOldValue?: boolean;
  childList?: boolean;
  subtree?: boolean;
}

export class MutationRecord {
  readonly type: MutationRecordType;
  readonly target: Node;
  readonly addedNodes: readonly Node[];
  readonly removedNodes: readonly Node[];
  readonly attributeName: string | null;
  readonly oldValue: string | null;

  constructor(init: {
    type: MutationRecordType;
    target: Node;
    addedNodes: readonly Node[];
    removedNodes: readonly Node[];
    attributeName: string | null;
    oldValue: string | null;
  }) {
    this.type = init.type;
    this.target = init.target;
    this.addedNodes = init.addedNodes;
    this.removedNodes = init.removedNodes;
    this.attributeName = init.attributeName;
    this.oldValue = init.oldValue;
  }
}

type MutationCallback = (records: MutationRecord[], observer: MutationObserver) => void;

const mutationObservers = new Set<MutationObserver>();

export class MutationObserver {
  readonly #callback: MutationCallback;
  readonly #observed = new Map<Node, MutationObserverInit>();
  #records: MutationRecord[] = [];
  #scheduled = false;

  constructor(callback: MutationCallback) {
    this.#callback = callback;
  }

  observe(target: Node, options: MutationObserverInit): void {
    if (!options.childList && !options.attributes && !options.characterData) {
      throw new TypeError("MutationObserver options must enable at least one mutation type");
    }
    this.#observed.set(target, { ...options });
    mutationObservers.add(this);
  }

  disconnect(): void {
    this.#observed.clear();
    this.#records = [];
    mutationObservers.delete(this);
  }

  takeRecords(): MutationRecord[] {
    const records = this.#records;
    this.#records = [];
    return records;
  }

  _enqueue(record: MutationRecord): void {
    const matched = this.#matchingOptions(record);
    if (!matched) {
      return;
    }

    this.#records.push(
      new MutationRecord({
        ...record,
        oldValue:
          (record.type === "attributes" && matched.attributeOldValue) ||
          (record.type === "characterData" && matched.characterDataOldValue)
            ? record.oldValue
            : null
      })
    );

    if (!this.#scheduled) {
      this.#scheduled = true;
      queueMicrotask(() => {
        this.#scheduled = false;
        const records = this.takeRecords();
        if (records.length > 0) {
          this.#callback(records, this);
        }
      });
    }
  }

  #matchingOptions(record: MutationRecord): MutationObserverInit | null {
    for (const [target, options] of this.#observed) {
      if (record.target !== target && !(options.subtree && target.contains(record.target))) {
        continue;
      }
      if (record.type === "childList" && options.childList) {
        return options;
      }
      if (record.type === "attributes" && options.attributes) {
        if (
          options.attributeFilter &&
          (!record.attributeName || !options.attributeFilter.includes(record.attributeName))
        ) {
          continue;
        }
        return options;
      }
      if (record.type === "characterData" && options.characterData) {
        return options;
      }
    }
    return null;
  }
}

function notifyMutation(record: {
  type: MutationRecordType;
  target: Node;
  addedNodes: readonly Node[];
  removedNodes: readonly Node[];
  attributeName: string | null;
  oldValue: string | null;
}): void {
  if (mutationObservers.size === 0) {
    return;
  }
  const mutationRecord = new MutationRecord(record);
  for (const observer of mutationObservers) {
    observer._enqueue(mutationRecord);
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

  get activeElement(): Element | null {
    return this.body;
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

  createElementNS(_namespaceURI: string | null, qualifiedName: string): HTMLElement {
    return this.createElement(qualifiedName);
  }

  createTextNode(value: string): Text {
    return this._wrap(this._native.createTextNode(value)) as Text;
  }

  createComment(value: string): Comment {
    return this._wrap(this._native.createComment(value)) as Comment;
  }

  createDocumentFragment(): DocumentFragment {
    return this._wrap(this._native.createDocumentFragment()) as DocumentFragment;
  }

  _replaceWithHtml(html: string): void {
    this._native = parseHtmlDocumentNative(html);
    this.#wrappers = new Map();
    (this as unknown as { _id: NodeId })._id = this._native.documentNode();
  }

  _wrap(id: NodeId): Node {
    if (id === this._native.documentNode()) {
      return this;
    }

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
          : nodeName === "#document-fragment"
            ? new DocumentFragment(this, id)
            : new HTMLElement(this, id);
    this.#wrappers.set(id, wrapper);
    return wrapper;
  }
}

export type DOMStringMap = Record<string, string>;

export class CSSStyleDeclaration {
  readonly #properties = new Map<string, string>();
  readonly #element: Element | null;

  constructor(cssText = "", element: Element | null = null) {
    this.#element = element;
    this.cssText = cssText;
  }

  get cssText(): string {
    return [...this.#properties]
      .map(([name, value]) => `${name}: ${value};`)
      .join(" ");
  }

  set cssText(value: string) {
    this.#properties.clear();
    for (const declaration of value.split(";")) {
      const [name, ...rest] = declaration.split(":");
      if (!name || rest.length === 0) {
        continue;
      }
      this.#properties.set(normalizeStyleName(name), rest.join(":").trim());
    }
    this.#sync();
  }

  get length(): number {
    return this.#properties.size;
  }

  get display(): string {
    return this.getPropertyValue("display");
  }

  set display(value: string) {
    this.setProperty("display", value);
  }

  get visibility(): string {
    return this.getPropertyValue("visibility");
  }

  set visibility(value: string) {
    this.setProperty("visibility", value);
  }

  get pointerEvents(): string {
    return this.getPropertyValue("pointer-events");
  }

  set pointerEvents(value: string) {
    this.setProperty("pointer-events", value);
  }

  item(index: number): string {
    return [...this.#properties.keys()][index] ?? "";
  }

  getPropertyValue(name: string): string {
    return this.#properties.get(normalizeStyleName(name)) ?? "";
  }

  setProperty(name: string, value: string | null): void {
    const normalized = normalizeStyleName(name);
    if (value == null || value === "") {
      this.#properties.delete(normalized);
    } else {
      this.#properties.set(normalized, String(value).trim());
    }
    this.#sync();
  }

  removeProperty(name: string): string {
    const normalized = normalizeStyleName(name);
    const previous = this.#properties.get(normalized) ?? "";
    this.#properties.delete(normalized);
    this.#sync();
    return previous;
  }

  #sync(): void {
    if (this.#element) {
      const cssText = this.cssText;
      if (cssText) {
        this.#element.setAttribute("style", cssText);
      } else {
        this.#element.removeAttribute("style");
      }
    }
  }
}

function normalizeStyleName(name: string): string {
  return name
    .trim()
    .replace(/[A-Z]/g, (character) => `-${character.toLowerCase()}`)
    .toLowerCase();
}

export class DOMTokenList {
  readonly #element: Element;
  readonly #attributeName: string;

  constructor(element: Element, attributeName: string) {
    this.#element = element;
    this.#attributeName = attributeName;
  }

  get length(): number {
    return this.#tokens().length;
  }

  get value(): string {
    return this.#element.getAttribute(this.#attributeName) ?? "";
  }

  set value(value: string) {
    this.#element.setAttribute(this.#attributeName, value);
  }

  item(index: number): string | null {
    return this.#tokens()[index] ?? null;
  }

  contains(token: string): boolean {
    validateToken(token);
    return this.#tokens().includes(token);
  }

  add(...tokens: string[]): void {
    tokens.forEach(validateToken);
    const next = this.#tokens();
    for (const token of tokens) {
      if (!next.includes(token)) {
        next.push(token);
      }
    }
    this.#setTokens(next);
  }

  remove(...tokens: string[]): void {
    tokens.forEach(validateToken);
    const removals = new Set(tokens);
    this.#setTokens(this.#tokens().filter((token) => !removals.has(token)));
  }

  toggle(token: string, force?: boolean): boolean {
    validateToken(token);
    const tokens = this.#tokens();
    const hasToken = tokens.includes(token);
    if (force === true || (!hasToken && force !== false)) {
      if (!hasToken) {
        tokens.push(token);
        this.#setTokens(tokens);
      }
      return true;
    }

    if (hasToken) {
      this.#setTokens(tokens.filter((current) => current !== token));
    }
    return false;
  }

  replace(oldToken: string, newToken: string): boolean {
    validateToken(oldToken);
    validateToken(newToken);
    const tokens = this.#tokens();
    const index = tokens.indexOf(oldToken);
    if (index === -1) {
      return false;
    }
    tokens[index] = newToken;
    this.#setTokens([...new Set(tokens)]);
    return true;
  }

  forEach(callback: (token: string, index: number, list: DOMTokenList) => void): void {
    this.#tokens().forEach((token, index) => callback(token, index, this));
  }

  toString(): string {
    return this.value;
  }

  [Symbol.iterator](): Iterator<string> {
    return this.#tokens()[Symbol.iterator]();
  }

  #tokens(): string[] {
    const value = this.value.trim();
    return value === "" ? [] : [...new Set(value.split(/[\t\n\f\r ]+/))];
  }

  #setTokens(tokens: string[]): void {
    this.#element.setAttribute(this.#attributeName, tokens.join(" "));
  }
}

function validateToken(token: string): void {
  if (token === "" || /[\t\n\f\r ]/.test(token)) {
    throw new TypeError("The token provided must not be empty or contain whitespace");
  }
}

function createDataset(element: Element): DOMStringMap {
  return new Proxy(Object.create(null) as DOMStringMap, {
    deleteProperty(_target, property): boolean {
      if (typeof property !== "string") {
        return false;
      }
      element.removeAttribute(datasetPropertyToAttribute(property));
      return true;
    },
    get(_target, property): string | undefined {
      if (typeof property !== "string") {
        return undefined;
      }
      const value = element.getAttribute(datasetPropertyToAttribute(property));
      return value ?? undefined;
    },
    getOwnPropertyDescriptor(_target, property): PropertyDescriptor | undefined {
      if (typeof property !== "string" || !(property in element.dataset)) {
        return undefined;
      }
      return {
        configurable: true,
        enumerable: true,
        value: element.dataset[property],
        writable: true
      };
    },
    has(_target, property): boolean {
      return typeof property === "string" && element.hasAttribute(datasetPropertyToAttribute(property));
    },
    ownKeys(): string[] {
      return element
        .getAttributeNames()
        .map(datasetAttributeToProperty)
        .filter((property): property is string => property != null);
    },
    set(_target, property, value): boolean {
      if (typeof property !== "string") {
        return false;
      }
      element.setAttribute(datasetPropertyToAttribute(property), String(value));
      return true;
    }
  });
}

function datasetPropertyToAttribute(property: string): string {
  return `data-${property.replace(/[A-Z]/g, (char) => `-${char.toLowerCase()}`)}`;
}

function datasetAttributeToProperty(attributeName: string): string | null {
  if (!attributeName.startsWith("data-") || attributeName.length === 5) {
    return null;
  }
  return attributeName
    .slice(5)
    .replace(/-([a-z])/g, (_match, char: string) => char.toUpperCase());
}

export class Element extends Node {
  #classList: DOMTokenList | null = null;
  #dataset: DOMStringMap | null = null;
  #style: CSSStyleDeclaration | null = null;

  get children(): NativeNodeList<Element> {
    return new NativeNodeList(this._document, this._document._native.elementChildren(this._id));
  }

  get tagName(): string {
    return this.nodeName;
  }

  get localName(): string {
    return this.nodeName.toLowerCase();
  }

  get namespaceURI(): string {
    return "http://www.w3.org/1999/xhtml";
  }

  get innerHTML(): string {
    return this._document._native.serializeChildren(this._id);
  }

  set innerHTML(html: string) {
    const removedNodes = [...this.childNodes];
    this._document._native.setInnerHtml(this._id, html);
    notifyMutation({
      type: "childList",
      target: this,
      addedNodes: [...this.childNodes],
      removedNodes,
      attributeName: null,
      oldValue: null
    });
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

  get classList(): DOMTokenList {
    this.#classList ??= new DOMTokenList(this, "class");
    return this.#classList;
  }

  get dataset(): DOMStringMap {
    this.#dataset ??= createDataset(this);
    return this.#dataset;
  }

  get style(): CSSStyleDeclaration {
    this.#style ??= new CSSStyleDeclaration(this.getAttribute("style") ?? "", this);
    return this.#style;
  }

  setAttribute(name: string, value: string): void {
    const oldValue = this.getAttribute(name);
    this._document._native.setAttribute(this._id, name, String(value));
    notifyMutation({
      type: "attributes",
      target: this,
      addedNodes: [],
      removedNodes: [],
      attributeName: name.toLowerCase(),
      oldValue
    });
  }

  getAttribute(name: string): string | null {
    return this._document._native.getAttribute(this._id, name);
  }

  getAttributeNode(name: string): Attr | null {
    const value = this.getAttribute(name);
    return value == null
      ? null
      : {
          name: name.toLowerCase(),
          value
        };
  }

  hasAttribute(name: string): boolean {
    return this.getAttribute(name) !== null;
  }

  getAttributeNames(): string[] {
    return this._document._native.attributeNames(this._id);
  }

  get attributes(): readonly Attr[] {
    return this.getAttributeNames().map((name) => ({
      name,
      value: this.getAttribute(name) ?? ""
    }));
  }

  matches(selector: string): boolean {
    return selector.split(",").some((part) => {
      const trimmed = part.trim();
      if (trimmed === "") {
        return false;
      }
      if (trimmed === "*") {
        return true;
      }
      try {
        return this._document._native
          .querySelectorAll(this._document._native.documentNode(), trimmed)
          .includes(this._id);
      } catch {
        return false;
      }
    });
  }

  removeAttribute(name: string): void {
    const oldValue = this.getAttribute(name);
    this._document._native.removeAttribute(this._id, name);
    notifyMutation({
      type: "attributes",
      target: this,
      addedNodes: [],
      removedNodes: [],
      attributeName: name.toLowerCase(),
      oldValue
    });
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
  get hidden(): boolean {
    return this.hasAttribute("hidden");
  }

  set hidden(value: boolean) {
    if (value) {
      this.setAttribute("hidden", "");
    } else {
      this.removeAttribute("hidden");
    }
  }

  get value(): string {
    return this.getAttribute("value") ?? "";
  }

  set value(value: string) {
    this.setAttribute("value", String(value));
  }

  get checked(): boolean {
    return this.hasAttribute("checked");
  }

  set checked(value: boolean) {
    if (value) {
      this.setAttribute("checked", "");
    } else {
      this.removeAttribute("checked");
    }
  }

  get disabled(): boolean {
    return this.hasAttribute("disabled");
  }

  set disabled(value: boolean) {
    if (value) {
      this.setAttribute("disabled", "");
    } else {
      this.removeAttribute("disabled");
    }
  }

  click(): void {
    this.dispatchEvent(new MouseEvent("click", { bubbles: true, cancelable: true }));
  }
}

export interface EventInit {
  bubbles?: boolean;
  cancelable?: boolean;
}

export interface MouseEventInit extends EventInit {}

export class Text extends Node {
  get data(): string {
    return this.nodeValue ?? "";
  }

  set data(value: string) {
    this.nodeValue = value;
  }
}

export class Comment extends Node {
  get data(): string {
    return this.nodeValue ?? "";
  }

  set data(value: string) {
    this.nodeValue = value;
  }
}

export class DocumentFragment extends Node {}

export class NativeNodeList<T extends Node = Node> {
  readonly #document: Document;
  readonly #ids: readonly NodeId[];

  constructor(document: Document, ids: readonly NodeId[]) {
    this.#document = document;
    this.#ids = ids;
    return new Proxy(this, {
      get(target, property): unknown {
        if (typeof property === "string" && isNodeListIndex(property, target.length)) {
          return target.item(Number(property));
        }
        const value = Reflect.get(target, property, target);
        return typeof value === "function" ? value.bind(target) : value;
      },
      getOwnPropertyDescriptor(target, property): PropertyDescriptor | undefined {
        if (typeof property === "string" && isNodeListIndex(property, target.length)) {
          return {
            configurable: true,
            enumerable: true,
            value: target.item(Number(property))
          };
        }
        return Reflect.getOwnPropertyDescriptor(target, property);
      },
      has(target, property): boolean {
        return (
          (typeof property === "string" && isNodeListIndex(property, target.length)) ||
          Reflect.has(target, property)
        );
      },
      ownKeys(target): ArrayLike<string | symbol> {
        return [
          ...Array.from({ length: target.length }, (_value, index) => String(index)),
          ...Reflect.ownKeys(target)
        ];
      }
    });
  }

  get length(): number {
    return this.#ids.length;
  }

  item(index: number): T | null {
    const id = this.#ids[index];
    return id == null ? null : (this.#document._wrap(id) as T);
  }

  forEach(callback: (value: T, index: number, list: NativeNodeList<T>) => void): void {
    for (let index = 0; index < this.length; index++) {
      const value = this.item(index);
      if (value) {
        callback(value, index, this);
      }
    }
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

function isNodeListIndex(property: string, length: number): boolean {
  if (!/^(0|[1-9]\d*)$/.test(property)) {
    return false;
  }
  const index = Number(property);
  return Number.isSafeInteger(index) && index >= 0 && index < length;
}
