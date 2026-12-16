import { Window } from "/home/user/native-dom/packages/runtime/dist/index.js";
const N = +process.argv[2] || 5000;
const mode = process.argv[3] || "pending";
function run() {
  const window = new Window({ url: "http://localhost:3000/" });
  const document = window.document;
  document.head.innerHTML = "<style>.x{color:red}</style>";
  const root = document.createElement("div");
  document.body.appendChild(root);
  window.getComputedStyle(root).color;
  const els = [];
  const t0 = performance.now();
  for (let i = 0; i < N; i++) {
    const el = document.createElement("div");
    if (mode === "pending" || mode === "pending-noflush") {
      el.style.position = "absolute";
      el.style.transform = `translate(${i}px, 2px)`;
      el.style.width = "10px";
      el.style.setProperty("--x", String(i));
      root.appendChild(el);
    } else if (mode === "setonly") {
      el.style.position = "absolute";
      el.style.transform = `translate(${i}px, 2px)`;
      el.style.width = "10px";
      el.style.setProperty("--x", String(i));
    } else if (mode === "csstext") {
      el.style.position = "absolute";
      el.style.transform = `translate(${i}px, 2px)`;
      el.style.width = "10px";
      el.style.setProperty("--x", String(i));
      el.style.cssText.length;
    } else if (mode === "parse") {
      el.style.cssText = `position: absolute; transform: translate(${i}px, 2px); width: 10px; --x: ${i};`;
    } else if (mode === "empty") {
    } else if (mode === "plain") {
      root.appendChild(el);
    } else if (mode === "attr") {
      el.setAttribute("style", `position: absolute; transform: translate(${i}px, 2px); width: 10px; --x: ${i};`);
      root.appendChild(el);
    } else {
      root.appendChild(el);
      el.style.position = "absolute";
      el.style.transform = `translate(${i}px, 2px)`;
      el.style.width = "10px";
      el.style.setProperty("--x", String(i));
    }
    els.push(el);
  }
  const t1 = performance.now();
  if (mode !== "pending-noflush" && mode !== "parse" && mode !== "empty" && mode !== "setonly" && mode !== "csstext") window.getComputedStyle(els[N - 1]).width;
  const t2 = performance.now();
  window.close?.();
  return [t1 - t0, t2 - t1];
}
for (let r = 0; r < 12; r++) {
  const [a, b] = run();
  if (r >= 1) console.log(mode, "insert", a.toFixed(1), "flush", b.toFixed(1), "us/el total", (((a + b) * 1000) / N).toFixed(2));
}
