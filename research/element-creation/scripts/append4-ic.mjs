// Fixed work for instruction counting: N rounds of create + 4 attrs + append, then clear.
const { Window } = await import("@native-dom/runtime");
const window = new Window({ url: "http://localhost/" });
const document = window.document, body = document.body;
const names = ["class", "role", "aria-label", "data-x"];
const host = body.appendChild(document.createElement("div"));
const n = Number(process.argv[2] ?? 20000);
for (let i = 0; i < n; i++) {
  const e = document.createElement("div");
  for (const a of names) e.setAttribute(a, "v");
  host.appendChild(e);
  if ((i & 255) === 255) host.textContent = "";
}
console.log("done");
process.exit(0);
