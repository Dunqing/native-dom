import { describe, expect, it } from "vite-plus/test";
import { type CharacterData, type Node, Window } from "../index.js";

// Selection.modify(..., "line") moves by laid-out lines.

type Path = number[];
type Point = [Path, number];
interface Case {
  name: string;
  html: string;
  start: Point;
  // The step, then the anchor and the focus after it.
  steps: [string, Point, Point][];
}

// Recorded in Chromium 158 with Playwright (body margin 8px, an 800x600 viewport), with
// the CSS below: "Courier New" is metric-compatible with Liberation Mono, which Chromium
// uses there and native-dom's font model measures, and "Arial" with Liberation Sans.
const CSS = `body { margin: 8px; font: 16px/20px "Courier New"; } p { margin: 10px 0; }`;
// Labels of contenteditable=false widgets that wrap over three and two lines of a 300px
// host. The widget cases were recorded in Chromium 159 the same way.
const WIDGET_LINES = "lorem ".repeat(14);
const WIDGET_TWO_LINES = "lorem ".repeat(8);
// A two-by-two table, for hosts that end with one. Those cases were recorded in Chromium 159.
const TABLE = "<table><tr><td>c1</td><td>c2</td></tr><tr><td>d1</td><td>d2</td></tr></table>";
const CASES: Case[] = [
  {
    name: "wraps",
    html: '<div contenteditable style="width: 100px">one two three four five six seven eight nine</div>',
    start: [[0, 0], 5],
    steps: [
      ["move forward", [[0, 0], 13], [[0, 0], 13]],
      ["move forward", [[0, 0], 24], [[0, 0], 24]],
      ["move forward", [[0, 0], 33], [[0, 0], 33]],
      ["move forward", [[0, 0], 39], [[0, 0], 39]],
      ["move backward", [[0, 0], 33], [[0, 0], 33]],
      ["move backward", [[0, 0], 24], [[0, 0], 24]],
      ["move backward", [[0, 0], 13], [[0, 0], 13]],
      ["move backward", [[0, 0], 5], [[0, 0], 5]]
    ]
  },
  {
    name: "x-memory",
    html: "<div contenteditable>abcdefghij<br>ab<br>abcdefghij</div>",
    start: [[0, 0], 8],
    steps: [
      ["move forward", [[0, 2], 2], [[0, 2], 2]],
      ["move forward", [[0, 4], 8], [[0, 4], 8]],
      ["move backward", [[0, 2], 2], [[0, 2], 2]],
      ["move backward", [[0, 0], 8], [[0, 0], 8]]
    ]
  },
  {
    name: "x-memory-reset",
    html: "<div contenteditable>abcdefghij<br>ab<br>abcdefghij</div>",
    start: [[0, 0], 8],
    steps: [
      ["move forward", [[0, 2], 2], [[0, 2], 2]],
      ["collapse-here", [[0, 2], 2], [[0, 2], 2]],
      ["move forward", [[0, 4], 8], [[0, 4], 8]]
    ]
  },
  {
    name: "paragraphs",
    html: "<div contenteditable><p>first para</p><p>second paragraph</p><p>x</p></div>",
    start: [[0, 0, 0], 7],
    steps: [
      ["move forward", [[0, 1, 0], 7], [[0, 1, 0], 7]],
      ["move forward", [[0, 2, 0], 1], [[0, 2, 0], 1]],
      ["move forward", [[0, 2, 0], 1], [[0, 2, 0], 1]],
      ["move backward", [[0, 1, 0], 7], [[0, 1, 0], 7]],
      ["move backward", [[0, 0, 0], 7], [[0, 0, 0], 7]],
      ["move backward", [[0, 0, 0], 0], [[0, 0, 0], 0]]
    ]
  },
  {
    name: "spans",
    html: '<div contenteditable style="width: 100px">one <b>two three</b> four <i>five six</i> seven</div>',
    start: [[0, 0], 2],
    steps: [
      ["move forward", [[0, 1, 0], 6], [[0, 1, 0], 6]],
      ["move forward", [[0, 3, 0], 2], [[0, 3, 0], 2]],
      ["move forward", [[0, 4], 3], [[0, 4], 3]],
      ["move backward", [[0, 3, 0], 2], [[0, 3, 0], 2]],
      ["move backward", [[0, 1, 0], 6], [[0, 1, 0], 6]]
    ]
  },
  {
    name: "extend",
    html: '<div contenteditable style="width: 100px">one two three four five six seven eight nine</div>',
    start: [[0, 0], 5],
    steps: [
      ["extend forward", [[0, 0], 5], [[0, 0], 13]],
      ["extend forward", [[0, 0], 5], [[0, 0], 24]],
      ["extend backward", [[0, 0], 5], [[0, 0], 13]],
      ["extend backward", [[0, 0], 5], [[0, 0], 5]],
      ["extend backward", [[0, 0], 5], [[0, 0], 0]]
    ]
  },
  {
    name: "range-move-forward",
    html: '<div contenteditable style="width: 100px">one two three four five six seven eight nine</div>',
    start: [[0, 0], 1],
    steps: [
      ["extend-char-forward-3", [[0, 0], 1], [[0, 0], 4]],
      ["move forward", [[0, 0], 12], [[0, 0], 12]]
    ]
  },
  {
    name: "range-move-backward",
    html: '<div contenteditable style="width: 100px">one two three four five six seven eight nine</div>',
    start: [[0, 0], 11],
    steps: [
      ["extend-char-forward-3", [[0, 0], 11], [[0, 0], 14]],
      ["move backward", [[0, 0], 6], [[0, 0], 6]]
    ]
  },
  {
    name: "range-end-at-line-start",
    html: '<div contenteditable style="width: 100px">one two three four five six seven eight nine</div>',
    start: [[0, 0], 5],
    steps: [
      ["extend-to-8", [[0, 0], 5], [[0, 0], 8]],
      ["move forward", [[0, 0], 8], [[0, 0], 8]]
    ]
  },
  {
    name: "non-editable",
    html: '<div style="width: 100px">one two three four five six seven eight nine</div>',
    start: [[0, 0], 5],
    steps: [
      ["move forward", [[0, 0], 13], [[0, 0], 13]],
      ["move forward", [[0, 0], 24], [[0, 0], 24]],
      ["extend backward", [[0, 0], 24], [[0, 0], 13]]
    ]
  },
  {
    name: "left-right",
    html: '<div contenteditable style="width: 100px">one two three four five six seven eight nine</div>',
    start: [[0, 0], 5],
    steps: [
      ["move right", [[0, 0], 13], [[0, 0], 13]],
      ["move left", [[0, 0], 5], [[0, 0], 5]],
      ["move left", [[0, 0], 0], [[0, 0], 0]]
    ]
  },
  {
    name: "center",
    html: '<div contenteditable style="width: 200px; text-align: center">abcdefghijklmnop<br>ab<br>abcdefghijklmnop</div>',
    start: [[0, 0], 7],
    steps: [
      ["move forward", [[0, 2], 0], [[0, 2], 0]],
      ["move forward", [[0, 4], 7], [[0, 4], 7]]
    ]
  },
  {
    name: "last-first-line",
    html: "<div contenteditable>abcdef<br>abcdef</div>",
    start: [[0, 2], 3],
    steps: [
      ["move forward", [[0, 2], 6], [[0, 2], 6]],
      ["move forward", [[0, 2], 6], [[0, 2], 6]],
      ["move backward", [[0, 0], 3], [[0, 0], 3]],
      ["move backward", [[0, 0], 0], [[0, 0], 0]],
      ["move backward", [[0, 0], 0], [[0, 0], 0]]
    ]
  },
  {
    name: "empty-lines",
    html: "<div contenteditable>abcdef<br><br>abcdef</div>",
    start: [[0, 0], 4],
    steps: [
      ["move forward", [[0], 2], [[0], 2]],
      ["move forward", [[0, 3], 4], [[0, 3], 4]],
      ["move backward", [[0], 2], [[0], 2]],
      ["move backward", [[0, 0], 4], [[0, 0], 4]]
    ]
  },
  {
    name: "element-position",
    html: "<div contenteditable>abc<br>def</div>",
    start: [[0], 0],
    steps: [
      ["move forward", [[0, 2], 0], [[0, 2], 0]],
      ["move forward", [[0, 2], 3], [[0, 2], 3]]
    ]
  },
  {
    name: "word-past-end",
    html: '<div contenteditable style="width: 100px">abcdefgh ab abcdefgh</div>',
    start: [[0, 0], 7],
    steps: [
      ["move forward", [[0, 0], 11], [[0, 0], 11]],
      ["move forward", [[0, 0], 19], [[0, 0], 19]]
    ]
  },
  {
    name: "outside-host",
    html: "<p>before</p><div contenteditable>abc<br>def</div><p>after</p>",
    start: [[1, 2], 1],
    steps: [
      ["move forward", [[1, 2], 3], [[1, 2], 3]],
      ["move backward", [[1, 0], 1], [[1, 0], 1]],
      ["move backward", [[1, 0], 0], [[1, 0], 0]]
    ]
  },
  {
    name: "body-blocks",
    html: "<p>first line</p><div>second line</div><p>third</p>",
    start: [[0, 0], 4],
    steps: [
      ["move forward", [[1, 0], 4], [[1, 0], 4]],
      ["move forward", [[2, 0], 4], [[2, 0], 4]],
      ["move forward", [[2, 0], 5], [[2, 0], 5]],
      ["move backward", [[1, 0], 4], [[1, 0], 4]],
      ["move backward", [[0, 0], 4], [[0, 0], 4]],
      ["move backward", [[0, 0], 0], [[0, 0], 0]]
    ]
  },
  {
    name: "nested-block",
    html: "<div contenteditable>top text<div>inner text</div>bottom text</div>",
    start: [[0, 0], 5],
    steps: [
      ["move forward", [[0, 1, 0], 5], [[0, 1, 0], 5]],
      ["move forward", [[0, 2], 5], [[0, 2], 5]],
      ["move backward", [[0, 1, 0], 5], [[0, 1, 0], 5]],
      ["move backward", [[0, 0], 5], [[0, 0], 5]]
    ]
  },
  {
    name: "atomic",
    html: '<div contenteditable>ab<img style="width:40px;height:10px">cdefgh<br>abcdefghij</div>',
    start: [[0, 3], 0],
    steps: [
      ["move forward", [[0, 4], 10], [[0, 4], 10]],
      ["move backward", [[0, 2], 6], [[0, 2], 6]]
    ]
  },
  {
    name: "preserved-newline",
    html: '<div contenteditable style="white-space: pre">abcdefgh\nab\nabcdefgh</div>',
    start: [[0, 0], 6],
    steps: [
      ["move forward", [[0, 0], 11], [[0, 0], 11]],
      ["move forward", [[0, 0], 18], [[0, 0], 18]],
      ["move backward", [[0, 0], 11], [[0, 0], 11]]
    ]
  },
  {
    name: "collapsed-spaces",
    html: '<div contenteditable style="width: 100px">  one   two three   four five</div>',
    start: [[0, 0], 8],
    steps: [
      ["move forward", [[0, 0], 16], [[0, 0], 16]],
      ["move forward", [[0, 0], 29], [[0, 0], 29]],
      ["move backward", [[0, 0], 16], [[0, 0], 16]]
    ]
  },
  {
    name: "backward-range-move-backward",
    html: '<div contenteditable style="width: 100px">one two three four five six seven eight nine</div>',
    start: [[0, 0], 14],
    steps: [
      ["extend-to-11", [[0, 0], 14], [[0, 0], 11]],
      ["move backward", [[0, 0], 3], [[0, 0], 3]]
    ]
  },
  {
    name: "backward-range-move-forward",
    html: '<div contenteditable style="width: 100px">one two three four five six seven eight nine</div>',
    start: [[0, 0], 14],
    steps: [
      ["extend-to-11", [[0, 0], 14], [[0, 0], 11]],
      ["move forward", [[0, 0], 22], [[0, 0], 22]]
    ]
  },
  {
    name: "backward-range-extend-forward",
    html: '<div contenteditable style="width: 100px">one two three four five six seven eight nine</div>',
    start: [[0, 0], 14],
    steps: [
      ["extend-to-11", [[0, 0], 14], [[0, 0], 11]],
      ["extend forward", [[0, 0], 14], [[0, 0], 22]]
    ]
  },
  {
    name: "range-extend-backward",
    html: '<div contenteditable style="width: 100px">one two three four five six seven eight nine</div>',
    start: [[0, 0], 11],
    steps: [
      ["extend-to-14", [[0, 0], 11], [[0, 0], 14]],
      ["extend backward", [[0, 0], 11], [[0, 0], 6]]
    ]
  },
  {
    name: "range-start-at-line-end-backward",
    html: '<div contenteditable style="width: 100px">one two three four five six seven eight nine</div>',
    start: [[0, 0], 7],
    steps: [
      ["extend-to-14", [[0, 0], 7], [[0, 0], 14]],
      ["move backward", [[0, 0], 6], [[0, 0], 6]]
    ]
  },
  {
    name: "range-start-at-line-end8-backward",
    html: '<div contenteditable style="width: 100px">one two three four five six seven eight nine</div>',
    start: [[0, 0], 8],
    steps: [
      ["extend-to-14", [[0, 0], 8], [[0, 0], 14]],
      ["move backward", [[0, 0], 6], [[0, 0], 6]]
    ]
  },
  {
    name: "range-end-at-line-start-extend",
    html: '<div contenteditable style="width: 100px">one two three four five six seven eight nine</div>',
    start: [[0, 0], 5],
    steps: [
      ["extend-to-8", [[0, 0], 5], [[0, 0], 8]],
      ["extend forward", [[0, 0], 5], [[0, 0], 19]]
    ]
  },
  {
    name: "char-resets-x",
    html: "<div contenteditable>abcdefghij<br>ab<br>abcdefghij</div>",
    start: [[0, 0], 8],
    steps: [
      ["move forward", [[0, 2], 2], [[0, 2], 2]],
      ["char-forward", [[0, 4], 0], [[0, 4], 0]],
      ["char-backward", [[0, 2], 2], [[0, 2], 2]],
      ["move forward", [[0, 4], 2], [[0, 4], 2]]
    ]
  },
  {
    name: "collapse-elsewhere",
    html: "<div contenteditable>abcdefghij<br>ab<br>abcdefghij</div>",
    start: [[0, 0], 8],
    steps: [
      ["move forward", [[0, 2], 2], [[0, 2], 2]],
      ["collapse-0-1", [[0, 0], 1], [[0, 0], 1]],
      ["collapse-2-2", [[0, 2], 2], [[0, 2], 2]],
      ["move forward", [[0, 4], 2], [[0, 4], 2]]
    ]
  },
  {
    name: "atomic-start",
    html: '<div contenteditable>ab<img style="width:40px;height:10px">cdefgh<br>abcdefghij</div>',
    start: [[0, 2], 0],
    steps: [
      ["move forward", [[0, 4], 6], [[0, 4], 6]],
      ["move backward", [[0, 0], 2], [[0, 0], 2]]
    ]
  },
  {
    name: "onto-atomic",
    html: '<div contenteditable>abcdefghij<br>ab<img style="width:40px;height:10px">cd<br>abcdefghij</div>',
    start: [[0, 0], 3],
    steps: [
      ["move forward", [[0, 2], 2], [[0, 2], 2]],
      ["move forward", [[0, 6], 3], [[0, 6], 3]],
      ["move backward", [[0, 2], 2], [[0, 2], 2]],
      ["move backward", [[0, 0], 3], [[0, 0], 3]]
    ]
  },
  {
    name: "onto-atomic-right-half",
    html: '<div contenteditable>abcdefghij<br>ab<img style="width:40px;height:10px">cd</div>',
    start: [[0, 0], 5],
    steps: [["move forward", [[0, 2], 2], [[0, 2], 2]]]
  },
  {
    name: "arial",
    html: '<div contenteditable style="font-family: Arial; width: 120px">iiii wwww iiii mmmm llll wwww iiii</div>',
    start: [[0, 0], 3],
    steps: [
      ["move forward", [[0, 0], 16], [[0, 0], 16]],
      ["move forward", [[0, 0], 26], [[0, 0], 26]],
      ["move forward", [[0, 0], 34], [[0, 0], 34]],
      ["move backward", [[0, 0], 16], [[0, 0], 16]],
      ["move backward", [[0, 0], 3], [[0, 0], 3]]
    ]
  },
  {
    name: "span-padding",
    html: '<div contenteditable style="width: 150px">abcdefghij<br><span style="padding-left: 30px">abcdefgh</span></div>',
    start: [[0, 0], 6],
    steps: [
      ["move forward", [[0, 2, 0], 3], [[0, 2, 0], 3]],
      ["move backward", [[0, 0], 6], [[0, 0], 6]]
    ]
  },
  {
    name: "break-all",
    html: '<div contenteditable style="width: 100px; word-break: break-all">abcdefghijklmnopqrstuvwxy</div>',
    start: [[0, 0], 3],
    steps: [
      ["move forward", [[0, 0], 13], [[0, 0], 13]],
      ["move forward", [[0, 0], 23], [[0, 0], 23]],
      ["move backward", [[0, 0], 13], [[0, 0], 13]]
    ]
  },
  {
    name: "end-of-wrapped-line",
    html: '<div contenteditable style="width: 100px">one two three four five six seven eight nine</div>',
    start: [[0, 0], 7],
    steps: [
      ["move forward", [[0, 0], 15], [[0, 0], 15]],
      ["move forward", [[0, 0], 26], [[0, 0], 26]],
      ["move backward", [[0, 0], 15], [[0, 0], 15]]
    ]
  },
  {
    name: "padded-host",
    html: '<div contenteditable style="padding: 0 20px"><div>abcdef</div><div style="padding-left: 40px">abcdef</div></div>',
    start: [[0, 0, 0], 6],
    steps: [
      ["move forward", [[0, 1, 0], 2], [[0, 1, 0], 2]],
      ["move backward", [[0, 0, 0], 6], [[0, 0, 0], 6]]
    ]
  },
  {
    name: "inline-block",
    html: '<div contenteditable>abcdef<br><span style="display:inline-block">xy<br>zw</span>abcdef<br>abcdef</div>',
    start: [[0, 0], 1],
    steps: [
      ["move forward", [[0, 2, 0], 1], [[0, 2, 0], 1]],
      ["move forward", [[0, 2, 2], 1], [[0, 2, 2], 1]],
      ["move forward", [[0, 5], 1], [[0, 5], 1]]
    ]
  },
  {
    name: "list",
    html: "<ul contenteditable><li>first item</li><li>second</li></ul>",
    start: [[0, 0, 0], 8],
    steps: [
      ["move forward", [[0, 1, 0], 6], [[0, 1, 0], 6]],
      ["move backward", [[0, 0, 0], 8], [[0, 0, 0], 8]]
    ]
  },
  {
    name: "backward-range-focus-line-start-forward",
    html: '<div contenteditable style="width: 100px">one two three four five six seven eight nine</div>',
    start: [[0, 0], 14],
    steps: [
      ["extend-to-8", [[0, 0], 14], [[0, 0], 8]],
      ["move forward", [[0, 0], 19], [[0, 0], 19]]
    ]
  },
  {
    name: "range-focus-line-start-backward",
    html: '<div contenteditable style="width: 100px">one two three four five six seven eight nine</div>',
    start: [[0, 0], 3],
    steps: [
      ["extend-to-8", [[0, 0], 3], [[0, 0], 8]],
      ["move backward", [[0, 0], 0], [[0, 0], 0]]
    ]
  },
  {
    name: "range-focus-line-end-backward",
    html: '<div contenteditable style="width: 100px">one two three four five six seven eight nine</div>',
    start: [[0, 0], 10],
    steps: [
      ["extend-to-19", [[0, 0], 10], [[0, 0], 19]],
      ["move backward", [[0, 0], 0], [[0, 0], 0]]
    ]
  },
  {
    name: "text-transform",
    html: '<div contenteditable style="width: 100px; text-transform: uppercase">straße one two three four</div>',
    start: [[0, 0], 3],
    steps: [
      ["move forward", [[0, 0], 10], [[0, 0], 10]],
      ["move forward", [[0, 0], 18], [[0, 0], 18]],
      ["move backward", [[0, 0], 10], [[0, 0], 10]],
      ["move backward", [[0, 0], 3], [[0, 0], 3]]
    ]
  },
  {
    name: "text-transform-sharp-s",
    html: '<div contenteditable style="width: 100px; text-transform: uppercase">aaaaaaa xßßßß bbbbbbbb</div>',
    start: [[0, 0], 6],
    steps: [
      ["move forward", [[0, 0], 11], [[0, 0], 11]],
      ["move forward", [[0, 0], 20], [[0, 0], 20]],
      ["move backward", [[0, 0], 11], [[0, 0], 11]]
    ]
  },
  {
    name: "inline-host",
    html: '<p style="width: 120px">before <span contenteditable>abc def ghi</span> after text that wraps</p>',
    start: [[0, 1, 0], 9],
    steps: [
      ["move forward", [[0, 1, 0], 11], [[0, 1, 0], 11]],
      ["move forward", [[0, 1, 0], 11], [[0, 1, 0], 11]],
      ["move backward", [[0, 1, 0], 0], [[0, 1, 0], 0]],
      ["move backward", [[0, 1, 0], 0], [[0, 1, 0], 0]],
      ["move backward", [[0, 1, 0], 0], [[0, 1, 0], 0]]
    ]
  },
  {
    name: "abs-pos",
    // Chromium also goes back into the box from the line after its place; native-dom stays out.
    html: '<div contenteditable>abcdef<span style="position:absolute; left: 300px; top: 200px">xyz<br>uvw</span>ghi<br>jklmno</div>',
    start: [[0, 1, 0], 2],
    steps: [
      ["move forward", [[0, 1, 2], 2], [[0, 1, 2], 2]],
      ["move forward", [[0, 2], 3], [[0, 2], 3]]
    ]
  },
  {
    // A wrapped contenteditable=false widget with a block filler after it, as CKEditor draws
    // an inline widget alone in a paragraph: the caret goes to the filler, and from the
    // widget's last line up to the host's start, as no line before holds an editable position.
    name: "widget-wrapped",
    html: `<div contenteditable style="width: 300px"><p>x</p><p>a</p><p><span class="chip" contenteditable="false"><span>${WIDGET_LINES}</span></span><br></p><p>b</p><p>y</p></div>`,
    start: [[0, 1, 0], 1],
    steps: [
      ["move forward", [[0, 2], 1], [[0, 2], 1]],
      ["move forward", [[0, 3, 0], 1], [[0, 3, 0], 1]],
      ["move backward", [[0, 2], 1], [[0, 2], 1]],
      ["move backward", [[0, 0, 0], 0], [[0, 0, 0], 0]]
    ]
  },
  {
    // Without the filler the paragraph has no editable position and is passed over.
    name: "widget-without-filler",
    html: `<div contenteditable style="width: 300px"><p>x</p><p>a</p><p><span class="chip" contenteditable="false"><span>${WIDGET_LINES}</span></span></p><p>b</p><p>y</p></div>`,
    start: [[0, 1, 0], 1],
    steps: [
      ["move forward", [[0, 3, 0], 1], [[0, 3, 0], 1]],
      ["move forward", [[0, 4, 0], 1], [[0, 4, 0], 1]],
      ["move backward", [[0, 3, 0], 1], [[0, 3, 0], 1]],
      ["move backward", [[0, 1, 0], 1], [[0, 1, 0], 1]]
    ]
  },
  {
    name: "widget-text-after",
    html: `<div contenteditable style="width: 300px"><p>a</p><p><span class="chip" contenteditable="false"><span>${WIDGET_LINES}</span></span>cd</p><p>b</p></div>`,
    start: [[0, 0, 0], 1],
    steps: [
      ["move forward", [[0, 1, 1], 0], [[0, 1, 1], 0]],
      ["move forward", [[0, 2, 0], 1], [[0, 2, 0], 1]],
      ["move backward", [[0, 1, 1], 0], [[0, 1, 1], 0]],
      ["move backward", [[0, 0, 0], 0], [[0, 0, 0], 0]]
    ]
  },
  {
    // The line after the caret's holds only the widget: the host's end.
    name: "widget-middle-line",
    html: `<div contenteditable style="width: 300px"><p>x</p><p>ab <span class="chip" contenteditable="false"><span>${WIDGET_LINES}</span></span>cd</p><p>y</p></div>`,
    start: [[0, 1, 0], 1],
    steps: [
      ["move forward", [[0, 2, 0], 1], [[0, 2, 0], 1]],
      ["move forward", [[0, 2, 0], 1], [[0, 2, 0], 1]],
      ["move forward", [[0, 2, 0], 1], [[0, 2, 0], 1]]
    ]
  },
  {
    // The host's end is after the widget, not in it.
    name: "widget-host-end",
    html: `<div contenteditable style="width: 300px"><p>a</p><p>b <span class="chip" contenteditable="false"><span>${WIDGET_LINES}</span></span></p></div>`,
    start: [[0, 0, 0], 1],
    steps: [
      ["move forward", [[0, 1, 0], 1], [[0, 1, 0], 1]],
      ["move forward", [[0, 1], 2], [[0, 1], 2]],
      ["move backward", [[0, 0, 0], 0], [[0, 0, 0], 0]]
    ]
  },
  {
    // Halfway across a widget between two editable positions: the one after it.
    name: "widget-halfway",
    html: '<div contenteditable style="width: 300px"><p>aaaaaaaaaaaaaaaaaaaa</p><p>ab<span class="chip" contenteditable="false">xxxxxxxxxx</span>cd</p></div>',
    start: [[0, 0, 0], 7],
    steps: [
      ["move forward", [[0, 1, 2], 0], [[0, 1, 2], 0]],
      ["move backward", [[0, 0, 0], 7], [[0, 0, 0], 7]]
    ]
  },
  {
    // No position before a widget that starts its line.
    name: "widget-line-start",
    html: '<div contenteditable style="width: 300px"><p>aaaaaaaaaaaaaaaaaaaa</p><p><span class="chip" contenteditable="false">xxxxxxxxxx</span>cd</p><p>bbbbbbbbbbbbbbbbbbbbbbbbbb</p></div>',
    start: [[0, 0, 0], 1],
    steps: [
      ["move forward", [[0, 1, 1], 0], [[0, 1, 1], 0]],
      ["move forward", [[0, 2, 0], 1], [[0, 2, 0], 1]]
    ]
  },
  {
    name: "widget-editable-inside",
    html: `<div contenteditable style="width: 300px"><p>a</p><p><span class="chip" contenteditable="false">${WIDGET_TWO_LINES}<span contenteditable>ed it</span> ${WIDGET_TWO_LINES}</span><br></p><p>b</p></div>`,
    start: [[0, 0, 0], 1],
    steps: [
      ["move forward", [[0, 1, 0, 1, 0], 0], [[0, 1, 0, 1, 0], 0]],
      ["move forward", [[0, 1, 0, 1, 0], 5], [[0, 1, 0, 1, 0], 5]],
      ["move backward", [[0, 1, 0, 1, 0], 0], [[0, 1, 0, 1, 0], 0]],
      ["move backward", [[0, 1, 0, 1, 0], 0], [[0, 1, 0, 1, 0], 0]]
    ]
  },
  {
    // Over an image right after a widget: the point before the image, not the widget's text
    // end.
    name: "widget-before-image",
    html: '<div contenteditable style="width: 300px"><p>aaaaaaa</p><p><span contenteditable="false">chip</span><img width=40 height=10></p><p>b</p></div>',
    start: [[0, 0, 0], 5],
    steps: [
      ["move forward", [[0, 1], 1], [[0, 1], 1]],
      ["move forward", [[0, 2, 0], 1], [[0, 2, 0], 1]]
    ]
  },
  {
    // On the host's only line, past a widget that ends it: the host's end, after the widget.
    name: "widget-ends-line",
    html: '<div contenteditable style="width: 300px"><p>ab <span contenteditable="false">chip</span></p></div>',
    start: [[0, 0, 0], 1],
    steps: [
      ["move forward", [[0, 0], 2], [[0, 0], 2]],
      ["move backward", [[0, 0, 0], 0], [[0, 0, 0], 0]]
    ]
  },
  {
    // A caret in non-editable content goes into editable text too.
    name: "widget-from-non-editable",
    html: '<div style="width:300px"><p>xx <span contenteditable>edit edit edit edit edit edit edit edit edit edit edit edit edit edit </span>yy</p><p>more</p></div>',
    start: [[0, 0, 0], 1],
    steps: [
      ["move forward", [[0, 0, 1, 0], 26], [[0, 0, 1, 0], 26]],
      ["move forward", [[0, 0, 1, 0], 56], [[0, 0, 1, 0], 56]]
    ]
  },
  {
    // Into the editable island of a contenteditable=false inline-block. (Chromium's next move
    // leaves the island for the <br>; native-dom keeps the caret in the island's host.)
    name: "widget-inline-block-island",
    html: '<div contenteditable style="width: 300px"><p>a</p><p><span contenteditable=false style="display:inline-block">lorem <span contenteditable>ed it</span> lorem</span><br></p><p>b</p></div>',
    start: [[0, 0, 0], 1],
    steps: [["move forward", [[0, 1, 0, 1, 0], 0], [[0, 1, 0, 1, 0], 0]]]
  },
  {
    // Beside a contenteditable=false inline-block, not over its island: the <br> after it.
    name: "widget-inline-block-beside",
    html: '<div contenteditable style="width: 300px">aaaaaaaaaaaaaaaaaaaaaaaa<br><span contenteditable=false style="display:inline-block">lo <span contenteditable>isl</span></span><br>bbb</div>',
    start: [[0, 0], 24],
    steps: [["move forward", [[0], 3], [[0], 3]]]
  },
  {
    // A last block holding only a widget: the host's end, after the widget.
    name: "widget-last-block",
    html: '<div contenteditable style="width:300px"><p>ab</p><p><span contenteditable="false">chip</span></p><p><span contenteditable="false">w2</span></p></div>',
    start: [[0, 0, 0], 1],
    steps: [["move forward", [[0, 2], 1], [[0, 2], 1]]]
  },
  {
    // The same with content after the host, which the move doesn't reach.
    name: "widget-last-block-content-after",
    html: '<div contenteditable style="width:300px"><p>ab</p><p><span contenteditable="false">chip</span></p></div><p>static after</p><p>more static</p>',
    start: [[0, 0, 0], 1],
    steps: [["move forward", [[0, 1], 1], [[0, 1], 1]]]
  },
  {
    // A first block holding only a widget: the host's start, before the widget.
    name: "widget-first-block",
    html: '<div contenteditable style="width:300px"><p><span contenteditable="false">chip</span></p><p>ab</p></div>',
    start: [[0, 1, 0], 1],
    steps: [["move backward", [[0, 0], 0], [[0, 0], 0]]]
  },
  {
    // An inline-block's line ending with a widget, on the host's last line: the host's end.
    name: "widget-in-inline-block",
    html: '<div contenteditable style="width: 300px">x<br><span style="display:inline-block">ab <span contenteditable=false>w</span></span>cd</div>',
    start: [[0, 2, 0], 1],
    steps: [["move forward", [[0, 3], 2], [[0, 3], 2]]]
  },
  {
    // Past the last line of a table that ends the host: the host's end, after the table,
    // whatever follows the host.
    name: "table-host-end",
    html: `<div contenteditable><p>ab</p>${TABLE}</div>`,
    start: [[0, 1, 0, 1, 1, 0], 1],
    steps: [["move forward", [[0], 2], [[0], 2]]]
  },
  {
    name: "table-host-end-text-after",
    html: `<div contenteditable><p>ab</p>${TABLE}</div><p>out</p>`,
    start: [[0, 1, 0, 1, 1, 0], 1],
    steps: [
      ["move forward", [[0], 2], [[0], 2]],
      ["move forward", [[0], 2], [[0], 2]]
    ]
  },
  {
    name: "table-host-end-host-after",
    html: `<div contenteditable><p>ab</p>${TABLE}</div><div contenteditable><p>xy</p></div>`,
    start: [[0, 1, 0, 1, 1, 0], 1],
    steps: [["move forward", [[0], 2], [[0], 2]]]
  },
  {
    // From the last row's first cell.
    name: "table-host-end-first-cell",
    html: `<div contenteditable><p>ab</p>${TABLE}</div><p>out</p>`,
    start: [[0, 1, 0, 1, 0, 0], 1],
    steps: [
      ["move forward", [[0, 1, 0, 1, 1, 0], 0], [[0, 1, 0, 1, 1, 0], 0]],
      ["move forward", [[0], 2], [[0], 2]]
    ]
  },
  {
    name: "table-host-end-extend",
    html: `<div contenteditable><p>ab</p>${TABLE}</div><p>out</p>`,
    start: [[0, 1, 0, 1, 1, 0], 1],
    steps: [["extend forward", [[0, 1, 0, 1, 1, 0], 1], [[0], 2]]]
  },
  {
    name: "table-host-end-multiline-cell",
    html: "<div contenteditable><table><tr><td>a<br>b</td></tr></table></div><p>out</p>",
    start: [[0, 0, 0, 0, 0, 0], 0],
    steps: [
      ["move forward", [[0, 0, 0, 0, 0, 2], 0], [[0, 0, 0, 0, 0, 2], 0]],
      ["move forward", [[0], 1], [[0], 1]],
      ["move forward", [[0], 1], [[0], 1]]
    ]
  },
  {
    name: "table-host-end-nested",
    html: "<div contenteditable><p>ab</p><table><tr><td><table><tr><td>in</td></tr></table></td></tr></table></div><p>out</p>",
    start: [[0, 1, 0, 0, 0, 0, 0, 0, 0, 0], 1],
    steps: [["move forward", [[0], 2], [[0], 2]]]
  }
];

function run(testCase: Case): [string, Point, Point][] {
  const window = new Window({ width: 800, height: 600, layout: true });
  const { document } = window;
  document.head.innerHTML = `<style>${CSS}</style>`;
  document.body.innerHTML = testCase.html;
  const at = (path: Path): Node => path.reduce<Node>((n, i) => n.childNodes[i]!, document.body);
  const pathOf = (node: Node | null): Path | null => {
    const path: Path = [];
    for (let n = node; n !== document.body; n = n.parentNode) {
      if (!n?.parentNode) {
        return null;
      }
      path.unshift(Array.prototype.indexOf.call(n.parentNode.childNodes, n));
    }
    return path;
  };
  const selection = window.getSelection()!;
  selection.collapse(at(testCase.start[0]), testCase.start[1]);
  return testCase.steps.map(([step]) => {
    const [op, argument] = step.split(" ");
    if (op === "collapse-here") {
      selection.collapse(selection.focusNode, selection.focusOffset);
    } else if (op === "extend-char-forward-3") {
      for (let i = 0; i < 3; i++) {
        selection.modify("extend", "forward", "character");
      }
    } else if (op.startsWith("extend-to-")) {
      selection.extend(selection.focusNode!, Number(op.slice("extend-to-".length)));
    } else if (op === "char-forward" || op === "char-backward") {
      selection.modify("move", op.slice(5), "character");
    } else if (op.startsWith("collapse-")) {
      const [child, offset] = op.slice("collapse-".length).split("-").map(Number);
      selection.collapse(at([...testCase.start[0].slice(0, -1), child]), offset);
    } else {
      selection.modify(op, argument, "line");
    }
    return [
      step,
      [pathOf(selection.anchorNode)!, selection.anchorOffset],
      [pathOf(selection.focusNode)!, selection.focusOffset]
    ];
  });
}

describe("Selection.modify() by line with layout", () => {
  it.each(CASES.map((testCase) => [testCase.name, testCase] as const))(
    "%s matches Chromium",
    (_, testCase) => {
      expect(run(testCase)).toEqual(testCase.steps);
    }
  );

  it("drops the kept x when a mutation moves the caret", () => {
    const window = new Window({ width: 800, height: 600, layout: true });
    const { document } = window;
    document.head.innerHTML = `<style>${CSS}</style>`;
    document.body.innerHTML = "<div contenteditable>abcdefghij<br>ab<br>abcdefghij</div>";
    const [, , short, , last] = document.querySelector("div")!.childNodes;
    const selection = window.getSelection()!;
    selection.collapse(document.querySelector("div")!.firstChild!, 8);
    selection.modify("move", "forward", "line");
    expect([selection.focusNode, selection.focusOffset]).toEqual([short, 2]);
    (short as unknown as CharacterData).deleteData(0, 1);
    expect(selection.focusOffset).toBe(1);
    selection.modify("move", "forward", "line");
    expect([selection.focusNode, selection.focusOffset]).toEqual([last, 1]);
  });

  it("goes past a table that ends the body under designMode, as Chromium 159 does", () => {
    const window = new Window({ width: 800, height: 600, layout: true });
    const { document } = window;
    document.head.innerHTML = `<style>${CSS}</style>`;
    document.body.innerHTML = `<p>ab</p>${TABLE}`;
    document.designMode = "on";
    const selection = window.getSelection()!;
    selection.collapse(document.querySelectorAll("td")[3]!.firstChild!, 1);
    selection.modify("move", "forward", "line");
    expect([selection.focusNode, selection.focusOffset]).toEqual([document.body, 2]);
  });
});

it("does nothing by line without layout", () => {
  const window = new Window();
  const { document } = window;
  document.body.innerHTML = "<div contenteditable>one<br>two</div>";
  const text = document.querySelector("div")!.firstChild!;
  const selection = window.getSelection()!;
  selection.collapse(text, 1);
  selection.modify("move", "forward", "line");
  selection.modify("extend", "backward", "line");
  expect([selection.anchorNode, selection.anchorOffset]).toEqual([text, 1]);
  expect([selection.focusNode, selection.focusOffset]).toEqual([text, 1]);
});
