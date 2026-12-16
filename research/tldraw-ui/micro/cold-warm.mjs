// Cold vs warm per-operation cost of a React-like render step in a fresh process.
// usage: node cold-warm.mjs <native-dom|happy-dom> [batches] [perBatch]
// Each batch builds `perBatch` subtrees of 4 elements off-document (createElement, setAttribute x4,
// style.color/transform/mask, textContent), attaches them to body, then removes them.
// Prints the microseconds per element for each batch: batch 0 is the cold start.
const dom = process.argv[2];
const batches = Number(process.argv[3] ?? 12);
const perBatch = Number(process.argv[4] ?? 250);
let window;
if (dom === "native-dom") {
  const { Window } = await import("@native-dom/runtime");
  window = new Window({ url: "http://localhost/" });
} else {
  const { Window } = await import("/home/user/monitor-native-dom/node_modules/happy-dom/lib/index.js");
  window = new Window({ url: "http://localhost/" });
}
const document = window.document;
const tags = ["div", "span", "button", "svg"];
function render(i) {
  const root = document.createElement("div");
  root.setAttribute("class", "tlui-button tlui-button__menu");
  root.setAttribute("data-testid", `item.${i}`);
  for (let k = 0; k < 3; k++) {
    const tag = tags[(i + k) % tags.length];
    const el = tag === "svg" ? document.createElementNS("http://www.w3.org/2000/svg", "svg") : document.createElement(tag);
    el.setAttribute("class", `tlui-icon c${k}`);
    el.setAttribute("aria-label", `label ${i}`);
    el.setAttribute("data-state", i % 2 ? "open" : "closed");
    el.setAttribute("role", "menuitem");
    el.style.color = "var(--color-text)";
    el.style.transform = `translate(${i}px, ${k}px)`;
    el.style.mask = `url(#icon-${k}) center 100% / 100% no-repeat`;
    if (tag === "span") el.textContent = `Item ${i}`;
    root.appendChild(el);
  }
  return root;
}
const out = [];
let n = 0;
for (let b = 0; b < batches; b++) {
  const t = performance.now();
  const roots = [];
  for (let i = 0; i < perBatch; i++) {
    const r = render(n++);
    document.body.appendChild(r);
    roots.push(r);
  }
  for (const r of roots) document.body.removeChild(r);
  out.push(((performance.now() - t) * 1000) / (perBatch * 4));
}
console.log(dom, out.map((x) => x.toFixed(2)).join(" "));
window.close?.();
process.exit(0);
