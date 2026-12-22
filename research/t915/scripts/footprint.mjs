// RSS and heap of a fresh process before and after loading native-dom's runtime
// and building one Window (what a forks worker's environment setup adds).
const mb = (n) => Math.round(n / 1048576);
const snap = () => { globalThis.gc?.(); const m = process.memoryUsage(); return { rss: mb(m.rss), heap: mb(m.heapUsed) }; };
const a = snap();
const rt = await import(process.argv[2]);
const b = snap();
const w = new rt.Window({ url: "http://localhost/" });
w.document.body.innerHTML = "<div style='color:red'><span>x</span></div>";
w.getComputedStyle(w.document.querySelector("span")).color;
const c = snap();
console.log(JSON.stringify({ start: a, afterImport: b, afterWindow: c }));
