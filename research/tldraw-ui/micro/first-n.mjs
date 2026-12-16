// Cost of the first N calls of one operation in a fresh process (cold JIT), against the next N
// (warm). usage: node first-n.mjs <native-dom|happy-dom> <op> <N>
const [dom, op, nArg] = process.argv.slice(2);
const n = Number(nArg);
const { Window } =
  dom === "native-dom"
    ? await import("@native-dom/runtime")
    : await import("/home/user/monitor-native-dom/node_modules/happy-dom/lib/index.js");
const window = new Window({ url: "http://localhost/" });
const document = window.document;
const body = document.body;
const names = ["class", "role", "aria-label", "data-state", "data-testid", "aria-expanded", "tabindex", "title"];
const ops = {
  createElement: () => () => document.createElement("div"),
  setAttribute: () => {
    const els = Array.from({ length: 64 }, () => body.appendChild(document.createElement("div")));
    return (i) => els[i & 63].setAttribute(names[i & 7], "v" + (i & 15));
  },
  styleSet: () => {
    const els = Array.from({ length: 64 }, () => body.appendChild(document.createElement("div")));
    return (i) => {
      els[i & 63].style.color = i & 1 ? "red" : "blue";
    };
  },
  appendWithAttrs: () => (i) => {
    const e = document.createElement("div");
    e.setAttribute("class", "a");
    e.setAttribute("role", "b");
    e.setAttribute("data-x", "c");
    body.appendChild(e);
    if (i & 1) body.removeChild(e);
  }
};
const f = ops[op]();
const run = () => {
  const t = performance.now();
  for (let i = 0; i < n; i++) f(i);
  return ((performance.now() - t) * 1000) / n;
};
const cold = run();
run();
const warm = run();
console.log(`${dom.padEnd(10)} ${op.padEnd(16)} n=${n} first ${cold.toFixed(2)} us/call, warm ${warm.toFixed(2)} us/call (x${(cold / warm).toFixed(1)})`);
process.exit(0);
