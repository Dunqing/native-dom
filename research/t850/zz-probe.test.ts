import { it } from "vite-plus/test";
import { Window } from "./index.js";

const svg = (w: number | null, h: number | null, extra = "") =>
  `data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg'${w === null ? "" : ` width='${w}'`}${h === null ? "" : ` height='${h}'`} ${extra}/%3E`;
const png = "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==";

it("probe", async () => {
  const w = new Window({ width: 800, height: 600, layout: true });
  const d = w.document;
  d.body.innerHTML = `
<div style="display:flex;width:20px"><img id=flexShrink src="${svg(40, 40)}"></div>
<div style="display:flex;width:200px;height:100px"><img id=flexStretch src="${svg(40, 20)}"></div>
<div style="display:grid;width:200px"><img id=grid src="${svg(40, 20)}"></div>
<div style="width:200px"><img id=pct style="width:50%" src="${svg(40, 20)}"></div>
<div style="width:20px"><img id=maxw style="max-width:100%" src="${svg(40, 20)}"></div>
<img id=minw style="min-width:80px" src="${svg(40, 20)}">
<img id=h10 style="height:10px" src="${svg(40, 20)}">
<img id=viewBoxOnly src="${svg(null, null, "viewBox='0 0 40 20'")}">
<img id=widthOnly src="${svg(40, null)}">
<img id=png src="${png}">
<img id=density srcset="${svg(40, 20)} 2x">
<img id=attrs width=100 height=100 src="${svg(40, 20)}">
<img id=attrW width=80 src="${svg(40, 20)}">
<img id=broken src="data:image/png;base64,AAAA">
<img id=hidden style="display:none" src="${svg(40, 20)}">
<input id=inputImage type=image src="${svg(40, 20)}">
<span style="display:inline-flex"><img id=noload></span>
`;
  const ids = [...d.querySelectorAll("[id]")].map((e) => e.id);
  await Promise.all(
    [...d.querySelectorAll("img")].map((i) => (i as any).decode().catch(() => {}))
  );
  await new Promise((r) => setTimeout(r, 20));
  const out: Record<string, unknown> = {};
  const size = (e: Element) => {
    const r = e.getBoundingClientRect();
    return [r.width, r.height];
  };
  for (const id of ids) out[id] = size(d.getElementById(id)!);
  // show the hidden one
  (d.getElementById("hidden") as HTMLElement).style.display = "";
  out.hiddenShown = size(d.getElementById("hidden")!);
  // remove and re-insert
  const pct = d.getElementById("pct")!;
  const parent = pct.parentNode!;
  pct.remove();
  parent.appendChild(pct);
  out.reinserted = size(pct);
  // clone
  const clone = d.getElementById("minw")!.cloneNode(true) as Element;
  clone.id = "clone";
  d.body.appendChild(clone);
  out.cloneImmediate = size(clone);
  await (clone as any).decode().catch(() => {});
  out.cloneDecoded = size(clone);
  // adopt into another layout window
  const w2 = new Window({ width: 800, height: 600, layout: true });
  const moved = d.getElementById("h10")!;
  w2.document.body.appendChild(w2.document.adoptNode(moved));
  out.adoptedImmediate = size(moved);
  await (moved as any).decode().catch(() => {});
  out.adoptedDecoded = size(moved);
  // created via createElement
  const created = d.createElement("img");
  created.src = svg(30, 30);
  d.body.appendChild(created);
  await (created as any).decode();
  out.created = size(created);
  // src to broken after loaded
  created.src = "data:image/png;base64,AAAA";
  await (created as any).decode().catch(() => {});
  out.createdBroken = size(created);
  (await import("node:fs")).writeFileSync(process.env.PROBE_OUT!, JSON.stringify(out));
  w.close();
  w2.close();
});
