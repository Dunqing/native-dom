// Do nodes of one class share a hidden class whichever way they are made? (--allow-natives-syntax)
import { Window } from "/home/user/native-dom/packages/runtime/dist/index.js";
const w = new Window(); const d = w.document;
const a = d.createElement("div");
const host = d.createElement("section"); host.innerHTML = "<div></div><div id=x class=y></div>";
const b = host.firstChild, b2 = host.lastChild;
const c = a.cloneNode(true);
const e = d.createElementNS("http://www.w3.org/1999/xhtml", "div");
const f = d.createElement("div"); f.setAttribute("class", "q"); d.body.appendChild(f); f.style.color = "red";
const g = d.createElement("div"); g.addEventListener("click", () => {});
const h = d.createElement("div"); void h.childNodes; void h.classList; void h.dataset;
const s = d.createElement("span");
const pairs = { parsed: b, parsedAttrs: b2, cloned: c, createElementNS: e, withAttrStyle: f, withListener: g, afterChildNodesClassListDataset: h, spanVsDiv: s };
for (const [k, v] of Object.entries(pairs)) console.log(k.padEnd(34), "same map as createElement('div'):", %HaveSameMap(a, v));
console.log("own keys of a div:", Reflect.ownKeys(a).map(String));
console.log("div map dictionary?", %HasFastProperties(a) ? "fast" : "dictionary");
const t = d.createTextNode("x"); console.log("text fast?", %HasFastProperties(t));
