import { expect, it } from "vite-plus/test";
import { HTMLElement, Window } from "../index.js";

it("serializes raw-text, void, and SVG elements by the HTML serialization rules", () => {
  const window = new Window();
  const { document } = window;
  document.body.innerHTML =
    "<script>if (a < b && c) f()</script><style>.a > .b {}</style><noscript><img src=x></noscript>" +
    "<div title='a<b>&quot; '>x&nbsp;</div><keygen>" +
    "<svg viewBox='0 0 1 1'><style>.a > .b {}</style><foreignObject><style>p > a {}</style></foreignObject></svg>";

  expect(document.body.innerHTML).toBe(
    "<script>if (a < b && c) f()</script><style>.a > .b {}</style><noscript><img src=x></noscript>" +
      '<div title="a&lt;b&gt;&quot;&nbsp;">x&nbsp;</div><keygen>' +
      '<svg viewBox="0 0 1 1"><style>.a &gt; .b {}</style><foreignObject><style>p > a {}</style></foreignObject></svg>'
  );
  expect(document.querySelector("script")?.innerHTML).toBe("if (a < b && c) f()");

  const svg = document.createElementNS("http://www.w3.org/2000/svg", "svg");
  const style = document.createElementNS("http://www.w3.org/2000/svg", "style");
  style.textContent = "a > b";
  svg.appendChild(style);
  expect(svg.outerHTML).toBe("<svg><style>a &gt; b</style></svg>");

  const parent = document.createElement("section");
  const host = parent.appendChild(document.createElement("div"));
  const shadowRoot = host.attachShadow({ mode: "open", serializable: true });
  shadowRoot.innerHTML = "<style>:host > p {}</style><p>x</p>";
  expect(parent.getHTML({ serializableShadowRoots: true })).toBe(
    '<div><template shadowrootmode="open" shadowrootserializable=""><style>:host > p {}</style><p>x</p></template></div>'
  );
});

it("tracks customized built-in is values for serializers", () => {
  const window = new Window();
  const element = window.document.createElement("div", { is: "custom-element" });

  expect((element as unknown as Record<symbol, unknown>)[Symbol.for("isValue")]).toBe(
    "custom-element"
  );
});

it("replaces document body content through body.innerHTML", () => {
  const window = new Window();
  const body = window.document.body;

  window.document.body.innerHTML = "<section id='next'>Next</section>";

  expect(window.document.body).toBe(body);
  expect(window.document.head.nodeName).toBe("HEAD");
  expect(window.document.getElementById("next")?.nodeName).toBe("SECTION");
  expect(window.document.body.innerHTML).toBe('<section id="next">Next</section>');
});

it("replaces element children through innerHTML without replacing the document", () => {
  const window = new Window("<main id='app'><p>Old</p></main>");
  const app = window.document.getElementById("app") as HTMLElement;
  const body = window.document.body;

  app.innerHTML = "<section><h1>New</h1><p id='copy'>Copy</p></section>";

  expect(window.document.body).toBe(body);
  expect(window.document.getElementById("app")).toBe(app);
  expect(window.document.getElementById("copy")?.textContent).toBe("Copy");
  expect(app.innerHTML).toBe('<section><h1>New</h1><p id="copy">Copy</p></section>');
});

it("serializes HTML as XML with escaped script text and a raw no-break space, as Chromium", () => {
  const window = new Window({ html: "<!DOCTYPE html><body></body>" });
  const { document } = window;
  const div = document.createElement("div");
  div.innerHTML = "<p>x&nbsp;</p><script>a<b</script>";
  expect(new window.XMLSerializer().serializeToString(div)).toBe(
    '<div xmlns="http://www.w3.org/1999/xhtml"><p>x\u00a0</p><script>a&lt;b</script></div>'
  );
  expect("innerHTML" in document.createDocumentFragment()).toBe(false);
  expect(div.attachShadow({ mode: "open" }).innerHTML).toBe("");
});
