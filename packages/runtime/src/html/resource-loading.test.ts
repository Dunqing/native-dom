import { describe, expect, it } from "vite-plus/test";
import { HTMLLinkElement, Window } from "../index.js";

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

  it("fires error without a sheet for resources it can't read", async () => {
    const { window, link, color, events, task } = setup();
    link.href = "https://example.com/style.css";
    window.document.head.append(link);
    expect(link.sheet).toBe(null);
    await task();
    expect(events).toEqual(["error"]);
    // As in Chromium's no-quirks mode, a resource that isn't text/css is refused.
    link.href = "data:,%23box%20%7B%20color%3A%20red%3B%20%7D";
    expect(link.sheet).toBe(null);
    expect(color()).toBe("rgb(0, 0, 0)");
    await task();
    expect(events).toEqual(["error", "error"]);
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
