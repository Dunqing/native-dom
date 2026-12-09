// Table elements.
import { getAttributeOf, setAttributeOf } from "../attribute-access.js";
import type { HTMLCollection } from "../collections.js";
import type { Element } from "../dom/element.js";
import { removeNode } from "../dom/node.js";
import { HTMLElement } from "./html-element.js";
import {
  reflectedKeyword,
  reflectedUnsignedLong,
  unsignedLongAttributeValue
} from "../idl-reflection.js";
import { normalizeTableIndex, tablePartCollection } from "../table-helpers.js";
import { NODE_DOCUMENT } from "../internal-symbols.js";
import { requireArguments } from "../dom/node-helpers.js";

const TABLE_INSERT_ROW = {
  context: "HTMLTableElement",
  collection: "rows",
  deleteCollection: "rows in the table",
  method: "insertRow"
};
const TABLE_DELETE_ROW = { ...TABLE_INSERT_ROW, method: "deleteRow" };
const SECTION_INSERT_ROW = { ...TABLE_INSERT_ROW, context: "HTMLTableSectionElement" };
const SECTION_DELETE_ROW = { ...SECTION_INSERT_ROW, method: "deleteRow" };
const ROW_INSERT_CELL = {
  context: "HTMLTableRowElement",
  collection: "cells",
  deleteCollection: "cells in the row",
  method: "insertCell"
};
const ROW_DELETE_CELL = { ...ROW_INSERT_CELL, method: "deleteCell" };
const CELL_SCOPES = ["row", "col", "rowgroup", "colgroup"];

// The index of `item` in `collection`, or -1.
function indexIn<T extends Element>(collection: HTMLCollection<T>, item: Element): number {
  let index = 0;
  for (const element of collection) {
    if (element === item) {
      return index;
    }
    index++;
  }
  return -1;
}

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
    return tablePartCollection(this, "tBodies", [":scope > tbody"]);
  }

  // The thead rows, then the rows of the table and its tbodies in tree order, then tfoot's.
  get rows(): HTMLCollection<HTMLTableRowElement> {
    return tablePartCollection(this, "rows", [
      ":scope > thead > tr",
      ":scope > tbody > tr, :scope > tr",
      ":scope > tfoot > tr"
    ]);
  }

  createTHead(): HTMLTableSectionElement {
    const existing = this.tHead;
    if (existing) {
      return existing;
    }
    const section = this[NODE_DOCUMENT].createElement("thead") as HTMLTableSectionElement;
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
    const section = this[NODE_DOCUMENT].createElement("tfoot") as HTMLTableSectionElement;
    this.tFoot = section;
    return section;
  }

  deleteTFoot(): void {
    removeNode(this.tFoot);
  }

  createTBody(): HTMLTableSectionElement {
    const body = this[NODE_DOCUMENT].createElement("tbody") as HTMLTableSectionElement;
    const bodies = this.tBodies;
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
    const caption = this[NODE_DOCUMENT].createElement("caption") as HTMLTableCaptionElement;
    this.caption = caption;
    return caption;
  }

  deleteCaption(): void {
    removeNode(this.caption);
  }

  insertRow(index = -1): HTMLTableRowElement {
    const rows = [...this.rows];
    const normalizedIndex = normalizeTableIndex(index, rows.length, true, TABLE_INSERT_ROW);
    const row = this[NODE_DOCUMENT].createElement("tr") as HTMLTableRowElement;
    if (normalizedIndex === rows.length) {
      const bodies = this.tBodies;
      const container = bodies[bodies.length - 1] ?? this.createTBody();
      container._appendChild(row);
      return row;
    }
    rows[normalizedIndex].parentNode?._insertBefore(row, rows[normalizedIndex]);
    return row;
  }

  deleteRow(index: number): void {
    requireArguments(arguments.length, 1, "deleteRow", "HTMLTableElement");
    const rows = [...this.rows];
    const normalizedIndex = normalizeTableIndex(index, rows.length, false, TABLE_DELETE_ROW);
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
    removeNode(this[property]);
    if (!value) {
      return;
    }
    let reference = this.firstElementChild;
    while (
      reference !== null &&
      !(reference instanceof HTMLElement && !skipLocalNames.includes(reference.localName))
    ) {
      reference = reference.nextElementSibling;
    }
    this._insertBefore(value, reference);
  }
}

export class HTMLTableSectionElement extends HTMLElement {
  get rows(): HTMLCollection<HTMLTableRowElement> {
    return tablePartCollection(this, "rows", [":scope > tr"]);
  }

  insertRow(index = -1): HTMLTableRowElement {
    const rows = [...this.rows];
    const normalizedIndex = normalizeTableIndex(index, rows.length, true, SECTION_INSERT_ROW);
    const row = this[NODE_DOCUMENT].createElement("tr") as HTMLTableRowElement;
    if (normalizedIndex === rows.length) {
      this._appendChild(row);
      return row;
    }
    this._insertBefore(row, rows[normalizedIndex]);
    return row;
  }

  deleteRow(index: number): void {
    requireArguments(arguments.length, 1, "deleteRow", "HTMLTableSectionElement");
    const rows = [...this.rows];
    const normalizedIndex = normalizeTableIndex(index, rows.length, false, SECTION_DELETE_ROW);
    removeNode(rows[normalizedIndex]);
  }
}

export class HTMLTableRowElement extends HTMLElement {
  get cells(): HTMLCollection<HTMLTableCellElement> {
    return tablePartCollection(this, "cells", [":scope > td, :scope > th"]);
  }

  get rowIndex(): number {
    const table = this.closest("table") as HTMLTableElement | null;
    return table ? indexIn(table.rows, this) : -1;
  }

  get sectionRowIndex(): number {
    const parent = this.parentElement;
    if (parent instanceof HTMLTableSectionElement) {
      return indexIn(parent.rows, this);
    }
    return -1;
  }

  insertCell(index = -1): HTMLTableCellElement {
    const cells = [...this.cells];
    const normalizedIndex = normalizeTableIndex(index, cells.length, true, ROW_INSERT_CELL);
    const cell = this[NODE_DOCUMENT].createElement("td") as HTMLTableCellElement;
    if (normalizedIndex === cells.length) {
      this._appendChild(cell);
      return cell;
    }
    this._insertBefore(cell, cells[normalizedIndex]);
    return cell;
  }

  deleteCell(index: number): void {
    const cells = [...this.cells];
    const normalizedIndex = normalizeTableIndex(index, cells.length, false, ROW_DELETE_CELL);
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
      return indexIn(parent.cells, this);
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
    return reflectedKeyword(getAttributeOf(this, "scope"), CELL_SCOPES);
  }

  set scope(value: string) {
    setAttributeOf(this, "scope", String(value));
  }
}
