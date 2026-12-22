// Warm per-operation cost, one operation kind at a time, after a warmup.
// usage: node per-op.mjs <native-dom|happy-dom> [n]
const dom = process.argv[2];
const n = Number(process.argv[3] ?? 20000);
const { Window } =
  dom === "native-dom"
    ? await import("@native-dom/runtime")
    : await import("/home/user/native-dom/node_modules/.pnpm/happy-dom@21.0.4/node_modules/happy-dom/lib/index.js");
const window = new Window({ url: "http://localhost/" });
const document = window.document;
const body = document.body;

function bench(name, setup, op) {
  if (process.env.ONLY && !new RegExp(process.env.ONLY).test(name)) return;
  for (let round = 0; round < 3; round++) {
    const state = setup();
    const t = performance.now();
    for (let i = 0; i < n; i++) op(state, i);
    const us = ((performance.now() - t) * 1000) / n;
    if (round === 2) console.log(`${dom.padEnd(10)} ${name.padEnd(40)} ${us.toFixed(3)} us`);
  }
}
const detached = () => Array.from({ length: n }, () => document.createElement("div"));
const attached = () => {
  const els = detached();
  for (const e of els) body.appendChild(e);
  return els;
};
bench("createElement div", () => null, () => document.createElement("div"));
bench("createElementNS svg path", () => null, () =>
  document.createElementNS("http://www.w3.org/2000/svg", "path"));
bench("setAttribute (detached, new)", detached, (els, i) => els[i].setAttribute("data-state", "open"));
bench("setAttribute class (detached)", detached, (els, i) => els[i].setAttribute("class", "a b c"));
bench("setAttribute (attached, new)", attached, (els, i) => els[i].setAttribute("data-state", "open"));
bench("setAttribute class (attached)", attached, (els, i) => els[i].setAttribute("class", "a b c"));
bench("getAttribute (attached)", attached, (els, i) => els[i].getAttribute("class"));
bench("style.color= (detached)", detached, (els, i) => {
  els[i].style.color = "red";
});
bench("style.color= (attached)", attached, (els, i) => {
  els[i].style.color = "red";
});
bench("style.transform= (attached)", attached, (els, i) => {
  els[i].style.transform = `translate(${i}px, 2px)`;
});
bench("style.mask= (attached)", attached, (els, i) => {
  els[i].style.mask = "url(#a) center 100% / 100% no-repeat";
});
bench("style.color='' (attached, set)", () => {
  const els = attached();
  for (const e of els) e.style.color = "red";
  return els;
}, (els, i) => {
  els[i].style.color = "";
});
bench("appendChild bare div to body", detached, (els, i) => body.appendChild(els[i]));
bench("appendChild div w/ 4 attrs to body", () => {
  const els = detached();
  for (const e of els) for (const a of ["class", "role", "aria-label", "data-x"]) e.setAttribute(a, "v");
  return els;
}, (els, i) => body.appendChild(els[i]));
bench("appendChild div w/ style to body", () => {
  const els = detached();
  for (const e of els) e.style.color = "red";
  return els;
}, (els, i) => body.appendChild(els[i]));
bench("removeChild from body", attached, (els, i) => body.removeChild(els[i]));
bench("compareDocumentPosition", attached, (els, i) => els[i].compareDocumentPosition(els[(i * 7) % n]));
process.exit(0);
