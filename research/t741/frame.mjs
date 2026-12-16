// Frame cost with browser mode's resting mouse: a one-element style change per frame.
// usage: node frame.mjs <runtime dist index.js> [pointer=1|0] [n=2000] [frames=40] [kind=color|width]
import { performance } from "node:perf_hooks";
const [, , dist, pointerArg = "1", nArg = "2000", framesArg = "40", kind = "width", layoutKind = "block"] = process.argv;
const { Window } = await import(dist);
const window = new Window({ width: 800, height: 600, layout: true });
const doc = window.document;
let html = "";
for (let i = 0; i < Number(nArg); i++) html += `<div class=c${i % 7}><span>item ${i}</span></div>`;
doc.head.innerHTML = layoutKind === "flex" ? "<style>body{display:flex;flex-wrap:wrap} .on{padding:3px}</style>" : layoutKind === "grid" ? "<style>body{display:grid;grid-template-columns:repeat(10,1fr)} .on{padding:3px}</style>" : "<style>.on{padding:3px}</style>";
doc.body.innerHTML = html;
doc.documentElement.getBoundingClientRect();
const hook = window[Symbol.for("nativeDom.userInput")].bind(window);
let updates = 0, changed = 0;
if (pointerArg === "1") hook({ type: "stationaryPointer", update: (c) => { updates++; if (c) { changed++; doc.elementFromPoint(50, 50); } return null; } });
const target = doc.body.children[1000];
const frame = () => new Promise((r) => window.requestAnimationFrame(() => r()));
await frame(); await frame();
const times = [];
for (let i = 0; i < Number(framesArg); i++) {
  if (kind === "width") target.style.width = (i % 2 ? 100 : 200) + "px";
  else if (kind === "class") target.classList.toggle("on");
  else if (kind === "text") target.firstChild.textContent = "item " + i;
  else if (kind === "insert") { if (i % 2) target.nextSibling.remove(); else target.after(doc.createElement("p")); }
  else if (kind === "color") target.style.color = i % 2 ? "red" : "blue";
  const t = performance.now();
  await frame();
  times.push(performance.now() - t);
}
times.sort((a, b) => a - b);
console.log(JSON.stringify({ pointer: pointerArg, kind, median: +times[times.length >> 1].toFixed(2), updates, changed }));
window.close?.();
process.exit(0);
