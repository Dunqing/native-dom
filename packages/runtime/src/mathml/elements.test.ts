import { expect, it } from "vite-plus/test";
import { Window } from "../index.js";

it("switches MathML annotation-xml HTML integration points back to HTML", () => {
  const window = new Window();

  window.document.body.innerHTML = `
      <math>
        <annotation-xml encoding="text/html">
          <div id="html-child"><span id="html-descendant">HTML</span></div>
        </annotation-xml>
        <mi><span id="math-descendant">Math</span></mi>
      </math>
    `;

  const annotation = window.document.querySelector("annotation-xml");
  const htmlChild = window.document.getElementById("html-child");
  const htmlDescendant = window.document.getElementById("html-descendant");
  const mathDescendant = window.document.getElementById("math-descendant");

  expect(annotation).toBeInstanceOf(window.MathMLElement);
  expect(annotation?.namespaceURI).toBe("http://www.w3.org/1998/Math/MathML");
  expect(htmlChild).toBeInstanceOf(window.HTMLElement);
  expect(htmlChild?.namespaceURI).toBe("http://www.w3.org/1999/xhtml");
  expect(htmlDescendant).toBeInstanceOf(window.HTMLElement);
  expect(htmlDescendant?.namespaceURI).toBe("http://www.w3.org/1999/xhtml");
  // mi is a MathML text integration point too: its HTML children are HTML (Chromium).
  expect(mathDescendant).toBeInstanceOf(window.HTMLElement);
  expect(mathDescendant?.namespaceURI).toBe("http://www.w3.org/1999/xhtml");
});
