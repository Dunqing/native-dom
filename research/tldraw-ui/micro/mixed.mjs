// createElement / setAttribute / appendChild cost with one tag vs a mix of tags, warm.
const [dom, mix] = process.argv.slice(2);
const { Window } = dom === "native-dom" ? await import("@native-dom/runtime")
  : await import("/home/user/monitor-native-dom/node_modules/happy-dom/lib/index.js");
const window = new Window({ url: "http://localhost/" });
const document = window.document, body = document.body;
const tags = mix === "mixed" ? ["div", "button", "span", "img", "kbd", "input", "canvas", "nav", "ol", "p", "h2", "li", "a", "label", "ul"] : ["div"];
const svg = mix === "mixed" ? ["svg", "path", "g", "circle", "rect"] : [];
const host = body.appendChild(document.createElement("div"));
function step(i) {
  const root = document.createElement(tags[i % tags.length]);
  root.setAttribute("class", "tlui-button");
  root.setAttribute("data-testid", "x" + (i & 7));
  for (let k = 0; k < 4; k++) {
    const useSvg = svg.length && k === 3;
    const el = useSvg ? document.createElementNS("http://www.w3.org/2000/svg", svg[(i + k) % svg.length]) : document.createElement(tags[(i + k * 3) % tags.length]);
    el.setAttribute("aria-label", "l");
    el.setAttribute("data-state", i & 1 ? "open" : "closed");
    root.appendChild(el);
  }
  host.appendChild(root);
  if (host.childNodes.length > 200) host.removeChild(host.firstChild);
}
for (let r = 0; r < 4; r++) {
  const n = 5000, t = performance.now();
  for (let i = 0; i < n; i++) step(i);
  if (r === 3) console.log(`${dom.padEnd(10)} ${mix.padEnd(7)} ${(((performance.now() - t) * 1000) / (n * 5)).toFixed(2)} us per element (create + 2 attrs + append)`);
}
process.exit(0);
