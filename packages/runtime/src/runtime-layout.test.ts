import { describe, expect, it } from "vite-plus/test";
import {
  type DOMRect,
  HTMLElement,
  HTMLStyleElement,
  HTMLTextAreaElement,
  type Node,
  type ShadowRoot,
  Window
} from "./index.js";

function page(css: string, html: string): Window {
  const window = new Window({ width: 800, height: 600, layout: true });
  window.document.head.innerHTML = `<style>${css}</style>`;
  window.document.body.innerHTML = html;
  return window;
}

describe("the layout option", () => {
  it("lays out only windows that opt in, and their frames", () => {
    const html = `<div id=box style="height: 10px"></div><iframe></iframe>`;
    const off = new Window({ width: 800, height: 600 });
    off.document.body.innerHTML = html;
    const on = page("", html);
    const box = (window: Window) => window.document.getElementById("box") as HTMLElement;
    // Without it, geometry is zero, as in jsdom (docs/design/architecture.md), with no hits.
    expect([box(off).offsetWidth, box(off).offsetHeight]).toEqual([0, 0]);
    expect(off.document.elementFromPoint(20, 12)).toBe(null);
    off.document.body.scrollTop = 30;
    expect(off.document.body.scrollTop).toBe(30);
    expect([box(on).offsetWidth, box(on).offsetHeight]).toEqual([784, 10]);
    expect(on.document.elementFromPoint(20, 12)).toBe(box(on));
    on.document.body.scrollTop = 30;
    expect(on.document.body.scrollTop).toBe(0);
    const frame = (window: Window) =>
      (window.document.querySelector("iframe") as unknown as { contentWindow: Window })
        .contentWindow;
    // With layout, a frame's viewport is the iframe's content box: 300x150 by default.
    for (const [window, width] of [
      [off, 0],
      [on, 300 - 16]
    ] as const) {
      const document = frame(window).document;
      document.body.innerHTML = "<p id=p>x</p>";
      expect((document.getElementById("p") as HTMLElement).offsetWidth).toBe(width);
    }
    const iframe = on.document.querySelector("iframe") as unknown as HTMLElement;
    iframe.style.width = "500px";
    expect(frame(on).innerWidth).toBe(500);
    expect(frame(off).innerWidth).toBe(1024);
  });
});

describe("native layout", () => {
  it("computes container lengths per axis and follows moves between containers", () => {
    const window = page(
      `#outer { container-type: size; width: 400px; height: 300px }
       #inner { container-type: inline-size; width: 220px; height: 120px;
                padding: 10px; border: 4px solid }
       #inner.table { display: table }
       #inner.table > div { display: table-row }
       #inner.table > div > div { display: table-cell }
       #child { width: 100cqw; height: 100cqh; margin-left: 100cqi; margin-top: 100cqb;
                padding-left: 100cqmin; padding-top: 100cqmax }`,
      "<div id=outer><div id=inner><div><div><div id=child></div></div></div></div></div>"
    );
    const { document } = window;
    const inner = document.getElementById("inner") as HTMLElement;
    const child = document.getElementById("child") as HTMLElement;
    const lengths = () => {
      const style = window.getComputedStyle(child);
      return ["width", "height", "margin-left", "margin-top", "padding-left", "padding-top"].map(
        (name) => parseFloat(style.getPropertyValue(name))
      );
    };
    expect(lengths()).toEqual([220, 300, 220, 300, 220, 300]);
    inner.style.width = "320px";
    expect(lengths()).toEqual([320, 300, 320, 300, 300, 320]);
    inner.style.setProperty("writing-mode", "vertical-rl");
    expect(lengths()).toEqual([400, 120, 120, 400, 120, 400]);
    child.style.setProperty("writing-mode", "horizontal-tb");
    expect(lengths()).toEqual([400, 120, 400, 120, 120, 400]);
    inner.className = "table";
    expect(lengths()).toEqual([400, 300, 400, 300, 300, 400]);
    inner.className = "";
    expect(lengths()).toEqual([400, 120, 400, 120, 120, 400]);
    document.getElementById("outer")!.append(child);
    expect(lengths()).toEqual([400, 300, 400, 300, 300, 400]);
    document.body.append(child);
    expect(lengths()).toEqual([800, 600, 800, 600, 600, 800]);
  });

  it("starts transitions from a rendered container length, never its provisional fallback", () => {
    const window = page(
      "#rail { container-type: inline-size; width: 300px } #thumb { margin-left: 10cqw; transition: margin-left 10s linear }",
      "<div id=rail><div id=thumb></div></div>"
    );
    const rail = window.document.getElementById("rail") as HTMLElement;
    const thumb = window.document.getElementById("thumb") as HTMLElement;
    const margin = () => window.getComputedStyle(thumb).getPropertyValue("margin-left");
    expect(margin()).toBe("30px");
    expect(thumb.getAnimations()).toHaveLength(0);
    rail.style.width = "500px";
    expect(margin()).toBe("30px");
    expect(thumb.getAnimations()).toHaveLength(1);
    window.close();
  });

  it("keeps table geometry and intrinsic control sizes under container-type", () => {
    const window = page(
      "#table { display: table } #row { display: table-row } #cell { display: table-cell; width: 50px; height: 50px }",
      "<div id=table><div id=row><div id=cell>Hello</div></div></div><input><textarea></textarea><select><option>test</option></select><input type=range><input type=file>"
    );
    const children = Array.from(window.document.body.children) as HTMLElement[];
    const sizes = (type: string) => {
      for (const child of children) child.style.setProperty("container-type", type);
      return children.map((child) => [child.offsetWidth, child.offsetHeight]);
    };
    const initial = sizes("normal");
    expect(initial[0]).toEqual([50, 50]);
    expect(sizes("inline-size")).toEqual(initial);
    expect(sizes("size")).toEqual([
      ...initial.slice(0, 3),
      [22, initial[3]![1]],
      [initial[4]![0], 0],
      [initial[5]![0], 0]
    ]);
  });

  it("refreshes the block axis through an unchanged inline-size container", () => {
    const window = page(
      `#outer, #middle { container-type: size; height: 600px }
       #middle { height: 400px }
       #inner { container-type: inline-size }
       #leaf { padding-right: 10cqb }`,
      "<div id=outer><div id=middle><div id=inner><div id=leaf></div></div></div></div>"
    );
    const middle = window.document.getElementById("middle") as HTMLElement;
    const leaf = window.document.getElementById("leaf")!;
    const padding = () => window.getComputedStyle(leaf).getPropertyValue("padding-right");
    expect(padding()).toBe("40px");
    middle.style.setProperty("container-type", "normal");
    expect(padding()).toBe("60px");
    middle.style.removeProperty("container-type");
    expect(padding()).toBe("40px");
  });

  it("sizes an auto-height size container independently of its children", () => {
    const window = page(
      "#outer { container-type: size } #child { width: 100cqh; height: calc(100px + 1000cqh) }",
      "<div id=outer><div id=child></div></div>"
    );
    const child = window.document.getElementById("child")!;
    expect(window.getComputedStyle(child).width).toBe("0px");
    expect(child.getBoundingClientRect().height).toBe(100);
  });

  it("settles nested container sizes in the same style read", () => {
    const window = page(
      `#outer { width: 400px; container-type: size }
       section { width: calc(100cqw - 10px); container-type: inline-size }
       #leaf { width: 100cqw }`,
      `<div id=outer>${"<section>".repeat(12)}<div id=leaf></div>${"</section>".repeat(12)}</div>`
    );
    const leaf = window.document.getElementById("leaf")!;
    expect(window.getComputedStyle(leaf).width).toBe("280px");
    (window.document.getElementById("outer") as HTMLElement).style.width = "500px";
    expect(leaf.getBoundingClientRect().width).toBe(380);
  });

  it("resolves substituted container lengths against the content box before transforms", () => {
    const window = page(
      `#rail { container-type: inline-size; width: 220px; transform: translateX(10px) }
       #thumb { width: 20px; height: 20px; --ratio: 75;
                transform: translate(calc(var(--ratio) * (1cqw - 1%)), -50%) }`,
      "<div id=rail><div id=thumb></div></div>"
    );
    const rail = window.document.getElementById("rail") as HTMLElement;
    const thumb = window.document.getElementById("thumb")!;
    expect(window.CSS.supports("width", "1cqw")).toBe(true);
    const offset = () => thumb.getBoundingClientRect().left - rail.getBoundingClientRect().left;
    expect(offset()).toBe(150);
    rail.style.width = "320px";
    expect(window.getComputedStyle(thumb).transform).toBe("matrix(1, 0, 0, 1, 225, -10)");
    expect(offset()).toBe(225);
  });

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

  // Chromium 158 lays out `flow-start` and `flow-end` as `flex-start` and `flex-end` in every
  // alignment property; the reversed flex containers put `flex-start` at the far edge, so
  // they tell it from `start`. The numbers are Chromium 158's, item 20x10 in a 200x100 box.
  it("lays out flow-start and flow-end as flex-start and flex-end", () => {
    const grid = "display: grid; grid-template: 100px / 200px";
    const tracks = "display: grid; grid-template: 10px / 20px";
    const cases: [box: string, property: string, start: number[], end: number[]][] = [
      ["display: flex", "justify-content", [0, 0], [180, 0]],
      ["display: flex; flex-direction: row-reverse", "justify-content", [180, 0], [0, 0]],
      ["display: flex", "align-items", [0, 0], [0, 90]],
      ["display: flex; flex-wrap: wrap-reverse", "align-items", [0, 90], [0, 0]],
      ["display: flex; flex-wrap: wrap-reverse", "align-self", [0, 90], [0, 0]],
      ["display: flex; flex-wrap: wrap", "align-content", [0, 0], [0, 90]],
      ["display: flex; flex-wrap: wrap-reverse", "align-content", [0, 90], [0, 0]],
      [grid, "justify-items", [0, 0], [180, 0]],
      [`${grid}; justify-items: center`, "justify-self", [0, 0], [180, 0]],
      [grid, "align-items", [0, 0], [0, 90]],
      [`${grid}; align-items: center`, "align-self", [0, 0], [0, 90]],
      [grid, "place-items", [0, 0], [180, 90]],
      [tracks, "justify-content", [0, 0], [180, 0]],
      [tracks, "align-content", [0, 0], [0, 90]]
    ];
    const window = page(
      ".box { position: absolute; left: 0; top: 0; width: 200px; height: 100px }",
      ""
    );
    const { document } = window;
    for (const [box, property, start, end] of cases) {
      for (const [edge, expected] of [
        ["start", start],
        ["end", end]
      ] as const) {
        for (const overflow of ["", "safe ", "unsafe "]) {
          for (const keyword of ["flex", "flow"]) {
            const value = `${overflow}${keyword}-${edge}`;
            const target = property.endsWith("-self") ? "item" : "box";
            document.body.innerHTML =
              `<div class=box style="${box}${target === "box" ? `; ${property}: ${value}` : ""}">` +
              `<div style="width: 20px; height: 10px${target === "item" ? `; ${property}: ${value}` : ""}"></div></div>`;
            const rect = document.querySelector(".box > div")!.getBoundingClientRect();
            expect([rect.left, rect.top], `${box}; ${property}: ${value}`).toEqual(expected);
          }
        }
      }
    }
    window.close();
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

  it("keeps the layout across child-list changes in detached trees", () => {
    const window = page(
      "body { margin: 0 } p { margin: 0; height: 10px }",
      `<div id=box style="height: 5px"></div><div id=last><p></p></div>`
    );
    const document = window.document;
    const box = document.getElementById("box") as HTMLElement;
    const last = document.getElementById("last") as HTMLElement;
    const layouts = () =>
      (document._native as unknown as { layoutStats(): number[] }).layoutStats()[0];
    expect(box.offsetTop).toBe(0);
    const before = layouts();
    // Child lists change in trees outside the document: one never inserted, one removed.
    const detached = document.createElement("div");
    const kept = last.firstElementChild as HTMLElement;
    last.remove();
    expect([last.offsetHeight, box.offsetTop]).toEqual([0, 0]);
    const removed = layouts();
    expect(removed).toBeGreaterThan(before);
    for (let i = 0; i < 3; i++) {
      detached.appendChild(document.createElement("p"));
      kept.append(document.createElement("p"));
      last.append(document.createElement("p"));
      expect(box.getBoundingClientRect().top).toBe(0);
    }
    expect(layouts()).toBe(removed);
    // Inserting the trees lays out what they hold now.
    document.body.append(detached, last);
    expect([detached.offsetHeight, last.offsetTop, last.offsetHeight]).toEqual([30, 35, 40]);
    expect(kept.offsetHeight).toBe(10);
    expect(layouts()).toBeGreaterThan(removed);
  });

  it("keeps each element's box apart from the next read's", () => {
    const window = page(
      "body { margin: 0 }",
      `<div id=a style="width: 10px; height: 1px"></div><div id=b style="width: 20px; height: 2px"></div>`
    );
    const a = window.document.getElementById("a") as HTMLElement;
    const b = window.document.getElementById("b") as HTMLElement;
    expect([a.offsetWidth, b.offsetWidth, a.offsetHeight, b.offsetTop]).toEqual([10, 20, 1, 1]);
    a.style.width = "30px";
    expect([b.offsetWidth, a.offsetWidth, b.offsetWidth]).toEqual([20, 30, 20]);
  });

  it("stops rendering a closed window's document, which stays usable", () => {
    const window = page(
      "body { margin: 0 } #box { width: 50px; color: red }",
      `<div id=box></div>`
    );
    const box = window.document.getElementById("box") as HTMLElement;
    expect(box.offsetWidth).toBe(50);
    expect(window.getComputedStyle(box).color).toBe("rgb(255, 0, 0)");
    window.close();
    expect(box.offsetWidth).toBe(0);
    window.document.head.append(window.document.createElement("style"));
    const p = window.document.createElement("p");
    box.append(p);
    expect([p.tagName, p.parentNode]).toEqual(["P", box]);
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

describe("text control content", () => {
  // Values checked against Chromium.
  it("lays a text control's value out as its scrollable content", () => {
    const window = page(
      "body { margin: 0 } textarea, input { font: 16px Arial; line-height: 20px; padding: 2px; border: 1px solid; overflow: hidden }",
      `<textarea id=t rows=1 style="width: 100px"></textarea><input id=i style="width: 50px" value="a long value that overflows"><textarea id=u rows=1>\nx\ny</textarea>`
    );
    const { document } = window;
    const textarea = document.getElementById("t") as unknown as {
      value: string;
      scrollHeight: number;
      clientHeight: number;
    };
    expect([textarea.scrollHeight, textarea.clientHeight]).toEqual([24, 24]);
    textarea.value = "a\nb\nc";
    expect(textarea.scrollHeight).toBe(64);
    // Lines break between words, and inside words wider than the line.
    textarea.value = "one two three four five six seven";
    expect(textarea.scrollHeight).toBe(64);
    textarea.value = "abcdefghijklmnopqrstuvwxyzabcdefghij";
    expect(textarea.scrollHeight).toBe(64);
    textarea.value = "a\n";
    expect(textarea.scrollHeight).toBe(44);
    const input = document.getElementById("i")!;
    expect([input.scrollWidth, input.clientWidth]).toEqual([193, 54]);
    // The parser drops the newline right after <textarea>.
    expect(document.getElementById("u")!.scrollHeight).toBe(44);
  });

  it("gives a list box's options rows, and a drop-down's options no boxes", () => {
    const window = page(
      "body { margin: 8px }",
      `<select id=list size=2><option id=a>Apple</option><option id=b>Banana</option><option id=c>Cherry</option></select><select id=menu><option id=d>Apple</option></select>`
    );
    const { document } = window;
    const option = (id: string) => document.getElementById(id) as HTMLElement;
    const rects = (id: string) =>
      [...option(id).getClientRects()].map((r) => [r.x, r.y, Math.round(r.width), r.height]);
    // Chromium 158: one 17px row per option across the select's content box.
    expect(option("a").checkVisibility()).toBe(true);
    expect(rects("a")).toEqual([[9, 9, 50, 17]]);
    expect(rects("c")).toEqual([[9, 43, 50, 17]]);
    expect(option("d").checkVisibility()).toBe(false);
    expect(rects("d")).toEqual([]);
    expect(document.elementFromPoint(12, 30)).toBe(option("b"));
    // The rows scroll with the select, which can scroll its third row into view.
    const list = option("list");
    expect([list.scrollHeight, list.clientHeight]).toEqual([51, 34]);
    list.scrollTop = 100;
    expect(list.scrollTop).toBe(17);
    expect(rects("c")).toEqual([[9, 26, 50, 17]]);
    expect(document.elementFromPoint(12, 30)).toBe(option("c"));
  });

  it("sizes text controls without a width from the font's average character width", () => {
    const window = page(
      "body { margin: 0 } input, textarea { padding: 0; border: 0 }",
      `<input id=a style="font: 16px Arial"><input id=b size=5 style="font: 16px Arial">` +
        `<input id=c style="font: bold 13.333px Arial"><input id=d style="font: 16px 'Courier New'">` +
        `<input id=e style="font: 16px 'Times New Roman'"><input id=f>` +
        `<textarea id=g style="font: 16px Arial"></textarea>` +
        `<textarea id=h style="font: 16px Arial; overflow: hidden"></textarea>`
    );
    const width = (id: string) => window.document.getElementById(id)!.getBoundingClientRect().width;
    expect(["a", "b", "c", "d", "e", "f", "g", "h"].map(width)).toEqual([
      207, 68, 179, 210, 200, 177, 201, 186
    ]);
  });
});

describe("scroll offsets", () => {
  // Values checked against Chromium, which keeps whole CSS pixels at any devicePixelRatio.
  it("rounds scroll offsets to whole pixels", () => {
    const window = page(
      "body { margin: 0 }",
      `<div id=c style="height: 200px; overflow: auto"><div style="height: 3500px"></div></div>`
    );
    window.devicePixelRatio = 2;
    const c = window.document.getElementById("c")!;
    const offsets: number[] = [];
    for (const value of [10.5, 10.4, 11.5]) {
      c.scrollTop = value;
      offsets.push(c.scrollTop);
    }
    c.scrollTo(0, 20.5);
    offsets.push(c.scrollTop);
    c.scrollBy(0, 0.3);
    offsets.push(c.scrollTop);
    expect(offsets).toEqual([11, 10, 12, 21, 21]);
  });
});

describe("getComputedStyle", () => {
  // Values checked against Chromium, which truncates them to 1/64 px.
  it("resolves width, height, margins and padding to used values", () => {
    const window = page(
      "body { margin: 8px }",
      `<div id=p style="display: flex; height: 200px; width: 50%">` +
        `<div id=c style="margin: 10px 10% auto auto; padding: 5%"></div></div>` +
        `<div id=b style="box-sizing: border-box; padding: 3px; border: 2px solid; height: 20px"></div>` +
        `<span id=s>x</span><div id=n style="display: none; width: 50%"></div>`
    );
    const style = (id: string) => window.getComputedStyle(window.document.getElementById(id)!);
    const c = style("c");
    expect([style("p").width, style("p").height]).toEqual(["392px", "200px"]);
    const used = ["width", "margin-right", "margin-top", "padding-left"];
    expect(used.map((name) => c.getPropertyValue(name))).toEqual([
      "0px",
      "39.1875px",
      "10px",
      "19.5938px"
    ]);
    expect([style("b").width, style("b").height]).toEqual(["784px", "20px"]);
    // Inline boxes and elements without a box keep their computed values.
    expect([style("s").width, style("n").width]).toEqual(["auto", "50%"]);
  });

  it("keeps fixed-length margins and padding at their computed values", () => {
    const window = page(
      "",
      `<div id=d style="padding-right: 14.4px; margin-left: 3.3px; width: 10.3px"></div>`
    );
    const style = window.getComputedStyle(window.document.getElementById("d")!);
    // Chromium rounds only the laid-out width to layout units here.
    expect(
      ["padding-right", "margin-left", "width"].map((name) => style.getPropertyValue(name))
    ).toEqual(["14.4px", "3.3px", "10.2969px"]);
  });

  it("resolves shorthands, logical properties and origins from used values", () => {
    const window = page(
      "body { margin: 8px }",
      `<div id=c style="width: 300px; height: 40px; padding: 10px; margin: 0 auto; transform-origin: 25% 0; perspective-origin: 50% 50%"></div>` +
        `<div id=p style="padding: 5%"></div>` +
        `<div id=e style="width: 300px; height: 40px; transform-origin: 0.00001% 50%"></div>` +
        `<div id=v style="writing-mode: vertical-rl; width: 50px; height: 100px; margin-block: 10%"></div>` +
        `<div id=i style="position: relative; inset: 10px auto auto 1px; height: 20px"></div>` +
        `<span id=s style="margin: 0 auto">x</span>`
    );
    const style = (id: string) => window.getComputedStyle(window.document.getElementById(id)!);
    const read = (id: string, names: string[]) =>
      names.map((name) => style(id).getPropertyValue(name));
    expect(
      read("c", [
        "margin",
        "margin-inline",
        "margin-inline-start",
        "inline-size",
        "block-size",
        "transform-origin",
        "perspective-origin"
      ])
    ).toEqual(["0px 232px", "232px", "232px", "300px", "40px", "80px 0px", "160px 30px"]);
    // A percentage Chromium writes with an exponent (`1e-05%`) still resolves.
    expect(read("e", ["transform-origin"])).toEqual(["3e-05px 20px"]);
    expect(read("p", ["padding", "padding-block", "padding-inline-end"])).toEqual([
      "39.1875px",
      "39.1875px",
      "39.1875px"
    ]);
    // Vertical: the inline axis is vertical, and the block axis runs right to left.
    expect(read("v", ["inline-size", "block-size", "margin-block", "margin-left"])).toEqual([
      "100px",
      "50px",
      "78.3906px",
      "78.3906px"
    ]);
    expect(read("i", ["inset", "inset-block"])).toEqual(["10px -1px -10px 1px", "10px -10px"]);
    // An inline box keeps its computed values.
    expect(read("s", ["margin"])).toEqual(["0px auto"]);
  });
});

describe("size containment", () => {
  // Values checked against Chromium.
  it("sizes a contained box as if it had no content", () => {
    const window = page(
      "body { margin: 0 } .track { display: flex; width: max-content } .track > b { display: block; flex: none; width: 100px; height: 20px }",
      `<div style="display: flex; width: 600px"><div style="width: 200px">s</div>` +
        `<div id=g style="flex-grow: 1"><div style="contain: inline-size; width: 100%">` +
        `<div class=track><b></b><b></b><b></b><b></b><b></b><b></b><b></b><b></b></div></div></div></div>` +
        `<div id=i style="display: inline-block"><div style="contain: inline-size; padding: 5px; border: 2px solid">long text here</div></div>` +
        `<div id=s style="display: inline-block"><div style="contain: size; padding: 5px">x<br>y</div></div>` +
        `<div id=f style="display: inline-block"><div style="contain: size; width: 50px; height: 30px">x</div></div>`
    );
    const size = (id: string) => {
      const rect = window.document.getElementById(id)!.getBoundingClientRect();
      return [rect.width, rect.height];
    };
    expect(["g", "i", "s", "f"].map(size)).toEqual([
      [400, 20],
      [14, 68],
      [10, 10],
      [50, 30]
    ]);
  });
});

describe("sticky positioning", () => {
  // Values checked against Chromium.
  it("keeps sticky boxes inside their scrollport and containing block", () => {
    const window = page(
      "body { margin: 0 }",
      `<div id=sc style="height: 200px; overflow: auto"><div style="height: 100px"></div>` +
        `<div id=s1 style="position: sticky; top: 10px; height: 20px"></div><div style="height: 1000px"></div></div>` +
        `<div style="height: 300px"><div id=s2 style="position: sticky; top: 0; height: 30px"></div></div>` +
        `<div style="height: 150px"><div style="height: 120px"></div>` +
        `<div id=s3 style="position: sticky; bottom: 5px; height: 20px; margin-bottom: 3px"></div></div>` +
        `<div style="height: 3000px"></div>`
    );
    const { document } = window;
    const top = (id: string) => document.getElementById(id)!.getBoundingClientRect().top;
    const scroller = document.getElementById("sc")!;
    expect([top("s1"), top("s2"), top("s3")]).toEqual([100, 200, 575]);
    scroller.scrollTop = 150;
    expect(top("s1")).toBe(10);
    scroller.scrollTop = 900;
    expect(top("s1")).toBe(10);
    window.scrollTo(0, 250);
    expect([top("s1"), top("s2"), top("s3")]).toEqual([-240, 0, 370]);
    window.scrollTo(0, 450);
    expect([top("s2"), top("s3")]).toEqual([0, 170]);
    expect(document.elementFromPoint(5, 5)?.id).toBe("s2");
  });
});

describe("intersection observers", () => {
  // Checked against Chromium: the root element's overflow applies to the viewport.
  it("does not clip to the root element when its overflow scrolls the viewport", async () => {
    const window = page(
      "html { overflow-y: auto; height: 100% } body { margin: 0 }",
      `<div style="height: 900px"></div><div id=t style="height: 20px"></div><div style="height: 3000px"></div>`
    );
    window.scrollTo(0, 890);
    const target = window.document.getElementById("t")!;
    const entry = await new Promise<{ isIntersecting: boolean; intersectionRatio: number }>(
      (resolve) => {
        const observer = new window.IntersectionObserver((entries) => {
          observer.disconnect();
          resolve(entries[0]);
        });
        observer.observe(target);
      }
    );
    expect([entry.isIntersecting, entry.intersectionRatio]).toEqual([true, 1]);
  });
});

describe("table cells", () => {
  // Values checked against Chromium.
  it("take a cell's height as its border-box height, but no less than its content", () => {
    const window = page(
      "body { margin: 0 } table { border-collapse: collapse } td { padding: 4px 16px; border-bottom: 1px solid }",
      `<table><tr><td style="height: 40px">a</td></tr><tr><td style="height: 40px; box-sizing: border-box">a</td></tr>` +
        `<tr><td>plain</td></tr><tr style="height: 30px"><td>a</td></tr><tr><td style="height: 10px; padding: 10px">a</td></tr></table>`
    );
    const rows = [...window.document.querySelectorAll("tr")].map(
      (row) => row.getBoundingClientRect().height
    );
    expect(rows).toEqual([40, 40, 27, 30, 39]);
  });

  it("keep a fixed table's column width when narrower than their borders", () => {
    const window = page(
      "body { margin: 0 }",
      `<table style="table-layout: fixed; width: 4px; border-spacing: 0"><tr>` +
        `<td id=a style="border: 5px solid; padding: 0">a</td></tr></table>`
    );
    const cell = window.document.getElementById("a")!;
    expect([cell.getBoundingClientRect().width, cell.clientWidth]).toEqual([4, 0]);
  });
});

describe("calc() lengths", () => {
  // Values checked against Chromium, which truncates them to 1/64 px.
  it("resolve to layout units, so widths that add up to their line fit on it", () => {
    const window = page(
      "body { margin: 0 }",
      `<div style="display: flex; flex-wrap: wrap; column-gap: 8px; width: 500px">` +
        `<div id=a style="flex: 0 0 calc(33.3333% - 5.33333px)"></div>` +
        `<div id=b style="flex: 0 0 calc(66.6667% - 2.66667px)"></div></div>`
    );
    const rect = (id: string) => window.document.getElementById(id)!.getBoundingClientRect();
    expect([rect("a").width, rect("b").x, rect("b").y, rect("b").width]).toEqual([
      161.328125, 169.328125, 0, 330.65625
    ]);
  });
});

describe("field-sizing: content", () => {
  // Values checked against Chromium (widths within its glyph rounding).
  it("sizes text controls to their value or placeholder", async () => {
    const window = page(
      "body { margin: 0 } .c { field-sizing: content; font: 16px Arial; padding: 0; border: 0; line-height: 20px }",
      `<input id=i1 class=c value="hi"><input id=i2 class=c><input id=i3 class=c placeholder="hi">` +
        `<textarea id=t1 class=c style="width: 200px">one\ntwo\nthree</textarea>` +
        `<textarea id=t2 class=c style="width: 100px">a long line that wraps around</textarea>` +
        `<textarea id=t3 class=c rows=4 style="width: 200px"></textarea>` +
        `<textarea id=t4 class=c style="width: 200px; min-height: 60px; max-height: 80px">1\n2\n3\n4\n5</textarea>`
    );
    const { document } = window;
    const size = (id: string) => {
      const rect = document.getElementById(id)!.getBoundingClientRect();
      return [rect.width, rect.height];
    };
    expect(["i1", "i2", "i3", "t1", "t2", "t3", "t4"].map(size)).toEqual([
      [12.453125, 20],
      [1, 20],
      [12.453125, 20],
      [200, 60],
      [100, 60],
      [200, 20],
      [200, 80]
    ]);
    // Typing grows a textarea, and resize observers see it without a layout read.
    const textarea = document.getElementById("t3") as unknown as { value: string };
    const heights: number[] = [];
    new window.ResizeObserver((entries) => heights.push(entries[0].contentRect.height)).observe(
      document.getElementById("t3")!
    );
    await new Promise((resolve) => setTimeout(resolve, 20));
    textarea.value = "a\nb";
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(heights).toEqual([20, 40]);
  });
});

describe("native hit testing", () => {
  it("honours clip-path on the element and its descendants", () => {
    // Base UI's InternalBackdrop: a fixed cover with a polygon cutout around the trigger
    // (nonzero fill), so the trigger stays clickable through it.
    const html =
      `<button id=trigger style="position: absolute; left: 100px; top: 100px; width: 50px; height: 20px"></button>` +
      `<div id=backdrop style="position: fixed; inset: 0; clip-path: polygon(0% 0%, 100% 0%, 100% 100%, 0% 100%, 0% 0%, 100px 100px, 100px 120px, 150px 120px, 150px 100px, 100px 100px)">` +
      `<div id=inner style="height: 50px"></div></div>`;
    const { document } = page("body { margin: 0 }", html);
    expect(document.elementFromPoint(125, 110)?.id).toBe("trigger");
    expect(document.elementFromPoint(90, 110)?.id).toBe("backdrop");
    expect(document.elementFromPoint(125, 10)?.id).toBe("inner");
    expect(document.elementsFromPoint(125, 110).map((e) => e.id)).toEqual(["trigger", ""]);
    // Without layout nothing is hit (docs/migration.md).
    const off = new Window({ width: 800, height: 600 });
    off.document.body.innerHTML = html;
    expect(off.document.elementFromPoint(125, 110)).toBe(null);
    expect(off.document.elementsFromPoint(90, 110)).toEqual([]);
  });

  it("finds the topmost element under a point and mouse offsets", () => {
    const window = page(
      "body { margin: 0 }",
      `<div id=a style="position: relative; width: 100px; height: 100px; border: 5px solid">` +
        `<div id=b style="position: absolute; left: 10px; top: 10px; width: 20px; height: 20px"></div>` +
        `<div id=c style="position: absolute; inset: 0; pointer-events: none"></div></div>` +
        `<div id=s style="height: 50px; overflow: auto"><div id=t style="height: 200px"></div></div>`
    );
    const { document } = window;
    expect(document.elementFromPoint(20, 20)?.id).toBe("b");
    expect(document.elementFromPoint(50, 50)?.id).toBe("a");
    expect(document.elementsFromPoint(20, 20).map((e) => e.id)).toEqual(["b", "a", "", ""]);
    expect(document.elementFromPoint(2000, 20)).toBe(null);
    expect(document.elementFromPoint(500, 500)).toBe(document.documentElement);

    const scroller = document.getElementById("s")!;
    scroller.scrollTop = 120;
    expect(document.getElementById("t")!.getBoundingClientRect().y).toBe(110 - 120);
    expect(document.elementFromPoint(10, 120)?.id).toBe("t");

    const b = document.getElementById("b")!;
    const event = new window.MouseEvent("click", { clientX: 22, clientY: 25, bubbles: true });
    let offsets: number[] = [];
    b.addEventListener("click", (e) => {
      const m = e as unknown as { offsetX: number; offsetY: number; pageX: number };
      offsets = [m.offsetX, m.offsetY, m.pageX];
    });
    b.dispatchEvent(event);
    expect(offsets).toEqual([7, 10, 22]);
  });
});

// Layout boxes and the document's sheets are cached between reads; each of these changes
// must reach the next read.
describe("cached layout reads", () => {
  function setup(css = "", html = `<div id=box style="height: 5px"></div>`) {
    const window = page(`body { margin: 0 } ${css}`, html);
    const box = window.document.getElementById("box") as HTMLElement;
    return { window, document: window.document, box };
  }

  it("follow attribute, class and inline style changes", () => {
    const { box } = setup(".wide { width: 50px } [data-w] { width: 70px }");
    expect(box.offsetWidth).toBe(800);
    box.setAttribute("data-w", "");
    expect(box.offsetWidth).toBe(70);
    box.removeAttribute("data-w");
    box.classList.add("wide");
    expect(box.offsetWidth).toBe(50);
    box.style.width = "20px";
    expect(box.offsetWidth).toBe(20);
    expect(box.offsetWidth).toBe(20);
  });

  it("follow sheets inserted, removed, edited, disabled and adopted", () => {
    const { window, document, box } = setup();
    expect(box.offsetWidth).toBe(800);
    const style = document.createElement("style") as HTMLStyleElement;
    style.textContent = "#box { width: 30px }";
    document.head.append(style);
    expect(box.offsetWidth).toBe(30);
    const sheet = style.sheet!;
    sheet.insertRule("#box { width: 40px }", 1);
    expect(box.offsetWidth).toBe(40);
    sheet.disabled = true;
    expect(box.offsetWidth).toBe(800);
    sheet.disabled = false;
    expect(box.offsetWidth).toBe(40);
    style.remove();
    expect(box.offsetWidth).toBe(800);

    const adopted = new window.CSSStyleSheet();
    adopted.replaceSync("#box { width: 60px }");
    document.adoptedStyleSheets = [adopted];
    expect(box.offsetWidth).toBe(60);
    adopted.replaceSync("#box { width: 65px }");
    expect(box.offsetWidth).toBe(65);
    document.adoptedStyleSheets.pop();
    expect(box.offsetWidth).toBe(800);
    document.adoptedStyleSheets.push(adopted);
    expect(box.offsetWidth).toBe(65);
    adopted.disabled = true;
    expect(box.offsetWidth).toBe(800);
  });

  it("follow a shadow root's adopted sheets", () => {
    const { window, document } = setup("", `<div id=host></div>`);
    const root = (document.getElementById("host") as HTMLElement).attachShadow({ mode: "open" });
    root.innerHTML = `<div id=inner style="height: 5px"></div>`;
    const inner = root.getElementById("inner") as HTMLElement;
    expect(inner.offsetWidth).toBe(800);
    const sheet = new window.CSSStyleSheet();
    sheet.replaceSync("#inner { width: 25px }");
    root.adoptedStyleSheets.push(sheet);
    expect(inner.offsetWidth).toBe(25);
    sheet.disabled = true;
    expect(inner.offsetWidth).toBe(800);
  });

  it("follow the viewport and media queries", () => {
    const { window, box } = setup("@media (max-width: 500px) { #box { width: 10px } }");
    expect(box.offsetWidth).toBe(800);
    window.resizeTo(400, 300);
    expect(box.offsetWidth).toBe(10);
    window.resizeTo(700, 300);
    expect(box.offsetWidth).toBe(700);
  });

  it("follow focus, :has() and custom states", () => {
    const { document, box } = setup(
      "#box:focus { width: 15px } #box:has(.on) { width: 35px }",
      `<div id=box tabindex=0 style="height: 5px"><span></span></div><input id=other>`
    );
    expect(box.offsetWidth).toBe(800);
    box.focus();
    expect(box.offsetWidth).toBe(15);
    (document.getElementById("other") as HTMLElement).focus();
    expect(box.offsetWidth).toBe(800);
    (box.firstElementChild as HTMLElement).className = "on";
    expect(box.offsetWidth).toBe(35);
  });

  it("follow Web Animations progress", () => {
    const { box } = setup();
    expect(box.offsetWidth).toBe(800);
    const animation = box.animate([{ width: "0px" }, { width: "100px" }], { duration: 1000 });
    animation.pause();
    animation.currentTime = 250;
    expect(box.offsetWidth).toBe(25);
    animation.currentTime = 750;
    expect(box.offsetWidth).toBe(75);
    animation.cancel();
    expect(box.offsetWidth).toBe(800);
  });

  it("follow scroll offsets", () => {
    const { box } = setup(
      "#box { overflow: auto; height: 50px } #inner { height: 200px }",
      `<div id=box><div id=pad style="height: 100px"></div><div id=inner></div></div>`
    );
    const inner = box.querySelector("#inner") as HTMLElement;
    expect(inner.getBoundingClientRect().top).toBe(100);
    box.scrollTop = 40;
    expect(inner.getBoundingClientRect().top).toBe(60);
    box.scrollTop = 0;
    expect(inner.getBoundingClientRect().top).toBe(100);
  });

  it("follow a text control's value", () => {
    const { document } = setup(
      "textarea { field-sizing: content; font: 10px monospace; padding: 0; border: 0 }",
      `<textarea id=box rows=1></textarea>`
    );
    const area = document.getElementById("box") as unknown as HTMLTextAreaElement;
    const before = area.offsetWidth;
    area.value = "a very long line of text";
    expect(area.offsetWidth).toBeGreaterThan(before);
  });
});

describe("layout-driven observers", () => {
  it("reports intersections and size changes from layout", async () => {
    const window = page(
      "body { margin: 0 }",
      `<div id=s style="height: 100px; overflow: auto"><div style="height: 150px"></div><div id=t style="height: 50px"></div></div><div id=r></div>`
    );
    const { document } = window;
    // Observers run after the frame callbacks and their microtasks: wait for a task after.
    const frame = () =>
      new Promise<void>((resolve) =>
        window.requestAnimationFrame(() => window.setTimeout(() => resolve(), 0))
      );
    const entries: Array<[boolean, number]> = [];
    const io = new window.IntersectionObserver(
      (list) => {
        for (const e of list) entries.push([e.isIntersecting, e.intersectionRatio]);
      },
      { root: document.getElementById("s"), threshold: [0, 0.5, 1] }
    );
    io.observe(document.getElementById("t")!);
    await frame();
    expect(entries).toEqual([[false, 0]]);
    document.getElementById("s")!.scrollTop = 75;
    await frame();
    expect(entries).toEqual([
      [false, 0],
      [true, 0.5]
    ]);

    const sizes: number[] = [];
    const ro = new window.ResizeObserver((list) => {
      for (const e of list) sizes.push(e.contentRect.width);
    });
    const r = document.getElementById("r")!;
    ro.observe(r);
    await frame();
    // The parent's width change resizes the observed child.
    document.body.style.width = "300px";
    await frame();
    expect(sizes).toEqual([800, 300]);
    io.disconnect();
    ro.disconnect();
  });

  it("reports resizes that callbacks cause through microtasks in the same rendering step", async () => {
    // The observed boxes resize only through layout: their children change.
    const window = page(
      "body { margin: 0 }",
      "<div id=a><div id=ai style='height: 10px'></div></div>" +
        "<div id=b style='width: 100px; height: 100px'><div id=c style='width: 50px'><div id=ci style='height: 5px'></div></div></div>"
    );
    const { document } = window;
    const [a, ai, b, c, ci] = ["a", "ai", "b", "c", "ci"].map(
      (id) => document.getElementById(id) as HTMLElement
    );
    // Observers run after the frame callbacks and their microtasks: wait for a task after.
    const frame = () =>
      new Promise<void>((resolve) =>
        window.requestAnimationFrame(() => window.setTimeout(() => resolve(), 0))
      );
    // As a custom element's update does: a few microtasks after the callback.
    const later = (change: () => void) =>
      void Promise.resolve()
        .then(() => Promise.resolve())
        .then(change);
    const log: string[] = [];
    const ro = new window.ResizeObserver((entries) => {
      // One line per callback; the entries' order within it isn't what this checks.
      log.push(
        entries
          .map(
            ({ target, contentRect }) => `${target.id} ${contentRect.width}x${contentRect.height}`
          )
          .sort()
          .join(", ")
      );
      for (const { target, contentRect } of entries) {
        if (target === b && contentRect.width === 200) {
          // c is deeper than b: the same step's next gather reports it.
          later(() => (ci.style.height = "25px"));
        }
      }
    });
    for (const target of [a, b, c]) ro.observe(target);
    await frame();
    expect(log).toEqual(["a 800x10, b 100x100, c 50x5"]);
    log.length = 0;
    window.requestAnimationFrame(() => {
      later(() => {
        ai.style.height = "30px";
        b.style.width = "200px";
      });
      window.requestAnimationFrame(() => log.push("next frame"));
    });
    await frame();
    await frame();
    expect(log).toEqual(["a 800x30, b 200x100", "c 50x25", "next frame"]);
    // A frame callback's change alone, with no target marked directly.
    log.length = 0;
    window.requestAnimationFrame(() => {
      later(() => (ai.style.height = "40px"));
      window.requestAnimationFrame(() => log.push("next frame"));
    });
    await frame();
    await frame();
    expect(log).toEqual(["a 800x40", "next frame"]);
    ro.disconnect();
  });
});

describe("native layout in shadow trees", () => {
  it("lays out shadow content and retargets hits to the host", () => {
    const window = page("body { margin: 0 }", `<div id=host><span id=light>light</span></div>`);
    const { document } = window;
    const host = document.getElementById("host")!;
    const shadow = host.attachShadow({ mode: "open" });
    shadow.innerHTML =
      "<style>.w { display: flex; padding-left: 30px } ::slotted(span) { display: block; width: 40px; height: 9px }</style>" +
      "<div class=w><b id=inner style='display: block; width: 20px; height: 9px'></b><slot></slot></div>";
    const light = document.getElementById("light")!;
    expect(light.getBoundingClientRect().toJSON()).toMatchObject({
      x: 50,
      y: 0,
      width: 40,
      height: 9
    });
    expect((shadow.getElementById("inner") as HTMLElement).offsetWidth).toBe(20);
    expect(document.elementFromPoint(35, 4)).toBe(host);
    expect(document.elementFromPoint(55, 4)).toBe(light);
    // A shadow root's hit test retargets against that root.
    expect(shadow.elementFromPoint(35, 4)).toBe(shadow.getElementById("inner"));
    expect(shadow.elementFromPoint(55, 4)).toBe(light);
    expect(shadow.elementsFromPoint(35, 4).slice(0, 2)).toEqual([
      shadow.getElementById("inner"),
      shadow.querySelector(".w")
    ]);
  });
});

describe("native scrolling", () => {
  const frame = (window: Window) =>
    new Promise<void>((resolve) => window.requestAnimationFrame(() => resolve()));
  const row = (count: number) =>
    `<div id=s style="width: 200px; height: 50px; overflow: auto; display: flex">${'<div style="flex: none; width: 70px; height: 40px"></div>'.repeat(count)}</div>`;

  it("runs right-to-left scroll offsets from minus the overflow to 0", () => {
    const window = page("body { margin: 0 }", row(10).replace("<div id=s", "<div id=s dir=rtl"));
    const scroller = window.document.getElementById("s")!;
    expect(scroller.scrollWidth).toBe(700);
    scroller.scrollLeft = 100;
    expect(scroller.scrollLeft).toBe(0);
    scroller.scrollLeft = -1000;
    expect(scroller.scrollLeft).toBe(-500);
    expect(scroller.children.item(9)!.getBoundingClientRect().x).toBe(0);
  });

  it("fires scroll and scrollend once per frame, at the document for the viewport", async () => {
    const window = page("body { margin: 0 }", row(10) + `<div style="height: 2000px"></div>`);
    const { document } = window;
    const scroller = document.getElementById("s")!;
    const log: string[] = [];
    scroller.addEventListener("scroll", (e) =>
      log.push(`${e.type} ${e.bubbles} ${scroller.scrollLeft}`)
    );
    scroller.addEventListener("scrollend", (e) => log.push(e.type));
    window.addEventListener("scroll", (e) => log.push(`window ${e.target === document}`));
    window.addEventListener("scrollend", () => log.push("window scrollend"));
    scroller.scrollLeft = 50;
    scroller.scrollLeft = 60;
    window.scrollTo(0, 100);
    window.scrollTo(0, 100);
    expect(log).toEqual([]);
    window.requestAnimationFrame(() => log.push("frame callback"));
    await frame(window);
    // Target by target, scroll then scrollend, as Chromium queues them.
    expect(log).toEqual([
      "scroll false 60",
      "scrollend",
      "window true",
      "window scrollend",
      "frame callback"
    ]);
  });

  it("clamps scroll offsets when the content shrinks", async () => {
    const window = page("body { margin: 0 }", `<div id=tall style="height: 2000px"></div>`);
    const { document } = window;
    window.scrollTo(0, 1000);
    await frame(window);
    let scrolled = 0;
    window.addEventListener("scroll", () => scrolled++);
    document.getElementById("tall")!.style.height = "700px";
    expect(window.scrollY).toBe(100);
    document.getElementById("tall")!.remove();
    expect(window.scrollY).toBe(0);
    await frame(window);
    expect(scrolled).toBe(1);
  });

  it("snaps to the nearest snap position, or the next one in a relative scroll's direction", async () => {
    const window = page(
      "body { margin: 0 } #s { scroll-snap-type: x mandatory } #s > div { scroll-snap-align: start }",
      row(10)
    );
    const scroller = window.document.getElementById("s")!;
    scroller.scrollLeft = 100;
    expect(scroller.scrollLeft).toBe(70);
    scroller.scrollBy(10, 0);
    expect(scroller.scrollLeft).toBe(140);
    scroller.scrollBy({ left: -10 });
    expect(scroller.scrollLeft).toBe(70);
    // The last snap position, 630, lies past the end and clamps to it.
    scroller.scrollLeft = 600;
    expect(scroller.scrollLeft).toBe(500);
  });

  it("snaps the existing offset when snapping is restored by style or class", async () => {
    const window = page(
      ".snap { scroll-snap-type: x mandatory } #s > div { scroll-snap-align: start }",
      row(10)
    );
    const scroller = window.document.getElementById("s")!;
    const positions: number[] = [];
    scroller.addEventListener("scroll", () => positions.push(scroller.scrollLeft));
    scroller.scrollLeft = 100;
    await frame(window);
    expect(positions).toEqual([100]);
    scroller.className = "snap";
    expect(scroller.scrollLeft).toBe(70);
    await frame(window);
    scroller.style.setProperty("scroll-snap-type", "none");
    scroller.scrollLeft = 130;
    await frame(window);
    expect(scroller.scrollLeft).toBe(130);
    scroller.style.removeProperty("scroll-snap-type");
    await frame(window);
    expect(positions).toEqual([100, 70, 130, 140]);
  });

  it("scrolls smoothly over frames and fires scrollend at the end", async () => {
    const window = page("body { margin: 0 }", row(10));
    const scroller = window.document.getElementById("s")!;
    const positions: number[] = [];
    scroller.addEventListener("scroll", () => positions.push(scroller.scrollLeft));
    const ended = new Promise((resolve) => scroller.addEventListener("scrollend", resolve));
    scroller.scrollTo({ left: 400, behavior: "smooth" });
    expect(scroller.scrollLeft).toBe(0);
    await ended;
    expect(scroller.scrollLeft).toBe(400);
    expect(positions.length).toBeGreaterThan(3);
    expect(positions).toEqual([...positions].sort((a, b) => a - b));
    // scroll-behavior: smooth applies to scrollLeft assignments.
    scroller.style.setProperty("scroll-behavior", "smooth");
    scroller.scrollLeft = 0;
    expect(scroller.scrollLeft).toBe(400);
    scroller.style.removeProperty("scroll-behavior");
    scroller.scrollLeft = 0;
    expect(scroller.scrollLeft).toBe(0);
  });

  it("scrolls elements into view with block and inline alignment", () => {
    const window = page(
      "body { margin: 0 }",
      row(10) + `<div style="height: 2000px"></div><div id=end style="height: 10px"></div>`
    );
    const { document } = window;
    const scroller = document.getElementById("s")!;
    scroller.children.item(5)!.scrollIntoView({ inline: "center", block: "nearest" });
    expect(scroller.scrollLeft).toBe(350 + 35 - 100);
    expect(window.scrollY).toBe(0);
    scroller.children.item(0)!.scrollIntoView({ inline: "nearest" });
    expect(scroller.scrollLeft).toBe(0);
    document.getElementById("end")!.scrollIntoView(false);
    expect(window.scrollY).toBe(2060 - 600);
    document.getElementById("end")!.scrollIntoView();
    expect(window.scrollY).toBe(2060 - 600);
    scroller.scrollIntoView({ block: "start" });
    expect(window.scrollY).toBe(0);
  });

  it("aligns outer scroll containers to where a smooth scrollIntoView snaps", async () => {
    // Recorded from Chromium 158: the inner container snaps the target's 140px to 100, so
    // the outer one, smooth or instant, aligns the target 40px below the inner top.
    const css =
      "body { margin: 0 } #outer { overflow: auto; height: 200px; width: 300px } " +
      "#inner { overflow: auto; height: 200px; scroll-snap-type: y mandatory; position: relative } " +
      ".snap { height: 100px; scroll-snap-align: start } " +
      "#t { position: absolute; top: 140px; height: 20px; width: 10px }";
    const html =
      `<div id=outer><div style="height: 300px"></div><div id=inner>` +
      `${"<div class=snap></div>".repeat(10)}<div id=t></div></div>` +
      `<div style="height: 600px"></div></div>`;
    for (const behavior of ["instant", "smooth"] as const) {
      const window = page(css, html);
      const { document } = window;
      const outer = document.getElementById("outer")!;
      const inner = document.getElementById("inner")!;
      const ended = Promise.all(
        [outer, inner].map(
          (element) => new Promise((resolve) => element.addEventListener("scrollend", resolve))
        )
      );
      document.getElementById("t")!.scrollIntoView({ block: "start", behavior });
      await ended;
      expect([outer.scrollTop, inner.scrollTop]).toEqual([340, 100]);
      window.close();
    }
  });

  it("scrolls from layout, not from geometry methods a page replaces", () => {
    const window = page("body { margin: 0 }", row(10) + `<div style="height: 2000px"></div>`);
    const scroller = window.document.getElementById("s")!;
    const prototype = window.Element.prototype as unknown as Record<string, unknown>;
    const original = prototype.getBoundingClientRect;
    // A test's mock that leaves out left and x, as jsdom suites often do.
    prototype.getBoundingClientRect = () => ({ top: 0, bottom: 10 });
    try {
      scroller.children.item(8)!.scrollIntoView({ inline: "center" });
      expect(scroller.scrollLeft).toBe(560 + 35 - 100);
      // CSSOM normalizes non-finite offsets to 0.
      scroller.scrollTo({ left: Number.NaN });
      window.scrollTo(0, Number.NaN);
    } finally {
      prototype.getBoundingClientRect = original;
    }
    expect([scroller.scrollLeft, window.scrollX, window.scrollY]).toEqual([0, 0, 0]);
    expect(Number.isFinite(scroller.children.item(0)!.getBoundingClientRect().x)).toBe(true);
  });

  it("focuses and scrolls from layout when a page mocks geometry getters", () => {
    const window = page(
      "body { margin: 0 }",
      row(10).replace(/<div style="flex/g, '<div tabindex=0 style="flex')
    );
    const scroller = window.document.getElementById("s")!;
    const element = window.Element.prototype as unknown as Record<string, unknown>;
    const html = window.HTMLElement.prototype as unknown as object;
    const saved = { rect: element.getBoundingClientRect, rects: element.getClientRects };
    const getters = ["offsetWidth", "offsetHeight", "offsetParent", "clientWidth", "clientHeight"];
    const descriptors = getters.map((name) => Object.getOwnPropertyDescriptor(html, name));
    element.getBoundingClientRect = () => ({ top: 0, bottom: 10 });
    element.getClientRects = () => [];
    for (const name of getters) {
      Object.defineProperty(html, name, { configurable: true, get: () => 0 });
    }
    try {
      const item = scroller.children.item(8) as HTMLElement;
      item.focus();
      expect(window.document.activeElement).toBe(item);
      expect(scroller.scrollLeft).toBe(560 + 35 - 100);
    } finally {
      element.getBoundingClientRect = saved.rect;
      element.getClientRects = saved.rects;
      getters.forEach((name, i) => {
        if (descriptors[i]) {
          Object.defineProperty(html, name, descriptors[i]!);
        } else {
          delete (html as Record<string, unknown>)[name];
        }
      });
    }
  });

  it("scrolls a newly focused element into view, centered if hidden", () => {
    const window = page(
      "body { margin: 0 }",
      row(10).replace(/<div style="flex/g, '<div tabindex=0 style="flex')
    );
    const scroller = window.document.getElementById("s")!;
    const item = (i: number) => scroller.children.item(i) as HTMLElement;
    item(1).focus();
    expect(scroller.scrollLeft).toBe(0);
    // Partly visible: the nearer edge comes in.
    item(2).focus();
    expect(scroller.scrollLeft).toBe(210 - 200);
    // Hidden: centered.
    item(8).focus();
    expect(scroller.scrollLeft).toBe(560 + 35 - 100);
    item(0).focus({ preventScroll: true });
    expect(scroller.scrollLeft).toBe(495);
  });

  it("scrolls for user wheel input unless the page cancels it", async () => {
    const window = page("body { margin: 0 }", row(10));
    const scroller = window.document.getElementById("s")!;
    const wheel = (window as unknown as Record<symbol, (t: unknown, i: object) => boolean>)[
      Symbol.for("nativeDom.userWheel")
    ].bind(window);
    // Events a page dispatches are untrusted and do not scroll.
    scroller.dispatchEvent(new window.WheelEvent("wheel", { deltaX: 100, bubbles: true }));
    await frame(window);
    expect(scroller.scrollLeft).toBe(0);
    const cancel = (e: { preventDefault(): void }) => e.preventDefault();
    scroller.addEventListener("wheel", cancel);
    expect(wheel(scroller.children.item(0)!, { deltaX: 100 })).toBe(false);
    await frame(window);
    expect(scroller.scrollLeft).toBe(0);
    scroller.removeEventListener("wheel", cancel);
    const ended = new Promise((resolve) => scroller.addEventListener("scrollend", resolve));
    expect(wheel(scroller.children.item(0)!, { deltaX: 100 })).toBe(true);
    await ended;
    expect(scroller.scrollLeft).toBe(100);
  });
});

describe("SVG geometry", () => {
  // Values checked against Chromium.
  const svg = () =>
    page(
      "body { margin: 0 } svg { display: block }",
      `<div style="padding: 10px"><svg id=s width=200 height=100 viewBox="0 0 400 100" style="border: 2px solid; padding: 3px">` +
        `<g id=g transform="translate(10,5)"><rect id=r x=10 y=10 width=50 height=20 stroke=black stroke-width=10 /><circle id=c cx=100 cy=50 r=20 transform="scale(2)" /></g>` +
        `<path id=p d="M 10 10 C 40 -20 80 40 100 10 Q 120 0 130 30 A 20 10 0 0 1 170 30 Z" fill=none stroke=red />` +
        `<polygon id=pg points="200,10 250,90 150,90" fill-rule=evenodd />` +
        `<svg id=n x=300 y=10 width=50 height=50 viewBox="0 0 10 10" preserveAspectRatio="xMinYMin meet"><rect id=nr x=1 y=1 width=8 height=4 /></svg>` +
        `</svg></div><svg id=v viewBox="0 0 20 10"><rect id=vr width=20 height=10 /></svg>`
    );
  type Geometry = {
    getBBox(): { x: number; y: number; width: number; height: number };
    getCTM(): { a: number; b: number; c: number; d: number; e: number; f: number };
    getScreenCTM(): { a: number; b: number; c: number; d: number; e: number; f: number };
    getBoundingClientRect(): { x: number; y: number; width: number; height: number };
    isPointInFill(point: { x: number; y: number }): boolean;
    isPointInStroke(point: { x: number; y: number }): boolean;
    getTotalLength(): number;
    getPointAtLength(distance: number): { x: number; y: number };
  };
  const round = (values: number[]) => values.map((v) => Math.round(v * 100) / 100);
  const rect = (r: { x: number; y: number; width: number; height: number }) =>
    round([r.x, r.y, r.width, r.height]);
  const matrix = (m: { a: number; b: number; c: number; d: number; e: number; f: number }) =>
    round([m.a, m.b, m.c, m.d, m.e, m.f]);

  it("measures shapes, groups and nested viewports", () => {
    const { document } = svg();
    const get = (id: string) => document.getElementById(id) as unknown as Geometry;
    // The union of its children in its user space (before its viewBox mapping).
    expect(rect(get("s").getBBox())).toEqual([10, 1.34, 335, 143.66]);
    expect(rect(get("s").getBoundingClientRect())).toEqual([10, 10, 210, 110]);
    expect(matrix(get("s").getCTM())).toEqual([0.5, 0, 0, 0.5, 0, 25]);
    expect(matrix(get("s").getScreenCTM())).toEqual([0.5, 0, 0, 0.5, 15, 40]);
    expect(rect(get("g").getBBox())).toEqual([10, 10, 230, 130]);
    // Client rects use the fill box, without the stroke.
    expect(rect(get("r").getBoundingClientRect())).toEqual([25, 47.5, 25, 10]);
    expect(rect(get("c").getBoundingClientRect())).toEqual([100, 72.5, 40, 40]);
    expect(rect(get("p").getBBox())).toEqual([10, 1.34, 160, 28.66]);
    expect(matrix(get("n").getCTM())).toEqual([2.5, 0, 0, 2.5, 150, 30]);
    expect(matrix(get("nr").getCTM())).toEqual([5, 0, 0, 5, 300, 10]);
    expect(rect(get("nr").getBoundingClientRect())).toEqual([167.5, 47.5, 20, 10]);
    // An <svg> with only a viewBox fills its container's width, at the viewBox's ratio.
    expect(rect(get("vr").getBoundingClientRect())).toEqual([0, 130, 800, 400]);
  });

  it("drops invalid lengths and transforms, and scales by both axes", () => {
    const { document } = page(
      "",
      `<svg><rect id=a x="5constructor" width=10 height=10 /><rect id=b x="5foo" width=10 height=10 />` +
        `<rect id=c width="3pt" height="1pc" /><rect id=d x="1e1" y="-5" width=10 height=10 />` +
        `<g transform="scale(1 2)"><rect id=e width=10 height=10 /></g>` +
        `<rect id=f transform="translate(1 b)" width=10 height=10 />` +
        `<rect id=g width="2rem" height="10vw" /><rect id=h x="2ch" width="1vmin" height=10 /></svg>`
    );
    const get = (id: string) => document.getElementById(id) as unknown as Geometry;
    // An invalid length is the attribute's default, and an invalid transform the identity.
    expect(rect(get("a").getBBox())).toEqual([0, 0, 10, 10]);
    expect(rect(get("b").getBBox())).toEqual([0, 0, 10, 10]);
    expect(rect(get("c").getBBox())).toEqual([0, 0, 4, 16]);
    expect(rect(get("d").getBBox())).toEqual([10, -5, 10, 10]);
    expect(matrix(get("e").getCTM())).toEqual([1, 0, 0, 2, 0, 0]);
    expect(matrix(get("f").getCTM())).toEqual([1, 0, 0, 1, 0, 0]);
    // Other CSS units resolve against the font and the viewport (800 x 600).
    expect(rect(get("g").getBBox())).toEqual([0, 0, 32, 80]);
    expect(rect(get("h").getBBox())).toEqual([16, 0, 6, 10]);
  });

  it("resolves font-relative units and calc(), and boxes zero-size shapes", () => {
    const { document } = page(
      "",
      `<svg width=400 height=200><rect id=w0 x=5 y=6 width=0 height=10 /><rect id=h0 x=5 y=6 width=10 height=0 />` +
        `<rect id=none x=5 y=6 /><rect id=neg x=5 y=6 width=-3 height=10 />` +
        `<ellipse id=e0 cx=5 cy=6 rx=0 ry=3 /><circle id=c0 cx=5 cy=6 />` +
        `<g id=g><rect width=10 height=10 /><rect x=50 y=50 width=0 height=5 /><circle cx=50 cy=50 r=0 /></g>` +
        `<g id=gl><rect width=10 height=10 /><line x1=50 y1=50 x2=60 y2=50 /></g>` +
        `<defs><rect id=z x=50 y=50 width=0 height=5 /></defs><g id=gu><rect width=10 height=10 /><use href="#z" /></g><use id=u href="#z" />` +
        `<rect id=calc width="calc(10px + 5px)" height=2em /><rect id=pct width="calc(50% + 5px)" height="calc(10% + 1em)" />` +
        `<circle id=cpct r="calc(10% + 1px)" /><rect id=units x=1cap y=1ex width=2ch height=1ic />` +
        `<line id=l x1=1em y1="calc(1px + 2px)" x2=2ch y2=1ic /></svg>`
    );
    const get = (id: string) => document.getElementById(id) as unknown as Geometry;
    expect(rect(get("w0").getBBox())).toEqual([5, 6, 0, 10]);
    expect(rect(get("h0").getBBox())).toEqual([5, 6, 10, 0]);
    expect(rect(get("none").getBBox())).toEqual([5, 6, 0, 0]);
    expect(rect(get("neg").getBBox())).toEqual([5, 6, 0, 10]);
    expect(rect(get("e0").getBBox())).toEqual([5, 3, 0, 6]);
    expect(rect(get("c0").getBBox())).toEqual([5, 6, 0, 0]);
    // A group leaves out shapes a zero size disables, but not a line.
    expect(rect(get("g").getBBox())).toEqual([0, 0, 10, 10]);
    expect(rect(get("gl").getBBox())).toEqual([0, 0, 60, 50]);
    // Nor has a <use> of such a shape a box.
    expect(rect(get("gu").getBBox())).toEqual([0, 0, 10, 10]);
    expect(rect(get("u").getBBox())).toEqual([0, 0, 0, 0]);
    expect(rect(get("calc").getBBox())).toEqual([0, 0, 15, 32]);
    // Percentages in calc() resolve against the viewport (diagonal 316.23 for r).
    expect(rect(get("pct").getBBox())).toEqual([0, 0, 205, 36]);
    expect(rect(get("cpct").getBBox())).toEqual([-32.62, -32.62, 65.25, 65.25]);
    // The font's metrics: cap 10.4765625, ex 7.34375, ch 8 and ic 16 at 16px.
    expect(rect(get("units").getBBox())).toEqual([10.48, 7.34, 16, 16]);
    expect(rect(get("l").getBBox())).toEqual([16, 3, 0, 13]);
  });

  it("measures a detached path from its data without giving it a layout box", () => {
    const { document } = page("", "");
    const path = document.createElementNS("http://www.w3.org/2000/svg", "path");
    const geometry = path as unknown as Geometry;
    path.setAttribute("d", "M1 2 L4 6 H16");
    expect(geometry.getTotalLength()).toBe(17);
    const point = geometry.getPointAtLength(9);
    expect([point.x, point.y]).toEqual([8, 6]);
    expect(geometry.getBBox().width).toBe(0);
    path.setAttribute("d", "M0 0 H7");
    expect(geometry.getTotalLength()).toBe(7);
  });

  it("tests points, measures paths and hit tests shapes", () => {
    const { document } = svg();
    const get = (id: string) => document.getElementById(id) as unknown as Geometry;
    const path = get("p");
    expect(path.isPointInFill({ x: 60, y: 15 })).toBe(true);
    expect(path.isPointInStroke({ x: 10, y: 10 })).toBe(true);
    expect(get("pg").isPointInFill({ x: 200, y: 60 })).toBe(true);
    expect(get("pg").isPointInFill({ x: 150, y: 20 })).toBe(false);
    expect(path.getTotalLength()).toBeCloseTo(350.74, 0);
    const point = path.getPointAtLength(50);
    expect([point.x, point.y].map((v) => Math.round(v * 10) / 10)).toEqual([56.3, 8.9]);
    const hit = (x: number, y: number) =>
      document.elementFromPoint(x, y)?.id || document.elementFromPoint(x, y)?.localName;
    // Inside the <svg> but on no shape; on the scaled rect; past the outer <svg>.
    expect([hit(40, 30), hit(30, 50), hit(520, 160), hit(5, 5)]).toEqual(["s", "r", "vr", "div"]);
    expect(
      document
        .elementsFromPoint(30, 50)
        .map((e) => e.id || e.localName)
        .slice(0, 3)
    ).toEqual(["r", "g", "s"]);
  });
});

describe("the viewport", () => {
  it("is not read from the script-visible innerWidth and innerHeight", () => {
    const window = page("", `<div id=d style="width: 50vw; height: 10px"></div>`);
    const { documentElement } = window.document;
    // A test can make innerWidth read clientWidth, which Chromium computes without it.
    Object.defineProperty(window, "innerWidth", {
      configurable: true,
      get: () => documentElement.clientWidth + 1
    });
    Object.defineProperty(window, "innerHeight", { configurable: true, value: 10 });
    expect(documentElement.clientWidth).toBe(800);
    expect(window.innerWidth).toBe(801);
    expect(documentElement.clientHeight).toBe(600);
    expect(window.document.getElementById("d")!.getBoundingClientRect().width).toBe(400);
    expect(window.matchMedia("(min-width: 800px)").matches).toBe(true);
  });

  it("follows resizes, not innerWidth assignments", () => {
    const window = page("", `<div id=d style="width: 50vw; height: 10px"></div>`);
    const box = window.document.getElementById("d")!;
    window.resizeTo(400, 300);
    expect([window.innerWidth, window.innerHeight]).toEqual([400, 300]);
    expect(box.getBoundingClientRect().width).toBe(200);
    // innerWidth is [Replaceable], as in Chromium: the assigned value shadows it.
    window.innerWidth = 600;
    expect(window.innerWidth).toBe(600);
    expect(box.getBoundingClientRect().width).toBe(200);
    expect(window.document.documentElement.clientWidth).toBe(400);
    expect(window.matchMedia("(max-width: 500px)").matches).toBe(true);
  });
});

describe("computed transform", () => {
  it("resolves percentages against the layout box, as Chromium", () => {
    const window = page(
      "body { margin: 0 }",
      `<div id=block style="transform: translateX(50%)">x</div>` +
        `<div id=sized style="width: 100px; height: 50px; padding: 10px; border: 5px solid; transform: translate(50%, 50%)"></div>` +
        `<div id=abs style="position: absolute; width: 32px; height: 18px; transform: translate(-50%, -50%)"></div>` +
        `<span id=inline style="transform: translate(50%, 50%)">x</span>` +
        `<div id=none style="display: none; width: 10px; transform: translateX(50%)"></div>`
    );
    const transform = (id: string) =>
      window.getComputedStyle(window.document.getElementById(id)!).transform;
    expect(transform("block")).toBe("matrix(1, 0, 0, 1, 400, 0)");
    // The border box.
    expect(transform("sized")).toBe("matrix(1, 0, 0, 1, 65, 40)");
    expect(transform("abs")).toBe("matrix(1, 0, 0, 1, -16, -9)");
    // Transforms don't apply to an inline box, and an element without a box has none.
    expect(transform("inline")).toBe("matrix(1, 0, 0, 1, 0, 0)");
    expect(transform("none")).toBe("none");
  });
});

describe("layout precision", () => {
  // Values checked against Chromium 158.
  const insets = (window: Window, id = "t") => {
    const style = window.getComputedStyle(window.document.getElementById(id)!);
    return [style.left, style.right, style.top, style.bottom];
  };

  it("resolves the insets of an absolutely positioned box to used values", () => {
    const cb = `position: relative; width: 500px; height: 300px; padding: 10px; border: 4px solid`;
    const window = page(
      "",
      `<div style="${cb}"><div id=t style="position: absolute; right: 10%; bottom: 5px; width: 20px; height: 20px; margin: 2px"></div></div>` +
        `<div style="${cb}"><span>x</span><div id=static style="position: absolute; width: 10px; height: 10px"></div></div>` +
        `<div style="position: relative; width: 500px"><div id=both style="position: absolute; left: 10px; right: 10px; width: 100px; height: 10px"></div></div>` +
        `<div id=fixed style="position: fixed; left: 50%; top: 25%; width: 10px; height: 10px"></div>` +
        `<div style="position: relative; width: 1000px"><div id=hidden style="display: none; position: absolute; left: 20%"></div></div>`
    );
    expect(insets(window)).toEqual(["444px", "52px", "291px", "5px"]);
    // auto insets report the static position: the margin edge's offset from the padding box.
    expect(insets(window, "static")).toEqual(["10px", "500px", "28px", "282px"]);
    // Set insets keep their values even when over-constrained.
    expect(insets(window, "both")).toEqual(["10px", "10px", "0px", "-10px"]);
    expect(insets(window, "fixed")).toEqual(["400px", "390px", "150px", "440px"]);
    expect(insets(window, "hidden")).toEqual(["20%", "auto", "auto", "auto"]);
  });

  it("resolves relative and sticky insets, and logical insets through the direction", () => {
    const window = page(
      "",
      `<div style="width: 1000px"><div id=t style="position: relative; left: 10%; height: 10px"></div>` +
        `<div id=r style="position: relative; right: 5px; top: 50%; height: 10px"></div>` +
        `<div id=s style="position: sticky; top: 10%; left: 5%"></div>` +
        `<div id=static style="left: 20%; top: 5px"></div></div>` +
        `<div dir=rtl style="position: relative; width: 300px; height: 30px"><div id=l style="position: absolute; inset-inline-start: 10%; width: 10px"></div></div>`
    );
    expect(insets(window)).toEqual(["100px", "-100px", "0px", "0px"]);
    // top: 50% of the containing block's laid-out height (20px).
    expect(insets(window, "r")).toEqual(["-5px", "5px", "10px", "-10px"]);
    // Sticky percentages resolve against the scrollport (the viewport here); auto stays.
    expect(insets(window, "s")).toEqual(["40px", "auto", "60px", "auto"]);
    expect(insets(window, "static")).toEqual(["20%", "auto", "5px", "auto"]);
    const logical = window.getComputedStyle(window.document.getElementById("l")!);
    expect(
      ["inset-inline-start", "inset-inline-end", "left"].map((name) =>
        logical.getPropertyValue(name)
      )
    ).toEqual(["30px", "260px", "260px"]);
  });

  it("reports insets in the element's own CSS px under zoom", () => {
    const zoomed = (zoom: string, html: string) => {
      const window = page("", html);
      window.document.body.style.setProperty("zoom", zoom);
      return window;
    };
    // A fixed length reports what was specified, at any zoom and without layout units.
    let window = zoomed("1", `<div id=t style="position: fixed; left: 10.3px; top: 7.77px"></div>`);
    expect(insets(window).filter((_, i) => i % 2 === 0)).toEqual(["10.3px", "7.77px"]);
    window = zoomed("1.25", `<div id=t style="position: fixed; left: 10.3px; top: 7.77px"></div>`);
    expect(insets(window).filter((_, i) => i % 2 === 0)).toEqual(["10.3px", "7.77px"]);
    // Percentages and auto truncate to layout units in zoomed px, then unzoom.
    const cb = `position: relative; width: 1001px; height: 333px`;
    window = zoomed(
      "1.25",
      `<div style="${cb}"><div id=t style="position: absolute; left: 33.3%; width: 20px; height: 20px"></div></div>`
    );
    expect(insets(window)).toEqual(["333.325px", "647.675px", "0px", "313px"]);
    window = zoomed(
      "0.8",
      `<div style="${cb}"><div id=t style="position: absolute; left: 33.3%; top: 12.5%; width: 50px; height: 10px"></div></div>`
    );
    expect(insets(window)).toEqual(["333.32px", "617.676px", "41.6211px", "281.367px"]);
    window = zoomed(
      "0.8",
      `<div style="position: relative; width: 999px; height: 200px"><div id=t style="position: absolute; left: calc(10% + 3.3px); bottom: 5px; width: 20px; height: 20px"></div></div>`
    );
    expect(insets(window)).toEqual(["103.184px", "875.801px", "175px", "5px"]);
    // A relative box's auto side negates the opposite one in floats.
    window = zoomed(
      "1.25",
      `<div style="width: 301px"><div id=t style="position: relative; right: 13%; height: 20px"></div></div>`
    );
    expect(insets(window)).toEqual(["-39.13px", "39.125px", "0px", "0px"]);
    window = zoomed(
      "1.25",
      `<div style="width: 300px"><div id=t style="position: relative; left: 10.3px; height: 20px"></div></div>`
    );
    expect(insets(window)).toEqual(["10.3px", "-10.3px", "0px", "0px"]);
  });

  it("reports CSSOM geometry in the element's own CSS px under zoom", () => {
    // Values from Chromium 158 (at 1280x800, where the viewport-sized ones scale).
    const geometry = (element: unknown) => {
      const e = element as HTMLElement;
      return [
        e.currentCSSZoom,
        e.clientWidth,
        e.clientHeight,
        e.clientLeft,
        e.clientTop,
        e.offsetWidth,
        e.offsetHeight,
        e.offsetLeft,
        e.offsetTop,
        e.scrollWidth,
        e.scrollHeight
      ];
    };
    let window = page("html, body { margin: 0 }", `<div style="height: 50px"></div>`);
    let { documentElement: html, body } = window.document;
    html.style.setProperty("zoom", "1.25");
    // The root's client and scroll sizes are the viewport's and the document's.
    expect(geometry(html)).toEqual([1.25, 800, 600, 0, 0, 640, 50, 0, 0, 800, 600]);
    expect(geometry(body)).toEqual([1.25, 640, 50, 0, 0, 640, 50, 0, 0, 640, 50]);
    html.style.setProperty("zoom", "");
    body.style.setProperty("zoom", "0.8");
    expect(geometry(html)).toEqual([1, 800, 600, 0, 0, 800, 40, 0, 0, 800, 600]);
    expect(geometry(body)).toEqual([0.800000011920929, 1000, 50, 0, 0, 1000, 50, 0, 0, 1000, 50]);

    window = page(
      "html, body { margin: 0 }",
      `<div style="zoom: 1.25; padding: 10px; width: 300px">
        <div id=p style="position: relative; margin: 3px 0 0 7px; border: 2.5px solid; width: 201px">
          <div id=b style="width: 20px; height: 33.3px; padding: 3px 5% 1.5px 4px; border: 1px solid; margin: 2px 10% 3px 4.4px; overflow: auto">
            <div style="width: 300px; height: 400px"></div></div>
          <div id=n style="zoom: 2; width: 10px; height: 10px; margin-left: 13px"></div>
          <span>x</span><div id=none style="display: none"></div><div id=c style="display: contents"></div>
          <div id=bb style="box-sizing: border-box; width: 50%; height: 21px; padding: 2px"></div>
        </div></div>`
    );
    const byId = (id: string) => window.document.getElementById(id) as HTMLElement;
    expect(geometry(byId("p"))).toEqual([1.25, 201, 104, 2, 2, 206, 109, 17, 13, 201, 104]);
    expect(geometry(byId("b"))).toEqual([1.25, 34, 38, 1, 1, 36, 39, 4, 2, 314, 405]);
    expect(geometry(byId("n"))).toEqual([2.5, 10, 10, 0, 0, 10, 10, 13, 22, 10, 10]);
    expect(geometry(byId("bb"))).toEqual([1.25, 101, 21, 0, 0, 101, 21, 0, 83, 101, 21]);
    for (const id of ["none", "c"]) {
      expect(geometry(byId(id))).toEqual([1, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0]);
    }
    const used = (id: string, ...properties: string[]) =>
      properties.map((p) => window.getComputedStyle(byId(id)).getPropertyValue(p));
    expect(
      used("b", "width", "height", "margin-left", "margin-right", "padding-right", "padding-bottom")
    ).toEqual(["20px", "33.3px", "4.4px", "20.1px", "10.05px", "1.5px"]);
    expect(used("bb", "width", "height")).toEqual(["100.5px", "21px"]);
    expect(used("p", "width", "height", "border-left-width")).toEqual([
      "201px",
      "103.8px",
      "2.4px"
    ]);
    // getBoundingClientRect stays in zoomed px.
    const rect = byId("b").getBoundingClientRect();
    expect([rect.left, rect.width, rect.height]).toEqual([29.75, 44.5625, 49.25]);
    // Scroll offsets: whole zoomed px inside, float32 CSS px outside.
    const b = byId("b");
    b.scrollTop = 40;
    b.scrollLeft = 33;
    expect([b.scrollTop, b.scrollLeft]).toEqual([40, 32.79999923706055]);
    b.scrollTo({ top: 100, left: 10 });
    expect([b.scrollTop, b.scrollLeft]).toEqual([100, 10.399999618530273]);
    b.scrollBy({ top: 7, left: 3 });
    expect([b.scrollTop, b.scrollLeft]).toEqual([107.19999694824219, 13.600000381469727]);
  });

  it("rounds CSSOM sizes and offsets without pixel snapping, as Chromium 158", () => {
    const window = page(
      "body { margin: 0 }",
      `<div style="position: relative"><div id=t style="position: absolute; left: 0.5px; top: 0.3px; width: 10.5px; height: 10.3px; border: 1px solid"></div></div>`
    );
    const t = window.document.getElementById("t") as HTMLElement;
    expect([t.offsetWidth, t.offsetHeight, t.offsetLeft, t.offsetTop]).toEqual([13, 12, 1, 0]);
    expect([t.clientWidth, t.clientHeight]).toEqual([11, 10]);
  });

  it("keeps geometry in 1/64 px layout units", () => {
    const window = page(
      "",
      `<div style="width: 1000px"><div id=p style="width: 33.3333%; height: 1px"></div></div>` +
        `<div id=e style="font-size: 13px; width: 1.1em; height: 1.3em"></div>` +
        `<span id=w style="display: inline-block; font: 16px sans-serif">Hello world</span>`
    );
    const rect = (id: string) => window.document.getElementById(id)!.getBoundingClientRect();
    expect(rect("p").width).toBe(333.328125);
    expect([rect("e").width, rect("e").height]).toEqual([14.296875, 16.890625]);
    // Text widths round up to layout units.
    expect(rect("w").width).toBe(79.140625);
  });

  it("computes transformed rects in doubles, as Chromium", () => {
    const window = page(
      "",
      `<div id=r style="transform: rotate(45deg); width: 100px; height: 100px; margin: 50px"></div>` +
        `<div style="transform: scale(0.7); transform-origin: 0 0"><div id=s style="margin-left: 33px; width: 77px; height: 11px"></div></div>`
    );
    const rect = (id: string) => {
      const { x, y, width, height } = window.document.getElementById(id)!.getBoundingClientRect();
      return [x, y, width, height];
    };
    // Chromium's floats: 37.28932189941406, 29.289321899414062, 141.42135620117188.
    expect(rect("r")).toEqual([37.289322, 29.289322, 141.42136, 141.42136].map(Math.fround));
    expect(rect("s")[0]).toBe(31.100000381469727);
    expect(rect("s")[2]).toBe(53.900001525878906);
  });

  it("counts transformed descendants in a scroll container's overflow", () => {
    const items = Array.from(
      { length: 10 },
      (_, i) =>
        `<li style="position: absolute; top: 0; height: 36px; transform: translateY(${i * 36}px)">o${i}</li>`
    ).join("");
    const window = page(
      "",
      `<ul id=s style="position: relative; overflow: auto; height: 108px; padding: 0; margin: 0">${items}</ul>` +
        `<div id=z style="overflow: auto; width: 100px; height: 100px"><div style="width: 100px; height: 100px; transform: scale(2); transform-origin: 0 0"></div></div>` +
        `<div id=u style="overflow: auto; width: 100px; height: 100px"><div style="height: 50px; transform: translate(-30px, -30px)"></div></div>`
    );
    const scroller = window.document.getElementById("s")!;
    scroller.scrollTop = 1000;
    expect([scroller.scrollHeight, scroller.scrollTop]).toEqual([360, 252]);
    expect(scroller.children.item(9)!.getBoundingClientRect().top).toBe(
      scroller.getBoundingClientRect().top + 72
    );
    const size = (id: string) => {
      const element = window.document.getElementById(id)!;
      return [element.scrollWidth, element.scrollHeight];
    };
    expect(size("z")).toEqual([200, 200]);
    // Overflow up and left of the scroll origin isn't scrollable.
    expect(size("u")).toEqual([100, 100]);
  });

  it("aligns scrollIntoView with scroll-padding and scroll-margin", () => {
    const tall = `<div style="height: 300px"></div>`;
    const window = page(
      "",
      `<div id=a style="height: 100px; overflow: auto; scroll-padding-top: 20px">${tall}<div id=ta style="height: 10px"></div>${tall}</div>` +
        `<div id=b style="height: 100px; overflow: auto; scroll-padding: 10%">${tall}<div id=tb style="height: 10px; scroll-margin-bottom: 5px"></div>${tall}</div>`
    );
    const element = (id: string) => window.document.getElementById(id)!;
    element("ta").scrollIntoView();
    element("tb").scrollIntoView({ block: "nearest" });
    expect([element("a").scrollTop, element("b").scrollTop]).toEqual([280, 225]);
  });

  it("scrolls a text field's value horizontally", () => {
    const window = page(
      "",
      `<input id=t style="width: 50px; font: 16px monospace" value="a very long value that overflows">` +
        `<input id=c type=checkbox>`
    );
    const input = window.document.getElementById("t") as HTMLElement;
    expect(input.scrollWidth).toBeGreaterThan(input.clientWidth);
    input.scrollLeft = 1e6;
    expect(input.scrollLeft).toBe(input.scrollWidth - input.clientWidth);
    input.scrollTop = 10;
    expect(input.scrollTop).toBe(0);
    const checkbox = window.document.getElementById("c") as HTMLElement;
    checkbox.scrollLeft = 10;
    expect(checkbox.scrollLeft).toBe(0);
  });
});

describe("offsetParent and offsets as in Chromium", () => {
  it("walks the flat tree and stops at containing blocks for absolute boxes", () => {
    const window = page(
      "body { margin: 8px } #tf { transform: translateX(0) } #wc { will-change: transform } #flt { filter: blur(1px) } #cn { contain: paint } #persp { perspective: 100px }",
      `<div id=tf><span>x</span></div><div id=wc><span>x</span></div><div id=flt><span>x</span></div>` +
        `<div id=cn><span>x</span></div><div id=persp><span>x</span></div><div id=host></div>`
    );
    const document = window.document;
    for (const id of ["tf", "wc", "flt", "cn", "persp"]) {
      const span = document.getElementById(id)!.firstElementChild as HTMLElement;
      expect(span.offsetParent).toBe(document.getElementById(id));
    }
    const host = document.getElementById("host")!;
    const root = host.attachShadow({ mode: "open" });
    root.innerHTML =
      "<div id=in><span id=deep>x</span></div><div id=pos style='position: relative'><slot></slot><b id=inpos>q</b></div>";
    const light = document.createElement("em");
    light.textContent = "L";
    host.appendChild(light);
    const shadow = (id: string) => root.getElementById(id) as unknown as HTMLElement;
    // Out of the shadow tree to the body; the slotted element skips the shadow tree's
    // positioned ancestor, which isn't in its tree.
    expect(shadow("in").offsetParent).toBe(document.body);
    expect(shadow("deep").offsetParent).toBe(document.body);
    expect((light as HTMLElement).offsetParent).toBe(document.body);
    expect(shadow("inpos").offsetParent).toBe(shadow("pos"));
  });

  it("gives the body no offsets and measures from a positioned body's border edge", () => {
    const window = page("#box { height: 10px }", "<div id=box></div>");
    const { body } = window.document;
    const box = window.document.getElementById("box") as HTMLElement;
    body.style.cssText = "margin: 20px; border: 3px solid; padding: 4px";
    expect([box.offsetTop, box.offsetLeft, body.offsetTop, body.offsetLeft]).toEqual([
      27, 27, 0, 0
    ]);
    body.style.position = "relative";
    expect([box.offsetTop, box.offsetLeft, box.offsetParent]).toEqual([7, 7, body]);
    expect([body.offsetTop, body.offsetLeft]).toEqual([0, 0]);
  });
});

describe("observer entries as in Chromium", () => {
  const settle = (window: Window) =>
    new Promise<void>((resolve) => window.setTimeout(() => resolve(), 30));

  it("reports isIntersecting only from the first threshold", async () => {
    const window = page(
      "body { margin: 0 } #part { position: absolute; top: 550px; width: 100px; height: 100px }",
      "<div id=part></div><div style='height: 2000px'></div>"
    );
    const log: Array<[boolean, number]> = [];
    const io = new window.IntersectionObserver(
      (entries) => {
        for (const e of entries) log.push([e.isIntersecting, e.intersectionRatio]);
      },
      { threshold: [0.75] }
    );
    io.observe(window.document.getElementById("part")!);
    await settle(window);
    window.scrollTo(0, 50);
    await settle(window);
    expect(log).toEqual([
      [false, 0.5],
      [true, 1]
    ]);
  });

  it("clips a target in a shadow tree by its host's ancestors and an explicit root", async () => {
    const window = page(
      "body { margin: 0 } #clipper { width: 100px; height: 100px; overflow: hidden } #host { display: block; margin-top: 300px; height: 50px }",
      "<div id=clipper><div style='height: 1000px'><div id=host></div></div></div>"
    );
    const { document } = window;
    const root = document.getElementById("host")!.attachShadow({ mode: "open" });
    root.innerHTML = "<div style='height: 50px'></div>";
    const target = root.firstElementChild!;
    const log: string[] = [];
    const observe = (name: string, init: object) =>
      new window.IntersectionObserver((entries) => {
        for (const e of entries) log.push(`${name}:${e.isIntersecting}`);
      }, init).observe(target);
    observe("implicit", {});
    observe("explicit", { root: document.getElementById("clipper") });
    await settle(window);
    document.getElementById("clipper")!.scrollTop = 280;
    await settle(window);
    expect(log.sort()).toEqual([
      "explicit:false",
      "explicit:true",
      "implicit:false",
      "implicit:true"
    ]);
  });

  it("parses options and stamps entries as Chromium does", async () => {
    const window = page("", "<div id=a style='height: 10px'></div>");
    const io = (init: unknown) => new window.IntersectionObserver(() => {}, init as never);
    expect(io({ rootMargin: "" }).rootMargin).toBe("0px 0px 0px 0px");
    expect(io({ rootMargin: "10PX 1.5px" }).rootMargin).toBe("10px 1px 10px 1px");
    expect(io({ rootMargin: "+5px .5px 1e1px" }).rootMargin).toBe("5px 0px 10px 0px");
    expect(io({ threshold: "0.5" }).thresholds).toEqual([0.5]);
    expect(io({ threshold: [null, true] }).thresholds).toEqual([0, 1]);
    expect(() => io({ threshold: NaN })).toThrow(TypeError);
    expect(() => io({ threshold: {} })).toThrow(TypeError);
    expect(() => io({ threshold: 1.5 })).toThrow(RangeError);
    expect(io(null).thresholds).toEqual([0]);
    expect(() => io(5)).toThrow(TypeError);
    const time = await new Promise<number>((resolve) =>
      new window.IntersectionObserver((entries) => resolve(entries[0].time)).observe(
        window.document.getElementById("a")!
      )
    );
    expect(Math.abs(time - window.performance.now())).toBeLessThan(1000);
  });

  it("gives ResizeObserver entries their offsets, logical sizes and device pixel sizes", async () => {
    const window = page(
      "body { margin: 0 } #a { width: 100px; height: 50px; padding: 10px 20px; border: 5px solid } #frac { width: 100.5px; height: 20.25px } #vert { writing-mode: vertical-rl; width: 30px; height: 70px }",
      "<div id=a></div><div id=frac></div><div id=vert></div>"
    );
    const { document } = window;
    const entries = new Map<string, InstanceType<typeof window.ResizeObserverEntry>>();
    const ro = new window.ResizeObserver((list) => {
      for (const e of list) entries.set(e.target.id || "detached", e);
    });
    for (const id of ["a", "frac", "vert"]) ro.observe(document.getElementById(id)!);
    ro.observe(document.createElement("div"));
    await settle(window);
    const a = entries.get("a")!;
    expect([a.contentRect.x, a.contentRect.y, a.contentRect.width]).toEqual([20, 10, 100]);
    expect(Object.isFrozen(a.borderBoxSize)).toBe(true);
    const frac = entries.get("frac")!.devicePixelContentBoxSize[0];
    expect([frac.inlineSize, frac.blockSize]).toEqual([101, 20]);
    const vert = entries.get("vert")!.borderBoxSize[0];
    expect([vert.inlineSize, vert.blockSize]).toEqual([70, 30]);
    expect(entries.get("detached")!.contentRect.width).toBe(0);
  });
});

describe("scroll offsets and arguments as in Chromium", () => {
  const settle = (window: Window) =>
    new Promise<void>((resolve) => window.setTimeout(() => resolve(), 30));
  const scroller =
    "body { margin: 0 } #sc { width: 100px; height: 100px; overflow: auto } #in { height: 1000px }";

  it("clamps at the next frame when content shrinks, without a read", async () => {
    const window = page(scroller, "<div id=sc><div id=in></div></div>");
    const sc = window.document.getElementById("sc")!;
    const log: string[] = [];
    sc.addEventListener("scroll", (event) => log.push(`${sc.scrollTop} ${event.isTrusted}`));
    sc.scrollTop = 800;
    await settle(window);
    window.document.getElementById("in")!.style.height = "300px";
    await settle(window);
    expect(log).toEqual(["800 true", "200 true"]);
  });

  it("reads 0 for a display: none box, which keeps its offset, and resets a removed one", async () => {
    const window = page(scroller, "<div id=sc><div id=in></div></div><p></p>");
    const sc = window.document.getElementById("sc")!;
    sc.scrollTop = 50;
    sc.style.display = "none";
    expect(sc.scrollTop).toBe(0);
    sc.style.display = "";
    expect(sc.scrollTop).toBe(50);
    const log: string[] = [];
    sc.addEventListener("scroll", () => log.push("scroll"));
    sc.scrollTop = 60;
    const parent = sc.parentNode!;
    sc.remove();
    expect(sc.scrollTop).toBe(0);
    parent.insertBefore(sc, parent.firstChild);
    expect(sc.scrollTop).toBe(0);
    // Removing and reinserting with no read in between also resets it, as does innerHTML.
    sc.scrollTop = 70;
    sc.remove();
    parent.insertBefore(sc, parent.firstChild);
    expect(sc.scrollTop).toBe(0);
    sc.scrollTop = 70;
    window.document.body.replaceChildren(sc);
    expect(sc.scrollTop).toBe(0);
    await settle(window);
    expect(log.length).toBeGreaterThan(0);
  });

  it("takes a single non-dictionary argument as no scroll and ignores invalid enums", () => {
    const window = page(
      scroller + " #tall { height: 3000px }",
      "<div id=sc><div id=in></div></div><div id=tall></div>"
    );
    const sc = window.document.getElementById("sc")!;
    sc.scrollTop = 30;
    for (const call of [
      () => sc.scrollTo(5 as unknown as ScrollToOptions),
      () => sc.scrollBy(5 as unknown as ScrollToOptions),
      () => sc.scrollTo(null as unknown as ScrollToOptions),
      () => sc.scrollTo({ top: 50, behavior: "bogus" as ScrollBehavior })
    ]) {
      call();
      expect(sc.scrollTop).toBe(30);
    }
    window.scrollTo(0, 40);
    window.scrollBy(9 as unknown as ScrollToOptions);
    expect(window.scrollY).toBe(40);
    const tall = window.document.getElementById("tall")!;
    window.scrollTo(0, 0);
    tall.scrollIntoView({ block: "bogus" as ScrollLogicalPosition });
    expect(window.scrollY).toBe(0);
    // `0` converts to false: align to the end.
    tall.scrollIntoView(0 as unknown as boolean);
    expect(window.scrollY).toBe(100 + 3000 - 600);
  });
});

describe("animation frames and hit testing as in Chromium", () => {
  it("checks the arguments of frame callbacks and point lookups", () => {
    const window = page("", "<div></div>");
    const { document } = window;
    expect(() =>
      window.requestAnimationFrame(undefined as unknown as FrameRequestCallback)
    ).toThrow(TypeError);
    expect(() => window.requestAnimationFrame(5 as unknown as FrameRequestCallback)).toThrow(
      TypeError
    );
    expect(() => (window.cancelAnimationFrame as () => void)()).toThrow(TypeError);
    expect(() => window.cancelAnimationFrame(99999)).not.toThrow();
    expect(() => (document.elementFromPoint as unknown as () => Element)()).toThrow(TypeError);
    expect(() => document.elementFromPoint(Infinity, 3)).toThrow(TypeError);
    expect(() => document.elementsFromPoint(NaN, 3)).toThrow(TypeError);
    expect(document.elementFromPoint("20" as unknown as number, "30" as unknown as number)).toBe(
      document.elementFromPoint(20, 30)
    );
  });

  it("runs a microtask checkpoint after each frame callback, with the timeline's time", async () => {
    const window = page("", "<div></div>");
    const log: string[] = [];
    let timelineTime: number | null = null;
    await new Promise<void>((resolve) => {
      window.requestAnimationFrame((time) => {
        timelineTime = window.document.timeline.currentTime as number;
        log.push(`a ${time === timelineTime}`);
        queueMicrotask(() => log.push("m"));
        Promise.resolve().then(() => log.push("p"));
      });
      window.requestAnimationFrame(() => {
        log.push("b");
        resolve();
      });
    });
    expect(log).toEqual(["a true", "m", "p", "b"]);
  });
});

describe("CSS animations a layout read starts", () => {
  // t232 cause A: a layout read's style flush started animations at the time of the last
  // style read, so one that read lay further back than the animation's duration was listed
  // as finished. Chromium 158 lists each as running from its start (probes AN10-AN13).
  it("start at the current time, whichever read flushes styles", async () => {
    const reads: Record<string, (window: Window, element: HTMLElement) => unknown> = {
      getBoundingClientRect: (_, element) => element.getBoundingClientRect(),
      offsetWidth: (_, element) => element.offsetWidth,
      elementFromPoint: (window) => window.document.elementFromPoint(1, 1),
      "getComputedStyle().width": (window, element) => window.getComputedStyle(element).width
    };
    const pages = Object.keys(reads).map((name) => {
      const window = page(
        "@keyframes fade { to { opacity: 0 } } [data-x] { animation: fade 200ms linear forwards }",
        "<div style='position: fixed; width: 50px; height: 50px'></div>"
      );
      const element = window.document.querySelector("div") as HTMLElement;
      // The last time a read sets the animation clock to.
      window.getComputedStyle(element).opacity;
      return { name, window, element };
    });
    await new Promise((resolve) => setTimeout(resolve, 250));
    const states = pages.map(({ name, window, element }) => {
      element.setAttribute("data-x", "");
      reads[name](window, element);
      return `${name}: ${element
        .getAnimations()
        .map((animation) => animation.playState)
        .join()}`;
    });
    expect(states).toEqual(Object.keys(reads).map((name) => `${name}: running`));
  });
  // t718: after a layout read in a frame during the animation, the read after `finished`
  // kept that frame's height. Chromium 158 gives the final height.
  it("are sampled now by a later layout read", async () => {
    const window = page(
      "@keyframes grow { from { height: 0 } } div { height: 40px; animation: grow 300ms linear }",
      "<div></div>"
    );
    const element = window.document.querySelector("div") as HTMLElement;
    const [animation] = element.getAnimations();
    let running = true;
    const read = () => {
      if (!running) return;
      element.getBoundingClientRect();
      window.requestAnimationFrame(read);
    };
    window.requestAnimationFrame(read);
    await animation!.finished;
    running = false;
    expect(element.getBoundingClientRect().height).toBe(40);
    window.close();
  });
});

// Values from Chromium 158 (t768), 16px Arial, rounded to 1/1000 px.
describe("range geometry and caret positions as in Chromium", () => {
  const css = "body { font: 16px Arial; margin: 8px } p { margin: 0 0 10px }";
  const round = (r: DOMRect) =>
    [r.left, r.top, r.width, r.height].map((v) => Math.round(v * 1000) / 1000);
  const range = (window: Window, a: Node, ao: number, b = a, bo = ao) => {
    const r = window.document.createRange();
    r.setStart(a, ao);
    r.setEnd(b, bo);
    return r;
  };
  // A node as `P#id/t<index>` for text, `TAG#id` for an element.
  const name = (node: Node | null | undefined): string => {
    if (!node) return String(node);
    if (node.nodeType !== 3) {
      const id = (node as unknown as { id?: string }).id;
      return node.nodeName + (id ? `#${id}` : "");
    }
    const parent = node.parentNode!;
    return `${name(parent)}/t${Array.prototype.indexOf.call(parent.childNodes, node)}`;
  };
  const at = (window: Window, x: number, y: number, options?: { shadowRoots?: ShadowRoot[] }) => {
    const p = window.document.caretPositionFromPoint(x, y, options);
    return p && [name(p.offsetNode), p.offset];
  };

  it("gives text rects per line, with selected elements' rects", () => {
    const window = page(
      css,
      "<p id=a>Hello world, this is a test of text.</p>" +
        "<p id=b>Second <b>bold</b> para<br>after break</p><p id=e></p>"
    );
    const { document } = window;
    const a = document.getElementById("a")!.firstChild!;
    const b = document.getElementById("b")!;
    expect([...range(window, a, 2, a, 9).getClientRects()].map(round)).toEqual([
      [28.453, 8, 46.234, 17]
    ]);
    // The <b> and its text are both reported.
    const across = range(window, a, 30, b.childNodes[2], 3);
    expect([...across.getClientRects()].map(round)).toEqual([
      [198.297, 8, 34.688, 17],
      [8, 36, 58.719, 17],
      [66.719, 36, 33.766, 17],
      [66.719, 36, 33.766, 17],
      [100.484, 36, 22.25, 17]
    ]);
    expect(round(across.getBoundingClientRect())).toEqual([8, 8, 224.984, 45]);
    // A <br>: a zero-width rect.
    expect([...range(window, b, 2, b, 4).getClientRects()].map(round)).toEqual([
      [100.484, 36, 36.469, 17],
      [136.953, 36, 0, 17]
    ]);
    // Collapsed: the caret's rect; none in an element.
    expect(round(range(window, a, 36).getBoundingClientRect())).toEqual([232.969, 8, 0, 17]);
    expect(range(window, document.getElementById("e")!, 0).getClientRects()).toHaveLength(0);
    expect(round(range(window, b, 1).getBoundingClientRect())).toEqual([0, 0, 0, 0]);
    window.close();
  });

  it("keeps a reused paragraph's line boxes after an incremental relayout", () => {
    // The paragraph is rebuilt but clean, so Taffy's cache skips laying out its lines.
    const window = page(css, "<p id=a>hello <span id=s>x</span> world</p>");
    const { document } = window;
    const text = document.getElementById("a")!.firstChild!;
    const before = [...range(window, text, 0, text, 5).getClientRects()].map(round);
    const caret = at(window, 20, 15);
    expect(before).toHaveLength(1);
    expect(caret).toEqual(["P#a/t0", 1]);
    document.getElementById("s")!.textContent = "x";
    expect([...range(window, text, 0, text, 5).getClientRects()].map(round)).toEqual(before);
    expect(at(window, 20, 15)).toEqual(caret);
    window.close();
  });

  it("maps collapsed spaces and shifted spans", () => {
    const window = page(
      css + " #r { position: relative; top: 5px; left: 3px }",
      "<p id=p>  a   b  </p><p id=q>a <span id=r>rel <sub id=s>sub</sub></span> z</p>"
    );
    const { document } = window;
    const p = document.getElementById("p")!.firstChild!;
    const x = (offset: number) => round(range(window, p, offset).getBoundingClientRect())[0];
    expect([0, 2, 3, 4, 6, 7, 9].map(x)).toEqual([8, 8, 16.891, 21.344, 21.344, 30.234, 30.234]);
    // Collapsed spaces alone: a zero-width rect.
    expect([...range(window, p, 7, p, 9).getClientRects()].map(round)).toEqual([
      [30.234, 8, 0, 17]
    ]);
    const r = document.getElementById("r")!.firstChild!;
    const s = document.getElementById("s")!.firstChild!;
    expect([...range(window, r, 0, r, 3).getClientRects()].map(round)).toEqual([
      [24.344, 41, 17.781, 17]
    ]);
    expect([...range(window, s, 0, s, 3).getClientRects()].map(round)).toEqual([
      [46.578, 47.188, 21.5, 15]
    ]);
    window.close();
  });

  it("finds caret positions under points", () => {
    const window = page(
      css,
      "<p id=a>Hello world, this is a test of text.</p>" +
        "<p id=b>Second <b>bold</b> para<br>after break</p><p id=e></p>" +
        "<p id=i>ab<img width=40 height=40>cd</p>"
    );
    const points = [
      [20, 15],
      [100, 10],
      [400, 10],
      [0, 0],
      [300, 30],
      [60, 40],
      [200, 60],
      [50, 52],
      [-5, 5],
      [900, 5]
    ];
    expect(points.map(([x, y]) => at(window, x, y))).toEqual([
      ["P#a/t0", 1],
      ["P#a/t0", 14],
      ["P#a/t0", 36],
      // Above a block's first line: its start; below its last: its end.
      ["P#a/t0", 0],
      ["P#b/t0", 0],
      ["P#b/t0", 6],
      ["P#b/t4", 11],
      ["P#b/t0", 5],
      // Outside the viewport.
      null,
      null
    ]);
    // Over an image: before it on its left half, after it on its right half.
    const image = window.document.querySelector("img")!.getBoundingClientRect();
    const middle = image.top + 20;
    expect(at(window, image.left + 10, middle)).toEqual(["P#i", 1]);
    expect(at(window, image.left + 30, middle)).toEqual(["P#i", 2]);
    // Below everything: the end of the last line, past the empty paragraph.
    expect(at(window, 50, 590)).toEqual(["P#i/t2", 2]);
    const caret = window.document.caretPositionFromPoint(20, 15)!;
    expect(Object.prototype.toString.call(caret)).toBe("[object CaretPosition]");
    expect(round(caret.getClientRect()!)).toEqual([19.547, 8, 0, 17]);
    const legacy = window.document.caretRangeFromPoint(20, 15)!;
    expect([name(legacy.startContainer), legacy.startOffset, legacy.collapsed]).toEqual([
      "P#a/t0",
      1,
      true
    ]);
    expect(() => window.document.caretPositionFromPoint(Number.NaN, 0)).toThrow(TypeError);
    window.close();
  });

  it("keeps carets out of non-editable widgets, shadow trees and text controls", () => {
    const window = page(
      css + " .w { display: inline-block; width: 30px; height: 20px }",
      "<div id=e contenteditable>foo<span class=w contenteditable=false>W</span>bar</div>" +
        "<p id=p>ab <span id=h></span> cd</p>" +
        "<p id=f>ab <input id=in value='hello there'> cd</p><textarea>line1\nline2</textarea>"
    );
    const { document } = window;
    // A position at the start of the widget's text is before it, at its end after it.
    expect(at(window, 32, 15)).toEqual(["DIV#e", 1]);
    expect(at(window, 40, 15)).toEqual(["DIV#e", 2]);
    expect(at(window, 70, 15)).toEqual(["DIV#e/t2", 1]);
    // A widget holding only &nbsp; has content: the caret stays beside it, as for W.
    const nbsp = page(
      css,
      "<div contenteditable>a<span contenteditable=false>&nbsp;</span>b</div>"
    );
    const space = nbsp.document.querySelector("span")!.getBoundingClientRect();
    expect(at(nbsp, space.left + space.width / 2, space.top + 8)).toEqual(["DIV", 1]);
    nbsp.close();
    const root = document.getElementById("h")!.attachShadow({ mode: "open" });
    root.innerHTML = "<b id=sb>shadow text</b>";
    const y = document.getElementById("p")!.getBoundingClientRect().top + 8;
    expect(at(window, 40, y)).toEqual(["P#p", 1]);
    expect(at(window, 40, y, { shadowRoots: [root] })).toEqual(["B#sb/t0", 1]);
    const input = document.getElementById("in")!.getBoundingClientRect();
    const iy = input.top + input.height / 2;
    expect([50, 70, 120].map((x) => at(window, x, iy))).toEqual([
      ["INPUT#in", 2],
      ["INPUT#in", 7],
      ["INPUT#in", 11]
    ]);
    const legacy = document.caretRangeFromPoint(70, iy)!;
    expect([name(legacy.startContainer), legacy.startOffset]).toEqual(["P#f", 1]);
    const area = document.querySelector("textarea")!.getBoundingClientRect();
    expect(at(window, area.left + 12, area.top + 25)).toEqual(["TEXTAREA", 7]);
    window.close();
    // Below an editable block, from its non-editable parent: before it (left half).
    const alone = page(
      "body { font: 16px Arial; margin: 8px } .w { display: inline-block; width: 30px; height: 20px }",
      "<div id=e contenteditable>foo<span class=w contenteditable=false>W</span>bar</div>"
    );
    expect(at(alone, 40, 30)).toEqual(["BODY", 0]);
    alone.close();
  });

  it("measures text controls as they show their text", () => {
    const window = page(
      "body { font: 16px Arial; margin: 8px } input { width: 150px } #r { text-align: right }",
      "<input id=a value='hello there'><br><input id=pw type=password value='iiiiWWWW'><br>" +
        "<input id=r value='42'><br><input id=l value='a long long long long long value here'>" +
        "<br><textarea id=t rows=2>l1\nline2\nline3 x</textarea>"
    );
    const { document } = window;
    const offsets = (id: string, xs: number[]) => {
      const box = document.getElementById(id)!.getBoundingClientRect();
      return xs.map((x) => at(window, box.left + x, box.top + box.height / 2)?.[1]);
    };
    expect(offsets("a", [20, 40, 80])).toEqual([2, 7, 11]);
    // Bullets, 0.35 em each.
    expect(offsets("pw", [10, 20, 30, 40])).toEqual([1, 3, 6, 8]);
    expect(offsets("r", [10, 140, 150])).toEqual([0, 0, 1]);
    document.getElementById("l")!.scrollLeft = 100;
    expect(offsets("l", [10, 50])).toEqual([13, 20]);
    const box = document.getElementById("a")!.getBoundingClientRect();
    const caret = document.caretPositionFromPoint(box.left + 40, box.top + 10)!;
    expect(caret.getClientRect()!.toJSON()).toMatchObject({ y: 11, width: 0, height: 15 });
    expect(caret.getClientRect()!.x).toBeCloseTo(47.563, 1);
    const area = document.getElementById("t")!;
    area.scrollTop = 10;
    const top = area.getBoundingClientRect();
    expect(at(window, top.left + 10, top.top + 8)).toEqual(["TEXTAREA#t", 4]);
    window.close();
  });

  it("puts carets beside non-editable widgets without text", () => {
    const window = page(
      "body { font: 16px Arial; margin: 8px }",
      "<div contenteditable>a<span contenteditable=false><img width=40 height=40></span>b</div>"
    );
    const image = window.document.querySelector("img")!.getBoundingClientRect();
    expect(at(window, image.left + 5, image.top + 20)).toEqual(["DIV", 1]);
    expect(at(window, image.left + 35, image.top + 20)).toEqual(["DIV", 2]);
    window.close();
  });

  it("follows the document's and scroll containers' scroll offsets", () => {
    const window = page(
      css + " body { height: 3000px } p { margin: 0 } #s { height: 40px; overflow: auto }",
      "<div id=s><p>one</p><p>two</p><p id=c>three</p><p>four</p></div>" +
        "<p id=b style='margin-top: 700px'>second line here</p>"
    );
    const { document } = window;
    document.getElementById("s")!.scrollTop = 20;
    const c = document.getElementById("c")!.firstChild!;
    expect([...range(window, c, 0, c, 3).getClientRects()].map(round)).toEqual([
      [8, 24, 18.672, 17]
    ]);
    expect(at(window, 20, 40)).toEqual(["P#c/t0", 2]);
    window.scrollTo(0, 600);
    const b = document.getElementById("b")!.firstChild!;
    expect(round(range(window, b, 0, b, 6).getBoundingClientRect())).toEqual([8, 148, 51.594, 17]);
    expect(at(window, 40, 149)).toEqual(["P#b/t0", 4]);
    window.close();
  });

  it("has no geometry with layout off", () => {
    const window = new Window({ width: 800, height: 600 });
    window.document.body.innerHTML = "<p>text</p>";
    const text = window.document.querySelector("p")!.firstChild!;
    expect(range(window, text, 0, text, 2).getClientRects()).toHaveLength(0);
    const selected = window.document.createRange();
    selected.selectNode(window.document.querySelector("p")!);
    expect(selected.getClientRects()).toHaveLength(0);
    expect(window.document.caretPositionFromPoint(10, 10)).toBe(null);
    expect(window.document.caretRangeFromPoint(10, 10)).toBe(null);
    window.close();
  });
});

describe("loaded images as in Chromium", () => {
  const svg = (size: number) =>
    `data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='${size}' height='${size}'/%3E`;

  it("lay out an image at the natural size it loaded", async () => {
    // ckeditor5's content_embed_caret (Trilium browser mode): Chromium 158 gives the
    // wrapper 40x40.
    const window = page(
      "",
      `<span id=w style="display:inline-flex"><img id=a src="${svg(40)}"></span>` +
        `<p><img id=b width=100 src="${svg(40).replace("height='40'", "height='20'")}"></p>`
    );
    const get = (id: string) => window.document.getElementById(id)! as HTMLElement;
    const a = get("a") as unknown as { decode(): Promise<void>; src: string };
    await Promise.all([a.decode(), (get("b") as unknown as { decode(): Promise<void> }).decode()]);
    const size = (id: string) => {
      const rect = get(id).getBoundingClientRect();
      return [rect.width, rect.height];
    };
    expect(size("a")).toEqual([40, 40]);
    expect([get("w").clientWidth, get("w").clientHeight]).toEqual([40, 40]);
    // The width attribute sets the width; the height follows the natural ratio.
    expect(size("b")).toEqual([100, 50]);
    // A new source lays out at its own size once it loads.
    a.src = svg(60);
    await a.decode();
    expect(size("a")).toEqual([60, 60]);
    // Without a source, nothing loads and the image has no size, as naturalWidth says.
    get("a").removeAttribute("src");
    expect([(get("a") as unknown as { naturalWidth: number }).naturalWidth, ...size("a")]).toEqual([
      0, 0, 0
    ]);
    // A size beyond what layout can hold, even beyond a double, is its maximum rather
    // than infinity (Chromium 159 reports 33554428).
    const huge = get("b") as unknown as { decode(): Promise<void>; src: string };
    get("b").removeAttribute("width");
    get("b").setAttribute("height", "100");
    huge.src = svg(40).replace("width='40'", `width='3${"0".repeat(38)}'`);
    await huge.decode();
    expect(size("b").every(Number.isFinite)).toBe(true);
    huge.src = svg(40).replace("width='40'", `width='${"9".repeat(400)}'`);
    await huge.decode();
    expect((huge as unknown as { naturalWidth: number }).naturalWidth).toBe(33554428);
    expect(size("b").every(Number.isFinite)).toBe(true);
    window.close();
  });
});
