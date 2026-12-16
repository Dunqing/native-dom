const { chromium } = require('playwright');
const cases = {
  attrs: n => `<a ${Array.from({length:n},(_, i)=>`a${i}="1"`).join(" ")}/>`,
  attrs1: n => `<a ${Array.from({length:n},(_, i)=>`a${i}="1"`).join(" ")} a0="2"/>`,
  longname: n => `<${"a".repeat(n)}/>`,
  cjkname: n => `<${"中".repeat(n)}/>`,
  slash: n => `<!DOCTYPE a [<!ENTITY e "${"/x".repeat(n)}"><!ENTITY f "${"&e;".repeat(9)}">]><a>${"&f;".repeat(10)}</a>`,
  attrent: n => `<!DOCTYPE a [<!ENTITY e "${"x".repeat(1e6)}">]><a b="${"&e;".repeat(n)}"/>`,
  pi: n => `<a><?${"p".repeat(n)} x?></a>`,
  attrname: n => `<a ${"b".repeat(n)}="1"/>`,
  entname: n => `<!DOCTYPE a [<!ENTITY ${"e".repeat(n)} "x">]><a/>`,
  dtname: n => `<!DOCTYPE ${"d".repeat(n)}><a/>`,
};
(async () => { const b = await chromium.launch(); const p = await b.newPage();
for (const arg of process.argv.slice(2)) {
  const [k, n] = arg.split("=");
  const r = await p.evaluate(([src, n]) => { const f = eval(src); const s = f(n); const t=performance.now(); const d=new DOMParser().parseFromString(s,"application/xml");
    const root = d.documentElement;
    return (performance.now()-t).toFixed(0)+"ms "+root.nodeName.slice(0,10)+" attrs="+root.attributes.length+" len="+root.textContent.length+" "+(d.querySelector("parsererror")?.textContent.slice(0,160)??""); }, [cases[k].toString(), +n]).catch(e=>"err "+e.message.slice(0,100));
  console.log(k, n, r);
} await b.close(); })();
