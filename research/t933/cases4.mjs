import fs from "node:fs";
const css = `body { margin: 8px; font: 16px/20px "Courier New"; } p { margin: 10px 0; }`;
const cases = [
  { name: "r2-table-pbr", html: `<div contenteditable><table><tr><td>x</td></tr></table><p><br></p></div>`, start: [[0,0,0,0,0,0],0], steps: ["move forward documentboundary"] },
  { name: "r2-table-pre", html: `<div contenteditable><table><tr><td>x</td></tr></table><pre>\n\n</pre></div>`, start: [[0,0,0,0,0,0],0], steps: ["move forward documentboundary"] },
  { name: "r2-table-pre-text", html: `<div contenteditable><p>a</p><table><tr><td>x</td></tr></table><pre>yy</pre></div>`, start: [[0,0,0],0], steps: ["move forward documentboundary"] },
  { name: "r2-contents-host", html: `<div contenteditable style="display:contents"><p>ab</p>cd</div>`, start: [[0,0,0],1], steps: ["move forward line", "move backward line"] },
  { name: "r2-contents-host-w", html: `<div contenteditable style="display:contents"><p>ab</p><p><span contenteditable="false">w</span></p>cd</div>`, start: [[0,0,0],1], steps: ["move forward line", "move backward line"] },
];
fs.writeFileSync(process.argv[2], JSON.stringify({ css, cases }));
