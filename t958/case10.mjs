const { Window } = await import(process.argv[2]);
const item = "<div id=a style='width:100px;min-width:0'></div>", svg = "<svg id=s viewBox='0 0 40 20'></svg>";
for (const h of [
  `<div style='display:flex;flex-direction:column'><div style='display:flex'>${item}${svg}</div></div>`,
  `<div style='display:flex;flex-direction:column;align-items:flex-start'><div style='display:flex;width:400px'>${item}${svg}</div></div>`,
  `<div style='display:flex;flex-direction:column'><div style='display:flex;height:160px'>${item}${svg}</div></div>`,
]) {
  const w = new Window({ html: `<!DOCTYPE html><html><head><style>body{margin:0}</style></head><body><div id=wrap style="width:400px">${h}</div></body></html>`, layout: true });
  const d = w.document, r = (id) => { const b = d.getElementById(id).getBoundingClientRect(); return [b.width, b.height]; };
  console.log(JSON.stringify([r("a"), r("s")]));
}
