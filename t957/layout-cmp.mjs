// Usage: node layout-cmp.mjs <runtime-entry> <start> <end> <progress-file>
// Lays each generated case out, applies 6 mutations one at a time, and compares every
// element's rect, scroll size and scrollLeft with a fresh window built from the same markup.
import fs from "node:fs";
const [entry, startArg, endArg, progress] = process.argv.slice(2);
const { Window } = await import(entry);

const wrappers = [
  (inner, w) => `<div id=wrap style="${w}">${inner}</div>`,
  (inner, w) => `<div style="display:grid;grid-template-columns:auto 1fr;width:700px"><div id=wrap style="${w}">${inner}</div><i></i></div>`,
  (inner, w) => `<div style="width:700px"><div id=wrap style="float:left;${w}">${inner}</div></div>`,
  (inner, w) => `<div style="position:relative;width:700px;height:400px"><div id=wrap style="position:absolute;${w}">${inner}</div></div>`,
  (inner, w) => `<div style="width:700px"><div id=wrap style="display:inline-block;${w}">${inner}</div></div>`,
];
const widths = [
  "width:400px",
  "width:80%",
  "width:calc(50% + 100px)",
  "min-width:300px",
  "max-width:250px;width:400px",
  "width:60%;box-sizing:border-box;padding:0 5%",
  "",
];
const firsts = [
  `<div id=a style="width:100px;min-width:0;height:10px"></div>`,
  `<div id=a style="flex-basis:30%;height:10px"></div>`,
  `<div id=a style="overflow:auto;min-width:min-content;flex:0 1 60px"><div style="width:90px;height:10px"></div></div>`,
  `<div id=a style="flex:1">some text here</div>`,
];
const svgs = [
  `<svg id=s viewBox="0 0 40 20"></svg>`,
  `<svg id=s style="min-width:50px" viewBox="0 0 40 20"></svg>`,
  `<svg id=s style="margin:0 5%" viewBox="0 0 10 10"></svg>`,
];
const rows = [
  (items) => `<div id=row style="display:flex">${items}</div>`,
  (items) => `<div id=row style="display:inline-flex">${items}</div>`,
  (items) => `<div id=row style="display:flex;flex-direction:row-reverse">${items}</div>`,
  (items) => `<div style="display:flex"><div id=row style="display:flex;flex:1;min-width:0">${items}</div><b style="width:20px"></b></div>`,
  (items) => `<div style="direction:rtl;overflow:auto;width:300px"><div id=row style="display:flex">${items}</div></div>`,
  (items) => `<div id=row style="display:flex;box-sizing:border-box;width:90%;padding:0 4%;border:2px solid">${items}</div>`,
];
const cases = [];
for (const wrap of wrappers)
  for (const w of widths)
    for (const row of rows)
      for (const first of firsts)
        for (const svg of svgs) cases.push(wrap(row(first + svg), w));

const mutations = [
  (d) => d.getElementById("wrap").style.setProperty("width", "260px"),
  (d) => d.getElementById("row").style.setProperty("padding", "0 10%"),
  (d) => d.getElementById("s").style.setProperty("min-width", "120px"),
  (d) => d.getElementById("row").style.setProperty("flex-wrap", "wrap"),
  (d) => d.getElementById("a").style.setProperty("flex-basis", "50%"),
  (d) => d.getElementById("wrap").style.setProperty("width", "500px"),
];
const page = (body) => `<!DOCTYPE html><html><head><style>body{margin:0}</style></head><body>${body}</body></html>`;
function snapshot(doc) {
  return [...doc.body.querySelectorAll("*")].map((e) => {
    const r = e.getBoundingClientRect();
    return [r.x, r.y, r.width, r.height, e.scrollWidth, e.scrollHeight, e.scrollLeft].join(",");
  }).join(";");
}
const start = Number(startArg), end = Math.min(Number(endArg), cases.length);
let diffs = 0;
for (let i = start; i < end; i++) {
  fs.writeFileSync(progress, `${i}\n`);
  const win = new Window({ html: page(cases[i]), layout: true });
  const doc = win.document;
  snapshot(doc);
  for (let step = 0; step < mutations.length; step++) {
    mutations[step](doc);
    const inc = snapshot(doc);
    const fresh = new Window({ html: "<!DOCTYPE html>" + doc.documentElement.outerHTML, layout: true });
    const ref = snapshot(fresh.document);
    fresh.close?.();
    if (inc !== ref) {
      diffs++;
      fs.appendFileSync(progress + ".diff", `${i} ${step}\n`);
      break;
    }
  }
  win.close?.();
}
fs.writeFileSync(progress, `done ${end} diffs ${diffs}\n`);
