const { Window } = await import("@native-dom/runtime");
const window = new Window({ url: "http://localhost/" });
const document = window.document;
const root = document.body.appendChild(document.createElement("div"));
let hits = 0;
root.addEventListener("click", () => hits++);
const buttons = Array.from({ length: 64 }, (_, i) => { const b = root.appendChild(document.createElement("button")); b.setAttribute("class", "c" + i); b.setAttribute("type", "button"); return b; });
const n = Number(process.argv[2] ?? 100000);
for (let r = 0; r < 1; r++) {
  const t = performance.now();
  for (let i = 0; i < n; i++) buttons[i & 63].click();
  console.log("click", (((performance.now() - t) * 1e6) / n).toFixed(0), "ns");
}
process.exit(0);
