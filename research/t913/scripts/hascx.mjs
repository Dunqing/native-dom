const { Window } = await import(process.argv[2]);
const count = Number(process.argv[3] ?? 25000);
const css = `div, main { color: grey }
main:has(span) .subject { color: red }
main:has(span + span) .subject { color: green }
main:has(span + final) .subject { color: blue }
main:has(nonexistent + span) .subject { color: black }
main:has(span) span { color: black }
main:has(nonexistent) span { color: black }
main:has(div div span) .subject { color: purple }`;
const w = new Window(
  `<!doctype html><style>${css}</style><main><div id=container><span></span></div><div id=subject class=subject></div></main>`
);
const d = w.document,
  container = d.getElementById("container"),
  subject = d.getElementById("subject");
let t = performance.now();
const step = (name) => {
  const c = w.getComputedStyle(subject).color;
  const n = performance.now();
  console.log(name.padEnd(12), (n - t).toFixed(0).padStart(6), "ms", c);
  t = n;
};
step("before");
for (let i = 0; i < count; ++i) container.appendChild(d.createElement("span"));
step("append");
for (let i = 0; i < count - 1; ++i) container.appendChild(d.createElement("span"));
container.appendChild(d.createElement("final"));
step("append2");
const div = d.createElement("div");
for (let i = 0; i < count; ++i) div.appendChild(d.createElement("span"));
container.appendChild(div);
step("appendDiv");
div.remove();
step("removeDiv");
for (let i = 0; i < count; ++i) container.lastChild.remove();
step("remove1by1");
container.replaceChildren();
step("clear");
