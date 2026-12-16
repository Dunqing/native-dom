import { describe, expect, it } from "vite-plus/test";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { HTMLIFrameElement, HTMLLinkElement, Window } from "../index.js";
import { HAPPY_DOM_API } from "../internal-symbols.js";
import { servedFileOption, type WindowOptions } from "../window-options.js";

describe("<link rel=stylesheet>", () => {
  const css = (text: string) => `data:text/css,${encodeURIComponent(text)}`;
  const setup = () => {
    const window = new Window("<!DOCTYPE html><div id=box></div>");
    const box = window.document.getElementById("box")!;
    const link = window.document.createElement("link") as HTMLLinkElement;
    link.rel = "stylesheet";
    const color = () => window.getComputedStyle(box).color;
    const events: string[] = [];
    link.onload = () => events.push("load");
    link.onerror = () => events.push("error");
    const task = () => new Promise((resolve) => window.setTimeout(resolve, 0));
    return { window, link, color, events, task };
  };

  it("loads a data: URL sheet that joins document.styleSheets, then fires load", async () => {
    const { window, link, color, events, task } = setup();
    link.href = css("#box { color: red; }");
    expect(link.sheet).toBe(null);
    window.document.head.append(link);
    const sheet = link.sheet!;
    expect(sheet.ownerNode).toBe(link);
    expect(sheet.href).toBe(link.href);
    expect([...sheet.cssRules].map((rule) => rule.cssText)).toEqual(["#box { color: red; }"]);
    expect([...window.document.styleSheets]).toEqual([sheet]);
    expect(color()).toBe("rgb(255, 0, 0)");
    expect(events).toEqual([]);
    await task();
    expect(events).toEqual(["load"]);

    link.href = `data:text/css;base64,${Buffer.from("#box { color: blue; }").toString("base64")}`;
    expect(color()).toBe("rgb(0, 0, 255)");
    expect(link.sheet).not.toBe(sheet);
    expect(sheet.ownerNode).toBe(null);
    await task();
    expect(events).toEqual(["load", "load"]);

    link.remove();
    expect(link.sheet).toBe(null);
    expect(window.document.styleSheets).toHaveLength(0);
    expect(color()).toBe("rgb(0, 0, 0)");
  });

  it("loads from the initial markup and in shadow trees", async () => {
    const window = new Window(
      `<!DOCTYPE html><link rel=stylesheet href="${css("#box { color: green; }")}"><div id=box></div>`
    );
    const box = window.document.getElementById("box")!;
    expect(window.getComputedStyle(box).color).toBe("rgb(0, 128, 0)");
    const link = window.document.querySelector("link")!;
    const loaded = new Promise((resolve) => link.addEventListener("load", resolve));
    await loaded;

    const host = window.document.createElement("div");
    window.document.body.append(host);
    const root = host.attachShadow({ mode: "open" });
    root.innerHTML = `<link rel=stylesheet href="${css("span { color: blue; }")}"><span></span>`;
    expect(window.getComputedStyle(root.querySelector("span")!).color).toBe("rgb(0, 0, 255)");
  });

  it("applies a sheet that mentions an animation in a document never styled", () => {
    // Noting the animation styles the document while the link is loading; the sheet then
    // stayed out of the cascade (Trilium's ckeditor5.css). Chromium 158 applies it.
    const { window, link, color } = setup();
    link.href = css("a { animation-name: k } #box { color: red; }");
    window.document.head.append(link);
    expect(color()).toBe("rgb(255, 0, 0)");
  });

  it("loads blob: sheets asynchronously, as Chromium 158 does", async () => {
    const { window, link, color, events } = setup();
    const blobUrl = (text: string, type = "text/css") =>
      window.URL.createObjectURL(new window.Blob([text], { type }));
    const loaded = () =>
      new Promise((resolve) => {
        link.onload = link.onerror = (event) => {
          events.push(event.type);
          resolve(event.type);
        };
      });
    // The URL resolves when the load starts: revoking it after that doesn't stop the load.
    const url = blobUrl("#box { color: red; }");
    link.href = url;
    let event = loaded();
    window.document.head.append(link);
    window.URL.revokeObjectURL(url);
    expect(link.sheet).toBe(null);
    expect(color()).toBe("rgb(0, 0, 0)");
    expect(await event).toBe("load");
    expect(link.sheet!.href).toBe(url);
    expect(color()).toBe("rgb(255, 0, 0)");

    // An empty type loads as text/css, another type as an empty sheet (no-quirks mode).
    // An href change starts its load when the sheet is next read (link.sheet here).
    event = loaded();
    link.href = blobUrl("#box { color: blue; }", "");
    expect(link.sheet).toBe(null);
    expect(await event).toBe("load");
    expect(color()).toBe("rgb(0, 0, 255)");
    event = loaded();
    link.href = blobUrl("#box { color: green; }", "text/plain");
    expect(link.sheet).toBe(null);
    expect(await event).toBe("load");
    expect(link.sheet!.cssRules).toHaveLength(0);
    expect(color()).toBe("rgb(0, 0, 0)");

    // A revoked URL fires error; a load the href replaced fires nothing.
    event = loaded();
    link.href = url;
    expect(link.sheet).toBe(null);
    expect(await event).toBe("error");
    expect(link.sheet).toBe(null);
    event = loaded();
    link.href = blobUrl("#box { color: red; }");
    expect(link.sheet).toBe(null);
    link.href = blobUrl("#box { color: green; }");
    expect(await event).toBe("load");
    expect(color()).toBe("rgb(0, 128, 0)");
    await window[HAPPY_DOM_API].waitUntilComplete();
    expect(events).toEqual(["load", "load", "load", "error", "load"]);
  });

  it("loads a blob: sheet whose read finished while the link was out of the document", async () => {
    // Chromium 158: removing the link cancels the load and inserting it again starts a
    // new one, which fires load once.
    const { window, link, color, events } = setup();
    link.href = window.URL.createObjectURL(new window.Blob(["#box { color: red; }"]));
    window.document.head.append(link);
    link.remove();
    await window[HAPPY_DOM_API].waitUntilComplete();
    expect(events).toEqual([]);
    window.document.head.append(link);
    await window[HAPPY_DOM_API].waitUntilComplete();
    expect(events).toEqual(["load"]);
    expect(color()).toBe("rgb(255, 0, 0)");
  });

  it("fires error without a sheet for resources it can't read", async () => {
    const { window, link, color, events, task } = setup();
    link.href = "https://example.com/style.css";
    window.document.head.append(link);
    expect(link.sheet).toBe(null);
    await task();
    expect(events).toEqual(["error"]);
    // As in Chromium 158's no-quirks mode, a data: URL that isn't text/css loads an empty
    // sheet.
    link.href = "data:,%23box%20%7B%20color%3A%20red%3B%20%7D";
    expect(link.sheet!.cssRules).toHaveLength(0);
    expect(color()).toBe("rgb(0, 0, 0)");
    await task();
    expect(events).toEqual(["error", "load"]);
  });

  it("loads .css files a dev server serves on the document's origin, with their imports", async () => {
    const dir = mkdtempSync(join(tmpdir(), "nd-served-"));
    writeFileSync(join(dir, "a.css"), "@import url(b.css); #box { color: red; }");
    // b.css imports a.css again: Chromium 158 skips an import of a sheet on the chain.
    writeFileSync(join(dir, "b.css"), "@import url(a.css#x); #box { background-color: blue; }");
    writeFileSync(join(dir, "c.scss"), "#box { color: green; }");
    const asked: string[] = [];
    // Serves /files/<name> from dir, as Vite serves its root.
    const servedFile = (url: string) => {
      asked.push(url);
      const { pathname } = new URL(url);
      return pathname.startsWith("/files/") ? join(dir, pathname.slice(7)) : null;
    };
    const window = new Window({
      html: "<!DOCTYPE html><div id=box></div>",
      url: "http://localhost:3000/",
      [servedFileOption]: servedFile
    } as WindowOptions);
    const box = window.document.getElementById("box")!;
    const events: string[] = [];
    const link = (href: string) => {
      const element = window.document.createElement("link") as HTMLLinkElement;
      element.rel = "stylesheet";
      element.href = href;
      element.onload = () => events.push(`load ${href}`);
      element.onerror = () => events.push(`error ${href}`);
      window.document.head.append(element);
      return element;
    };
    try {
      const sheet = link("/files/a.css?t=1").sheet!;
      // Synchronously, as data: and file: sheets load.
      const style = window.getComputedStyle(box);
      expect([style.color, style.backgroundColor]).toEqual(["rgb(255, 0, 0)", "rgb(0, 0, 255)"]);
      expect(sheet.href).toBe("http://localhost:3000/files/a.css?t=1");
      // a.css?t=1 -> b.css -> a.css#x (another URL than a.css?t=1) -> b.css, a cycle.
      type Sheet = typeof sheet;
      const importedSheet = (parent: Sheet) =>
        (parent.cssRules[0] as unknown as { styleSheet: Sheet }).styleSheet;
      const b = importedSheet(sheet);
      expect([b.cssRules.length, importedSheet(b).cssRules.length]).toEqual([2, 2]);
      // Chromium's rule has no sheet (null); native-dom's has an empty one, as for any
      // import it doesn't load.
      expect(importedSheet(importedSheet(b)).cssRules).toHaveLength(0);
      // Other origins aren't asked, and a file the server would compile isn't read.
      for (const href of ["http://127.0.0.1:3000/files/a.css", "/files/c.scss", "/other/a.css"]) {
        expect(link(href).sheet).toBe(null);
      }
      await new Promise((resolve) => window.setTimeout(resolve, 0));
      expect(events).toEqual([
        "load /files/a.css?t=1",
        "error http://127.0.0.1:3000/files/a.css",
        "error /files/c.scss",
        "error /other/a.css"
      ]);
      expect(asked).toEqual([
        "http://localhost:3000/files/a.css?t=1",
        "http://localhost:3000/files/b.css",
        "http://localhost:3000/files/a.css#x",
        "http://localhost:3000/files/c.scss",
        "http://localhost:3000/other/a.css"
      ]);
      // insertRule loads an import too, and skips a cycle: b.css imports a.css#x, which
      // imports b.css.
      sheet.insertRule("@import url(b.css)", 0);
      expect(importedSheet(importedSheet(importedSheet(sheet))).cssRules).toHaveLength(0);
      // A srcdoc frame, whose origin is opaque, shares the page's server, also for a link in
      // its markup, which the frame's window parses before its constructor returns.
      const frame = window.document.createElement("iframe") as HTMLIFrameElement;
      frame.srcdoc =
        '<!DOCTYPE html><link rel=stylesheet href="http://localhost:3000/files/a.css">' +
        "<div id=box></div>";
      window.document.body.append(frame);
      const frameDocument = frame.contentWindow!.document;
      expect((frameDocument.querySelector("link") as HTMLLinkElement).sheet).not.toBe(null);
      const frameBox = frameDocument.getElementById("box")!;
      expect(frame.contentWindow!.getComputedStyle(frameBox).color).toBe("rgb(255, 0, 0)");
    } finally {
      window.close();
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it("follows rel, type, media, title and disabled", async () => {
    const { window, link, color, task } = setup();
    link.href = css("#box { color: red; }");
    link.rel = "icon";
    window.document.head.append(link);
    expect(link.sheet).toBe(null);
    link.rel = "Stylesheet";
    expect(color()).toBe("rgb(255, 0, 0)");
    link.type = "text/plain";
    expect(link.sheet).toBe(null);
    link.type = "text/css";
    link.media = "print";
    expect(link.sheet!.media.mediaText).toBe("print");
    expect(color()).toBe("rgb(0, 0, 0)");
    link.removeAttribute("media");
    expect(color()).toBe("rgb(255, 0, 0)");

    expect(link.disabled).toBe(false);
    link.disabled = true;
    expect(link.hasAttribute("disabled")).toBe(true);
    expect(link.sheet!.disabled).toBe(true);
    expect(color()).toBe("rgb(0, 0, 0)");
    link.disabled = false;
    expect(color()).toBe("rgb(255, 0, 0)");

    // An alternate sheet needs a title and starts disabled.
    link.rel = "alternate stylesheet";
    expect(link.sheet).toBe(null);
    link.title = "alt";
    expect(link.sheet!.disabled).toBe(true);
    expect(link.sheet!.title).toBe("alt");
    expect(color()).toBe("rgb(0, 0, 0)");
    link.sheet!.disabled = false;
    expect(color()).toBe("rgb(255, 0, 0)");
    await task();
  });

  it("doesn't load without a browsing context or when CSS file loading is disabled", async () => {
    const window = new Window({
      html: "<!DOCTYPE html>",
      settings: { disableCSSFileLoading: true, handleDisabledFileLoadingAsSuccess: true }
    });
    const link = window.document.createElement("link") as HTMLLinkElement;
    link.rel = "stylesheet";
    link.href = css("div { color: red; }");
    const events: string[] = [];
    link.onload = () => events.push("load");
    window.document.head.append(link);
    expect(link.sheet).toBe(null);
    await new Promise((resolve) => window.setTimeout(resolve, 0));
    expect(events).toEqual(["load"]);

    const inert = window.document.implementation.createHTMLDocument("");
    const other = inert.createElement("link") as HTMLLinkElement;
    other.rel = "stylesheet";
    other.href = css("div { color: red; }");
    inert.head.append(other);
    expect(other.sheet).toBe(null);
  });
});
