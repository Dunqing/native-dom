// Markup setters (innerHTML, outerHTML, insertAdjacentHTML, createContextualFragment):
// argument conversion and the context element a fragment is parsed in. Expected values are Chromium 158's.
import { describe, expect, it } from "vite-plus/test";
import {
  type DocumentFragment,
  Element,
  type HTMLTemplateElement,
  MutationObserver,
  type Text,
  Window
} from "../index.js";

const SVG = "http://www.w3.org/2000/svg";
const MATHML = "http://www.w3.org/1998/Math/MathML";
const HTML = "http://www.w3.org/1999/xhtml";

function documentWithBody() {
  return new Window({ html: "<!doctype html><body><div id=a>x</div></body>" }).document;
}

function errorName(run: () => unknown): string | undefined {
  try {
    run();
  } catch (error) {
    return (error as Error).name;
  }
  return undefined;
}

describe("markup setters convert their argument", () => {
  it("innerHTML and outerHTML treat null as the empty string and stringify the rest", () => {
    const document = documentWithBody();
    const a = document.getElementById("a")!;
    a.innerHTML = null as unknown as string;
    expect(a.innerHTML).toBe("");
    a.innerHTML = undefined as unknown as string;
    expect(a.innerHTML).toBe("undefined");
    a.innerHTML = 5 as unknown as string;
    expect(a.innerHTML).toBe("5");
    a.innerHTML = { toString: () => "<b>o</b>" } as unknown as string;
    expect(a.innerHTML).toBe("<b>o</b>");

    a.outerHTML = 7 as unknown as string;
    expect(document.body.innerHTML).toBe("7");
    const b = document.body.appendChild(document.createElement("b"));
    b.outerHTML = null as unknown as string;
    expect(document.body.innerHTML).toBe("7");
  });

  it("insertAdjacentHTML and insertAdjacentText stringify null as 'null'", () => {
    const document = documentWithBody();
    const a = document.getElementById("a")!;
    a.insertAdjacentHTML("beforeend", 7 as unknown as string);
    a.insertAdjacentHTML("beforeend", null as unknown as string);
    a.insertAdjacentText("beforeend", 8 as unknown as string);
    expect(a.textContent).toBe("x7null8");
    expect((a.lastChild as unknown as Text).data).toBe("8");
  });

  it("shadow root and template innerHTML convert like an element's", () => {
    const document = documentWithBody();
    const shadow = document.createElement("div").attachShadow({ mode: "open" });
    shadow.innerHTML = 5 as unknown as string;
    expect(shadow.innerHTML).toBe("5");
    shadow.innerHTML = null as unknown as string;
    expect(shadow.innerHTML).toBe("");
    shadow.innerHTML = undefined as unknown as string;
    expect(shadow.innerHTML).toBe("undefined");
    const template = document.createElement("template") as HTMLTemplateElement;
    template.innerHTML = 6 as unknown as string;
    expect(template.innerHTML).toBe("6");
    template.innerHTML = null as unknown as string;
    expect(template.content.childNodes.length).toBe(0);
  });
});

describe("insertAdjacentHTML, outerHTML and createContextualFragment parse in the real context", () => {
  it("parses table rows in a table section or table context", () => {
    const document = documentWithBody();
    const table = document.body.appendChild(document.createElement("table"));
    table.insertAdjacentHTML("beforeend", "<tr><td>x</td></tr>");
    table.querySelector("tr")!.insertAdjacentHTML("afterend", "<tr><td>y</td></tr>");
    expect(table.innerHTML).toBe("<tbody><tr><td>x</td></tr><tr><td>y</td></tr></tbody>");

    const tbody = document.createElement("tbody");
    tbody.insertAdjacentHTML("beforeend", "<tr><td>x</td></tr>");
    expect(tbody.innerHTML).toBe("<tr><td>x</td></tr>");
    const tr = document.createElement("tr");
    tr.insertAdjacentHTML("afterbegin", "<tr><td>x</td></tr><option>o</option>");
    expect(tr.innerHTML).toBe("<td>x</td><option>o</option>");
  });

  it("parses options in a select context", () => {
    const document = documentWithBody();
    const select = document.body.appendChild(document.createElement("select"));
    select.insertAdjacentHTML("beforeend", "<option>a<div>z</div>");
    expect(select.innerHTML).toBe("<option>a<div>z</div></option>");
  });

  it("uses the same contexts with a mutation observer or custom elements defined", () => {
    const window = new Window({ html: "<!doctype html><body></body>" });
    const document = window.document;
    const records: unknown[] = [];
    new MutationObserver((list) => records.push(...list)).observe(document.body, {
      childList: true,
      subtree: true
    });
    const table = document.body.appendChild(document.createElement("table"));
    table.insertAdjacentHTML("beforeend", "<tr><td>x</td></tr>");
    table.querySelector("tr")!.insertAdjacentHTML("afterend", "<tr><td>y</td></tr>");
    expect(table.innerHTML).toBe("<tbody><tr><td>x</td></tr><tr><td>y</td></tr></tbody>");
    const td = table.querySelector("td")!;
    td.outerHTML = "<th>h</th>";
    expect(table.querySelector("tr")!.innerHTML).toBe("<th>h</th>");
  });

  it("parses the outerHTML replacement in the parent's context", () => {
    const document = documentWithBody();
    const table = document.createElement("table");
    table.innerHTML = "<tbody><tr><td>a</td></tr></tbody>";
    table.querySelector("tr")!.outerHTML = "<tr><td>b</td></tr><tr><td>c</td></tr>";
    table.querySelector("td")!.outerHTML = "<th>h</th>";
    expect(table.innerHTML).toBe("<tbody><tr><th>h</th></tr><tr><td>c</td></tr></tbody>");

    // A fragment parent gives a body context.
    const fragment = document.createDocumentFragment();
    fragment.appendChild(document.createElement("p")).outerHTML = "<b></b><td>x</td>";
    expect([fragment.childNodes.length, fragment.lastChild!.nodeName]).toEqual([2, "#text"]);
  });

  it("parses createContextualFragment in the start node's context", () => {
    const document = documentWithBody();
    const range = document.createRange();
    const names = (fragment: DocumentFragment) =>
      [...fragment.childNodes].map((node) => node.nodeName).join(",");
    const out: string[] = [];
    for (const name of ["table", "tbody", "tr", "select", "p"]) {
      const element = document.body.appendChild(document.createElement(name));
      range.selectNodeContents(element);
      out.push(
        `${name}:${names(range.createContextualFragment("<tr><td>x</td></tr><option>o</option>"))}`
      );
    }
    expect(out).toEqual([
      "table:TBODY,OPTION",
      "tbody:TR,OPTION",
      "tr:TD,OPTION",
      "select:#text,OPTION",
      "p:#text,OPTION"
    ]);
    // The document as start node, and the html element, give a body context.
    range.selectNode(document.documentElement);
    expect(names(range.createContextualFragment("<tr><td>x</td></tr><p>z"))).toBe("#text,P");
    range.selectNodeContents(document.documentElement);
    expect(names(range.createContextualFragment("<tr><td>x</td></tr><p>z"))).toBe("#text,P");
    // A comment start node: its parent element.
    const comment = document.body
      .appendChild(document.createElement("tr"))
      .appendChild(document.createComment("c"));
    range.selectNode(comment);
    expect(names(range.createContextualFragment("<td>x</td>"))).toBe("TD");
  });

  it("validates the position and the parent", () => {
    const document = documentWithBody();
    const a = document.getElementById("a")!;
    expect(errorName(() => a.insertAdjacentText("nope", ""))).toBe("SyntaxError");
    expect(errorName(() => a.insertAdjacentHTML("nope", ""))).toBe("SyntaxError");
    const detached = document.createElement("e");
    expect(errorName(() => detached.insertAdjacentHTML("beforebegin", "x"))).toBe(
      "NoModificationAllowedError"
    );
    expect(errorName(() => detached.insertAdjacentHTML("afterend", "x"))).toBe(
      "NoModificationAllowedError"
    );
    expect(detached.insertAdjacentText("afterend", "x")).toBeUndefined();
    const root = document.documentElement;
    expect(errorName(() => root.insertAdjacentHTML("beforebegin", "x"))).toBe(
      "NoModificationAllowedError"
    );
    expect(errorName(() => root.insertAdjacentText("afterend", "x"))).toBe("HierarchyRequestError");
    expect(errorName(() => (root.outerHTML = "<html><body>z"))).toBe("NoModificationAllowedError");
    // An empty text is still a text node.
    const empty = document.createElement("div");
    empty.insertAdjacentText("beforeend", "");
    expect(empty.childNodes.length).toBe(1);
  });
});

describe("innerHTML parses in the element's own context", () => {
  it("parses textarea and title contents as RCDATA", () => {
    const document = documentWithBody();
    const textarea = document.createElement("textarea");
    textarea.innerHTML = "<b>x</b>&amp;";
    expect([textarea.childNodes.length, textarea.textContent]).toEqual([1, "<b>x</b>&"]);
    const title = document.createElement("title");
    title.innerHTML = "a&amp;b<i>";
    expect([title.childNodes.length, title.textContent, title.innerHTML]).toEqual([
      1,
      "a&b<i>",
      "a&amp;b&lt;i&gt;"
    ]);
  });

  it("parses SVG and MathML contents as foreign content", () => {
    const document = new Window({
      html: "<body><svg id=s></svg><math id=m></math></body>"
    }).document;
    const svg = document.getElementById("s")!;
    svg.innerHTML = '<path d="a"/><path d="b"/><linearGradient id="g"/>';
    expect(svg.childNodes.length).toBe(3);
    expect(svg.innerHTML).toBe(
      '<path d="a"></path><path d="b"></path><linearGradient id="g"></linearGradient>'
    );
    expect([...svg.children].map((child) => `${child.namespaceURI} ${child.localName}`)).toEqual([
      `${SVG} path`,
      `${SVG} path`,
      `${SVG} linearGradient`
    ]);
    expect(svg.lastElementChild!.constructor.name).toBe("SVGLinearGradientElement");
    expect(svg.lastElementChild!.tagName).toBe("linearGradient");

    const math = document.getElementById("m")!;
    math.innerHTML = "<mi>x</mi><mo/><mn>1</mn>";
    expect(math.innerHTML).toBe("<mi>x</mi><mo></mo><mn>1</mn>");
    expect(math.firstElementChild!.namespaceURI).toBe(MATHML);
  });

  it("parses HTML at SVG and MathML integration points", () => {
    const document = documentWithBody();
    const title = document.createElementNS(SVG, "title");
    title.innerHTML = "a<b>c</b>";
    expect(
      [...title.childNodes].map((node) =>
        node instanceof Element ? `${node.nodeName} ${node.namespaceURI}` : node.nodeName
      )
    ).toEqual(["#text", `B ${HTML}`]);
    const foreignObject = document.createElementNS(SVG, "foreignObject");
    foreignObject.innerHTML = "<p>x</p><circle/><svg><circle/></svg>";
    expect(
      [...foreignObject.querySelectorAll("*")].map((e) => `${e.namespaceURI} ${e.localName}`)
    ).toEqual([`${HTML} p`, `${HTML} circle`, `${SVG} svg`, `${SVG} circle`]);
    const annotation = document.createElementNS(MATHML, "annotation-xml");
    annotation.setAttribute("encoding", "text/html");
    annotation.innerHTML = "<p>z</p><mi/>";
    expect([...annotation.children].map((e) => `${e.namespaceURI} ${e.localName}`)).toEqual([
      `${HTML} p`,
      `${HTML} mi`
    ]);
  });

  it("parses in a context outside HTML, SVG and MathML in that namespace", () => {
    const document = documentWithBody();
    const other = document.createElementNS("urn:x", "foo");
    other.innerHTML = "<b>x</b><circle/>";
    expect([...other.children].map((e) => `${e.namespaceURI} ${e.localName}`)).toEqual([
      `${HTML} b`,
      "urn:x circle"
    ]);
    const none = document.createElementNS(null, "div");
    none.innerHTML = "<b>x</b><tr><td>y";
    expect(none.innerHTML).toBe("<b>x</b><tr><td>y</td></tr>");
    expect(none.querySelector("td")!.namespaceURI).toBeNull();
    // Inserted next to an element in that namespace, the markup gets its parent's.
    const parent = document.createElementNS("urn:x", "p");
    parent
      .appendChild(document.createElementNS("urn:x", "c"))
      .insertAdjacentHTML("afterend", "<d/>");
    expect(parent.lastElementChild!.namespaceURI).toBe("urn:x");
  });
});
