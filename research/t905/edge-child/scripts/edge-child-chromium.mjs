// RESEARCH t905: runs one mutation script in Chromium (Playwright) and in native-dom, and
// compares every element's computed values after each step.
// usage: node edge-child-chromium.mjs <runtime dist/index.js>
import { createRequire } from "node:module";
const { chromium } = createRequire(import.meta.url)("/opt/node22/lib/node_modules/playwright");
const css = `li:first-child { color: rgb(1, 0, 0) } li:last-child { text-indent: 2px }
  li:only-child { letter-spacing: 3px } .n + .n { margin-left: 4px } .n ~ .m { padding-left: 5px }
  li:nth-child(2) { outline: 1px solid rgb(6, 0, 0) } li:first-child span { border-left: 7px solid }
  ol > :last-child + * { opacity: 0.5 }`;
const html = `<ul id=u><li>1</li><li>2</li><li>3</li></ul><ol id=o><li class=n>1</li><li class=n>2</li><li class=m>3</li></ol>`;
const script = `(() => {
  const props = ["color","text-indent","letter-spacing","margin-left","padding-left","outline-color","border-left-width","opacity"];
  const out = [];
  const snap = (step) => { for (const [i, el] of [...document.querySelectorAll("li, span")].entries()) { const cs = getComputedStyle(el); out.push(step + " #" + i + " " + props.map(p => cs.getPropertyValue(p)).join("|")); } };
  const mk = (cls, text) => { const li = document.createElement("li"); if (cls) li.className = cls; const s = document.createElement("span"); s.textContent = text; li.appendChild(s); return li; };
  const u = document.getElementById("u"), o = document.getElementById("o");
  snap("initial");
  u.appendChild(mk("", "a")); getComputedStyle(u).color; snap("append");
  u.insertBefore(mk("", "b"), u.firstChild); snap("insert first");
  u.removeChild(u.children[2]); snap("remove middle");
  u.removeChild(u.lastElementChild); snap("remove last");
  while (u.children.length > 1) u.removeChild(u.lastElementChild); snap("only child");
  o.insertBefore(mk("n", "c"), o.children[1]); snap("insert middle");
  o.removeChild(o.firstElementChild); snap("remove first");
  o.appendChild(mk("m", "d")); o.appendChild(document.createTextNode("t")); snap("append m and text");
  o.insertBefore(o.lastElementChild, o.firstChild); snap("move last to first");
  return out;
})()`;
const page = `<!doctype html><style>${css}</style>${html}`;
const browser = await chromium.launch();
const p = await browser.newPage();
await p.setContent(page);
const chrome = await p.evaluate(script);
await browser.close();
const { Window: NativeWindow } = await import(process.argv[2]);
const window = new NativeWindow(page);
const native = new Function("document", "getComputedStyle", `return ${script}`)(window.document, (el) => window.getComputedStyle(el));
let diffs = 0;
for (let i = 0; i < Math.max(chrome.length, native.length); i++)
  if (chrome[i] !== native[i]) { diffs++; if (diffs < 10) console.log(`chromium ${chrome[i]}\nnative   ${native[i]}`); }
console.log(`${chrome.length} rows, ${diffs} differ`);
