import "../theme/table_scroll.css";
import "../theme/table_sticky_header.css";
import editorStylesheetUrl from "ckeditor5/ckeditor5.css?url";
import { commands } from "vitest/browser";
import { it } from "vitest";

const r = (e: Element | null) => { const b = e!.getBoundingClientRect(); return [b.x, b.y, b.width, b.height].map((v) => Math.round(v * 100) / 100); };
it("probe", async () => {
    const link = document.createElement("link");
    link.rel = "stylesheet"; link.href = editorStylesheetUrl;
    await new Promise((res) => { link.onload = res; document.head.appendChild(link); });
    const scroller = document.createElement("div");
    scroller.style.cssText = "position:fixed;top:0;left:0;height:200px;width:400px;overflow:auto;";
    scroller.innerHTML = `<div class="ck-content"><div style="height:100px"></div><figure class="table"><table><thead><tr><th>a</th><th>b</th></tr></thead><tbody><tr><td>1</td><td>2</td></tr><tr><td>3</td><td>4</td></tr></tbody></table><figcaption>Caption</figcaption></figure><div style="height:400px"></div></div>`;
    document.body.appendChild(scroller);
    await new Promise((res) => requestAnimationFrame(res));
    const cap = scroller.querySelector("figcaption")!;
    const out: any = {
        supportsViewTimeline: CSS.supports("view-timeline-name: --a"),
        supportsAnimationTimeline: CSS.supports("animation-timeline: scroll()"),
        capDisplay: getComputedStyle(cap).display, capSide: getComputedStyle(cap).captionSide,
        figureDisplay: getComputedStyle(scroller.querySelector("figure")!).display,
        figure: r(scroller.querySelector("figure")), caption: r(cap), table: r(scroller.querySelector("table")), thead: r(scroller.querySelector("thead")),
        theadAnim: getComputedStyle(scroller.querySelector("thead")!).animationName,
    };
    // A bare caption-side test outside CKEditor's styles.
    const t = document.createElement("div");
    t.innerHTML = `<table style="border-spacing:0"><caption style="caption-side:top">Top cap</caption><tr><td>x</td></tr></table><table style="border-spacing:0"><caption style="caption-side:bottom">Bottom</caption><tr><td>y</td></tr></table><div style="display:table"><div style="display:table-caption">C</div><div style="display:table-row"><div style="display:table-cell">z</div></div></div>`;
    document.body.appendChild(t);
    out.bare = [...t.querySelectorAll("table,caption,td,div")].map((e) => `${e.localName}:${r(e).join(",")}`);
    await commands.writeFile("./test-output/probe.json", JSON.stringify(out, null, 1));
});
