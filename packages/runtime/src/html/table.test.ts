import { expect, it } from "vite-plus/test";
import { HTMLTableElement, Window } from "../index.js";

it("supports basic table element collections and mutations", () => {
  const window = new Window();
  const table = window.document.createElement("table") as HTMLTableElement;

  expect(table).toBeInstanceOf(window.HTMLTableElement);
  expect(table.rows).toHaveLength(0);
  expect(table.tBodies).toHaveLength(0);
  expect(table.tHead).toBeNull();
  expect(table.caption).toBeNull();

  const caption = table.createCaption();
  const foot = table.createTFoot();
  const head = table.createTHead();
  const headRow = head.insertRow();
  const headCell = headRow.insertCell();
  const body = table.createTBody();
  const row = table.insertRow();
  const secondCell = row.insertCell();
  const firstCell = row.insertCell(0);

  caption.textContent = "Summary";
  foot.insertRow().insertCell().textContent = "F";
  headCell.textContent = "H";
  firstCell.textContent = "A";
  secondCell.textContent = "B";
  firstCell.colSpan = 2;
  firstCell.abbr = "Alpha";
  firstCell.headers = "h1 h2";
  firstCell.scope = "row";
  secondCell.rowSpan = 3;

  expect(caption).toBeInstanceOf(window.HTMLTableCaptionElement);
  expect(head).toBeInstanceOf(window.HTMLTableSectionElement);
  expect(foot).toBeInstanceOf(window.HTMLTableSectionElement);
  expect(row).toBeInstanceOf(window.HTMLTableRowElement);
  expect(firstCell).toBeInstanceOf(window.HTMLTableCellElement);
  expect(table.rows).toHaveLength(3);
  expect(table.tBodies).toHaveLength(1);
  expect(table.caption).toBe(caption);
  expect(table.tFoot).toBe(foot);
  expect(head.rows).toHaveLength(1);
  expect(body.rows).toHaveLength(1);
  expect(row.cells).toHaveLength(2);
  expect(row.rowIndex).toBe(1);
  expect(row.sectionRowIndex).toBe(0);
  expect(firstCell.cellIndex).toBe(0);
  expect(secondCell.cellIndex).toBe(1);
  expect(firstCell.colSpan).toBe(2);
  expect(firstCell.abbr).toBe("Alpha");
  expect(firstCell.headers).toBe("h1 h2");
  expect(firstCell.scope).toBe("row");
  expect(secondCell.rowSpan).toBe(3);
  expect([...table.rows].map((entry) => entry.textContent)).toEqual(["H", "AB", "F"]);
  expect(table.outerHTML).toBe(
    '<table><caption>Summary</caption><thead><tr><td>H</td></tr></thead><tfoot><tr><td>F</td></tr></tfoot><tbody><tr><td colspan="2" abbr="Alpha" headers="h1 h2" scope="row">A</td><td rowspan="3">B</td></tr></tbody></table>'
  );

  expect(() => table.insertRow(99)).toThrowError(window.DOMException);
  expect(() => row.insertCell(99)).toThrowError(window.DOMException);

  table.deleteRow(0);
  table.deleteCaption();
  table.deleteTFoot();
  row.deleteCell(-1);

  expect(table.rows).toHaveLength(1);
  expect(table.caption).toBeNull();
  expect(table.tFoot).toBeNull();
  expect(row.cells).toHaveLength(1);
  expect(table.outerHTML).toBe(
    '<table><thead></thead><tbody><tr><td colspan="2" abbr="Alpha" headers="h1 h2" scope="row">A</td></tr></tbody></table>'
  );
});
