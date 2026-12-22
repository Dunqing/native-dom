// mixed.mjs with React's per-node expandos (__reactFiber$<key>, __reactProps$<key>) set after each create.
// usage: node mixed-expando.mjs <dom> <single|mixed> <none|expando>
const [dom, mix, exp] = process.argv.slice(2);
const { Window } = dom === "native-dom" ? await import("@native-dom/runtime")
  : await import("/home/user/native-dom/node_modules/.pnpm/happy-dom@21.0.4/node_modules/happy-dom/lib/index.js");
const window = new Window({ url: "http://localhost/" });
const document = window.document, body = document.body;
const tags = mix === "mixed" ? ["div", "button", "span", "img", "kbd", "input", "canvas", "nav", "ol", "p", "h2", "li", "a", "label", "ul"] : ["div"];
const svg = mix === "mixed" ? ["svg", "path", "g", "circle", "rect"] : [];
const host = body.appendChild(document.createElement("div"));
const key = Math.random().toString(36).slice(2);
const fiberKey = "__reactFiber$" + key, propsKey = "__reactProps$" + key;
const useExp = exp === "expando";
const fiber = {}, props = {};
function mark(el) { if (useExp) { el[fiberKey] = fiber; el[propsKey] = props; } return el; }
function step(i) {
  const root = mark(document.createElement(tags[i % tags.length]));
  root.setAttribute("class", "tlui-button");
  root.setAttribute("data-testid", "x" + (i & 7));
  for (let k = 0; k < 4; k++) {
    const useSvg = svg.length && k === 3;
    const el = mark(useSvg ? document.createElementNS("http://www.w3.org/2000/svg", svg[(i + k) % svg.length]) : document.createElement(tags[(i + k * 3) % tags.length]));
    el.setAttribute("aria-label", "l");
    el.setAttribute("data-state", i & 1 ? "open" : "closed");
    root.appendChild(el);
  }
  host.appendChild(root);
  if (host.childNodes.length > 200) host.removeChild(host.firstChild);
}
for (let r = 0; r < Number(process.env.ROUNDS ?? 6); r++) {
  const n = 5000, t = performance.now();
  for (let i = 0; i < n; i++) step(i);
  if (r === Number(process.env.ROUNDS ?? 6) - 1) console.log(`${dom.padEnd(10)} ${mix.padEnd(7)} ${exp.padEnd(8)} ${(((performance.now() - t) * 1000) / (n * 5)).toFixed(2)} us per element`);
}
process.exit(0);
