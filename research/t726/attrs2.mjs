const { Window } = await import("/home/user/native-dom/packages/runtime/dist/index.js");
const w = new Window();
const n = +process.argv[2];
const s = `<a ${Array.from({length:n},(_, i)=>`a${i}="1"`).join(" ")}/>`;
const t = performance.now(); const d = new w.DOMParser().parseFromString(s, "application/xml");
console.log(n, "parse", (performance.now()-t).toFixed(0)+"ms", d.documentElement.getAttribute("a"+(n-1)));
