const { Window } = await import(process.argv[2]);
const w = new Window({ html: `<!DOCTYPE html><html><head><style>body{margin:0}</style></head><body><div id=wrap style="width:400px"><div style="display:flex"><div style="width:100px;min-width:0"></div><svg id=s viewBox="0 0 40 20"></svg></div></div></body></html>`, layout: true });
const d = w.document; const r = () => { const b = d.getElementById("s").getBoundingClientRect(); return [b.width, b.height]; };
console.log(r()); d.getElementById("wrap").style.width = "260px"; console.log(r());
