import { expect, it } from "vite-plus/test";
import { Window } from "../index.js";

it("moves the selection with modify() by character, word and line boundary", () => {
  const window = new Window();
  const { document } = window;
  document.body.innerHTML =
    "<div contenteditable>Test, these are <b> strong </b>words<br>next</div><p>outside</p>";
  const [first, bold, words, , next] = document.querySelector("div")!.childNodes;
  const strong = bold!.firstChild!;
  const selection = window.getSelection()!;

  selection.collapse(strong, 4);
  selection.modify("extend", "backward", "word");
  expect([selection.focusNode, selection.focusOffset]).toEqual([strong, 1]);
  expect(selection.direction).toBe("backward");
  selection.collapse(first, 16);
  // The collapsed space at the start of " strong " is skipped.
  selection.modify("move", "forward", "character");
  expect([selection.focusNode, selection.focusOffset]).toEqual([strong, 2]);
  selection.modify("move", "forward", "lineboundary");
  expect([selection.focusNode, selection.focusOffset]).toEqual([words, 5]);
  selection.modify("move", "forward", "character");
  expect([selection.focusNode, selection.focusOffset]).toEqual([next, 0]);
  // The editing host bounds the caret.
  selection.modify("extend", "forward", "documentboundary");
  selection.modify("extend", "forward", "word");
  expect([selection.focusNode, selection.focusOffset]).toEqual([next, 4]);
  // Line moves need layout and do nothing.
  selection.modify("move", "forward", "line");
  expect(selection.isCollapsed).toBe(false);
});

it("ends a document boundary move in the host's last block, as Chromium does", () => {
  const window = new Window();
  const { document } = window;
  document.body.innerHTML =
    "<div contenteditable><p>a</p><p>b <span contenteditable=false>chip</span></p></div>" +
    "<div contenteditable>ab<div>cd</div></div>" +
    "<div contenteditable><p>a</p><table><tr><td>x</td></tr></table><p></p></div>" +
    "<div contenteditable><p>x</p><table><tr><td></td></tr></table></div>";
  const [first, second, third, fourth] = document.querySelectorAll("div[contenteditable]");
  const selection = window.getSelection()!;
  selection.collapse(first!.firstChild!.firstChild!, 0);
  selection.modify("move", "forward", "documentboundary");
  expect([selection.focusNode, selection.focusOffset]).toEqual([first!.lastChild, 2]);
  selection.collapse(second!.firstChild!, 0);
  selection.modify("move", "forward", "documentboundary");
  expect([selection.focusNode, selection.focusOffset]).toEqual([second!.lastChild!.firstChild, 2]);
  // After a table that ends the host, not in its last cell. (Chromium puts it right after
  // the table, (third, 2), past the empty paragraph.)
  selection.collapse(third!.firstChild!.firstChild!, 0);
  selection.modify("move", "forward", "documentboundary");
  expect([selection.focusNode, selection.focusOffset]).toEqual([third, 3]);
  // After an empty table too.
  selection.collapse(fourth!.firstChild!.firstChild!, 0);
  selection.modify("move", "forward", "documentboundary");
  expect([selection.focusNode, selection.focusOffset]).toEqual([fourth, 2]);
});
