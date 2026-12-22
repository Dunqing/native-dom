const { Window } = await import("@native-dom/runtime");
const window = new Window({ url: "http://localhost/" });
const document = window.document, body = document.body;
const attrs = Number(process.argv[2] ?? 0);
const n = 20000;
for (let r = 0; r < 40; r++) {
  const els = Array.from({ length: n }, () => document.createElement("div"));
  for (const e of els) for (let a = 0; a < attrs; a++) e.setAttribute(["class", "role", "aria-label", "data-x"][a], "v");
  const t = performance.now();
  for (let i = 0; i < n; i++) body.appendChild(els[i]);
  if (r % 10 === 9) console.log(attrs, (((performance.now() - t) * 1000) / n).toFixed(3), "us");
  body.textContent = "";
  await new Promise((res) => setTimeout(res, 0));
}
process.exit(0);
