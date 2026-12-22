import fs from "node:fs";
const css = `body { margin: 8px; font: 16px/20px "Courier New"; } p { margin: 10px 0; }`;
const D = (n) => Array(n).fill("move forward line"), U = (n) => Array(n).fill("move backward line");
const tbl = `<table><tr><td>c1</td><td>c2</td></tr><tr><td>d1</td><td>d2</td></tr></table>`;
const cases = [
  // (1) pages without widgets
  { name: "two-hosts", html: `<div contenteditable><p>one two</p><p>three</p></div><p>between</p><div contenteditable><p>four</p></div>`, start: [[0,1,0],2], steps: [...D(3), ...U(3)] },
  { name: "two-hosts-second", html: `<div contenteditable><p>one two</p><p>three</p></div><p>between</p><div contenteditable><p>four</p></div>`, start: [[2,0,0],2], steps: [...U(2), ...D(2)] },
  { name: "host-then-text", html: `<div contenteditable><p>abc</p></div><p>long non editable text after the host</p>`, start: [[0,0,0],1], steps: [...D(2), ...U(2)] },
  { name: "inline-host", html: `<p>before <span contenteditable>alpha beta</span> after</p><p>next</p>`, start: [[0,1,0],3], steps: [...D(2), ...U(2)] },
  { name: "inline-block-host", html: `<p>before<br><span contenteditable style="display:inline-block">ab<br>cd</span> after<br>last</p>`, start: [[0,2,0],1], steps: [...U(2), ...D(3)] },
  { name: "contents-host", html: `<div contenteditable style="display:contents"><p>ab</p><p>cd</p></div><p>out</p>`, start: [[0,0,0],1], steps: [...D(3), ...U(3)] },
  { name: "host-list-end", html: `<div contenteditable><p>ab</p><ul><li>one</li><li>two</li></ul></div><p>out</p>`, start: [[0,0,0],1], steps: [...D(4), ...U(4)] },
  { name: "body-nonedit", html: `<p>ab</p><div contenteditable><p>cd</p></div><p>ef</p>`, start: [[0,0],1], steps: [...D(3), ...U(3)] },
  { name: "wrapped-host", html: `<div contenteditable style="width:120px"><p>alpha beta gamma delta</p><p>x</p></div><p>out out out</p>`, start: [[0,0,0],8], steps: [...D(5), ...U(5)] },
  { name: "nested-div-host", html: `<div contenteditable><div><div>ab</div></div><div>cd<br>ef</div></div><p>out</p>`, start: [[0,0,0,0],1], steps: [...D(3), ...U(3), "extend forward line", "extend forward line"] },
  // (3) hosts ending in a table
  { name: "t-end-down", html: `<div contenteditable><p>ab</p>${tbl}</div><p>out</p>`, start: [[0,0,0],1], steps: [...D(4), ...U(4)] },
  { name: "t-end-down-last", html: `<div contenteditable><p>ab</p>${tbl}</div>`, start: [[0,0,0],1], steps: [...D(4), ...U(1)] },
  { name: "t-end-from-d2", html: `<div contenteditable><p>ab</p>${tbl}</div><p>out</p>`, start: [[0,1,0,1,1,0],1], steps: [...D(2), ...U(1)] },
  { name: "t-end-docend", html: `<div contenteditable><p>ab</p>${tbl}</div><p>out</p>`, start: [[0,0,0],0], steps: ["move forward documentboundary", "move backward line", "move forward line", "move backward documentboundary"] },
  { name: "t-end-extend", html: `<div contenteditable><p>ab</p>${tbl}</div><p>out</p>`, start: [[0,0,0],1], steps: ["extend forward line", "extend forward line", "extend forward line", "extend forward documentboundary"] },
  { name: "t-nested-div", html: `<div contenteditable><p>ab</p><div><table><tr><td>x</td></tr></table></div></div><p>out</p>`, start: [[0,0,0],1], steps: ["move forward line", "move forward line", "move forward line", "move backward documentboundary", "move forward documentboundary"] },
  { name: "t-multiline-cell", html: `<div contenteditable><table><tr><td>a<br>b</td></tr></table></div><p>out</p>`, start: [[0,0,0,0,0,0],0], steps: [...D(3), ...U(3), "move forward documentboundary"] },
  { name: "t-empty-last-cell", html: `<div contenteditable><p>ab</p><table><tr><td>x</td><td></td></tr></table></div>`, start: [[0,0,0],1], steps: ["move forward documentboundary", "move backward documentboundary", ...D(3)] },
  { name: "t-then-br", html: `<div contenteditable><table><tr><td>x</td></tr></table><br></div>`, start: [[0,0,0,0,0,0],0], steps: ["move forward documentboundary", "move backward documentboundary", ...D(2)] },
  { name: "t-then-widget", html: `<div contenteditable><table><tr><td>x</td></tr></table><p contenteditable="false">w</p></div>`, start: [[0,0,0,0,0,0],0], steps: ["move forward documentboundary", "move backward documentboundary", ...D(2)] },
  { name: "t-leading-up", html: `<div contenteditable><table><tr><td>x</td></tr></table><p>ab</p></div>`, start: [[0,1,0],1], steps: [...U(3), "move forward documentboundary", "move backward documentboundary"] },
  { name: "t-css-table", html: `<div contenteditable><p>ab</p><div style="display:table"><div style="display:table-cell">c</div></div></div><p>out</p>`, start: [[0,0,0],1], steps: ["move forward documentboundary", "move backward documentboundary", ...D(3)] },
  { name: "t-inline-table", html: `<div contenteditable>ab<span style="display:inline-table"><span style="display:table-cell">c</span></span></div><p>out</p>`, start: [[0,0],1], steps: ["move forward documentboundary", "move backward documentboundary", ...D(2)] },
  { name: "t-inline-table-p", html: `<div contenteditable><p>ab</p><p>x<span style="display:inline-table"><span style="display:table-cell">c</span></span></p></div><p>out</p>`, start: [[0,0,0],1], steps: ["move forward documentboundary", ...D(2)] },
  { name: "t-mid-table-then-p", html: `<div contenteditable>${tbl}<p>after</p></div><p>out</p>`, start: [[0,0,0,0,0,0],1], steps: ["move forward documentboundary", ...U(3), ...D(4)] },
  { name: "t-body-end", html: `<p>ab</p>${tbl}`, start: [[0,0],1], steps: ["move forward documentboundary", ...D(3)] },
];
fs.writeFileSync(process.argv[2], JSON.stringify({ css, cases }));
