const { Window } = await import("@native-dom/runtime");
const window = new Window({ url: "http://localhost/" });
const document = window.document;
const native = document._native;
const counts = {};
const proto = Object.getPrototypeOf(native);
for (const k of Object.getOwnPropertyNames(proto)) {
  if (typeof proto[k] !== "function" || k === "constructor") continue;
  const f = proto[k];
  native[k] = function (...a) { counts[k] = (counts[k] ?? 0) + 1; return f.apply(this, a); };
}
const root = document.body.appendChild(document.createElement("div"));
const b = root.appendChild(document.createElement("button"));
b.setAttribute("class", "c"); b.setAttribute("type", "button");
b.click();
for (const k in counts) delete counts[k];
for (let i = 0; i < 100; i++) b.click();
console.log(Object.entries(counts).map(([k, v]) => `${k}=${v / 100}`).join(" "));
process.exit(0);
