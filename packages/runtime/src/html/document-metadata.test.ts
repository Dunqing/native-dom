import { expect, it } from "vite-plus/test";
import {
  Element,
  HTMLAnchorElement,
  HTMLBaseElement,
  HTMLLinkElement,
  HTMLMetaElement,
  HTMLStyleElement,
  Window
} from "../index.js";

it("gives a style element a sheet only for CSS and replaces it on each update", async () => {
  const window = new Window();
  const { document } = window;
  const style = document.createElement("style") as HTMLStyleElement;
  style.type = "no/mime";
  style.textContent = "body { color: green; }";
  let loads = 0;
  style.addEventListener("load", () => loads++);
  document.head.append(style);

  expect(style.sheet).toBeNull();
  expect(window.getComputedStyle(document.body).color).toBe("rgb(0, 0, 0)");
  style.type = "TEXT/CSS";
  expect([...document.styleSheets]).toEqual([style.sheet]);
  expect(window.getComputedStyle(document.body).color).toBe("rgb(0, 128, 0)");
  style.type = " text/css ";
  expect([...document.styleSheets]).toEqual([]);
  style.removeAttribute("type");

  const sheet = style.sheet!;
  style.append(document.createComment(""));
  expect(style.sheet).not.toBe(sheet);
  expect(sheet.ownerNode).toBeNull();
  expect(style.sheet!.rules).toBe(style.sheet!.cssRules);
  expect(style.sheet!.addRule("p", "color: red")).toBe(-1);
  expect(style.sheet!.cssRules[1].cssText).toBe("p { color: red; }");
  style.sheet!.removeRule(1);
  expect(style.sheet!.cssRules).toHaveLength(1);

  await new Promise((resolve) => setTimeout(resolve, 0));
  expect(loads).toBe(1);
  style.textContent = "body { color: blue; }";
  await new Promise((resolve) => setTimeout(resolve, 0));
  expect(loads).toBe(2);
});

it("resolves URLs against the first base element and the content-language pragma", () => {
  const window = new Window({ url: "https://example.test/dir/page.html" });
  const { document } = window;
  document.head.innerHTML =
    '<base href="data:/,x"><base href="https://cdn.example.test/">' +
    '<meta http-equiv="content-language" content="de-DE">';
  const link = document.createElement("a") as HTMLAnchorElement;
  link.href = "blah";

  // A data: base URL falls back to the document's URL.
  expect(link.href).toBe("https://example.test/dir/blah");
  document.querySelector("base")!.remove();
  expect(link.href).toBe("https://cdn.example.test/blah");
  expect((document.querySelector("base") as HTMLBaseElement).href).toBe(
    "https://cdn.example.test/"
  );

  const meta = document.createElement("meta") as HTMLMetaElement;
  meta.httpEquiv = "content-language";
  meta.content = "fr";
  document.head.append(meta);
  expect(document.querySelector(":root:lang(fr)")).toBe(document.documentElement);
  meta.remove();
  expect(document.querySelector(":root:lang(fr)")).toBe(document.documentElement);
  expect((document.createElement("link") as HTMLLinkElement).fetchPriority).toBe("auto");
});

it('doesn\'t style an empty lang with :lang(""), as Chromium does', () => {
  const window = new Window();
  const { document } = window;
  document.head.innerHTML = '<style>:lang(""){--empty:1} :lang(fr){--fr:1}</style>';
  document.body.innerHTML = '<p lang="">x</p><p lang="fr">y</p>';
  const [empty, fr] = document.querySelectorAll("p");
  expect(window.getComputedStyle(empty).getPropertyValue("--empty")).toBe("");
  expect(window.getComputedStyle(fr).getPropertyValue("--fr")).toBe("1");
  window.close();
});

it("takes the page color scheme from the first valid meta color-scheme", () => {
  const window = new Window();
  const { document } = window;
  const root = document.documentElement;
  const host = document.createElement("div");
  document.body.append(host);
  const inner = document.createElement("span");
  host.attachShadow({ mode: "open" }).append(inner);
  const style = document.createElement("style");
  style.textContent =
    ":root, span { color: CanvasText } @media (prefers-color-scheme: dark) { :root { width: 1px } }";
  document.head.append(style);
  const color = (element: Element) => window.getComputedStyle(element).color;
  const light = color(root);

  const meta = document.createElement("meta") as HTMLMetaElement;
  meta.name = "Color-Scheme";
  meta.content = ",,invalid";
  document.head.append(meta);
  expect(color(root)).toBe(light);
  meta.content = " only dark ";
  const dark = color(root);
  expect(dark).not.toBe(light);
  expect(color(inner)).toBe(dark);
  expect(window.getComputedStyle(root).getPropertyValue("color-scheme")).toBe("normal");
  // prefers-color-scheme still follows the (light) preference.
  expect(window.getComputedStyle(root).width).not.toBe("1px");

  // The first meta whose content parses applies.
  const first = document.createElement("meta");
  first.setAttribute("name", "color-scheme");
  first.setAttribute("content", "light dark");
  document.head.prepend(first);
  expect(color(root)).toBe(light);
  first.remove();
  expect(color(root)).toBe(dark);
  meta.removeAttribute("name");
  expect(color(root)).toBe(light);
  meta.name = "color-scheme";
  expect(color(root)).toBe(dark);
  document.head.remove();
  expect(color(root)).toBe(light);
});

it("fires trusted load events at link and style elements (Chromium)", async () => {
  const window = new Window();
  const { document } = window;
  const link = document.createElement("link") as HTMLLinkElement;
  link.rel = "stylesheet";
  link.href = "data:text/css,p{}";
  const linkLoad = new Promise((resolve) =>
    link.addEventListener("load", (event) => resolve(event.isTrusted))
  );
  const style = document.createElement("style");
  style.textContent = "p {}";
  const styleLoad = new Promise((resolve) =>
    style.addEventListener("load", (event) => resolve(event.isTrusted))
  );
  document.head.append(link, style);
  expect(await Promise.all([linkLoad, styleLoad])).toEqual([true, true]);
  window.close();
});
