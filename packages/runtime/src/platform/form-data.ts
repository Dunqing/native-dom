import { DOMException } from "../errors.js";
import { Blob, File, isWindowFile } from "./file.js";
import { HTMLElement } from "../index.js";

export type FormDataEntryValue = File | string;

/** What `new FormData(form)` needs from forms.ts to build a form's entry list. */
interface FormEntryList {
  entries(form: HTMLElement, submitter: HTMLElement | null): Array<[string, FormDataEntryValue]>;
  isSubmitButton(element: HTMLElement): boolean;
  isConstructing(form: HTMLElement): boolean;
  fireFormDataEvent(form: HTMLElement, formData: FormData): void;
}

// forms.ts imports FormData, so it installs these when it loads instead of being imported.
let formEntryList: FormEntryList | undefined;

/** Installs forms.ts's entry list steps (see FormEntryList). */
export function setFormEntryList(steps: FormEntryList): void {
  formEntryList = steps;
}

// Node's FormData, once linked (linkHostFormData).
let HostFormData: (new () => object) | undefined;

// Makes the object a FormData keeps its entries on. Undici 8 (Node 26) takes a FormData body
// only if it has undici's own private fields (`#state in body`), which only Node's FormData
// constructor adds. So once linked, Node's constructor makes the object, with the window's
// prototype, and FormData adds its own fields to it, as a subclass does to any object its
// base class returns.
class FormDataObject {
  constructor() {
    if (HostFormData) return Reflect.construct(HostFormData, [], new.target) as FormDataObject;
  }
}

let isUnlinkedFormData: (value: object) => boolean;

export class FormData extends FormDataObject {
  readonly #entries: Array<[string, FormDataEntryValue]> = [];
  // Whether Node's constructor made this object (FormDataObject), so undici takes it.
  readonly #linked = HostFormData !== undefined;

  static {
    isUnlinkedFormData = (value) => #entries in value && !(value as FormData).#linked;
  }

  // Request and Response formData() return Node's FormData, as Chromium returns its one
  // FormData. Once linked, the window's prototype chain holds Node's, so Node's counts as the
  // window's here, as Node's Blob does (file.ts), and the window's still does; the window's
  // methods take it through Node's (callHost). Until the link the check is the ordinary one,
  // which reads nothing of undici. A subclass keeps the ordinary check.
  static [Symbol.hasInstance](value: unknown): boolean {
    return this === FormData && HostFormData !== undefined
      ? value instanceof HostFormData
      : Function.prototype[Symbol.hasInstance].call(this, value);
  }

  constructor(form?: HTMLElement, submitter?: HTMLElement | null) {
    super();
    if (!form) {
      return;
    }
    if (!(form instanceof HTMLElement) || form.localName !== "form") {
      throw new TypeError("FormData constructor argument must be a form element");
    }
    const entryList = formEntryList!;
    if (entryList.isConstructing(form)) {
      throw new DOMException(
        "Failed to construct 'FormData': The form is already constructing an entry list.",
        "InvalidStateError"
      );
    }
    if (submitter !== undefined && submitter !== null) {
      if (!(submitter instanceof HTMLElement) || !entryList.isSubmitButton(submitter)) {
        throw new TypeError(
          "Failed to construct 'FormData': The specified element is not a submit button."
        );
      }
      if (submitter.form !== form) {
        throw new DOMException(
          "Failed to construct 'FormData': The specified element is not owned by this form element.",
          "NotFoundError"
        );
      }
    }
    for (const entry of entryList.entries(form, submitter ?? null)) {
      this.#entries.push(entry);
    }
    // As in browsers, building a form's entry list fires formdata with it.
    entryList.fireFormDataEvent(form, this);
  }

  append(name: string, value: Blob | FormDataEntryValue, filename?: string): void {
    if (!(#entries in this)) return void callHost(this, "append", arguments);
    this.#entries.push([String(name), normalizeFormDataValue(value, filename, "append")]);
  }

  delete(name: string): void {
    if (!(#entries in this)) return void callHost(this, "delete", arguments);
    removeEntries(this.#entries, String(name), 0);
  }

  get(name: string): FormDataEntryValue | null {
    if (!(#entries in this)) return callHost(this, "get", arguments) as FormDataEntryValue | null;
    return this.#entries.find(([entryName]) => entryName === String(name))?.[1] ?? null;
  }

  getAll(name: string): FormDataEntryValue[] {
    if (!(#entries in this)) return callHost(this, "getAll", arguments) as FormDataEntryValue[];
    return this.#entries
      .filter(([entryName]) => entryName === String(name))
      .map(([, value]) => value);
  }

  has(name: string): boolean {
    if (!(#entries in this)) return callHost(this, "has", arguments) as boolean;
    return this.#entries.some(([entryName]) => entryName === String(name));
  }

  set(name: string, value: Blob | FormDataEntryValue, filename?: string): void {
    if (!(#entries in this)) return void callHost(this, "set", arguments);
    const normalizedName = String(name);
    const normalizedValue = normalizeFormDataValue(value, filename, "set");
    const firstIndex = this.#entries.findIndex(([entryName]) => entryName === normalizedName);
    if (firstIndex === -1) {
      this.#entries.push([normalizedName, normalizedValue]);
      return;
    }
    this.#entries[firstIndex] = [normalizedName, normalizedValue];
    removeEntries(this.#entries, normalizedName, firstIndex + 1);
  }

  forEach(
    callback: (value: FormDataEntryValue, key: string, formData: FormData) => void,
    thisArg?: unknown
  ): void {
    if (!(#entries in this)) return void callHost(this, "forEach", arguments);
    for (const [name, value] of this.#entries) {
      callback.call(thisArg, value, name, this);
    }
  }

  // The iterators read the entry list by index, so they see entries added or removed while
  // they run, and give a new pair per entry, as Chromium's do.
  *entries(): IterableIterator<[string, FormDataEntryValue]> {
    if (!(#entries in this))
      return yield* callHost(this, "entries", arguments) as Iterable<[string, FormDataEntryValue]>;
    const entries = this.#entries;
    for (let index = 0; index < entries.length; index++) {
      yield [entries[index][0], entries[index][1]];
    }
  }

  *keys(): IterableIterator<string> {
    if (!(#entries in this)) return yield* callHost(this, "keys", arguments) as Iterable<string>;
    const entries = this.#entries;
    for (let index = 0; index < entries.length; index++) {
      yield entries[index][0];
    }
  }

  *values(): IterableIterator<FormDataEntryValue> {
    if (!(#entries in this))
      return yield* callHost(this, "values", arguments) as Iterable<FormDataEntryValue>;
    const entries = this.#entries;
    for (let index = 0; index < entries.length; index++) {
      yield entries[index][1];
    }
  }

  [Symbol.iterator](): IterableIterator<[string, FormDataEntryValue]> {
    return this.entries();
  }

  // Node's inspect, in undici's format. Once linked (linkHostFormData), undici's own would
  // otherwise run on the window's FormData and throw on its private state.
  [Symbol.for("nodejs.util.inspect.custom")](
    depth: number,
    options: { depth?: number | null },
    inspect: (value: unknown, options: object) => string
  ): string {
    const state: Record<string, FormDataEntryValue | FormDataEntryValue[]> = Object.create(null);
    for (const [name, value] of this.#entries) {
      const previous = state[name];
      if (previous === undefined) state[name] = value;
      else if (Array.isArray(previous)) previous.push(value);
      else state[name] = [previous, value];
    }
    const output = inspect(state, { ...options, depth: options.depth ?? depth });
    // Drops inspect's "[Object: null prototype] " prefix.
    return `FormData ${output.slice(output.indexOf("]") + 2)}`;
  }
}

/**
 * Runs Node's FormData method on `self`, which has no window entries. Once linked, Node's
 * FormData counts as the window's (Symbol.hasInstance), so the window's methods take it too,
 * as Chromium's one FormData does. Node's methods throw on any other object, as the window's
 * do before the link.
 */
function callHost(self: object, name: string, args: IArguments): unknown {
  if (HostFormData === undefined) {
    throw new TypeError("Illegal invocation");
  }
  return Reflect.apply(
    (HostFormData.prototype as Record<string, (...args: unknown[]) => unknown>)[name],
    self,
    args
  );
}

/**
 * Links the window's FormData to Node's, so that undici takes it as a body (docs/design/
 * environments.md, "One FormData"). Undici 7 (Node 24) checks a FormData body with the
 * ordinary instanceof, so Node's FormData.prototype goes on the window's prototype chain.
 * Undici 8 (Node 26) checks for its own private fields, so from now on Node's constructor
 * makes each FormData's object (FormDataObject). Both read the entries through
 * Symbol.iterator, which stays the window's. A body that fails either check is sent as its
 * string, "[object FormData]", as text/plain.
 *
 * Takes Node's FormData from the caller: reading Node's global FormData loads undici (30-42
 * ms on Node 24.22.3, t838), so callers pass it only once undici is loaded. Does nothing for
 * a value that isn't a class other than the window's FormData, such as the window's own
 * FormData installed on the global.
 */
export function linkHostFormData(Host: unknown): void {
  if (
    HostFormData !== undefined ||
    typeof Host !== "function" ||
    Host === FormData ||
    typeof Host.prototype !== "object" ||
    Host.prototype === null ||
    FormData.prototype.isPrototypeOf(Host.prototype)
  ) {
    return;
  }
  Object.setPrototypeOf(FormData.prototype, Host.prototype as object);
  HostFormData = Host as new () => object;
}

/**
 * Links to the FormData on the runtime's global. Called once undici is loaded or about to
 * be: a test environment that installed the window's FormData there leaves nothing to link.
 */
export function linkGlobalHostFormData(): void {
  if (HostFormData === undefined) {
    linkHostFormData((globalThis as { FormData?: unknown }).FormData);
  }
}

/**
 * A body undici sends as Chromium sends `body`: a window FormData that Node's constructor
 * didn't make (made before the link, or never linked) becomes its multipart/form-data
 * encoding, as a Blob whose type carries the boundary. Any other body comes back as it is.
 */
export function hostFetchBody(body: unknown): unknown {
  return typeof body === "object" && body !== null && isUnlinkedFormData(body)
    ? multipartBlob(body as FormData)
    : body;
}

const boundaryAlphabet = "abcdefghijklmnopqrstuvwxyz0123456789";

// HTML's multipart/form-data encoding algorithm. Names and string values get CRLF line
// breaks; names and filenames escape LF, CR and '"'. The boundary is lowercase, since a
// Blob lowercases its type, where Chromium's mixes cases ("----WebKitFormBoundary...").
function multipartBlob(formData: FormData): Blob {
  let boundary = "----formdata-native-dom-";
  for (let index = 0; index < 16; index++) {
    boundary += boundaryAlphabet[Math.floor(Math.random() * boundaryAlphabet.length)];
  }
  const parts: Array<string | File> = [];
  for (const [name, value] of formData) {
    const disposition = `--${boundary}\r\nContent-Disposition: form-data; name="${escapeMultipart(normalizeLineBreaks(name))}"`;
    if (typeof value === "string") {
      parts.push(`${disposition}\r\n\r\n${normalizeLineBreaks(value)}\r\n`);
    } else {
      parts.push(
        `${disposition}; filename="${escapeMultipart(value.name)}"\r\nContent-Type: ${value.type || "application/octet-stream"}\r\n\r\n`,
        value,
        "\r\n"
      );
    }
  }
  parts.push(`--${boundary}--\r\n`);
  return new Blob(parts, { type: `multipart/form-data; boundary=${boundary}` });
}

function normalizeLineBreaks(value: string): string {
  return value.replace(/\r\n|\r|\n/g, "\r\n");
}

function escapeMultipart(value: string): string {
  return value.replace(/\n/g, "%0A").replace(/\r/g, "%0D").replace(/"/g, "%22");
}

/** Removes the entries named `name` from `start` on, in place, keeping the others' order. */
function removeEntries(
  entries: Array<[string, FormDataEntryValue]>,
  name: string,
  start: number
): void {
  let kept = start;
  for (let index = start; index < entries.length; index++) {
    if (entries[index][0] !== name) {
      entries[kept++] = entries[index];
    }
  }
  entries.length = kept;
}

function normalizeFormDataValue(
  value: Blob | FormDataEntryValue,
  filename: string | undefined,
  method: "append" | "set"
): FormDataEntryValue {
  // Node's Blob and File count as Blobs (file.ts) and become the window's File.
  if (value instanceof Blob) {
    if (filename === undefined && isWindowFile(value)) {
      return value;
    }
    if (value instanceof File) {
      return new File([value], filename ?? value.name, {
        type: value.type,
        lastModified: value.lastModified
      });
    }
    return new File([value], filename ?? "blob", { type: value.type });
  }
  if (filename !== undefined) {
    throw new TypeError(
      `Failed to execute "${method}" on "FormData": parameter 2 is not of type "Blob".`
    );
  }
  return String(value);
}
