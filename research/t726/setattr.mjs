const { Window } = await import("/home/user/native-dom/packages/runtime/dist/index.js");
const w = new Window(); const d = w.document;
let t = performance.now(); const e = d.createElementNS(null, "a");
for (let i = 0; i < 65536; i++) e.setAttribute("a" + i, "1");
console.log("setAttribute x65536", (performance.now() - t).toFixed(0) + "ms");
t = performance.now(); const names = Array.from({length:65536},(_, i)=>({localName:"a"+i, namespace:null}));
let dup = -1; outer: for (let i = 1; i < names.length; i++) for (let j = 0; j < i; j++) if (names[j].localName === names[i].localName && names[j].namespace === names[i].namespace) { dup = i; break outer; }
console.log("n^2 dup check", (performance.now() - t).toFixed(0) + "ms");
