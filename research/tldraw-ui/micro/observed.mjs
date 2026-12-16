// setAttribute / appendChild / style cost with and without a Testing Library waitFor-style observer.
const [dom, mode] = process.argv.slice(2);
const { Window } = dom === "native-dom" ? await import("@native-dom/runtime")
  : await import("/home/user/monitor-native-dom/node_modules/happy-dom/lib/index.js");
const window = new Window({ url: "http://localhost/" });
const document = window.document, body = document.body;
const container = body.appendChild(document.createElement("div"));
let records = 0;
if (mode === "observer") new window.MutationObserver((r) => { records += r.length; })
  .observe(container, { subtree: true, childList: true, attributes: true, characterData: true });
const names = ["class", "role", "aria-label", "data-state", "data-testid", "aria-expanded", "tabindex", "title"];
async function phase(label, n, f) {
  for (let r = 0; r < 3; r++) {
    const t = performance.now();
    for (let i = 0; i < n; i++) f(i);
    const us = ((performance.now() - t) * 1000) / n;
    await new Promise((res) => setTimeout(res, 0));
    if (r === 2) console.log(`${dom.padEnd(10)} ${(mode ?? "none").padEnd(9)} ${label.padEnd(36)} ${us.toFixed(2)} us`);
  }
}
const els = Array.from({ length: 256 }, () => container.appendChild(document.createElement("div")));
await phase("setAttribute (connected)", 20000, (i) => els[i & 255].setAttribute(names[i & 7], "v" + (i & 15)));
await phase("style.color= (connected)", 5000, (i) => { els[i & 255].style.color = i & 1 ? "red" : "blue"; });
await phase("create+3 attrs+append (connected)", 5000, (i) => {
  const e = document.createElement("div");
  e.setAttribute("class", "a"); e.setAttribute("role", "b"); e.setAttribute("data-x", "c");
  els[i & 255].appendChild(e);
});
console.log(`records ${records}`);
process.exit(0);
