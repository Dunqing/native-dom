import { expect, it } from "vite-plus/test";
import {
  CSSStyleDeclaration,
  Element,
  Event,
  HTMLAreaElement,
  HTMLAudioElement,
  HTMLBaseElement,
  HTMLBodyElement,
  HTMLDataElement,
  HTMLDataListElement,
  HTMLElement,
  HTMLEmbedElement,
  HTMLFieldSetElement,
  HTMLFormElement,
  HTMLIFrameElement,
  HTMLLegendElement,
  HTMLLIElement,
  HTMLLinkElement,
  HTMLMapElement,
  HTMLMediaElement,
  HTMLMetaElement,
  HTMLMeterElement,
  HTMLModElement,
  HTMLObjectElement,
  HTMLOListElement,
  HTMLOptGroupElement,
  HTMLOutputElement,
  HTMLProgressElement,
  HTMLQuoteElement,
  HTMLScriptElement,
  HTMLSlotElement,
  HTMLSourceElement,
  HTMLTimeElement,
  HTMLTrackElement,
  HTMLVideoElement,
  MediaStream,
  MediaStreamTrack,
  TimeRanges,
  Window
} from "../index.js";

it("renders connected innerText with block breaks and text transforms", () => {
  const window = new Window();
  const element = window.document.createElement("div");

  element.innerHTML =
    "<div>The <strong>quick</strong> brown fox</div><script>ignored()</script><style>span { text-transform: uppercase; display: block; }</style><span>jumped over the lazy dog</span><svg>Hidden</svg>";
  expect(element.innerText).toBe(
    "The quick brown foxignored()span { text-transform: uppercase; display: block; }jumped over the lazy dogHidden"
  );

  window.document.body.appendChild(element);
  expect(element.innerText).toBe("The quick brown fox\nJUMPED OVER THE LAZY DOG");
  expect((element.querySelector("script") as HTMLElement).innerText).toBe("ignored()");
  expect((element.querySelector("style") as HTMLElement).innerText).toBe(
    "span { text-transform: uppercase; display: block; }"
  );
});

it("turns line breaks into br elements when setting innerText and outerText", () => {
  const window = new Window();
  const { document } = window;
  const span = document.createElement("span");

  span.innerText = "a\nb\r\nc\rd";
  expect(span.innerHTML).toBe("a<br>b<br>c<br>d");
  span.innerText = "\n\nx\n";
  expect(span.innerHTML).toBe("<br><br>x<br>");
  expect(span.childNodes.length).toBe(4);
  span.innerText = "plain <b>";
  expect(span.innerHTML).toBe("plain &lt;b&gt;");
  expect(span.childNodes.length).toBe(1);
  span.innerText = "";
  expect(span.childNodes.length).toBe(0);

  const host = document.createElement("div");
  host.innerHTML = "x<i></i>y";
  document.body.appendChild(host);
  (host.querySelector("i") as HTMLElement).outerText = "1\r\n2";
  expect(host.innerHTML).toBe("x1<br>2y");
  expect(host.childNodes.length).toBe(3);
});

it("defines the offset members on HTMLElement.prototype", () => {
  const window = new Window();
  const names = ["offsetWidth", "offsetHeight", "offsetLeft", "offsetTop"];
  for (const name of names) {
    expect(Object.getOwnPropertyDescriptor(window.HTMLElement.prototype, name)?.get).toBeTypeOf(
      "function"
    );
    expect(Object.getOwnPropertyDescriptor(window.Element.prototype, name)).toBeUndefined();
  }

  const div = window.document.createElement("div");
  div.style.width = "40px";
  div.style.height = "12px";
  window.document.body.appendChild(div);
  // Layout off: geometry is zero (docs/design/architecture.md).
  expect(div.offsetWidth).toBe(0);
  expect(div.offsetHeight).toBe(0);
  const svg = window.document.createElementNS("http://www.w3.org/2000/svg", "svg");
  expect("offsetWidth" in svg).toBe(false);

  // Tests commonly patch and restore the HTMLElement descriptor.
  const original = Object.getOwnPropertyDescriptor(window.HTMLElement.prototype, "offsetHeight")!;
  Object.defineProperty(window.HTMLElement.prototype, "offsetHeight", {
    configurable: true,
    get: () => 99
  });
  expect(div.offsetHeight).toBe(99);
  Object.defineProperty(window.HTMLElement.prototype, "offsetHeight", original);
  expect(div.offsetHeight).toBe(0);
});

it("gives each simple HTML element interface its own class", () => {
  const window = new Window();
  const document = window.document;
  const interfaces: Array<[string, string[]]> = [
    ["HTMLBRElement", ["br"]],
    ["HTMLDivElement", ["div"]],
    ["HTMLDListElement", ["dl"]],
    ["HTMLHeadElement", ["head"]],
    ["HTMLHeadingElement", ["h1", "h2", "h3", "h4", "h5", "h6"]],
    ["HTMLHRElement", ["hr"]],
    ["HTMLMenuElement", ["menu"]],
    ["HTMLParagraphElement", ["p"]],
    ["HTMLPictureElement", ["picture"]],
    ["HTMLPreElement", ["pre", "listing", "xmp"]],
    ["HTMLSpanElement", ["span"]]
  ];
  const windowRecord = window as unknown as Record<string, new () => HTMLElement>;
  const constructors = interfaces.map(([name]) => windowRecord[name]);
  expect(new Set(constructors).size).toBe(interfaces.length);

  const host = document.createElement("section");
  for (const [name, localNames] of interfaces) {
    const constructor = windowRecord[name];
    expect(constructor).not.toBe(window.HTMLElement);
    expect(constructor.prototype).toBeInstanceOf(window.HTMLElement);
    for (const localName of localNames) {
      const elements: Element[] = [document.createElement(localName)];
      // The parser drops <head> in body content, as browsers do.
      if (localName !== "head") {
        host.innerHTML = `<${localName}></${localName}>`;
        elements.push(host.firstElementChild!);
      }
      for (const element of elements) {
        expect(element).toBeInstanceOf(constructor);
        expect(Object.prototype.toString.call(element)).toBe(`[object ${name}]`);
        for (const other of constructors) {
          if (other !== constructor) {
            expect(element).not.toBeInstanceOf(other);
          }
        }
      }
    }
  }

  const section = document.createElement("section");
  expect(section).toBeInstanceOf(window.HTMLElement);
  for (const constructor of constructors) {
    expect(section).not.toBeInstanceOf(constructor);
  }
});

it("reflects select.size, autocapitalize and nonce as Chromium does", () => {
  const window = new Window();
  const { document } = window;
  const select = document.createElement("select") as HTMLElement & { size: number };
  expect(select.size).toBe(0);
  select.setAttribute("size", " +7x");
  expect(select.size).toBe(7);
  select.setAttribute("size", "3000000000");
  expect(select.size).toBe(0);
  select.size = -1;
  expect(select.getAttribute("size")).toBe("0");

  const div = document.createElement("div");
  expect(div.autocapitalize).toBe("");
  div.autocapitalize = "off";
  expect([div.autocapitalize, div.getAttribute("autocapitalize")]).toEqual(["none", "off"]);
  div.setAttribute("autocapitalize", "Foo");
  expect(div.autocapitalize).toBe("sentences");
  // Form controls default to their form owner's state; other elements don't.
  const form = document.createElement("form");
  form.setAttribute("autocapitalize", "words");
  const input = document.createElement("input");
  const image = document.createElement("img");
  form.append(input, image);
  expect([input.autocapitalize, image.autocapitalize]).toEqual(["words", ""]);

  // Setting the nonce property leaves the attribute; changing the attribute sets the nonce.
  div.setAttribute("nonce", "abc");
  div.nonce = "xyz";
  expect([div.nonce, div.getAttribute("nonce")]).toEqual(["xyz", "abc"]);
  div.setAttribute("nonce", "q");
  expect(div.nonce).toBe("q");
  div.removeAttribute("nonce");
  expect(div.nonce).toBe("");
  expect("nonce" in document.createElementNS("http://www.w3.org/2000/svg", "svg")).toBe(true);

  expect((document as unknown as { onreadystatechange: unknown }).onreadystatechange).toBeNull();
  expect("onreadystatechange" in div).toBe(false);
});

it("exposes body-specific event handler attributes on the body prototype", () => {
  const window = new Window();
  const body = window.document.body as HTMLBodyElement;
  const bodyPrototypeNames = Object.getOwnPropertyNames(window.HTMLBodyElement.prototype);
  const calls: string[] = [];

  for (const name of [
    "onafterprint",
    "onbeforeprint",
    "onbeforeunload",
    "ongamepadconnected",
    "ongamepaddisconnected",
    "onhashchange",
    "onlanguagechange",
    "onmessage",
    "onmessageerror",
    "onoffline",
    "ononline",
    "onpagehide",
    "onpageshow",
    "onpopstate",
    "onrejectionhandled",
    "onstorage",
    "onunhandledrejection",
    "onunload",
    // The Window-reflecting body element event handlers, which HTMLElement also has.
    "onblur",
    "onerror",
    "onfocus",
    "onload",
    "onresize",
    "onscroll"
  ]) {
    expect(bodyPrototypeNames).toContain(name);
  }

  // They are the window's handlers, as in Chromium 158: an event at body doesn't run them.
  body.onhashchange = (event) => calls.push(event.type);
  expect((window as unknown as Record<string, unknown>).onhashchange).toBe(body.onhashchange);
  body.setAttribute("ononline", "this.document.body.dataset.onlineEvent = event.type");
  body.setAttribute("onfocus", "this.document.body.dataset.focusEvent = event.type");
  body.dispatchEvent(new window.Event("hashchange"));
  body.dispatchEvent(new window.Event("online"));
  body.dispatchEvent(new window.Event("focus"));
  expect([calls, body.dataset.onlineEvent, body.dataset.focusEvent]).toEqual([
    [],
    undefined,
    undefined
  ]);
  window.dispatchEvent(new window.Event("hashchange"));
  window.dispatchEvent(new window.Event("online"));
  window.dispatchEvent(new window.Event("focus"));
  expect([calls, body.dataset.onlineEvent, body.dataset.focusEvent]).toEqual([
    ["hashchange"],
    "online",
    "focus"
  ]);
});

it("forwards body's and frameset's Window event handlers to the window, as Chromium 158", async () => {
  const window = new Window({ url: "http://example.com/" });
  const { document } = window;
  const body = document.body as HTMLBodyElement;
  const bodyHandlers = body as unknown as Record<string, unknown>;
  const state = window as unknown as Record<string, unknown>;
  // The later of the content attribute and the window's property wins.
  body.setAttribute("onfocus", "first()");
  expect(String(state.onfocus)).toContain("first()");
  const handler = () => {};
  state.onfocus = handler;
  expect(bodyHandlers.onfocus).toBe(handler);
  body.setAttribute("onfocus", "second()");
  expect(String(bodyHandlers.onfocus)).toContain("second()");
  body.removeAttribute("onfocus");
  expect([bodyHandlers.onfocus, state.onfocus]).toEqual([null, null]);
  // The handler has only the window in scope, `this` is the window, and onerror gets the
  // OnErrorEventHandler's arguments.
  body.setAttribute("onresize", "scope = [this === window, typeof text]");
  window.dispatchEvent(new window.Event("resize"));
  expect(state.scope).toEqual([true, "undefined"]);
  body.setAttribute("onerror", "errorArguments = [source, lineno, arguments.length]");
  window.dispatchEvent(new window.ErrorEvent("error", { filename: "f.js", lineno: 3 }));
  expect(state.errorArguments).toEqual(["f.js", 3, 5]);
  // <body onpopstate> (WPT 005.html).
  body.setAttribute("onpopstate", "pops = (window.pops ?? 0) + 1");
  window.history.pushState(null, "", "#a");
  window.history.back();
  await new Promise((resolve) => setTimeout(resolve, 0));
  expect(state.pops).toBe(1);
  // A frameset element forwards them too; a document without a window has none.
  const frameset = document.createElement("frameset") as unknown as Record<string, unknown>;
  frameset.onmessage = handler;
  expect(state.onmessage).toBe(handler);
  // Script setting or removing the attribute on any body or frameset of the document sets the
  // window's handler, as in Chromium 158, a detached one too.
  const detached = document.createElement("body") as unknown as Record<string, unknown> &
    HTMLBodyElement;
  detached.setAttribute("onpagehide", "pagehide = 1");
  expect([String(state.onpagehide), detached.onpagehide]).toEqual([
    "function onpagehide(event) {\npagehide = 1\n}",
    state.onpagehide
  ]);
  (detached.onpagehide as (event: Event) => void)(new window.Event("pagehide"));
  expect(state.pagehide).toBe(1);
  state.onpagehide = handler;
  detached.removeAttribute("onpagehide");
  expect(state.onpagehide).toBeNull();
  // Chromium 158 keeps the gamepad handlers body's own, and ignores the
  // onunhandledrejection attribute though its property forwards.
  detached.ongamepadconnected = handler;
  expect([state.ongamepadconnected, detached.ongamepadconnected]).toEqual([null, handler]);
  detached.setAttribute("onunhandledrejection", "rejected()");
  expect(state.onunhandledrejection).toBeNull();
  detached.onunhandledrejection = handler;
  expect(state.onunhandledrejection).toBe(handler);
  const windowless = document.implementation.createHTMLDocument().body as HTMLBodyElement;
  const windowlessHandlers = windowless as unknown as Record<string, unknown>;
  windowless.setAttribute("onload", "loaded()");
  windowlessHandlers.onblur = handler;
  expect([windowlessHandlers.onload, windowlessHandlers.onblur, state.onblur]).toEqual([
    null,
    null,
    null
  ]);
  // A page's own accessor doesn't stop an element's content attribute handler, as in
  // Chromium, whose attribute handlers don't depend on the prototype.
  class OwnHandler extends window.HTMLElement {
    get onclick(): null {
      return null;
    }
  }
  window.customElements.define("own-handler", OwnHandler);
  // Nor does a page's accessor in place of body's forwarded one make it body's own.
  const bodyPrototype = window.HTMLBodyElement.prototype;
  const onscroll = Object.getOwnPropertyDescriptor(bodyPrototype, "onscroll")!;
  Object.defineProperty(bodyPrototype, "onscroll", {
    configurable: true,
    get: () => null,
    set: () => {}
  });
  try {
    body.setAttribute("onscroll", "scrolls = (window.scrolls ?? 0) + 1");
    body.dispatchEvent(new window.Event("scroll"));
    window.dispatchEvent(new window.Event("scroll"));
    expect(state.scrolls).toBe(1);
  } finally {
    Object.defineProperty(bodyPrototype, "onscroll", onscroll);
  }
  const own = document.createElement("own-handler");
  own.setAttribute("onclick", "clicked = true");
  own.click();
  expect(state.clicked).toBe(true);
  window.close();
});

it("keeps the window's handler from body's attribute as Chromium 158 does", () => {
  const window = new Window({ url: "http://example.com/" });
  const { document } = window;
  const state = window as unknown as Record<string, unknown>;
  const text = (handler: unknown) => (handler === null ? null : String(handler));
  // A namespaced onload is no handler, and changing it leaves the window's alone.
  const handler = () => {};
  state.onload = handler;
  document.body.setAttributeNS("urn:x", "onload", "a()");
  expect(state.onload).toBe(handler);
  document.body.removeAttributeNS("urn:x", "onload");
  expect(state.onload).toBe(handler);
  // Replacing the body element keeps the handler its attribute set; a parsed body with the
  // attribute sets a new one.
  document.body.setAttribute("onload", "x()");
  document.body.replaceWith(document.createElement("body"));
  expect(text(state.onload)).toBe("function onload(event) {\nx()\n}");
  document.documentElement.innerHTML = "<head></head><body onload='y()'></body>";
  expect(text(state.onload)).toBe("function onload(event) {\ny()\n}");
  document.documentElement.innerHTML = "<head></head><body></body>";
  expect(text(state.onload)).toBe("function onload(event) {\ny()\n}");
  // The handler is compiled when it is read, so a syntax error is reported then.
  let errors = 0;
  window.addEventListener("error", () => errors++);
  document.body.setAttribute("onresize", "foo(");
  expect(errors).toBe(0);
  expect(state.onresize).toBeNull();
  expect(errors).toBe(1);
  window.close();
});

it("exposes element-specific event handler attributes on dedicated prototypes", () => {
  const window = new Window();
  const iframe = window.document.createElement("iframe") as HTMLIFrameElement;
  const link = window.document.createElement("link") as HTMLLinkElement;
  const script = window.document.createElement("script") as HTMLScriptElement;
  const slot = window.document.createElement("slot") as HTMLSlotElement;
  const track = window.document.createElement("track") as HTMLTrackElement;
  const calls: string[] = [];

  expect(Object.getOwnPropertyNames(window.HTMLIFrameElement.prototype)).toEqual(
    expect.arrayContaining(["onerror", "onload", "referrerPolicy"])
  );
  expect(Object.getOwnPropertyNames(window.HTMLLinkElement.prototype)).toEqual(
    expect.arrayContaining(["onerror", "onload"])
  );
  expect(Object.getOwnPropertyNames(window.HTMLScriptElement.prototype)).toEqual(
    expect.arrayContaining(["onerror", "onload"])
  );
  expect(Object.getOwnPropertyNames(window.HTMLSlotElement.prototype)).toContain("onslotchange");
  expect(Object.getOwnPropertyNames(window.HTMLTrackElement.prototype)).toContain("oncuechange");

  iframe.onload = (event) => calls.push(`iframe:${event.type}`);
  iframe.referrerPolicy = "no-referrer";
  iframe.tabIndex = 3;
  link.onerror = (event) => calls.push(`link:${event.type}`);
  script.onload = (event) => calls.push(`script:${event.type}`);
  slot.onslotchange = (event) => calls.push(`slot:${event.type}`);
  track.oncuechange = (event) => calls.push(`track:${event.type}`);

  iframe.dispatchEvent(new window.Event("load"));
  link.dispatchEvent(new window.Event("error"));
  script.dispatchEvent(new window.Event("load"));
  slot.dispatchEvent(new window.Event("slotchange"));
  track.dispatchEvent(new window.Event("cuechange"));

  expect(calls).toEqual([
    "iframe:load",
    "link:error",
    "script:load",
    "slot:slotchange",
    "track:cuechange"
  ]);
  expect(iframe.referrerPolicy).toBe("no-referrer");
  expect(iframe.tabIndex).toBe(3);
});

it("creates an iframe's initial about:blank document complete, as Chromium does", async () => {
  const window = new Window();
  const states: string[] = [];
  for (const src of [null, "", "about:blank"]) {
    const iframe = window.document.createElement("iframe") as HTMLIFrameElement;
    if (src !== null) {
      iframe.setAttribute("src", src);
    }
    iframe.onload = () => states.push(`load:${iframe.contentDocument!.readyState}`);
    window.document.body.append(iframe);
    const frameDocument = iframe.contentDocument!;
    states.push(frameDocument.readyState);
    frameDocument.addEventListener("readystatechange", () => states.push("readystatechange"));
  }
  await new Promise((resolve) => setTimeout(resolve, 10));
  // Load fires synchronously on insertion; the document never goes back to loading.
  expect(states).toEqual(Array(3).fill(["load:complete", "complete"]).flat());

  // A src document still loads, completing in a later task.
  const iframe = window.document.createElement("iframe") as HTMLIFrameElement;
  iframe.src = "https://example.com/frame.html";
  window.document.body.append(iframe);
  expect(iframe.contentDocument!.readyState).toBe("interactive");
  await new Promise((resolve) => setTimeout(resolve, 10));
  expect(iframe.contentDocument!.readyState).toBe("complete");
});

it("supports common reflected attributes on element, area, base, source, meter, and progress", async () => {
  const window = new Window({ url: "https://www.somesite.com/test.html" });
  const element = window.document.createElement("div");
  const area = window.document.createElement("area") as HTMLAreaElement;
  const base = window.document.createElement("base") as HTMLBaseElement;
  const source = window.document.createElement("source") as HTMLSourceElement;
  const track = window.document.createElement("track") as HTMLTrackElement;
  const meterElement = window.document.createElement("meter") as HTMLMeterElement;
  const progressElement = window.document.createElement("progress") as HTMLProgressElement;
  const meter = meterElement as unknown as {
    high: number;
    low: number;
    max: number;
    min: number;
    optimum: number;
    value: number;
    getAttribute(name: string): string | null;
    setAttribute(name: string, value: string): void;
  };
  const progress = progressElement as unknown as {
    max: number;
    readonly position: number;
    value: number;
    getAttribute(name: string): string | null;
    setAttribute(name: string, value: string): void;
  };
  const handlers = element as unknown as {
    onanimationend: ((event: Event) => unknown) | null;
    onauxclick: ((event: Event) => unknown) | null;
    onmessageerror: ((event: Event) => unknown) | null;
  };

  element.slot = "main";
  expect(element.getAttribute("slot")).toBe("main");
  element.setAttribute("slot", "sidebar");
  expect(element.slot).toBe("sidebar");
  element.role = "button";
  expect(element.getAttribute("role")).toBe("button");
  expect(element.role).toBe("button");
  element.role = undefined as unknown as string;
  expect(element.getAttribute("role")).toBeNull();
  element.classList = "primary selected";
  expect(element.className).toBe("primary selected");
  element.style = "color: red; display: block;";
  expect(element.style.color).toBe("red");
  expect(element.getAttribute("style")).toBe("color: red; display: block;");
  element.setAttribute("style", "border-radius: 2px; padding: 2px;");
  const indexedStyle = element.style as CSSStyleDeclaration & Record<number, string>;
  expect(indexedStyle.length).toBe(8);
  expect(indexedStyle[0]).toBe("border-top-left-radius");
  expect(indexedStyle[3]).toBe("border-bottom-left-radius");
  expect(indexedStyle[4]).toBe("padding-top");
  expect(indexedStyle.borderRadius).toBe("2px");
  expect(indexedStyle.padding).toBe("2px");
  expect(indexedStyle.cssText).toBe("border-radius: 2px; padding: 2px;");
  const styleSurface = indexedStyle as CSSStyleDeclaration & Record<string, string>;
  expect(Object.getOwnPropertyNames(window.CSSStyleDeclaration.prototype)).toEqual(
    expect.arrayContaining([
      "borderLeftWidth",
      "cssFloat",
      "float",
      "getPropertyPriority",
      "scrollMarginInlineStart"
    ])
  );
  styleSurface.borderLeftWidth = "2px";
  styleSurface.cssFloat = "left";
  expect(indexedStyle.getPropertyValue("border-left-width")).toBe("2px");
  expect(styleSurface.float).toBe("left");
  expect(indexedStyle.getPropertyValue("float")).toBe("left");
  indexedStyle.setProperty("color", "red", "important");
  expect(indexedStyle.getPropertyValue("color")).toBe("red");
  expect(indexedStyle.getPropertyPriority("color")).toBe("important");
  expect(indexedStyle.cssText).toContain("color: red !important;");
  indexedStyle.setProperty("background-color", "blue", "IMPORTANT");
  // Chromium matches the priority case-insensitively.
  expect(indexedStyle.getPropertyValue("background-color")).toBe("blue");
  styleSurface.color = "blue !important";
  expect(indexedStyle.getPropertyValue("color")).toBe("red");
  element.setAttribute("style", "border-radius: 4px; padding: 4px;");
  expect(indexedStyle.borderRadius).toBe("4px");
  indexedStyle.borderRadius = "";
  indexedStyle.backgroundColor = "green";
  expect(indexedStyle.length).toBe(5);
  expect(indexedStyle[0]).toBe("padding-top");
  expect(indexedStyle[4]).toBe("background-color");
  expect(element.getAttribute("style")).toBe("padding: 4px; background-color: green;");
  element.style = null as unknown as string;
  expect(element.style.cssText).toBe("");
  expect(element.getAttribute("style")).toBe("");
  element.scroll(10, 15);
  expect(element.scrollLeft).toBe(10);
  expect(element.scrollTop).toBe(15);
  element.scrollBy({ left: 5, top: -5 });
  expect(element.scrollLeft).toBe(15);
  expect(element.scrollTop).toBe(10);
  element.setPointerCapture(7);
  expect(element.hasPointerCapture(7)).toBe(true);
  element.releasePointerCapture(7);
  expect(element.hasPointerCapture(7)).toBe(false);
  element.setAttribute("onauxclick", "window.auxClicked = event.type");
  expect(handlers.onauxclick).toBeTypeOf("function");
  handlers.onauxclick?.(new window.Event("auxclick"));
  expect((window as unknown as { auxClicked: string }).auxClicked).toBe("auxclick");
  handlers.onanimationend = () => {
    (window as unknown as { animationEnded: boolean }).animationEnded = true;
  };
  element.dispatchEvent(new window.Event("animationend"));
  expect((window as unknown as { animationEnded: boolean }).animationEnded).toBe(true);
  // onmessageerror is a WindowEventHandlers member, which only body and frameset reflect
  // (Chromium 158): on another element the property is no event handler.
  expect("onmessageerror" in element).toBe(false);
  handlers.onmessageerror = () => {
    (window as unknown as { messageErrored: boolean }).messageErrored = true;
  };
  element.dispatchEvent(new window.Event("messageerror"));
  expect((window as unknown as { messageErrored?: boolean }).messageErrored).toBeUndefined();

  area.href = "test";
  area.alt = "map target";
  area.coords = "0,0,10,10";
  area.shape = "rect";
  area.rel = "noopener";
  expect(area).toBeInstanceOf(HTMLAreaElement);
  expect(Object.prototype.toString.call(area)).toBe("[object HTMLAreaElement]");
  // As in Chromium, only EventTarget.prototype has dispatchEvent.
  for (const prototype of [
    window.HTMLElement.prototype,
    window.HTMLAnchorElement.prototype,
    window.HTMLAreaElement.prototype,
    window.HTMLButtonElement.prototype,
    window.HTMLInputElement.prototype,
    window.HTMLDetailsElement.prototype
  ]) {
    expect(Object.hasOwn(prototype, "dispatchEvent")).toBe(false);
  }
  expect(Object.getOwnPropertyNames(window.HTMLAreaElement.prototype)).toEqual(
    expect.arrayContaining([
      "download",
      "hash",
      "host",
      "hostname",
      "href",
      "origin",
      "password",
      "pathname",
      "ping",
      "port",
      "protocol",
      "referrerPolicy",
      "rel",
      "relList",
      "search",
      "target",
      "toString",
      "username"
    ])
  );
  expect(area.href).toBe("https://www.somesite.com/test");
  expect(area.toString()).toBe("https://www.somesite.com/test");
  expect(area.relList[0]).toBe("noopener");
  expect(area.alt).toBe("map target");
  expect(area.coords).toBe("0,0,10,10");
  expect(area.shape).toBe("rect");

  expect(base).toBeInstanceOf(HTMLBaseElement);
  expect(base.href).toBe("https://www.somesite.com/test.html");
  base.href = "assets/";
  base.target = "_blank";
  expect(base.href).toBe("https://www.somesite.com/assets/");
  expect(base.getAttribute("href")).toBe("assets/");
  expect(base.target).toBe("_blank");

  expect(source).toBeInstanceOf(HTMLSourceElement);
  source.src = "video.mp4";
  source.srcset = "small.jpg 1x, large.jpg 2x";
  source.sizes = "100vw";
  source.media = "(min-width: 40em)";
  source.type = "video/mp4";
  source.width = -10;
  source.height = "80" as unknown as number;
  expect(source.src).toBe("https://www.somesite.com/video.mp4");
  expect(source.srcset).toBe("small.jpg 1x, large.jpg 2x");
  expect(source.sizes).toBe("100vw");
  expect(source.media).toBe("(min-width: 40em)");
  expect(source.type).toBe("video/mp4");
  expect(source.width).toBe(0);
  expect(source.height).toBe(80);

  expect(track).toBeInstanceOf(HTMLTrackElement);
  expect(track.kind).toBe("subtitles");
  expect(track.readyState).toBe(HTMLTrackElement.NONE);
  expect(track.track).toBeInstanceOf(window.TextTrack);
  track.kind = "invalid";
  track.src = "captions.vtt";
  track.srclang = "en";
  track.label = "English";
  track.id = "caption-track";
  track.default = true;
  expect(track.kind).toBe("metadata");
  expect(track.src).toBe("https://www.somesite.com/captions.vtt");
  expect(track.getAttribute("src")).toBe("captions.vtt");
  expect(track.srclang).toBe("en");
  expect(track.label).toBe("English");
  expect(track.default).toBe(true);
  expect(track.track.kind).toBe("metadata");
  expect(track.track.label).toBe("English");
  expect(track.track.language).toBe("en");
  expect(track.track.id).toBe("caption-track");
  expect(track.track.mode).toBe("showing");
  track.track.mode = "hidden";
  expect(track.track.mode).toBe("hidden");

  const audio = window.document.createElement("audio") as HTMLAudioElement;
  const video = window.document.createElement("video") as HTMLVideoElement;
  expect(audio).toBeInstanceOf(HTMLMediaElement);
  expect(audio).toBeInstanceOf(HTMLAudioElement);
  expect(video).toBeInstanceOf(HTMLMediaElement);
  expect(video).toBeInstanceOf(HTMLVideoElement);
  expect(new window.Audio("sound.mp3").src).toBe("https://www.somesite.com/sound.mp3");
  expect((window as unknown as { Video?: unknown }).Video).toBeUndefined();
  expect(audio.buffered).toBeInstanceOf(TimeRanges);
  expect(audio.buffered.length).toBe(0);
  expect(audio.remote.state).toBe("disconnected");
  await expect(audio.setSinkId("main")).resolves.toBeUndefined();
  expect(audio.sinkId).toBe("main");
  audio.controlsList = "nodownload noplaybackrate";
  expect(audio.controlsList[0]).toBe("nodownload");
  expect(audio.controlsList[1]).toBe("noplaybackrate");
  let canPlayEvent: Event | null = null;
  audio.addEventListener("canplay", (event) => {
    canPlayEvent = event;
  });
  audio.src = "movie.mp4";
  expect((canPlayEvent as unknown as Event).bubbles).toBe(false);
  expect(audio.currentSrc).toBe("https://www.somesite.com/movie.mp4");
  const addedTrack = audio.addTextTrack("captions", "English", "en");
  audio.appendChild(track.cloneNode(false));
  expect(audio.textTracks.length).toBe(2);
  expect(audio.textTracks[0]).toBe(addedTrack);
  expect(audio.captureStream()).toBeInstanceOf(MediaStream);
  const streamTrack = new window.MediaStreamTrack(Symbol.for("illegalConstructor"));
  expect(streamTrack).toBeInstanceOf(MediaStreamTrack);
  (streamTrack as unknown as Record<symbol, string>)[Symbol.for("kind")] = "video";
  const stream = new window.MediaStream([streamTrack]);
  expect(stream.getVideoTracks()).toEqual([streamTrack]);

  expect(meterElement).toBeInstanceOf(HTMLMeterElement);
  expect(meter.low).toBe(0);
  expect(meter.high).toBe(1);
  meter.value = "0.5" as unknown as number;
  meter.max = 2;
  expect(meter.value).toBe(0.5);
  // As in Chromium, the IDL attributes aren't clamped to 0..1.
  expect(meter.max).toBe(2);
  expect(meter.getAttribute("value")).toBe("0.5");
  expect(() => {
    meter.min = "bad" as unknown as number;
  }).toThrow(TypeError);

  expect(progressElement).toBeInstanceOf(HTMLProgressElement);
  expect(progress.max).toBe(1);
  expect(progress.value).toBe(0);
  expect(progress.position).toBe(-1);
  progress.max = 10;
  progress.value = 2;
  expect(progress.max).toBe(10);
  expect(progress.value).toBe(2);
  expect(progress.position).toBe(0.2);
  expect(Object.getOwnPropertyNames(window.HTMLMeterElement.prototype)).toContain("labels");
  expect(Object.getOwnPropertyNames(window.HTMLProgressElement.prototype)).toContain("labels");
  expect(meterElement.labels?.length).toBe(0);
  expect(progressElement.labels?.length).toBe(0);
  expect(() => {
    progress.value = "bad" as unknown as number;
  }).toThrow(TypeError);
});

it("keeps a media element's muted state apart from the muted attribute, as Chromium does", () => {
  const window = new Window();
  const { document } = window;

  // Setting the state leaves the attribute, which is defaultMuted, alone.
  const video = document.createElement("video") as HTMLVideoElement;
  video.muted = true;
  expect([video.muted, video.hasAttribute("muted"), video.defaultMuted]).toEqual([
    true,
    false,
    false
  ]);
  video.defaultMuted = true;
  video.muted = false;
  expect([video.muted, video.getAttribute("muted"), video.defaultMuted]).toEqual([false, "", true]);
  video.defaultMuted = false;
  expect([video.muted, video.hasAttribute("muted")]).toEqual([false, false]);

  // Script changes to the attribute don't change the state.
  const audio = document.createElement("audio") as HTMLAudioElement;
  audio.setAttribute("muted", "");
  expect([audio.muted, audio.defaultMuted]).toEqual([false, true]);

  // The parser and cloning start the state from the attribute.
  const host = document.createElement("div");
  host.innerHTML = "<video muted></video><audio></audio>";
  const parsed = host.firstChild as HTMLVideoElement;
  expect(parsed.muted).toBe(true);
  parsed.removeAttribute("muted");
  expect(parsed.muted).toBe(true);
  expect((host.lastChild as HTMLAudioElement).muted).toBe(false);
  expect((audio.cloneNode() as HTMLAudioElement).muted).toBe(true);
  expect((video.cloneNode() as HTMLVideoElement).muted).toBe(false);
  expect(host.outerHTML).toBe("<div><video></video><audio></audio></div>");

  // volume and the playback rates are state only, with no content attribute.
  video.volume = 0.5;
  video.playbackRate = 2;
  video.defaultPlaybackRate = 0.5;
  expect(video.outerHTML).toBe("<video></video>");
  expect([video.volume, video.playbackRate, video.defaultPlaybackRate]).toEqual([0.5, 2, 0.5]);
});

it("supports reflected attributes on secondary HTML element wrappers", () => {
  const window = new Window({ url: "https://www.somesite.com/path/" });
  const embed = window.document.createElement("embed") as HTMLEmbedElement;
  const object = window.document.createElement("object") as HTMLObjectElement;
  const meta = window.document.createElement("meta") as HTMLMetaElement;
  const data = window.document.createElement("data") as HTMLDataElement;
  const datalist = window.document.createElement("datalist") as HTMLDataListElement;
  const time = window.document.createElement("time") as HTMLTimeElement;
  const mod = window.document.createElement("ins") as HTMLModElement;
  const quote = window.document.createElement("blockquote") as HTMLQuoteElement;
  const fieldset = window.document.createElement("fieldset") as HTMLFieldSetElement;
  const legend = window.document.createElement("legend") as HTMLLegendElement;
  const optgroup = window.document.createElement("optgroup") as HTMLOptGroupElement;
  const output = window.document.createElement("output") as HTMLOutputElement;
  const map = window.document.createElement("map") as HTMLMapElement;
  const list = window.document.createElement("ol") as HTMLOListElement;
  const itemElement = window.document.createElement("li");
  const item = itemElement as unknown as {
    value: number;
    getAttribute(name: string): string | null;
  };

  embed.src = "asset.swf";
  embed.height = "120";
  embed.width = "240";
  embed.type = "application/x-test";
  expect(embed).toBeInstanceOf(HTMLEmbedElement);
  expect(embed.src).toBe("https://www.somesite.com/path/asset.swf");
  expect(embed.height).toBe("120");
  expect(embed.width).toBe("240");
  expect(embed.type).toBe("application/x-test");

  object.data = "object.bin";
  object.name = "preview";
  object.height = "300";
  object.width = "400";
  object.type = "application/octet-stream";
  expect(object).toBeInstanceOf(HTMLObjectElement);
  expect(object.contentDocument).toBeNull();
  expect(object.contentWindow).toBeNull();
  expect(object.data).toBe("https://www.somesite.com/path/object.bin");
  expect(object.validity).toBeInstanceOf(window.ValidityState);
  expect(object.validity?.valid).toBe(true);
  expect(object.willValidate).toBe(false);
  expect(object.checkValidity()).toBe(true);
  expect(object.tabIndex).toBe(0);
  object.setCustomValidity("ignored");
  // An object is barred from constraint validation, so it has no message.
  expect(object.validationMessage).toBe("");

  meta.content = "width=device-width";
  meta.httpEquiv = "refresh";
  meta.name = "viewport";
  meta.scheme = "test";
  expect(meta).toBeInstanceOf(HTMLMetaElement);
  expect(Object.prototype.toString.call(meta)).toBe("[object HTMLMetaElement]");
  expect(meta.getAttribute("http-equiv")).toBe("refresh");
  expect(meta.content).toBe("width=device-width");
  expect(meta.name).toBe("viewport");
  expect(meta.scheme).toBe("test");

  data.value = "42";
  time.dateTime = "1969-07-20";
  mod.cite = "changes";
  mod.dateTime = "2026-05-12";
  quote.cite = "quote";
  expect(data).toBeInstanceOf(HTMLDataElement);
  expect(datalist).toBeInstanceOf(HTMLDataListElement);
  expect(time).toBeInstanceOf(HTMLTimeElement);
  expect(mod).toBeInstanceOf(HTMLModElement);
  expect(quote).toBeInstanceOf(HTMLQuoteElement);
  expect(data.value).toBe("42");
  expect(time.dateTime).toBe("1969-07-20");
  expect(mod.cite).toBe("https://www.somesite.com/path/changes");
  expect(mod.dateTime).toBe("2026-05-12");
  expect(quote.cite).toBe("https://www.somesite.com/path/quote");

  const parentForm = window.document.createElement("form") as HTMLFormElement;
  const input = window.document.createElement("input");
  input.name = "choice";
  const duplicateInput = window.document.createElement("input");
  duplicateInput.name = "choice";
  fieldset.append(legend, input, output);
  fieldset.appendChild(duplicateInput);
  parentForm.appendChild(fieldset);
  window.document.body.appendChild(parentForm);
  optgroup.disabled = true;
  optgroup.label = "Group";
  output.value = "42";
  output.setCustomValidity("custom");
  expect(fieldset).toBeInstanceOf(HTMLFieldSetElement);
  expect(fieldset.elements.length).toBe(3);
  expect(fieldset.elements.item(0)).toBe(input);
  expect(fieldset.elements.item(1)).toBe(output);
  expect(fieldset.elements.item(2)).toBe(duplicateInput);
  expect(fieldset.elements.namedItem("choice")).toBe(input);
  expect(fieldset.type).toBe("fieldset");
  expect(fieldset.willValidate).toBe(false);
  expect(fieldset.validity).toBeInstanceOf(window.ValidityState);
  expect(legend).toBeInstanceOf(HTMLLegendElement);
  expect(legend.form).toBe(parentForm);
  expect(optgroup).toBeInstanceOf(HTMLOptGroupElement);
  expect(optgroup.disabled).toBe(true);
  expect(optgroup.label).toBe("Group");
  expect(output).toBeInstanceOf(HTMLOutputElement);
  expect(output.type).toBe("output");
  expect(output.value).toBe("42");
  expect(output.textContent).toBe("42");
  expect(output.validity).toBeInstanceOf(window.ValidityState);
  expect(output.validity?.customError).toBe(true);
  expect(output.willValidate).toBe(false);

  map.name = "main";
  map.innerHTML = "<div><area href='one'><area href='two'></div>";
  const areas = map.areas;
  expect(map).toBeInstanceOf(HTMLMapElement);
  expect(Object.getOwnPropertyNames(window.HTMLMapElement.prototype)).toContain("name");
  expect(map.name).toBe("main");
  expect(areas.length).toBe(2);
  areas.item(0)?.remove();
  expect(areas.length).toBe(1);

  list.reversed = true;
  list.start = "5" as unknown as number;
  list.type = "a";
  item.value = -2;
  expect(list).toBeInstanceOf(HTMLOListElement);
  expect(Object.getOwnPropertyNames(window.HTMLOListElement.prototype)).toContain("type");
  expect(itemElement).toBeInstanceOf(HTMLLIElement);
  expect(list.reversed).toBe(true);
  expect(list.start).toBe(5);
  expect(list.type).toBe("a");
  expect(item.value).toBe(-2);
  item.value = "bad" as unknown as number;
  expect(item.getAttribute("value")).toBe("0");
});

it("sets innerText's line breaks as HTML br elements without calling createElement", () => {
  const window = new Window({ html: "<!DOCTYPE html><body></body>" });
  const xml = window.document.implementation.createDocument(
    "http://www.w3.org/1999/xhtml",
    "html",
    null
  );
  const host = xml.documentElement as HTMLElement;
  const calls: string[] = [];
  const original = xml.createElement;
  xml.createElement = ((name: string) => {
    calls.push(name);
    return original.call(xml, name);
  }) as typeof xml.createElement;
  host.innerText = "a\nb";
  expect(calls).toEqual([]);
  const br = host.childNodes[1] as Element;
  expect([br.localName, br.namespaceURI]).toEqual(["br", "http://www.w3.org/1999/xhtml"]);
});
