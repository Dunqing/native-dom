import { expect, it } from "vite-plus/test";
import { HTMLElement, HTMLInputElement, Window } from "./index.js";

it("returns lazy node lists from querySelectorAll", () => {
  const window = new Window("<ul><li class='item'>A</li><li class='item'>B</li></ul>");

  const list = window.document.querySelectorAll(".item");

  expect(list.length).toBe(2);
  expect(list.item(0)?.textContent).toBe("A");
  expect([...list].map((item) => item.textContent)).toEqual(["A", "B"]);
  expect(Array.prototype.slice.call(list).map((item: HTMLElement) => item.textContent)).toEqual([
    "A",
    "B"
  ]);
  const forEachText: string[] = [];
  list.forEach((item) => forEachText.push(item.textContent));
  expect(forEachText).toEqual(["A", "B"]);
  expect([...window.document.body.querySelectorAll("*")].map((item) => item.nodeName)).toEqual([
    "UL",
    "LI",
    "LI"
  ]);
});

it("returns indexed selector collections in document order after insertBefore", () => {
  const window = new Window();
  const parent = window.document.createElement("main");
  const second = window.document.createElement("input");
  const first = window.document.createElement("input");
  second.type = "url";
  second.value = "second";
  second.className = "field target";
  first.type = "url";
  first.value = "first";
  first.className = "field target";
  window.document.body.append(parent);
  parent.append(second);
  parent.insertBefore(first, second);

  const values = (items: readonly unknown[]) =>
    items.map((item) => (item as unknown as HTMLInputElement).value);

  expect(values([...window.document.querySelectorAll('input[type="url"]')])).toEqual([
    "first",
    "second"
  ]);
  expect(values([...parent.querySelectorAll('input[type="url"]')])).toEqual(["first", "second"]);
  expect(values([...window.document.getElementsByTagName("input")])).toEqual(["first", "second"]);
  expect(values([...window.document.getElementsByClassName("target")])).toEqual([
    "first",
    "second"
  ]);
  expect(window.document.querySelector('input[type="url"]')).toBe(first);
});

it("supports selector groups and common combinators", () => {
  const window = new Window(
    "<main><section><p id='first' class='item'></p><span></span><p id='second' class='item'></p><em id='third'></em></section><aside id='side'></aside></main>"
  );

  expect([...window.document.querySelectorAll("section .item")].map((node) => node.id)).toEqual([
    "first",
    "second"
  ]);
  expect([...window.document.querySelectorAll("main > aside")].map((node) => node.id)).toEqual([
    "side"
  ]);
  expect(window.document.querySelector("span + p")?.id).toBe("second");
  expect(window.document.querySelector("p ~ em")?.id).toBe("third");
  expect([...window.document.querySelectorAll("#side, #first")].map((node) => node.id)).toEqual([
    "first",
    "side"
  ]);
  expect(window.document.querySelector("section:has(span)")?.nodeName).toBe("SECTION");
  expect(window.document.querySelector("section:has(> p)")?.nodeName).toBe("SECTION");
  expect(window.document.querySelector("aside:has(span)")).toBeNull();
});

it("supports compound selectors and common attribute operators", () => {
  const window = new Window(
    "<main><a id='target' class='item primary' href='https://example.test/page' data-id='row-42' title='Open details'></a><a id='other' class='item' href='/local'></a></main>"
  );

  expect(window.document.querySelector("a#target")?.id).toBe("target");
  expect(window.document.querySelector("a.item.primary")?.id).toBe("target");
  expect(window.document.querySelector("a.item[data-id^=row]")?.id).toBe("target");
  expect(window.document.querySelector("[href^='https://']")?.id).toBe("target");
  expect(window.document.querySelector("a[href$='/page']")?.id).toBe("target");
  expect(window.document.querySelector("a[title*=details]")?.id).toBe("target");
  expect(window.document.querySelector("a[href*='example.test']")?.id).toBe("target");
  expect(window.document.querySelector("a[href*='EXAMPLE.TEST' i]")?.id).toBe("target");
  expect(
    [...window.document.querySelectorAll("a.item[href*=local]")].map((node) => node.id)
  ).toEqual(["other"]);
});

it("filters case-insensitive attribute selectors inside not()", () => {
  const window = new Window(
    `<main><a id="unsafe" href="JAVASCRIPT:alert(1)"></a><a id="safe" href="https://example.test"></a></main>`
  );

  expect(
    [...window.document.querySelectorAll('a[href]:not([href *= "javascript:" i])')].map(
      (node) => node.id
    )
  ).toEqual(["safe"]);
  expect(window.document.getElementById("unsafe")?.matches('[href *= "javascript:" i]')).toBe(true);
  expect(window.document.getElementById("unsafe")?.matches(':not([href *= "javascript:" i])')).toBe(
    false
  );
});

it("matches simple selectors on detached elements", () => {
  const window = new Window();
  const element = window.document.createElement("div");

  element.id = "panel";
  element.className = "item selected";
  element.setAttribute("data-kind", "primary");

  expect(element.matches(".selected")).toBe(true);
  expect(element.matches(".item.selected")).toBe(true);
  expect(element.matches("div#panel.item[data-kind=primary]")).toBe(true);
  expect(element.matches(".missing")).toBe(false);
  expect(element.matches(".tem")).toBe(false);
});

it("coerces selector inputs and exposes CSS.escape", () => {
  const window = new Window();
  const container = window.document.createElement("div");

  container.innerHTML = `<span><false></false><true></true></span><div class="before:after"></div>`;

  expect(container.querySelectorAll(false as unknown as string).length).toBe(1);
  expect(container.querySelector(true as unknown as string)?.tagName).toBe("TRUE");
  expect(() => container.querySelectorAll(Symbol("test") as unknown as string)).toThrow(TypeError);
  expect(window.CSS.escape("before:after")).toBe("before\\:after");
  expect(container.querySelectorAll(`.${window.CSS.escape("before:after")}`).length).toBe(1);
});

it("throws browser-style errors for invalid selectors", () => {
  const window = new Window();
  const element = window.document.createElement("div");

  expect(() => element.querySelector("1")).toThrow(
    "Failed to execute 'querySelector' on 'HTMLDivElement': '1' is not a valid selector."
  );
  expect(() => element.querySelectorAll("[1")).toThrow(
    "Failed to execute 'querySelectorAll' on 'HTMLDivElement': '[1' is not a valid selector."
  );
  expect(() => element.matches(":not")).toThrow(
    "Failed to execute 'matches' on 'HTMLDivElement': ':not' is not a valid selector."
  );
  expect(() => element.querySelectorAll((() => {}) as unknown as string)).toThrow(
    "Failed to execute 'querySelectorAll' on 'HTMLDivElement': '() => {\n      }' is not a valid selector."
  );
  expect(() => element.querySelector(Symbol("test") as unknown as string)).toThrow(
    "Failed to execute 'querySelector' on 'HTMLDivElement': Cannot convert a Symbol value to a string"
  );
  expect(() => element.matches(Symbol("test") as unknown as string)).toThrow(
    "Cannot convert a Symbol value to a string"
  );
});

it("filters selectors that depend on runtime element state", () => {
  const window = new Window();
  const container = window.document.createElement("section");

  container.innerHTML = `
      <input type="radio" name="op" value="one" checked>
      <input type="radio" name="op" value="two">
      <h2 id="target"></h2>
      <span class="focusable" tabindex="0"></span>
    `;
  window.document.body.appendChild(container);

  const firstRadio = container.children.item(0) as HTMLInputElement;
  const secondRadio = container.children.item(1) as HTMLInputElement;
  const heading = container.children.item(2) as HTMLElement;
  const focusable = container.children.item(3) as HTMLElement;

  expect(container.querySelector('input[name="op"]:checked')).toBe(firstRadio);
  secondRadio.checked = true;
  expect(container.querySelector('input[name="op"]:checked')).toBe(secondRadio);

  // The body activeElement falls back to is not focused, as in Chromium.
  expect(window.document.activeElement).toBe(window.document.body);
  expect(window.document.querySelector(":focus")).toBeNull();
  focusable.focus();
  expect(window.document.querySelector(":focus-visible")).toBe(focusable);
  expect(focusable.matches("span:focus")).toBe(true);

  window.location.hash = "#target";
  expect(container.querySelector(":target")).toBe(heading);
  expect(container.querySelector("h2:target")).toBe(heading);
  window.location.hash = "#missing";
  expect(container.querySelector(":target")).toBeNull();

  expect(container.querySelector("span::before")).toBeNull();
  expect(container.querySelectorAll("::-webkit-inner-spin-button")).toHaveLength(0);
});

it("matches :target anywhere in a selector and follows fragment changes", () => {
  const window = new Window({ url: "https://example.test/page#intro" });
  const document = window.document;
  document.body.innerHTML = `
      <section id="intro"><p id="lead">Lead</p></section>
      <section id="usage"><p id="body">Body</p></section>
      <div id="intro">Duplicate id</div>
      <a name="legacy"></a>
      <h2 id="caf\u00e9">Caf\u00e9</h2>`;
  const ids = (selector: string) =>
    Array.from(document.querySelectorAll(selector), (element) => element.id || element.localName);

  // Only the first element with the fragment's id is the target.
  expect(ids(":target")).toEqual(["intro"]);
  expect(document.querySelector(":target")?.localName).toBe("section");
  expect(ids(":target > p")).toEqual(["lead"]);
  expect(ids("section:not(:target)")).toEqual(["usage"]);
  expect(ids(":is(:target, #usage)")).toEqual(["intro", "usage"]);
  expect(document.getElementById("lead")?.matches(":target p")).toBe(true);
  expect(document.getElementById("lead")?.closest("section:target")?.id).toBe("intro");

  // A fragment change alone, with no tree mutation, must not reuse cached results.
  window.location.hash = "#usage";
  expect(ids(":target > p")).toEqual(["body"]);
  expect(document.getElementById("lead")?.matches(":target p")).toBe(false);

  window.location.hash = "#legacy";
  expect(document.querySelector(":target")?.localName).toBe("a");
  window.location.hash = "#caf%C3%A9";
  expect(ids("h2:target")).toEqual(["caf\u00e9"]);

  // Tree changes move the target without a fragment change.
  window.location.hash = "#later";
  expect(document.querySelector(":target")).toBeNull();
  const later = document.createElement("p");
  later.id = "later";
  document.body.append(later);
  expect(document.querySelector(":target")).toBe(later);
  later.remove();
  expect(document.querySelector(":target")).toBeNull();

  // A document without a browsing context has no target.
  const inert = document.implementation.createHTMLDocument("");
  inert.body.innerHTML = `<p id="later"></p>`;
  expect(inert.querySelector(":target")).toBeNull();
});

it("looks up ids without interpreting them as selectors", () => {
  const window = new Window(
    '<label for="v-0:1">Option</label><button id="v-0:1" role="checkbox"></button>'
  );
  const button = window.document.getElementById("v-0:1") as HTMLElement;
  const label = window.document.querySelector("label") as HTMLElement;

  expect(button.nodeName).toBe("BUTTON");
  expect([...(button.labels ?? [])]).toEqual([label]);
});

it("returns duplicate ids in scoped tree order", () => {
  const window = new Window(
    "<main><section id='same'>First</section><section id='same'>Second</section></main><aside id='same'>Outside</aside>"
  );
  const main = window.document.querySelector("main") as HTMLElement;
  const fragment = window.document.createDocumentFragment();
  const nested = window.document.createElement("div");
  nested.id = "same";
  fragment.append(nested);

  expect(window.document.getElementById("same")?.textContent).toBe("First");
  expect(main.querySelector("#same")?.textContent).toBe("First");
  expect(fragment.getElementById("same")).toBe(nested);
});

it("invalidates cached selector results after mutations", () => {
  const window = new Window("<main><p class='item'>A</p></main>");
  const main = window.document.querySelector("main") as HTMLElement;

  expect(window.document.querySelector(".item")?.textContent).toBe("A");
  expect(window.document.querySelectorAll(".item").length).toBe(1);

  const next = window.document.createElement("p");
  next.className = "item";
  next.textContent = "B";
  main.appendChild(next);

  expect(window.document.querySelector(".item")?.textContent).toBe("A");
  expect(window.document.querySelectorAll(".item").length).toBe(2);
  expect(main.querySelectorAll(".item").length).toBe(2);

  next.className = "other";

  expect(window.document.querySelector(".other")).toBe(next);
  expect(window.document.querySelectorAll(".item").length).toBe(1);
  expect(main.querySelectorAll(".other").length).toBe(1);

  window.document.body.innerHTML = "<section class='item'>Fresh</section>";

  expect(window.document.querySelectorAll(".item").length).toBe(1);
  expect(main.querySelector(".other")).toBe(next);
});

it("keeps selector caches versioned across repeated mutations", () => {
  const window = new Window("<main></main>");
  const main = window.document.querySelector("main") as HTMLElement;

  expect(window.document.querySelectorAll(".marker").length).toBe(0);

  for (let index = 0; index < 300; index++) {
    main.appendChild(window.document.createTextNode("."));
  }

  const marker = window.document.createElement("span");
  marker.className = "marker";
  main.appendChild(marker);

  expect(window.document.querySelector(".marker")).toBe(marker);
  expect(window.document.querySelectorAll(".marker").length).toBe(1);
  expect(main.getElementsByClassName("marker").length).toBe(1);
  expect(marker.matches(".marker")).toBe(true);
  expect(marker.closest("main")).toBe(main);
});
