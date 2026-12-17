import { commands, userEvent } from "vitest/browser";
import { it } from "vitest";

const r = (e: Element | null) => { if (!e) return null; const b = e.getBoundingClientRect(); return [b.x, b.y, b.width, b.height].map((v) => Math.round(v * 100) / 100); };
const out: any = {};
it("probe", async () => {
    document.body.style.cssText = "margin:0;font:16px/20px Arial";
    // P1: <col> widths.
    const host = document.createElement("div");
    host.innerHTML = `<table id=ct style="width:400px;border-spacing:0"><colgroup><col style="width:100px"><col style="width:300px"></colgroup><tr><td id=c1>a</td><td id=c2>b</td></tr></table>
      <table id=ct2 style="border-spacing:0"><colgroup><col style="width:150px"><col style="width:50px"></colgroup><tr><td id=c3>aaaa</td><td id=c4>bbbbbbbbbbbbbbbbb</td></tr></table>
      <table id=ct3 style="width:400px;border-spacing:0"><colgroup><col style="width:25%"><col></colgroup><tr><td id=c5>a</td><td id=c6>b</td></tr></table>`;
    document.body.appendChild(host);
    out.cols = ["ct", "c1", "c2", "ct2", "c3", "c4", "ct3", "c5", "c6"].map((id) => `${id}:${r(document.getElementById(id))}`);
    host.remove();
    // P2: pseudo-element used values and hit testing; lh unit.
    const p2 = document.createElement("div");
    p2.innerHTML = `<style>#h::after{content:"x";position:absolute;inset-inline-end:0;top:0.5lh;width:1.2em;height:1.2em;margin-left:2px}#h{position:relative;width:300px;font-size:20px;line-height:30px}
      #h2::after{content:"x";position:absolute;right:0;top:0.65em;width:1.2em;height:1.2em}#h2{position:relative;width:300px;font-size:20px}
      ul{margin:0 0 0 100px;padding:0} #li{position:relative;list-style:none} #li::before{content:"y";position:absolute;left:-30px;top:2px;width:1.2em;height:1.2em}</style>
      <h2 id=h>Head</h2><h2 id=h2>Head</h2><ul><li id=li>item</li></ul>`;
    document.body.appendChild(p2);
    const pick = (id: string, ps: string) => { const s = getComputedStyle(document.getElementById(id)!, ps); return { left: s.left, right: s.right, top: s.top, width: s.width, height: s.height, marginLeft: s.marginLeft }; };
    out.pseudoH = pick("h", "::after"); out.pseudoH2 = pick("h2", "::after"); out.pseudoLi = pick("li", "::before");
    out.lhSupported = CSS.supports("top: 0.5lh");
    const li = document.getElementById("li")!; const lr = li.getBoundingClientRect();
    out.liRect = r(li);
    out.hitLiBefore = document.elementFromPoint(lr.left - 20, lr.top + 8)?.id ?? null;
    p2.remove();
    // P3: caretRangeFromPoint in a contenteditable.
    const p3 = document.createElement("div");
    p3.contentEditable = "true";
    p3.innerHTML = `<p id=pa style="margin:0">Alpha text</p><p id=pb style="margin:0">Beta</p><p id=pc style="margin:0">c1</p>`;
    document.body.appendChild(p3);
    const pts: any = {};
    for (const id of ["pa", "pb", "pc"]) {
        const b = document.getElementById(id)!.getBoundingClientRect();
        for (const [fx, fy] of [[0.1, 0.8], [0.5, 0.5], [0.95, 0.2]]) {
            const x = b.left + b.width * fx, y = b.top + b.height * fy;
            const rg = (document as any).caretRangeFromPoint(x, y);
            pts[`${id}@${fx},${fy}`] = rg ? `${rg.startContainer.nodeName}:${rg.startContainer.textContent?.slice(0, 8)}:${rg.startOffset}` : null;
        }
    }
    out.caret = pts;
    p3.remove();
    // P4: selection drag into a textarea.
    const p4 = document.createElement("div");
    p4.innerHTML = `<p id=src>dragged words</p><textarea id=ta>New note</textarea>`;
    document.body.appendChild(p4);
    const src = document.getElementById("src")!;
    getSelection()!.selectAllChildren(src);
    const events: string[] = [];
    for (const t of ["dragstart", "dragenter", "dragover", "drop", "dragend"]) document.addEventListener(t, (e) => events.push(`${t}@${(e.target as Element).id || (e.target as Node).nodeName}`), true);
    try { await userEvent.dragAndDrop(src, document.getElementById("ta")!); } catch (e) { out.dragError = String(e).slice(0, 200); }
    out.dragEvents = events; out.taValue = (document.getElementById("ta") as HTMLTextAreaElement).value; out.srcText = src.textContent;
    p4.remove();
    await commands.writeFile("./test-output/probe.json", JSON.stringify(out, null, 1));
});
