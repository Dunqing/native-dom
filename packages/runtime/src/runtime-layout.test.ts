import { createRequire } from "node:module";
import { describe, expect, it } from "vite-plus/test";
import { HTMLElement, Window } from "./index.js";

// These run only when the native binding is built with the `layout` cargo feature.
const { NativeDocument } = createRequire(import.meta.url)("@native-dom/native-core") as {
  NativeDocument: { prototype: Record<string, unknown> };
};
const hasLayout = typeof NativeDocument.prototype.layoutBox === "function";

function page(css: string, html: string): Window {
  const window = new Window({ width: 800, height: 600 });
  window.document.head.innerHTML = `<style>${css}</style>`;
  window.document.body.innerHTML = html;
  return window;
}

describe.skipIf(!hasLayout)("native layout", () => {
  it("lays out blocks, flex items and absolute boxes", () => {
    const window = page(
      "body { margin: 0 } .cb { position: relative; margin: 20px; width: 300px; height: 100px; border: 2px solid; }",
      `<div class=cb><div id=row style="display: flex; gap: 10px"><div id=a style="flex: 1; height: 10px"></div><div id=b style="width: 100px"></div></div>` +
        `<div id=abs style="position: absolute; right: 0; bottom: 0; width: 30px; height: 20px"></div></div>`
    );
    const rect = (id: string) =>
      window.document.getElementById(id)!.getBoundingClientRect().toJSON();
    expect(rect("a")).toMatchObject({ x: 22, y: 22, width: 190, height: 10 });
    expect(rect("b")).toMatchObject({ x: 222, width: 100, height: 10 });
    expect(rect("abs")).toMatchObject({ x: 292, y: 102, width: 30, height: 20 });
    const abs = window.document.getElementById("abs") as HTMLElement;
    expect(abs.offsetParent).toBe(window.document.querySelector(".cb"));
    expect([abs.offsetLeft, abs.offsetTop, abs.offsetWidth, abs.offsetHeight]).toEqual([
      270, 80, 30, 20
    ]);
    const cb = window.document.querySelector(".cb") as HTMLElement;
    expect([cb.clientWidth, cb.clientHeight, cb.clientLeft, cb.offsetWidth]).toEqual([
      300, 100, 2, 304
    ]);
  });

  it("follows mutations and style changes", () => {
    const window = page(
      "body { margin: 0 } .wide { width: 50px }",
      `<div id=box style="height: 5px"></div>`
    );
    const box = window.document.getElementById("box") as HTMLElement;
    expect(box.offsetWidth).toBe(800);
    box.className = "wide";
    expect(box.offsetWidth).toBe(50);
    box.style.display = "none";
    expect(box.getClientRects()).toHaveLength(0);
    expect(box.getBoundingClientRect().width).toBe(0);
    expect(box.offsetParent).toBe(null);
  });

  it("breaks text into lines and reports inline fragments", () => {
    const window = page(
      "body { margin: 0; font: 16px Arial }",
      `<div id=box style="width: 100px">one <span id=s>two three four</span></div>`
    );
    const span = window.document.getElementById("s")!;
    const rects = span.getClientRects();
    expect(rects.length).toBeGreaterThan(1);
    expect(rects[0].height).toBe(17);
    expect(window.document.getElementById("box")!.getBoundingClientRect().height).toBe(36);
    expect(span.clientWidth).toBe(0);
  });

  it("scrolls only scroll containers, within their overflow", () => {
    const window = page(
      "body { margin: 0 }",
      `<div id=s style="height: 100px; overflow: auto"><div id=c style="height: 300px"></div></div><div id=v></div>`
    );
    const scroller = window.document.getElementById("s")!;
    expect(scroller.scrollHeight).toBe(300);
    scroller.scrollTop = 1000;
    expect(scroller.scrollTop).toBe(200);
    expect(window.document.getElementById("c")!.getBoundingClientRect().y).toBe(-200);
    const visible = window.document.getElementById("v")!;
    visible.scrollTop = 10;
    expect(visible.scrollTop).toBe(0);
    window.scrollTo(0, 50);
    expect(window.scrollY).toBe(0);
  });

  it("applies transforms to client rects only", () => {
    const window = page(
      "body { margin: 0 }",
      `<div id=t style="width: 100px; height: 50px; transform: translate(10px, 20px) scale(2)"></div>`
    );
    const t = window.document.getElementById("t") as HTMLElement;
    expect(t.getBoundingClientRect().toJSON()).toMatchObject({
      x: -40,
      y: -5,
      width: 200,
      height: 100
    });
    expect([t.offsetLeft, t.offsetTop, t.offsetWidth]).toEqual([0, 0, 100]);
  });
});
