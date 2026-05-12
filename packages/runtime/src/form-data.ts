import { formDataEntryFor } from "./forms.js";
import { HTMLElement } from "./index.js";

export type FormDataEntryValue = string;

export class FormData {
  readonly #entries: Array<[string, FormDataEntryValue]> = [];

  constructor(form?: HTMLElement) {
    if (!form) {
      return;
    }
    if (!(form instanceof HTMLElement) || form.localName !== "form") {
      throw new TypeError("FormData constructor argument must be a form element");
    }
    for (const element of form.elements ?? []) {
      const entry = formDataEntryFor(element);
      if (entry) {
        this.#entries.push(entry);
      }
    }
  }

  append(name: string, value: FormDataEntryValue): void {
    this.#entries.push([String(name), String(value)]);
  }

  delete(name: string): void {
    const normalizedName = String(name);
    for (let index = this.#entries.length - 1; index >= 0; index--) {
      if (this.#entries[index][0] === normalizedName) {
        this.#entries.splice(index, 1);
      }
    }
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

  set(name: string, value: FormDataEntryValue): void {
    const normalizedName = String(name);
    const firstIndex = this.#entries.findIndex(([entryName]) => entryName === normalizedName);
    if (firstIndex === -1) {
      this.append(normalizedName, value);
      return;
    }
    this.#entries[firstIndex] = [normalizedName, String(value)];
    for (let index = this.#entries.length - 1; index > firstIndex; index--) {
      if (this.#entries[index][0] === normalizedName) {
        this.#entries.splice(index, 1);
      }
    }
  }

  forEach(
    callback: (value: FormDataEntryValue, key: string, formData: FormData) => void,
    thisArg?: unknown
  ): void {
    for (const [name, value] of this.#entries) {
      callback.call(thisArg, value, name, this);
    }
  }

  entries(): IterableIterator<[string, FormDataEntryValue]> {
    return this.#entries[Symbol.iterator]();
  }

  keys(): IterableIterator<string> {
    return this.#entries.map(([name]) => name)[Symbol.iterator]();
  }

  values(): IterableIterator<FormDataEntryValue> {
    return this.#entries.map(([, value]) => value)[Symbol.iterator]();
  }

  [Symbol.iterator](): IterableIterator<[string, FormDataEntryValue]> {
    return this.entries();
  }
}
