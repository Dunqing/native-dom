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

export class FormData {
  readonly #entries: Array<[string, FormDataEntryValue]> = [];

  constructor(form?: HTMLElement, submitter?: HTMLElement | null) {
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
    this.#entries.push([String(name), normalizeFormDataValue(value, filename, "append")]);
  }

  delete(name: string): void {
    removeEntries(this.#entries, String(name), 0);
  }

  get(name: string): FormDataEntryValue | null {
    return this.#entries.find(([entryName]) => entryName === String(name))?.[1] ?? null;
  }

  getAll(name: string): FormDataEntryValue[] {
    return this.#entries
      .filter(([entryName]) => entryName === String(name))
      .map(([, value]) => value);
  }

  has(name: string): boolean {
    return this.#entries.some(([entryName]) => entryName === String(name));
  }

  set(name: string, value: Blob | FormDataEntryValue, filename?: string): void {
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
    for (const [name, value] of this.#entries) {
      callback.call(thisArg, value, name, this);
    }
  }

  // The iterators read the entry list by index, so they see entries added or removed while
  // they run, and give a new pair per entry, as Chromium's do.
  *entries(): IterableIterator<[string, FormDataEntryValue]> {
    const entries = this.#entries;
    for (let index = 0; index < entries.length; index++) {
      yield [entries[index][0], entries[index][1]];
    }
  }

  *keys(): IterableIterator<string> {
    const entries = this.#entries;
    for (let index = 0; index < entries.length; index++) {
      yield entries[index][0];
    }
  }

  *values(): IterableIterator<FormDataEntryValue> {
    const entries = this.#entries;
    for (let index = 0; index < entries.length; index++) {
      yield entries[index][1];
    }
  }

  [Symbol.iterator](): IterableIterator<[string, FormDataEntryValue]> {
    return this.entries();
  }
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
