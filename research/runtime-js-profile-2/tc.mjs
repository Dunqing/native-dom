// textContent= on a new element (React's setInitialProperties) with a MutationObserver
// on the document, as testing-library's waitFor leaves one.
const root = process.argv[2];
const { Window } = await import(`${root}/packages/runtime/dist/index.js`);
const window = new Window({ url: "http://localhost:3000/" });
const { document } = window;
const mo = new window.MutationObserver(() => {});
mo.observe(document.body, { childList: true, subtree: true });
const host = document.createElement("div");
document.body.appendChild(host);
const N = 200000;
function round() {
  const t0 = process.hrtime.bigint();
  for (let i = 0; i < N; i++) {
    const span = document.createElement("span");
    span.textContent = "label " + (i & 7);
    if ((i & 255) === 0) {
      host.textContent = "";
      mo.takeRecords();
    }
    host.appendChild(span);
  }
  return Number(process.hrtime.bigint() - t0) / N;
}
round();
const r = [];
for (let k = 0; k < 5; k++) {
  globalThis.gc?.();
  r.push(round());
}
r.sort((a, b) => a - b);
console.log(
  root.split("/").pop(),
  "ns/op median",
  r[2].toFixed(0),
  "all",
  r.map((x) => x.toFixed(0)).join(" ")
);
window.close();
