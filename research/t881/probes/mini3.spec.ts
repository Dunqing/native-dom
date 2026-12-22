import { commands } from "vitest/browser";
import { it } from "vitest";
const rr = (e: Element) => { const b = e.getBoundingClientRect(); return [b.x, b.y, b.width, b.height].map((v) => Math.round(v * 100) / 100).join(","); };
const out: any = {};
it("probe", async () => {
    document.body.style.cssText = "margin:0;font:13px Arial";
    const h = document.createElement("div");
    const icon = `<svg viewBox="0 0 20 20"><path d="M0 0h20v20H0z"/></svg>`;
    h.innerHTML = `<div id=abs style="position:absolute;top:0;left:0"><button id=b1>${icon}<span>Label text</span></button></div>
      <div style="position:absolute;top:300px;left:0"><button id=b2>${icon}</button></div>
      <div style="width:400px;position:absolute;top:600px"><button id=b3 style="display:inline-block">${icon}<span>Lbl</span></button><span id=s4 style="display:inline-block">${icon}</span><div id=b5 style="display:flex">${icon}</div></div>`;
    document.body.append(h);
    for (const id of ["abs", "b1", "b2", "b3", "s4", "b5"]) out[id] = rr(document.getElementById(id)!);
    out.svg1 = rr(document.querySelector("#b1 svg")!); out.svg2 = rr(document.querySelector("#b2 svg")!); out.svg3 = rr(document.querySelector("#b3 svg")!); out.svg4 = rr(document.querySelector("#s4 svg")!); out.svg5 = rr(document.querySelector("#b5 svg")!);
    h.remove();
    const f = document.createElement("div");
    f.innerHTML = `<div id=col style="display:flex;flex-direction:column;height:300px"><div id=it style="flex:1 0 60px;min-height:min-content;overflow:auto;display:flex;flex-direction:column"><div style="height:100px"></div></div><div id=it2 style="flex:1 0 60px"></div></div>
      <div id=col2 style="display:flex;flex-direction:column"><div id=it3 style="flex:1 0 60px;min-height:min-content;overflow:auto"><div style="height:100px"></div></div></div>`;
    document.body.append(f);
    for (const id of ["col", "it", "it2", "col2", "it3"]) out["mc_" + id] = rr(document.getElementById(id)!);
    out.mc_minH = getComputedStyle(document.getElementById("it3")!).minHeight;
    f.remove();
    await commands.writeFile("./test-output/probe.json", JSON.stringify(out));
});
