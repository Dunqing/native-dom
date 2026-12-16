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

it("keeps the case of element names created outside HTML (Chromium)", () => {
  const window = new Window();
  const { document } = window;
  const svg = "http://www.w3.org/2000/svg";
  const host = document.createElement("div");
  host.append(
    document.createElementNS(svg, "fooBar"),
    document.createElementNS(svg, "clippath"),
    document.createElementNS(svg, "s:clipPath"),
    document.createElementNS("http://www.w3.org/1999/xhtml", "fooBar"),
    document.createElementNS("urn:x", "p:bAz"),
    document.createElementNS(null, "Qux")
  );
  const expected =
    "<fooBar></fooBar><clippath></clippath><s:clipPath></s:clipPath><fooBar></fooBar>" +
    "<p:bAz></p:bAz><Qux></Qux>";
  expect(host.innerHTML).toBe(expected);
  expect((host.cloneNode(true) as HTMLElement).innerHTML).toBe(expected);
  const other = document.implementation.createHTMLDocument();
  expect((other.importNode(host, true) as HTMLElement).innerHTML).toBe(expected);

  const xml = new window.DOMParser().parseFromString(
    `<r xmlns:s="${svg}"><s:clippath/><svg xmlns="${svg}"><clippath/><clipPath/></svg><Foo/></r>`,
    "application/xml"
  );
  expect([...xml.getElementsByTagName("*")].map((element) => element.tagName)).toEqual([
    "r",
    "s:clippath",
    "svg",
    "clippath",
    "clipPath",
    "Foo"
  ]);
  expect(new window.XMLSerializer().serializeToString(xml)).toBe(
    `<r xmlns:s="${svg}"><s:clippath/><svg xmlns="${svg}"><clippath/><clipPath/></svg><Foo/></r>`
  );
  expect(xml.documentElement.innerHTML).toContain("<s:clippath");

  // A fragment parsed in a created SVG element uses its exact local name as the context.
  const prefixed = document.createElementNS(svg, "s:foreignObject");
  prefixed.innerHTML = "<x-a></x-a>";
  const lowercase = document.createElementNS(svg, "foreignobject");
  lowercase.innerHTML = "<x-a></x-a>";
  const colon = document.createElementNS(svg, "s:a:foreignObject");
  colon.innerHTML = "<x-a></x-a>";
  expect(
    [prefixed, lowercase, colon].map((element) => element.firstElementChild?.namespaceURI)
  ).toEqual(["http://www.w3.org/1999/xhtml", svg, svg]);
  // A parsed element has no prefix: `x:desc` is its whole local name, not the `desc`
  // integration point, while a created lowercase `s:desc` is one.
  const svgHost = document.createElement("div");
  svgHost.innerHTML = "<svg><x:desc></x:desc></svg>";
  const parsed = svgHost.querySelector("svg")!.firstElementChild!;
  parsed.innerHTML = "<x-a></x-a>";
  const created = document.createElementNS(svg, "s:desc");
  created.innerHTML = "<x-a></x-a>";
  expect(parsed.localName).toBe("x:desc");
  expect([parsed, created].map((element) => element.firstElementChild?.namespaceURI)).toEqual([
    svg,
    "http://www.w3.org/1999/xhtml"
  ]);
  window.close();
});
