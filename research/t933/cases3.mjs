import fs from "node:fs";
const css = `body { margin: 8px; font: 16px/20px "Courier New"; } p { margin: 10px 0; }`;
const W = (t = "chip") => `<span contenteditable="false">${t}</span>`;
const cases = [
  { name: "r3-in-widget-block-last", html: `<div contenteditable style="width:300px"><p>a</p><p>${W()}</p></div>`, start: [[0,1],0], steps: ["move forward line", "move backward line"] },
  { name: "r3-in-widget-block-mid", html: `<div contenteditable style="width:300px"><p>a</p><p>${W()}</p><p>bcd</p></div>`, start: [[0,1],0], steps: ["move forward line"] },
  { name: "r3-in-widget-block-mid-b", html: `<div contenteditable style="width:300px"><p>a</p><p>${W()}</p><p>bcd</p></div>`, start: [[0,1],1], steps: ["move backward line"] },
  { name: "r3-in-widget-block-first", html: `<div contenteditable style="width:300px"><p>${W()}</p><p>a</p></div>`, start: [[0,0],1], steps: ["move backward line", "move forward line"] },
  { name: "r1-table-emptyspan", html: `<div contenteditable><p>a</p><table><tr><td>x</td></tr></table><span></span></div>`, start: [[0,0,0],0], steps: ["move forward documentboundary"] },
  { name: "r1-table-emptyp", html: `<div contenteditable><p>a</p><table><tr><td>x</td></tr></table><p></p></div>`, start: [[0,0,0],0], steps: ["move forward documentboundary"] },
  { name: "r1-table-in-div-emptyp", html: `<div contenteditable><p>a</p><div><table><tr><td>x</td></tr></table><p></p></div></div>`, start: [[0,0,0],0], steps: ["move forward documentboundary"] },
];
fs.writeFileSync(process.argv[2], JSON.stringify({ css, cases }));
