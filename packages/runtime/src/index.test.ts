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

  it("replaces document body content through body.innerHTML", () => {
    const window = new Window();

    window.document.body.innerHTML = "<section id='next'>Next</section>";

    expect(window.document.getElementById("next")?.nodeName).toBe("SECTION");
    expect(window.document.body.innerHTML).toBe('<section id="next">Next</section>');
  });
});

