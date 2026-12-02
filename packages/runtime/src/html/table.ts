// Table elements.
import { getAttributeOf, setAttributeOf } from "../attribute-access.js";
import type { HTMLCollection } from "../collections.js";
import { removeNode } from "../dom/node.js";
import { HTMLElement } from "./html-element.js";
import {
  reflectedKeyword,
  reflectedUnsignedLong,
  unsignedLongAttributeValue
} from "../idl-reflection.js";
import { collectionFromElements, normalizeTableIndex } from "../table-helpers.js";

export class HTMLTableCaptionElement extends HTMLElement {}

export class HTMLTableColElement extends HTMLElement {}

export class HTMLTableElement extends HTMLElement {
  get caption(): HTMLTableCaptionElement | null {
    return this.querySelector("caption") as HTMLTableCaptionElement | null;
  }

  set caption(value: HTMLTableCaptionElement | null) {
    if (value !== null && !(value instanceof HTMLTableCaptionElement)) {
      throw new TypeError(
        "Failed to set the 'caption' property on 'HTMLTableElement': Failed to convert value to 'HTMLTableCaptionElement'."
      );
    }
    removeNode(this.caption);
    if (value) {
      this._insertBefore(value, this.firstChild);
    }
  }

  get tHead(): HTMLTableSectionElement | null {
    return this.querySelector("thead") as HTMLTableSectionElement | null;
  }

  set tHead(value: HTMLTableSectionElement | null) {
    this.#setSection("tHead", "thead", value, ["caption", "colgroup"]);
  }

  get tFoot(): HTMLTableSectionElement | null {
    return this.querySelector("tfoot") as HTMLTableSectionElement | null;
  }

  set tFoot(value: HTMLTableSectionElement | null) {
    this.#setSection("tFoot", "tfoot", value, ["caption", "colgroup", "thead"]);
  }

  get tBodies(): HTMLCollection<HTMLTableSectionElement> {
    return collectionFromElements(
      this._document,
      [...this.children].filter(
        (element): element is HTMLTableSectionElement =>
          element instanceof HTMLTableSectionElement && element.localName === "tbody"
      )
    );
  }

  get rows(): HTMLCollection<HTMLTableRowElement> {
    const children = [...this.children];
    const rows: HTMLTableRowElement[] = [];
    for (const section of children) {
      if (section instanceof HTMLTableSectionElement && section.localName === "thead") {
        rows.push(...section.rows);
      }
    }
    for (const child of children) {
      if (child instanceof HTMLTableRowElement) {
        rows.push(child);
      } else if (child instanceof HTMLTableSectionElement && child.localName === "tbody") {
        rows.push(...child.rows);
      }
    }
    for (const section of children) {
      if (section instanceof HTMLTableSectionElement && section.localName === "tfoot") {
        rows.push(...section.rows);
      }
    }
    return collectionFromElements(this._document, rows);
  }

  createTHead(): HTMLTableSectionElement {
    const existing = this.tHead;
    if (existing) {
      return existing;
    }
    const section = this._document.createElement("thead") as HTMLTableSectionElement;
    this.tHead = section;
    return section;
  }

  deleteTHead(): void {
    removeNode(this.tHead);
  }

  createTFoot(): HTMLTableSectionElement {
    const existing = this.tFoot;
    if (existing) {
      return existing;
    }
    const section = this._document.createElement("tfoot") as HTMLTableSectionElement;
    this.tFoot = section;
    return section;
  }

  deleteTFoot(): void {
    removeNode(this.tFoot);
  }

  createTBody(): HTMLTableSectionElement {
    const body = this._document.createElement("tbody") as HTMLTableSectionElement;
    const bodies = [...this.tBodies];
    const lastBody = bodies[bodies.length - 1];
    if (lastBody?.nextSibling) {
      this._insertBefore(body, lastBody.nextSibling);
    } else {
      this._appendChild(body);
    }
    return body;
  }

  createCaption(): HTMLTableCaptionElement {
    const existing = this.caption;
    if (existing) {
      return existing;
    }
    const caption = this._document.createElement("caption") as HTMLTableCaptionElement;
    this.caption = caption;
    return caption;
  }

  deleteCaption(): void {
    removeNode(this.caption);
  }

  insertRow(index = -1): HTMLTableRowElement {
    const rows = [...this.rows];
    const normalizedIndex = normalizeTableIndex(index, rows.length, true, {
      context: "HTMLTableElement",
      collection: "rows",
      deleteCollection: "rows in the table",
      method: "insertRow"
    });
    const row = this._document.createElement("tr") as HTMLTableRowElement;
    if (normalizedIndex === rows.length) {
      const bodies = [...this.tBodies];
      const container = bodies[bodies.length - 1] ?? this.createTBody();
      container._appendChild(row);
      return row;
    }
    rows[normalizedIndex].parentNode?._insertBefore(row, rows[normalizedIndex]);
    return row;
  }

  deleteRow(index: number): void {
    if (arguments.length === 0) {
      throw new TypeError(
        "Failed to execute 'deleteRow' on 'HTMLTableElement': 1 argument required, but only 0 present."
      );
    }
    const rows = [...this.rows];
    const normalizedIndex = normalizeTableIndex(index, rows.length, false, {
      context: "HTMLTableElement",
      collection: "rows",
      deleteCollection: "rows in the table",
      method: "deleteRow"
    });
    removeNode(rows[normalizedIndex]);
  }

  #setSection(
    property: "tFoot" | "tHead",
    localName: "tfoot" | "thead",
    value: HTMLTableSectionElement | null,
    skipLocalNames: readonly string[]
  ): void {
    if (
      value !== null &&
      (!(value instanceof HTMLTableSectionElement) || value.localName !== localName)
    ) {
      throw new TypeError(
        `Failed to set the '${property}' property on 'HTMLTableElement': Failed to convert value to 'HTMLTableSectionElement'.`
      );
    }
    const current = localName === "thead" ? this.tHead : this.tFoot;
    removeNode(current);
    if (!value) {
      return;
    }
    const reference =
      [...this.children].find(
        (child) => child instanceof HTMLElement && !skipLocalNames.includes(child.localName)
      ) ?? null;
    this._insertBefore(value, reference);
  }
}

export class HTMLTableSectionElement extends HTMLElement {
  get rows(): HTMLCollection<HTMLTableRowElement> {
    return collectionFromElements(
      this._document,
      [...this.children].filter(
        (element): element is HTMLTableRowElement => element instanceof HTMLTableRowElement
      )
    );
  }

  insertRow(index = -1): HTMLTableRowElement {
    const rows = [...this.rows];
    const normalizedIndex = normalizeTableIndex(index, rows.length, true, {
      context: "HTMLTableSectionElement",
      collection: "rows",
      deleteCollection: "rows in the table",
      method: "insertRow"
    });
    const row = this._document.createElement("tr") as HTMLTableRowElement;
    if (normalizedIndex === rows.length) {
      this._appendChild(row);
      return row;
    }
    this._insertBefore(row, rows[normalizedIndex]);
    return row;
  }

  deleteRow(index: number): void {
    if (arguments.length === 0) {
      throw new TypeError(
        "Failed to execute 'deleteRow' on 'HTMLTableSectionElement': 1 argument required, but only 0 present."
      );
    }
    const rows = [...this.rows];
    const normalizedIndex = normalizeTableIndex(index, rows.length, false, {
      context: "HTMLTableSectionElement",
      collection: "rows",
      deleteCollection: "rows in the table",
      method: "deleteRow"
    });
    removeNode(rows[normalizedIndex]);
  }
}

export class HTMLTableRowElement extends HTMLElement {
  get cells(): HTMLCollection<HTMLTableCellElement> {
    return collectionFromElements(
      this._document,
      [...this.children].filter(
        (element): element is HTMLTableCellElement => element instanceof HTMLTableCellElement
      )
    );
  }

  get rowIndex(): number {
    const table = this.closest("table") as HTMLTableElement | null;
    return table ? [...table.rows].indexOf(this) : -1;
  }

  get sectionRowIndex(): number {
    const parent = this.parentElement;
    if (parent instanceof HTMLTableSectionElement) {
      return [...parent.rows].indexOf(this);
    }
    return -1;
  }

  insertCell(index = -1): HTMLTableCellElement {
    const cells = [...this.cells];
    const normalizedIndex = normalizeTableIndex(index, cells.length, true, {
      context: "HTMLTableRowElement",
      collection: "cells",
      deleteCollection: "cells in the row",
      method: "insertCell"
    });
    const cell = this._document.createElement("td") as HTMLTableCellElement;
    if (normalizedIndex === cells.length) {
      this._appendChild(cell);
      return cell;
    }
    this._insertBefore(cell, cells[normalizedIndex]);
    return cell;
  }

  deleteCell(index: number): void {
    const cells = [...this.cells];
    const normalizedIndex = normalizeTableIndex(index, cells.length, false, {
      context: "HTMLTableRowElement",
      collection: "cells",
      deleteCollection: "cells in the row",
      method: "deleteCell"
    });
    removeNode(cells[normalizedIndex]);
  }
}

export class HTMLTableCellElement extends HTMLElement {
  get abbr(): string {
    return getAttributeOf(this, "abbr") ?? "";
  }

  set abbr(value: string) {
    setAttributeOf(this, "abbr", String(value));
  }

  get cellIndex(): number {
    const parent = this.parentElement;
    if (parent instanceof HTMLTableRowElement) {
      return [...parent.cells].indexOf(this);
    }
    return -1;
  }

  get colSpan(): number {
    return reflectedUnsignedLong(getAttributeOf(this, "colspan"), 1, 1, 1000);
  }

  set colSpan(value: number) {
    setAttributeOf(this, "colspan", unsignedLongAttributeValue(value, 1));
  }

  get rowSpan(): number {
    return reflectedUnsignedLong(getAttributeOf(this, "rowspan"), 1, 0, 65534);
  }

  set rowSpan(value: number) {
    setAttributeOf(this, "rowspan", unsignedLongAttributeValue(value, 1));
  }

  get headers(): string {
    return getAttributeOf(this, "headers") ?? "";
  }

  set headers(value: string) {
    setAttributeOf(this, "headers", String(value));
  }

  get scope(): string {
    return reflectedKeyword(getAttributeOf(this, "scope"), ["row", "col", "rowgroup", "colgroup"]);
  }

  set scope(value: string) {
    setAttributeOf(this, "scope", String(value));
  }
}
