import fs from "node:fs";
const css = `body { margin: 8px; font: 16px/20px "Courier New"; } p { margin: 10px 0; }`;
const cases = [
  { name: "r3-empty-table", html: `<div contenteditable><p>x</p><table><tr><td></td></tr></table></div>`, start: [[0,0,0],0], steps: ["move forward documentboundary"] },
  { name: "r3-table-then-p", html: `<div contenteditable><table><tr><td>x</td></tr></table><p>after</p></div>`, start: [[0,0,0,0,0,0],0], steps: ["move forward documentboundary"] },
];
fs.writeFileSync(process.argv[2], JSON.stringify({ css, cases }));
