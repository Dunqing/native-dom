import fs from "node:fs";
const css = `body { margin: 8px; font: 16px/20px "Courier New"; } p { margin: 10px 0; }`;
const W = (t = "chip") => `<span contenteditable="false">${t}</span>`;
const de = (name, html, start = [[0,0,0],0]) => ({ name, html, start, steps: ["move forward documentboundary", "move backward documentboundary"] });
const cases = [
  de("de-table-nested", `<div contenteditable><p>a</p><div><table><tr><td>x</td></tr></table></div></div>`),
  de("de-table-ws", `<div contenteditable><p>a</p><table><tr><td>x</td></tr></table>\n</div>`),
  de("de-hr", `<div contenteditable><p>a</p><hr></div>`),
  de("de-blockquote", `<div contenteditable><p>a</p><blockquote><p>q</p></blockquote></div>`),
  de("de-ws", `<div contenteditable>\n<p>a</p>\n<p>b</p>\n</div>`, [[0,1,0],0]),
  de("de-body", `<p>a</p><p>b</p>`, [[0,0],0]),
  de("de-body-table", `<p>a</p><table><tr><td>x</td></tr></table>`, [[0,0],0]),
  de("de-table-first", `<div contenteditable><table><tr><td>x</td></tr></table><p>a</p></div>`, [[0,1,0],1]),
  de("de-div-text", `<div contenteditable><div>a</div>b</div>`, [[0,0,0],0]),
  de("de-inline-host", `<p>x <span contenteditable>ab <b>cd</b></span> y</p>`, [[0,1,0],1]),
  de("de-textarea-end", `<div contenteditable><p>a<input></p></div>`),
  // line-move edge cases
  { name: "lm-table-last-row", html: `<div contenteditable style="width:400px"><p>above</p><table border=1><tr><td>a1</td><td>b1</td></tr><tr><td>a2 text</td><td>b2</td></tr></table></div>`, start: [[0,1,0,1,0,0],2], steps: ["move forward line", "move forward line"] },
  { name: "lm-table-first-row", html: `<div contenteditable style="width:400px"><table border=1><tr><td>a1 text</td><td>b1</td></tr><tr><td>a2</td><td>b2</td></tr></table><p>below</p></div>`, start: [[0,0,0,0,0,0],4], steps: ["move backward line", "move backward line"] },
  { name: "lm-widget-last-block", html: `<div contenteditable style="width:300px"><p>ab</p><p>${W()}</p></div>`, start: [[0,0,0],1], steps: ["move forward line"] },
  { name: "lm-widget-last-block-x", html: `<div contenteditable style="width:300px"><p>ab</p><p>${W()}</p></div>`, start: [[0,0,0],1], steps: ["extend forward line", "extend backward line"] },
  { name: "lm-widget-first-block", html: `<div contenteditable style="width:300px"><p>${W()}</p><p>ab</p></div>`, start: [[0,1,0],1], steps: ["move backward line"] },
  { name: "lm-two-widget-blocks-end", html: `<div contenteditable style="width:300px"><p>ab</p><p>${W()}</p><p>${W("w2")}</p></div>`, start: [[0,0,0],1], steps: ["move forward line"] },
  { name: "lm-widget-block-ce-false-div", html: `<div contenteditable style="width:300px"><p>ab</p><div contenteditable="false">block widget</div></div>`, start: [[0,0,0],1], steps: ["move forward line"] },
  { name: "lm-after-host", html: `<div contenteditable style="width:300px"><p>ab</p><p>${W()}</p></div><p>static after</p><p>more static</p>`, start: [[0,0,0],1], steps: ["move forward line"] },
  { name: "lm-after-host-plain", html: `<div contenteditable style="width:300px"><p>ab</p><p>cd ef</p></div><p>static after</p><div contenteditable>second host</div>`, start: [[0,1,0],2], steps: ["move forward line", "move backward line", "move backward line", "move backward line"] },
  { name: "lm-before-host-plain", html: `<p>static before</p><div contenteditable style="width:300px"><p>ab</p><p>cd ef</p></div>`, start: [[1,0,0],1], steps: ["move backward line"] },
  { name: "lm-widget-start-nav", html: `<div contenteditable style="width:300px"><p>aaaaaa</p><p>${W("xxxx")} cd</p></div>`, start: [[0,0,0],6], steps: ["move forward line", "move forward line", "move backward line", "move backward line"] },
  { name: "lm-designmode-like-body", html: `<p>aa ${W("xx")} bb</p><p>${"abc ".repeat(20)}</p>`, start: [[0,0],1], steps: ["move forward line", "move forward line", "move backward line"] },
];
fs.writeFileSync(process.argv[2], JSON.stringify({ css, cases }));
