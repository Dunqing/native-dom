const { Window } = await import("/home/user/native-dom/packages/runtime/dist/index.js");
const w = new Window();
const cases = {
  attrs: n => `<a ${Array.from({length:n},(_, i)=>`a${i}="1"`).join(" ")}/>`,
  longname: n => `<${"a".repeat(n)}/>`,
  cjkname: n => `<${"中".repeat(n)}/>`,
  slash: n => `<!DOCTYPE a [<!ENTITY e "${"/x".repeat(n)}"><!ENTITY f "${"&e;".repeat(9)}">]><a>${"&f;".repeat(10)}</a>`,
  attrent: n => `<!DOCTYPE a [<!ENTITY e "${"x".repeat(1e6)}">]><a b="${"&e;".repeat(n)}"/>`,
};
for (const arg of process.argv.slice(2)) {
  const [k, n] = arg.split("="); const s = cases[k](+n);
  const t = performance.now(); let r;
  try { const d = new w.DOMParser().parseFromString(s, "application/xml");
    r = d.documentElement.nodeName.slice(0,10) + " attrs=" + d.documentElement.attributes.length + " len=" + d.documentElement.textContent.length + " " + (d.querySelector("parsererror")?.textContent.slice(0,140) ?? ""); }
  catch (e) { r = "throw " + e.message; }
  console.log(k, n, (performance.now()-t).toFixed(0)+"ms", r, "rss", (process.memoryUsage().rss/2**20|0)+"MB");
}
