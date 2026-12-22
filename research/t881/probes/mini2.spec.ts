import { commands } from "vitest/browser";
import { it } from "vitest";
const rr = (e: Element) => { const b = e.getBoundingClientRect(); return [b.x, b.y, b.width, b.height].map((v) => Math.round(v * 100) / 100).join(","); };
const out: any = {};
const frame = () => new Promise((r) => requestAnimationFrame(() => r(null)));
it("probe", async () => {
    document.body.style.cssText = "margin:0";
    const st = document.createElement("style");
    st.textContent = "@keyframes fi { from { opacity: 0 } } .a { animation: fi 100ms ease-out; } .hid { display: none; }";
    document.head.append(st);
    const el = document.createElement("div"); el.className = "a"; el.textContent = "x"; document.body.append(el);
    const first = el.getAnimations(); out.n0 = first.length;
    if (first[0]) await first[0].finished;
    out.n1 = el.getAnimations().length;
    el.classList.add("hid"); await frame(); out.nHidden = el.getAnimations().length;
    el.classList.remove("hid"); out.nShownSync = el.getAnimations().length; await frame(); out.nShownFrame = el.getAnimations().length;
    // hidden attribute route, and display none on an ancestor
    const wrap = document.createElement("div"); const inner = document.createElement("div"); inner.className = "a"; wrap.append(inner); document.body.append(wrap);
    const a2 = inner.getAnimations(); if (a2[0]) await a2[0].finished;
    wrap.style.display = "none"; await frame(); wrap.style.display = ""; out.nAncestorShown = inner.getAnimations().length;
    // animation-name toggled none -> fi
    const e3 = document.createElement("div"); e3.className = "a"; document.body.append(e3); const a3 = e3.getAnimations(); if (a3[0]) await a3[0].finished;
    e3.style.animationName = "none"; await frame(); e3.style.animationName = ""; out.nRenamed = e3.getAnimations().length;
    // table in a flex scroller
    const t = document.createElement("div");
    t.innerHTML = `<div id=fx style="display:flex;width:300px;overflow-x:scroll"><table id=ft style="border-collapse:collapse"><tr><td id=fd style="overflow-wrap:break-word">${"x".repeat(100)}</td></tr></table></div>
      <div id=fx2 style="display:flex;width:300px"><table id=ft2><tr><td>${"x".repeat(100)}</td></tr></table></div>
      <div id=fx3 style="display:flex;width:300px"><div id=fdiv style="overflow-wrap:break-word">${"x".repeat(100)}</div></div>
      <div id=fx4 style="display:flex;width:300px"><table id=ft4 style="width:100%"><tr><td>${"x".repeat(100)}</td></tr></table></div>`;
    document.body.append(t);
    for (const id of ["fx", "ft", "fd", "ft2", "fdiv", "ft4"]) out["flex_" + id] = rr(document.getElementById(id)!);
    out.fxScroll = document.getElementById("fx")!.scrollWidth;
    t.remove();
    await commands.writeFile("./test-output/probe.json", JSON.stringify(out));
});
