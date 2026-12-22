import fs from "node:fs";
const css = `body { margin: 8px; font: 16px/20px "Courier New"; } p { margin: 10px 0; }`;
const L = "lorem ".repeat(14), L2 = "lorem ".repeat(8);
const W = (t = "chip") => `<span contenteditable="false">${t}</span>`;
const fw = (n, g = "line", a = "move") => Array(n).fill(`${a} forward ${g}`);
const bw = (n, g = "line", a = "move") => Array(n).fill(`${a} backward ${g}`);
const cases = [
  // --- no widget: must not change ---
  { name: "nw-paras", html: `<div contenteditable style="width:300px"><p>${"abc ".repeat(20)}</p><p>short</p><p>${"xy ".repeat(30)}</p></div>`, start: [[0,0,0], 10], steps: [...fw(8), ...bw(8)] },
  { name: "nw-paras-extend", html: `<div contenteditable style="width:300px"><p>${"abc ".repeat(20)}</p><p>short</p><p>${"xy ".repeat(30)}</p></div>`, start: [[0,0,0], 10], steps: [...fw(6, "line", "extend"), ...bw(8, "line", "extend")] },
  { name: "nw-list", html: `<div contenteditable style="width:300px"><ul><li>one one one one one one one one one one</li><li>two</li><li>three three<ul><li>nested item</li></ul></li></ul><ol><li>x</li></ol></div>`, start: [[0,0,0,0], 7], steps: [...fw(7), ...bw(7)] },
  { name: "nw-table", html: `<div contenteditable style="width:400px"><p>above the table</p><table border=1><tr><td>a1 cell</td><td>b1</td></tr><tr><td>a2</td><td>b2 longer cell</td></tr></table><p>below</p></div>`, start: [[0,0,0], 4], steps: [...fw(5), ...bw(5)] },
  { name: "nw-table-col2", html: `<div contenteditable style="width:400px"><p>above the table text here</p><table border=1><tr><td>a1 cell</td><td>b1</td></tr><tr><td>a2</td><td>b2 longer cell</td></tr></table><p>below the table text</p></div>`, start: [[0,0,0], 14], steps: [...fw(4), ...bw(4)] },
  { name: "nw-nested-host", html: `<div contenteditable style="width:300px"><p>outer first line</p><div contenteditable="false"><p>static</p><div contenteditable><p>inner one</p><p>inner two</p></div></div><p>outer last</p></div>`, start: [[0,0,0], 3], steps: [...fw(5), ...bw(5)] },
  { name: "nw-nested-inner", html: `<div contenteditable style="width:300px"><p>outer first line</p><div contenteditable="false"><p>static</p><div contenteditable><p>inner one</p><p>inner two</p></div></div><p>outer last</p></div>`, start: [[0,1,1,0,0], 3], steps: [...fw(3), ...bw(4)] },
  { name: "nw-br", html: `<div contenteditable style="width:300px">line one<br>two<br><br>four four<br></div>`, start: [[0,0], 6], steps: [...fw(5), ...bw(5)] },
  { name: "nw-plain-body", html: `<p>${"abc ".repeat(20)}</p><p>short</p>`, start: [[0,0], 10], steps: [...fw(4), ...bw(4)] },
  { name: "nw-docend-p", html: `<div contenteditable><p>a</p><p>bc</p></div>`, start: [[0,0,0], 0], steps: ["move forward documentboundary", "move backward documentboundary", "extend forward documentboundary"] },
  { name: "nw-docend-br", html: `<div contenteditable><p>a</p><p>bc<br></p></div>`, start: [[0,0,0], 0], steps: ["move forward documentboundary"] },
  { name: "nw-docend-table", html: `<div contenteditable><p>a</p><table><tr><td>x</td><td>y</td></tr></table></div>`, start: [[0,0,0], 0], steps: ["move forward documentboundary"] },
  { name: "nw-docend-list", html: `<div contenteditable><ul><li>a</li><li>b<ul><li>c</li></ul></li></ul></div>`, start: [[0,0,0,0], 0], steps: ["move forward documentboundary"] },
  { name: "nw-docend-emptyp", html: `<div contenteditable><p>a</p><p></p></div>`, start: [[0,0,0], 0], steps: ["move forward documentboundary"] },
  { name: "nw-docend-text", html: `<div contenteditable>ab<div>cd</div>ef</div>`, start: [[0,0], 0], steps: ["move forward documentboundary"] },
  { name: "nw-docend-brbr", html: `<div contenteditable><p>a<br><br></p></div>`, start: [[0,0,0], 0], steps: ["move forward documentboundary"] },
  { name: "nw-docend-img", html: `<div contenteditable><p>a<img width=10 height=10></p></div>`, start: [[0,0,0], 0], steps: ["move forward documentboundary"] },
  { name: "nw-docend-widget", html: `<div contenteditable><p>a${W()}</p></div>`, start: [[0,0,0], 0], steps: ["move forward documentboundary"] },
  { name: "nw-docend-widgetblock", html: `<div contenteditable><p>a</p><div contenteditable="false">w</div></div>`, start: [[0,0,0], 0], steps: ["move forward documentboundary"] },
  { name: "nw-docend-pre", html: `<div contenteditable><pre>a\nb\n</pre></div>`, start: [[0,0,0], 0], steps: ["move forward documentboundary"] },
  { name: "nw-host-last-line", html: `<div contenteditable style="width:300px"><p>first</p><p>last line text</p></div>`, start: [[0,1,0], 3], steps: ["move forward line", "move backward line", "move backward line", "move backward line"] },
  { name: "nw-inline-host", html: `<p>before <span contenteditable>inline host text</span> after</p><p>next</p>`, start: [[0,1,0], 3], steps: ["move forward line", "move backward line"] },
  // --- widgets ---
  { name: "w-start-of-lines", html: `<div contenteditable style="width:300px"><p>aaaaaaaaaaaaaaaaaaaa</p><p>${W("xxxxxx")}cd</p><p>${W("yy")}efghij</p><p>bbbbbbbbbbbbbbbbbb</p></div>`, start: [[0,0,0], 3], steps: [...fw(4), ...bw(4)] },
  { name: "w-end-of-lines", html: `<div contenteditable style="width:300px"><p>aaaaaaaaaaaaaaaaaaaa</p><p>cd${W("xxxxxx")}</p><p>efghij${W("yy")}</p><p>bbbbbbbbbbbbbbbbbb</p></div>`, start: [[0,0,0], 12], steps: [...fw(4), ...bw(4)] },
  { name: "w-remembered-x", html: `<div contenteditable style="width:300px"><p>aaaaaaaaaaaaaaaaaaaa</p><p>ab${W("xxxxxxxxxx")}cd</p><p>e</p><p>${W("w")}fghijklmnopqrstu</p><p>bbbbbbbbbbbbbbbbbbbb</p></div>`, start: [[0,0,0], 8], steps: [...fw(5), ...bw(5)] },
  { name: "w-extend-down", html: `<div contenteditable style="width:300px"><p>aaaaaaaaaaaaaaaaaaaa</p><p>ab${W("xxxxxxxxxx")}cd</p><p>${W(L)}</p><p>ef ${W("w")} gh</p><p>bbbbbbbbbbbbbbbbbbbb</p></div>`, start: [[0,0,0], 5], steps: [...fw(5, "line", "extend"), ...bw(5, "line", "extend")] },
  { name: "w-extend-up", html: `<div contenteditable style="width:300px"><p>aaaaaaaaaaaaaaaaaaaa</p><p>ab${W("xxxxxxxxxx")}cd</p><p>ef ${W("w")} gh</p><p>bbbbbbbbbbbbbbbbbbbb</p></div>`, start: [[0,3,0], 6], steps: [...bw(4, "line", "extend")] },
  { name: "w-list", html: `<div contenteditable style="width:300px"><ul><li>one one one</li><li>${W("chip chip")}</li><li>ab ${W("w")}</li><li>three three</li></ul></div>`, start: [[0,0,0,0], 5], steps: [...fw(4), ...bw(4)] },
  { name: "w-list-filler", html: `<div contenteditable style="width:300px"><ul><li>one one one</li><li>${W("chip chip")}<br></li><li>three three</li></ul></div>`, start: [[0,0,0,0], 5], steps: [...fw(3), ...bw(3)] },
  { name: "w-table", html: `<div contenteditable style="width:400px"><p>above the table</p><table border=1><tr><td>a1 ${W("w")}</td><td>b1</td></tr><tr><td>${W("only")}</td><td>b2</td></tr></table><p>below</p></div>`, start: [[0,0,0], 4], steps: [...fw(4), ...bw(4)] },
  { name: "w-nested-host", html: `<div contenteditable style="width:300px"><p>outer first line</p><div contenteditable="false"><p>static text</p><div contenteditable><p>inner one</p><p>in ${W("w")}</p></div><p>static after</p></div><p>outer last</p></div>`, start: [[0,0,0], 3], steps: [...fw(4), ...bw(4)] },
  { name: "w-nested-inner", html: `<div contenteditable style="width:300px"><p>outer</p><div contenteditable="false"><p>static</p><div contenteditable><p>inner one</p><p>${W("w")} two</p><p>three</p></div></div><p>outer last</p></div>`, start: [[0,1,1,0,0], 2], steps: [...fw(3), ...bw(4)] },
  { name: "w-only-in-host", html: `<div contenteditable style="width:300px"><p>ab</p><p>${W("chip")}</p></div>`, start: [[0,0,0], 1], steps: ["move forward line", "move forward line", "move backward line"] },
  { name: "w-first-block", html: `<div contenteditable style="width:300px"><p>${W("chip")}</p><p>ab</p></div>`, start: [[0,1,0], 1], steps: ["move backward line", "move backward line", "move forward line"] },
  { name: "w-two-widgets-line", html: `<div contenteditable style="width:300px"><p>aaaaaaaaaaaaaaaaaaaa</p><p>${W("xx")} mid ${W("yy")}</p><p>bbbbbbbbbbbbbbbbbbbb</p></div>`, start: [[0,0,0], 2], steps: [...fw(2), ...bw(2)] },
  { name: "w-two-widgets-line-x", html: `<div contenteditable style="width:300px"><p>aaaaaaaaaaaaaaaaaaaa</p><p>${W("xx")} mid ${W("yy")}</p><p>bbbbbbbbbbbbbbbbbbbb</p></div>`, start: [[0,0,0], 11], steps: [...fw(2), ...bw(2)] },
  { name: "w-wrapped-mid", html: `<div contenteditable style="width:300px"><p>aa ${W(L2)} bb</p><p>cc</p></div>`, start: [[0,0,0], 1], steps: [...fw(3), ...bw(3)] },
  { name: "w-shift-doc", html: `<div contenteditable style="width:300px"><p>ab</p><p>c ${W("w")}</p></div>`, start: [[0,0,0], 1], steps: ["extend forward line", "extend forward line", "extend backward line", "extend backward line"] },
];
fs.writeFileSync(process.argv[2], JSON.stringify({ css, cases }));
