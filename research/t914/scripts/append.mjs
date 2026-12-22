// Appends N rows to a container, reading one row's computed style after each append
// (a flush per insert, as a test that renders and asserts does).
// usage: node append.mjs <runtime dist index.js> <rule: first|none|later|nthlast> [N]
const [runtime, rule = "first", n = "1000"] = process.argv.slice(2);
const { Window } = await import(runtime);
const rules = {
  none: "",
  first: ".row:first-child { border-top-width: 1px }",
  later: ".row + .row { border-top-width: 1px }",
  nthlast: ".row:nth-last-child(1) { border-top-width: 1px }",
  nth2: ".row:nth-last-child(2) { border-top-width: 1px }",
  deschas: ".row:first-child { border-top-width: 1px } .row:has(b) { margin: 1px }",
  sibhas: ".row:first-child { border-top-width: 1px } .row:has(~ .row.on) { margin: 1px }",
  empty: ".row:empty { border-top-width: 1px } #c:empty { color: blue }"
};
const css = `.row { padding: 1px; display: flex } .row span { margin: 1px } .row b { color: red } ${rules[rule]}`;
const N = Number(n);
function run() {
  const w = new Window(
    `<!doctype html><html><head><style>${css}</style></head><body><div id=c></div></body></html>`
  );
  const d = w.document,
    c = d.getElementById("c");
  const t0 = performance.now();
  for (let i = 0; i < N; i++) {
    const row = d.createElement("div");
    row.className = "row";
    for (let j = 0; j < 3; j++) {
      const s = d.createElement("span");
      s.appendChild(d.createElement("b"));
      row.appendChild(s);
    }
    c.appendChild(row);
    w.getComputedStyle(row).paddingTop;
  }
  const ms = performance.now() - t0;
  w.close?.();
  return ms;
}
run(); // warmup
const times = [];
for (let r = 0; r < 3; r++) times.push(run());
times.sort((a, b) => a - b);
console.log(JSON.stringify({ rule, n: N, ms: times[1] }));
