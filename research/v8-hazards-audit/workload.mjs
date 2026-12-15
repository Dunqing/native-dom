// A React-like DOM workload over the built runtime (packages/runtime/dist), for V8 tracing.
import { Window } from "/home/user/native-dom/packages/runtime/dist/index.js";
const rounds = Number(process.argv[2] ?? 200);
const window = new Window();
const document = window.document;
const MO = window.MutationObserver;
new MO(() => {}).observe(document.body, { childList: true, subtree: true, attributes: true });
let sink = 0;
function round(r) {
  const root = document.createElement("div");
  document.body.appendChild(root);
  for (let i = 0; i < 50; i++) {
    const el = document.createElement(i % 3 ? "div" : "span");
    el.setAttribute("class", "c" + (i % 7));
    el.setAttribute("data-i", String(i));
    el.style.color = i % 2 ? "red" : "blue";
    el.style.setProperty("margin-top", i + "px");
    el.textContent = "t" + i;
    el.addEventListener("click", () => { sink++; });
    root.appendChild(el);
    sink += el.getAttribute("data-i").length;
    sink += el.parentNode === root ? 1 : 0;
    sink += el.className.length;
  }
  for (const c of root.children) sink += c.tagName.length;
  root.childNodes.forEach((n) => { sink += n.nodeType; });
  sink += root.querySelectorAll(".c3").length;
  const ev = new window.MouseEvent("click", { bubbles: true });
  root.firstElementChild.dispatchEvent(ev);
  root.innerHTML = "<p class=x>hi</p><b>yo</b>";
  sink += root.matches("div") ? 1 : 0;
  root.remove();
}
const t0 = performance.now();
for (let r = 0; r < rounds; r++) round(r);
console.error(`rounds ${rounds} ms ${(performance.now() - t0).toFixed(1)} sink ${sink}`);
