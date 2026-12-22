import { commands } from "vitest/browser";
import { it } from "vitest";
const rr = (e: Element) => { const b = e.getBoundingClientRect(); return [b.x, b.y, b.width, b.height].map((v) => Math.round(v * 100) / 100).join(","); };
const out: any = {};
it("probe", async () => {
    document.body.style.cssText = "margin:0";
    const h = document.createElement("div");
    h.innerHTML = `<span id=wj style="font:16px monospace">\u2060\u2060\u2060\u2060\u2060\u2060\u2060</span><br><span id=zw style="font:16px monospace">\u200b\u200b\u200b</span><br><span id=wjs style="font:16px Arial">\u2060\u2060\u2060\u2060\u2060\u2060\u2060</span><br><span id=bom style="font:16px monospace">\ufeffx</span>`;
    document.body.append(h);
    for (const id of ["wj", "zw", "wjs", "bom"]) out["width_" + id] = rr(document.getElementById(id)!);
    h.remove();
    // details toggle on setAttribute / removeAttribute / toggleAttribute
    const d = document.createElement("details"); d.innerHTML = "<summary>s</summary>x"; document.body.append(d);
    const events: string[] = [];
    d.addEventListener("toggle", (e: any) => events.push(`${e.constructor.name}:${e.oldState}->${e.newState}`));
    d.setAttribute("open", ""); await new Promise((r) => setTimeout(r, 50)); events.push("|after setAttribute");
    d.removeAttribute("open"); await new Promise((r) => setTimeout(r, 50)); events.push("|after removeAttribute");
    d.toggleAttribute("open"); await new Promise((r) => setTimeout(r, 50)); events.push("|after toggleAttribute");
    d.open = false; await new Promise((r) => setTimeout(r, 50)); events.push("|after open=false");
    out.toggleEvents = events.join(" ");
    d.remove();
    // rtl table cell order
    const t = document.createElement("div");
    t.innerHTML = `<div dir=rtl lang=ar><table style="border-collapse:collapse"><tr><td id=t0>a</td><td id=t1>bbbbbbbb</td><td id=t2>c</td></tr></table></div><table style="direction:rtl"><tr><td id=u0>a</td><td id=u1>bb</td></tr></table>`;
    document.body.append(t);
    for (const id of ["t0", "t1", "t2", "u0", "u1"]) out["rtl_" + id] = rr(document.getElementById(id)!);
    t.remove();
    await commands.writeFile("./test-output/probe.json", JSON.stringify(out));
});
