// node doc.mjs <runtime dir> -- per-call cost of detached document creation
import { createRequire } from "node:module";
const rtdir = process.argv[2] || "/home/user/native-dom/packages/runtime";
const { Window } = await import(rtdir + "/dist/index.js");
const win = new Window(); const doc = win.document;
const svg = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 20 20"><path d="M10 2a8 8 0 1 0 0 16 8 8 0 0 0 0-16z"/><path d="M5 9h10v2H5z"/></svg>';
const cases = {
  createHTMLDocument: () => doc.implementation.createHTMLDocument(""),
  parseSvg: () => new win.DOMParser().parseFromString(svg, "image/svg+xml").querySelector("svg"),
  parseHtml: () => new win.DOMParser().parseFromString("<p>a <b>b</b></p>", "text/html").body,
  createElementDiv: () => doc.createElement("div"),
};
const only = process.argv[3];
for (let round = 0; round < 3; round++) for (const [name, fn] of Object.entries(cases)) {
  if (only && name !== only) continue;
  const n = name === "createElementDiv" ? 200000 : 5000; for (let i = 0; i < n / 10; i++) fn();
  const t = process.hrtime.bigint(); for (let i = 0; i < n; i++) fn(); const dt = Number(process.hrtime.bigint() - t) / n;
  if (round === 2 || process.env.ALL) console.log(name.padEnd(20), (dt / 1000).toFixed(2), "us");
}
// clone-based alternative
const tmpl = new win.DOMParser().parseFromString(svg, "image/svg+xml");
const big = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 20 20">' + Array.from({length: 20}, (_, i) => `<path fill="#${i}${i}${i}" d="M${i} 2a8 8 0 1 0 0 16 8 8 0 0 0 0-16z" opacity=".5"/>`).join("") + '<g><rect x="1" y="2" width="3" height="4"/></g></svg>';
const tmplBig = new win.DOMParser().parseFromString(big, "image/svg+xml");
const c2 = {
  parseSvgBig: () => new win.DOMParser().parseFromString(big, "image/svg+xml").querySelector("svg"),
  emptyXmlDoc: () => new win.DOMParser().parseFromString("<a/>", "image/svg+xml"),
  importSmall: () => { const d = doc.implementation.createDocument(null, null, null); d.appendChild(d.importNode(tmpl.documentElement, true)); return d.querySelector("svg"); },
  importBig: () => { const d = doc.implementation.createDocument(null, null, null); d.appendChild(d.importNode(tmplBig.documentElement, true)); return d.querySelector("svg"); },
};
for (let round = 0; round < 3; round++) for (const [name, fn] of Object.entries(c2)) {
  const n = 3000; for (let i = 0; i < 300; i++) fn();
  const t = process.hrtime.bigint(); for (let i = 0; i < n; i++) fn(); const dt = Number(process.hrtime.bigint() - t) / n;
  if (round === 2) console.log(name.padEnd(20), (dt / 1000).toFixed(2), "us");
}
