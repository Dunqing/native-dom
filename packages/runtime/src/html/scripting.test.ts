import { expect, it } from "vite-plus/test";
import { HAPPY_DOM_API } from "../internal-symbols.js";
import {
  DocumentFragment,
  HTMLElement,
  HTMLLinkElement,
  HTMLScriptElement,
  HTMLTemplateElement,
  Window
} from "../index.js";

it("adopts template content with the template wrapper", () => {
  const sourceWindow = new Window();
  const targetWindow = new Window();
  const template = sourceWindow.document.createElement("template") as HTMLTemplateElement;
  const content = template.content;

  template.innerHTML = "<button>Save</button>";
  const button = template.content.firstElementChild;
  const adopted = targetWindow.document.adoptNode(template);

  expect(adopted).toBe(template);
  expect(adopted.content).toBe(content);
  expect(adopted.ownerDocument).toBe(targetWindow.document);
  expect(adopted.content.ownerDocument).toBe(targetWindow.document);
  expect(button?.ownerDocument).toBe(targetWindow.document);
  expect(adopted.innerHTML).toBe("<button>Save</button>");
});

it("imports template content across documents", () => {
  const sourceWindow = new Window();
  const targetWindow = new Window();
  const template = sourceWindow.document.createElement("template") as HTMLTemplateElement;

  template.innerHTML = "<button>Save</button>";

  const imported = targetWindow.document.importNode(template, true) as HTMLTemplateElement;

  expect(imported.ownerDocument).toBe(targetWindow.document);
  expect(imported.childNodes.length).toBe(0);
  expect(imported.innerHTML).toBe("<button>Save</button>");
  expect(imported.getInnerHTML()).toBe("<button>Save</button>");
  expect(imported.getHTML()).toBe("<button>Save</button>");
  expect(imported.content.firstChild?.ownerDocument).toBe(targetWindow.document);

  const host = targetWindow.document.createElement("section");
  host.appendChild(imported);
  expect(host.getInnerHTML()).toBe("<template><button>Save</button></template>");
  expect(host.getHTML()).toBe("<template><button>Save</button></template>");
});

it("evaluates connected inline scripts when JavaScript evaluation is enabled", () => {
  const key = "__nativeDomInlineScriptResult";
  const window = new Window({ settings: { enableJavaScriptEvaluation: true } });
  const disabledWindow = new Window();
  const script = window.document.createElement("script");
  const disabledScript = disabledWindow.document.createElement("script");

  try {
    script.textContent = `globalThis.${key} = (globalThis.${key} ?? 0) + 1`;
    window.document.body.appendChild(script);
    expect((globalThis as unknown as Record<string, number>)[key]).toBe(1);

    script.remove();
    window.document.body.appendChild(script);
    expect((globalThis as unknown as Record<string, number>)[key]).toBe(1);

    const fragment = window.document.createDocumentFragment();
    const fragmentScript = window.document.createElement("script");
    fragmentScript.textContent = `globalThis.${key} += 1`;
    fragment.appendChild(fragmentScript);
    window.document.body.appendChild(fragment);
    expect((globalThis as unknown as Record<string, number>)[key]).toBe(2);

    disabledScript.textContent = `globalThis.${key} = 99`;
    disabledWindow.document.body.appendChild(disabledScript);
    expect((globalThis as unknown as Record<string, number>)[key]).toBe(2);
  } finally {
    delete (globalThis as unknown as Record<string, number>)[key];
  }
});

it("skips script settings for insertions without elements with steps", () => {
  const window = new Window();
  const { body } = window.document;
  let reads = 0;
  Object.defineProperty(window[HAPPY_DOM_API].settings, "enableJavaScriptEvaluation", {
    get() {
      reads++;
      return false;
    }
  });
  const div = window.document.createElement("div");
  const fragment = window.document.createDocumentFragment();
  fragment.appendChild(window.document.createElement("span"));
  body.appendChild(div);
  body.insertBefore(fragment, div);
  body.append(div, window.document.createElement("p"));
  expect(reads).toBe(0);
});

it("keeps opt-in script order and tree boundaries when inserting fragments and batches", () => {
  const window = new Window({ settings: { enableJavaScriptEvaluation: true } });
  const { document } = window;
  const calls: string[] = [];
  Object.defineProperty(window, "eval", { value: (code: string) => calls.push(code) });
  function script(text: string) {
    const element = document.createElement("script");
    element.textContent = text;
    return element;
  }
  const host = document.createElement("div");
  const root = host.attachShadow({ mode: "open" });
  root.appendChild(script("shadow"));
  host.appendChild(script("nested"));
  const fragment = document.createDocumentFragment();
  fragment.append(host, script("sibling"));
  expect(calls).toEqual([]);
  document.body.insertBefore(fragment, null);
  expect(calls).toEqual(["nested", "sibling"]);
  root.appendChild(script("direct"));
  document.body.replaceChildren(script("first"), host, script("last"));
  expect(calls).toEqual(["nested", "sibling", "direct", "first", "last"]);
});

it("supports basic script and link elements", () => {
  const window = new Window("", "https://example.test/base/page.html");
  const script = window.document.createElement("script") as HTMLScriptElement;
  const link = window.document.createElement("link") as HTMLLinkElement;

  expect(script).toBeInstanceOf(window.HTMLScriptElement);
  expect(script.src).toBe("");
  expect(script.type).toBe("");
  expect(script.async).toBe(false);
  expect(script.defer).toBe(false);
  expect(script.crossOrigin).toBe("");
  expect(script.integrity).toBe("");
  expect(script.noModule).toBe(false);
  expect(script.referrerPolicy).toBe("");
  expect(script.text).toBe("");

  script.src = "/app.js";
  script.type = "module";
  script.charset = "utf-8";
  script.lang = "ts";
  script.async = true;
  script.defer = true;
  script.crossOrigin = "anonymous";
  script.integrity = "sha";
  script.noModule = true;
  script.referrerPolicy = "no-referrer";
  script.text = "console.log(1)";

  expect(script.src).toBe("https://example.test/app.js");
  expect(script.getAttribute("src")).toBe("/app.js");
  expect(script.textContent).toBe("console.log(1)");
  expect(script.outerHTML).toBe(
    '<script src="/app.js" type="module" charset="utf-8" lang="ts" async="" defer="" crossorigin="anonymous" integrity="sha" nomodule="" referrerpolicy="no-referrer">console.log(1)</script>'
  );

  expect(link).toBeInstanceOf(window.HTMLLinkElement);
  expect(link.href).toBe("");
  expect(link.rel).toBe("");
  expect(link.as).toBe("");
  expect(link.type).toBe("");
  expect(link.media).toBe("");
  expect(link.crossOrigin).toBe("");
  expect(link.referrerPolicy).toBe("");
  expect(link.disabled).toBe(false);
  expect(link.sheet).toBeNull();

  link.href = "/style.css";
  link.rel = "stylesheet";
  link.as = "style";
  link.type = "text/css";
  link.media = "screen";
  link.crossOrigin = "use-credentials";
  link.referrerPolicy = "origin";
  // As in Chromium, disabled reflects the attribute.
  link.disabled = true;

  expect(link.href).toBe("https://example.test/style.css");
  expect(link.getAttribute("href")).toBe("/style.css");
  expect(link.disabled).toBe(true);
  expect(link.outerHTML).toBe(
    '<link href="/style.css" rel="stylesheet" as="style" type="text/css" media="screen" crossorigin="use-credentials" referrerpolicy="origin" disabled="">'
  );
});

it("stores template markup in a document fragment", () => {
  const window = new Window();
  const template = window.document.createElement("template") as HTMLTemplateElement;

  template.innerHTML = "<button>Save</button><span>Next</span>";

  expect(template).toBeInstanceOf(HTMLTemplateElement);
  expect(template.childNodes.length).toBe(0);
  expect(template.content).toBeInstanceOf(DocumentFragment);
  expect(template.innerHTML).toBe("<button>Save</button><span>Next</span>");
  expect("innerHTML" in template.content).toBe(false);
  expect(template.content.firstChild).toBeInstanceOf(HTMLElement);
  expect((template.content.firstChild as HTMLElement).outerHTML).toBe("<button>Save</button>");
  expect(template.content.firstChild?.cloneNode(true).textContent).toBe("Save");
  expect(template.outerHTML).toBe("<template><button>Save</button><span>Next</span></template>");
  expect(template.cloneNode(true)).toBeInstanceOf(HTMLTemplateElement);
  expect((template.cloneNode(true) as HTMLTemplateElement).innerHTML).toBe(
    "<button>Save</button><span>Next</span>"
  );
});

it("exposes parser-created template content as a detached fragment", () => {
  const window = new Window(
    "<template id='tpl'><button id='save'>Save</button><span>Next</span></template>"
  );
  const template = window.document.getElementById("tpl") as HTMLTemplateElement;

  expect(template).toBeInstanceOf(HTMLTemplateElement);
  expect(template.childNodes.length).toBe(0);
  expect(template.innerHTML).toBe('<button id="save">Save</button><span>Next</span>');
  expect(template.outerHTML).toBe(
    '<template id="tpl"><button id="save">Save</button><span>Next</span></template>'
  );
  expect(template.textContent).toBe("");
  expect(template.content.textContent).toBe("SaveNext");
  expect(window.document.getElementById("save")).toBeNull();
  expect((template.content.firstChild as HTMLElement).id).toBe("save");
});

it("keeps template child mutations on the element, not its content", () => {
  const window = new Window();
  const template = window.document.createElement("template") as HTMLTemplateElement;
  const div = window.document.createElement("div");
  const span = window.document.createElement("span");
  const em = window.document.createElement("em");
  const strong = window.document.createElement("strong");

  div.textContent = "A";
  span.textContent = "B";
  em.textContent = "C";
  strong.textContent = "D";

  // As in the DOM standard and Chromium, only the parser and innerHTML target content.
  template.appendChild(div);
  template.appendChild(span);
  template.insertBefore(em, span);
  const removed = template.replaceChild(strong, em);
  template.removeChild(div);

  expect(template.childNodes.length).toBe(2);
  expect(template.content.childNodes.length).toBe(0);
  expect(template.firstChild).toBe(strong);
  expect(template.lastChild).toBe(span);
  expect(removed.parentNode).toBeNull();
  expect(template.innerHTML).toBe("");
  // Serialization writes a template's content, not its children.
  expect(template.outerHTML).toBe("<template></template>");

  template.innerHTML = "<p>Content</p>";
  expect(template.content.childNodes.length).toBe(1);
  expect(template.childNodes.length).toBe(2);
  template.replaceChildren("Start ", window.document.createElement("button"));
  expect(template.childNodes.length).toBe(2);
  expect(template.innerHTML).toBe("<p>Content</p>");
});
