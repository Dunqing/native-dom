import fs from "node:fs";
const css = `body { margin: 8px; font: 16px/20px "Courier New"; } p { margin: 10px 0; }`;
const tbl = `<table><tr><td>c1</td><td>c2</td></tr><tr><td>d1</td><td>d2</td></tr></table>`;
const cases = [
  { name: "d2-nothing-after", html: `<div contenteditable><p>ab</p>${tbl}</div>`, start: [[0,1,0,1,1,0],1], steps: ["move forward line", "extend backward line"] },
  { name: "d2-editable-after", html: `<div contenteditable><p>ab</p>${tbl}</div><div contenteditable><p>xy</p></div>`, start: [[0,1,0,1,1,0],1], steps: ["move forward line"] },
  { name: "d2-extend", html: `<div contenteditable><p>ab</p>${tbl}</div><p>out</p>`, start: [[0,1,0,1,1,0],1], steps: ["extend forward line"] },
  { name: "d1-out-after", html: `<div contenteditable><p>ab</p>${tbl}</div><p>out</p>`, start: [[0,1,0,1,0,0],1], steps: ["move forward line", "move forward line"] },
];
fs.writeFileSync(process.argv[2], JSON.stringify({ css, cases }));
