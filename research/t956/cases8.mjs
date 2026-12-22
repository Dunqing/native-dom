import fs from "node:fs";
const css = `body { margin: 8px; font: 16px/20px "Courier New"; } p { margin: 10px 0; }`;
const D = (n) => Array(n).fill("move forward line"), U = (n) => Array(n).fill("move backward line");
const XD = (n) => Array(n).fill("extend forward line"), XU = (n) => Array(n).fill("extend backward line");
const tbl = `<table><tr><td>c1</td><td>c2</td></tr><tr><td>d1</td><td>d2</td></tr></table>`;
const ce = (inner, after = `<p>out</p>`) => `<div contenteditable><p>ab</p>${inner}</div>${after}`;
const d2 = [0,1,0,1,1,0], d1 = [0,1,0,1,0,0], c1 = [0,1,0,0,0,0];
const cases = [];
const add = (name, html, start, steps, design) => cases.push({ name, html, start, steps, design });
// A: what follows the table in the host
for (const [n, after] of [["text", "tail"], ["span", "<span>tail</span>"], ["p", "<p>tail</p>"], ["ws", "\n  "], ["nbsp", "&nbsp;"], ["emptyp", "<p></p>"], ["brp", "<p><br></p>"], ["comment", "<!--c-->"], ["hiddenp", `<p style="display:none">h</p>`], ["br", "<br>"], ["widget-span", `<span contenteditable="false">w</span>`], ["widget-p", `<p contenteditable="false">w</p>`]]) {
  add(`A-${n}-d2`, ce(tbl + after), [d2, 1], [...D(2), ...U(1)]);
  add(`A-${n}-d1`, ce(tbl + after), [d1, 1], [...D(2), ...U(2)]);
  add(`A-${n}-x`, ce(tbl + after), [d2, 1], [...XD(2), ...XU(1)]);
}
add("A-nothing-after-host-x", `<div contenteditable><p>ab</p>${tbl}</div>`, [d2, 1], [...XD(1), ...D(1), ...U(2)]);
// B: inline-block and inline tables
const ib = `<span style="display:inline-block">${tbl}</span>`;
const ibd2 = [0,1,0,0,1,1,0];
add("B-ib-end", `<div contenteditable>ab ${ib}</div><p>out</p>`, [ibd2, 1], [...D(2), ...U(2)]);
add("B-ib-text", `<div contenteditable>ab ${ib} zz</div><p>out</p>`, [ibd2, 1], [...D(2), ...U(2)]);
add("B-ib-br-text", `<div contenteditable>ab ${ib}<br>zz</div><p>out</p>`, [ibd2, 1], [...D(2), ...U(2)]);
add("B-ib-p", `<div contenteditable><p>ab</p><div>x${ib}</div></div><p>out</p>`, [[0,1,1,0,0,1,1,0], 1], [...D(2), ...U(2)]);
add("B-ib-p-after", `<div contenteditable><p>ab</p><div>x${ib}</div><p>zz</p></div><p>out</p>`, [[0,1,1,0,0,1,1,0], 1], [...D(2), ...U(2)]);
add("B-ib-end-x", `<div contenteditable>ab ${ib}</div><p>out</p>`, [ibd2, 1], [...XD(2)]);
add("B-inline-table-el", ce(tbl.replace("<table>", `<table style="display:inline-table">`)), [d2, 1], [...D(2), ...U(1)]);
add("B-inline-table-el-text", ce(tbl.replace("<table>", `<table style="display:inline-table">`) + "zz"), [d2, 1], [...D(2), ...U(1)]);
add("B-block-table-el", ce(tbl.replace("<table>", `<table style="display:block">`)), [d2, 1], [...D(2), ...U(1)]);
add("B-ib-host", `<div>x <span contenteditable style="display:inline-block">${tbl}</span> after</div><p>next</p>`, [[0,1,0,0,1,1,0], 1], [...D(2), ...U(1)]);
// C: non-editable tables
const ne = tbl.replace("<table>", `<table contenteditable="false">`);
add("C-ne-table-from-ab", ce(ne), [[0,0,0], 1], [...D(3), ...U(3)]);
add("C-ne-table-in-cell", ce(ne), [d2, 1], [...D(2), ...U(1)]);
add("C-ne-table-text-after", ce(ne + "tail"), [[0,0,0], 1], [...D(3), ...U(3)]);
const necell = `<table><tr><td>c1</td><td>c2</td></tr><tr><td>d1</td><td contenteditable="false">d2</td></tr></table>`;
add("C-ne-cell-d1", ce(necell), [d1, 1], [...D(2), ...U(2)]);
add("C-ne-cell-c2", ce(necell), [[0,1,0,0,1,0], 1], [...D(2), ...U(2)]);
const ncells = `<table><tr><td>c1</td><td>c2</td></tr><tr><td contenteditable="false">d1</td><td contenteditable="false">d2</td></tr></table>`;
add("C-ne-lastrow-c1", ce(ncells), [c1, 1], [...D(2), ...U(2)]);
add("C-island", ce(`<table contenteditable="false"><tr><td contenteditable="true">x<br>y</td></tr></table>`), [[0,1,0,0,0,0], 1], [...D(3), ...U(2)]);
add("C-ne-div-table", ce(`<div contenteditable="false">${tbl}</div>`), [[0,0,0], 1], [...D(3), ...U(3)]);
add("C-ne-div-table-in", ce(`<div contenteditable="false">${tbl}</div>`), [[0,1,0,0,1,1,0], 1], [...D(2), ...U(1)]);
// D: designMode
add("D-end-d2", `<p>ab</p>${tbl}`, [[1,0,1,1,0], 1], [...D(2), ...U(2)], true);
add("D-end-d1", `<p>ab</p>${tbl}`, [[1,0,1,0,0], 1], [...D(2), ...U(2)], true);
add("D-end-c1", `<p>ab</p>${tbl}`, [[1,0,0,0,0], 1], [...D(3), ...U(3)], true);
add("D-tail", `<p>ab</p>${tbl}<p>tail</p>`, [[1,0,1,1,0], 1], [...D(2), ...U(2)], true);
add("D-text-tail", `<p>ab</p>${tbl}tail`, [[1,0,1,1,0], 1], [...D(2), ...U(2)], true);
add("D-ne-div", `<p>ab</p><div contenteditable="false">${tbl}</div>`, [[1,0,0,1,1,0], 1], [...D(2), ...U(2)], true);
add("D-ne-div-from-ab", `<p>ab</p><div contenteditable="false">${tbl}</div>`, [[0,0], 1], [...D(4), ...U(4)], true);
add("D-ne-table", `<p>ab</p>${ne}`, [[1,0,1,1,0], 1], [...D(2), ...U(2)], true);
add("D-widget-after", `<p>ab</p>${tbl}<p contenteditable="false">w</p>`, [[1,0,1,1,0], 1], [...D(2), ...U(2)], true);
add("D-ib", `ab ${ib} zz`, [[1,0,0,1,1,0], 1], [...D(2), ...U(2)], true);
add("D-ib-end", `ab ${ib}`, [[1,0,0,1,1,0], 1], [...D(2), ...U(2)], true);
add("D-x", `<p>ab</p>${tbl}`, [[1,0,0,0,0], 1], [...XD(4), ...XU(2)], true);
add("D-nested-ce", `<p>ab</p><div contenteditable="true">${tbl}</div><p>tail</p>`, [[1,0,0,1,1,0], 1], [...D(2), ...U(2)], true);
// E: Shift+Down
add("E-x-c1", ce(tbl), [c1, 1], [...XD(4), ...XU(3)]);
add("E-x-d1", ce(tbl), [d1, 1], [...XD(2), ...XU(2)]);
add("E-x-ab", ce(tbl), [[0,0,0], 1], [...XD(5), ...XU(5)]);
add("E-x-ab-nothing", `<div contenteditable><p>ab</p>${tbl}</div>`, [[0,0,0], 1], [...XD(4), ...XU(1)]);
add("E-x-two-hosts", `<div contenteditable><p>ab</p>${tbl}</div><div contenteditable><p>xy</p></div>`, [d1, 1], [...XD(2), ...XU(1)]);
// F: nested tables
add("F-inner-end", ce(`<table><tr><td>c1</td><td>${tbl}</td></tr></table>`), [[0,1,0,0,1,0,0,1,1,0], 1], [...D(2), ...U(2)]);
add("F-inner-text", ce(`<table><tr><td>c1</td><td>${tbl}zz</td></tr></table>`), [[0,1,0,0,1,0,0,1,1,0], 1], [...D(2), ...U(2)]);
add("F-inner-first-cell", ce(`<table><tr><td>${tbl}</td><td>c2</td></tr></table>`), [[0,1,0,0,0,0,0,1,1,0], 1], [...D(2), ...U(2)]);
add("F-outer-p-after", ce(`<table><tr><td>c1</td><td>${tbl}</td></tr></table><p>tail</p>`), [[0,1,0,0,1,0,0,1,1,0], 1], [...D(2), ...U(2)]);
add("F-inner-row-below", ce(`<table><tr><td>${tbl}</td></tr><tr><td>e1</td></tr></table>`), [[0,1,0,0,0,0,0,1,1,0], 1], [...D(2), ...U(2)]);
// G: structures
const fig = `<figure class="table"><table><tbody><tr><td>c1</td><td>c2</td></tr><tr><td>d1</td><td>d2</td></tr></tbody></table></figure>`;
const figd2 = [0,1,0,0,1,1,0];
add("G-figure", ce(fig), [figd2, 1], [...D(2), ...U(2)]);
add("G-figure-brp", ce(fig + "<p><br></p>"), [figd2, 1], [...D(2), ...U(2)]);
add("G-figure-p", ce(fig + "<p>tail</p>"), [figd2, 1], [...D(2), ...U(2)]);
add("G-figure-nothing", `<div contenteditable><p>ab</p>${fig}</div>`, [figd2, 1], [...D(2), ...U(2)]);
add("G-figure-x", ce(fig), [figd2, 1], [...XD(2)]);
add("G-list", ce(`<ul><li>${tbl}</li></ul>`), [[0,1,0,0,0,1,1,0], 1], [...D(2), ...U(1)]);
add("G-blockquote", ce(`<blockquote>${tbl}</blockquote>`), [[0,1,0,0,1,1,0], 1], [...D(2), ...U(1)]);
add("G-tfoot-body", ce(`<table><tfoot><tr><td>f</td></tr></tfoot><tbody><tr><td>b</td></tr></tbody></table>`), [[0,1,1,0,0,0], 1], [...D(3), ...U(2)]);
add("G-tfoot-foot", ce(`<table><tfoot><tr><td>f</td></tr></tfoot><tbody><tr><td>b</td></tr></tbody></table>`), [[0,1,0,0,0,0], 1], [...D(2), ...U(2)]);
add("G-caption-bottom", ce(`<table><caption style="caption-side:bottom">cap</caption><tr><td>x</td></tr></table>`), [[0,1,1,0,0,0], 1], [...D(3), ...U(2)]);
add("G-caption-top", ce(`<table><caption>cap</caption><tr><td>x</td></tr></table>`), [[0,1,1,0,0,0], 1], [...D(2), ...U(2)]);
add("G-rowspan", ce(`<table><tr><td rowspan="2">c1</td><td>c2</td></tr><tr><td>d2</td></tr></table>`), [c1, 1], [...D(2), ...U(2)]);
add("G-tall-neighbour", ce(`<table><tr><td>a</td><td>x<br>y<br>z</td></tr></table>`), [c1, 1], [...D(3), ...U(3)]);
add("G-tall-left", ce(`<table><tr><td>x<br>y<br>z</td><td>a</td></tr></table>`), [[0,1,0,0,1,0], 1], [...D(2), ...U(2)]);
add("G-td-host", `<table><tr><td contenteditable>a<br>b</td></tr></table><p>out</p>`, [[0,0,0,0,2], 1], [...D(2), ...U(2)]);
add("G-wrapped-cell", `<div contenteditable><p>ab</p><table style="width:100px"><tr><td>alpha beta gamma delta</td></tr></table></div><p>out</p>`, [[0,1,0,0,0,0], 2], [...D(4), ...U(4)]);
add("G-empty-last-row", ce(`<table><tr><td>c1</td></tr><tr><td></td></tr></table>`), [c1, 1], [...D(3), ...U(2)]);
add("G-br-last-cell", ce(`<table><tr><td>d1<br></td></tr></table>`), [[0,1,0,0,0,0], 1], [...D(2), ...U(1)]);
add("G-two-tables", ce(tbl + tbl), [[0,1,0,1,1,0], 1], [...D(4), ...U(4)]);
add("G-div-wrap-cell", ce(`<table><tr><td><div>d1</div><div>d2</div></td></tr></table>`), [[0,1,0,0,0,0,0], 1], [...D(3), ...U(3)]);
add("G-host-padding", `<div contenteditable style="padding:20px"><p>ab</p>${tbl}</div><p>out</p>`, [d2, 1], [...D(2), ...U(1)]);
add("R-br-cell-td", ce(`<table><tr><td>c1</td><td>c2</td></tr><tr><td>d1</td><td><br></td></tr></table>`), [[0,1,0,1,1], 0], [...D(2), ...U(2)]);
add("R-br-cell-d1", ce(`<table><tr><td>c1</td><td>c2</td></tr><tr><td>d1</td><td><br></td></tr></table>`), [d1, 1], [...D(2), ...U(2)]);
add("R-prewrap", `<div contenteditable style="white-space:pre-wrap"><p>ab</p><table><tbody><tr><td>d1</td></tr>\n</tbody></table></div><p>out</p>`, [[0,1,0,0,0,0], 1], [...D(2), ...U(2)]);
add("R-prewrap-cells", `<div contenteditable style="white-space:pre-wrap"><p>ab</p><table><tbody><tr><td>d1</td>\n<td>d2</td></tr></tbody></table></div><p>out</p>`, [[0,1,0,0,2,0], 1], [...D(2), ...U(2)]);
add("R-up-after-end", ce(tbl), [d2, 1], ["move forward line", "move backward line", "move backward line", "move forward line", "extend backward line", "extend backward line"]);
fs.writeFileSync(process.argv[2], JSON.stringify({ css, cases }));
