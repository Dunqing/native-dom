import { describe, expect, it } from "vitest";
import { HTMLElement, Window } from "./index.js";

describe("runtime wrappers", () => {
  it("wraps parsed body content from the native core", () => {
    const window = new Window("<main id='app'><p>Hello <b>DOM</b></p></main>");

    const app = window.document.getElementById("app");

    expect(app).toBeInstanceOf(HTMLElement);
    expect(app?.nodeName).toBe("MAIN");
    expect(app?.textContent).toBe("Hello DOM");
    expect(window.document.body.innerHTML).toBe(
      '<main id="app"><p>Hello <b>DOM</b></p></main>'
    );
  });

  it("preserves wrapper identity for repeated queries", () => {
    const window = new Window("<button id='save'>Save</button>");

    expect(window.document.querySelector("#save")).toBe(
      window.document.getElementById("save")
    );
  });

  it("returns lazy node lists from querySelectorAll", () => {
    const window = new Window("<ul><li class='item'>A</li><li class='item'>B</li></ul>");

    const list = window.document.querySelectorAll(".item");

    expect(list.length).toBe(2);
    expect(list.item(0)?.textContent).toBe("A");
    expect([...list].map((item) => item.textContent)).toEqual(["A", "B"]);
  });

  it("replaces document body content through body.innerHTML", () => {
    const window = new Window();

    window.document.body.innerHTML = "<section id='next'>Next</section>";

    expect(window.document.getElementById("next")?.nodeName).toBe("SECTION");
    expect(window.document.body.innerHTML).toBe('<section id="next">Next</section>');
  });

  it("creates elements, attributes, and text nodes through native mutations", () => {
    const window = new Window();
    const card = window.document.createElement("article");
    const text = window.document.createTextNode("Hello");

    card.id = "card";
    card.className = "panel selected";
    card.setAttribute("data-kind", "demo");
    card.appendChild(text);
    window.document.body.appendChild(card);

    expect(window.document.getElementById("card")).toBe(card);
    expect(window.document.querySelector(".selected")).toBe(card);
    expect(card.getAttribute("data-kind")).toBe("demo");
    expect(card.outerHTML).toBe(
      '<article class="panel selected" data-kind="demo" id="card">Hello</article>'
    );
  });

  it("sets textContent through native mutations", () => {
    const window = new Window();
    const element = window.document.createElement("div");

    element.textContent = "Updated";
    window.document.body.appendChild(element);

    expect(element.textContent).toBe("Updated");
    expect(window.document.body.innerHTML).toBe("<div>Updated</div>");
  });

  it("dispatches click events with bubbling", () => {
    const window = new Window();
    const parent = window.document.createElement("section");
    const button = window.document.createElement("button");
    const calls: string[] = [];

    button.addEventListener("click", (event) => {
      calls.push(`button:${event.target === button}:${event.currentTarget === button}`);
    });
    parent.addEventListener("click", (event) => {
      calls.push(`parent:${event.target === button}:${event.currentTarget === parent}`);
    });

    parent.appendChild(button);
    window.document.body.appendChild(parent);
    button.click();

    expect(calls).toEqual(["button:true:true", "parent:true:true"]);
  });
});
