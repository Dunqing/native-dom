import { expect, it } from "vite-plus/test";
import { HTMLElement, HTMLIFrameElement, HTMLImageElement, Window } from "../index.js";
import { HAPPY_DOM_API } from "../internal-symbols.js";

it("reports invalid iframe sandbox flags once", () => {
  const window = new Window();
  const iframe = window.document.createElement("iframe") as HTMLElement & { sandbox: string };

  iframe.sandbox = "invalid";

  expect(window[HAPPY_DOM_API].virtualConsolePrinter.readAsString()).toBe(
    "Error while parsing the 'sandbox' attribute: 'invalid' is an invalid sandbox flag.\n"
  );
});

it("moves window focus before the iframe's own events through nested shadow roots", () => {
  const window = new Window();
  const { document } = window;
  const outer = document.createElement("div");
  const outerRoot = outer.attachShadow({ mode: "open" });
  const inner = document.createElement("div");
  const innerRoot = inner.attachShadow({ mode: "open" });
  const frame = document.createElement("iframe") as HTMLIFrameElement;
  innerRoot.append(frame);
  outerRoot.append(inner);
  document.body.append(outer);

  const log: string[] = [];
  for (const [name, target] of [
    ["parent", window],
    ["child", frame.contentWindow!],
    ["frame", frame]
  ] as const) {
    for (const type of ["focus", "blur", "focusin", "focusout"]) {
      target.addEventListener(type, (event) => {
        if (event.target === target) {
          log.push(`${name} ${type}`);
        }
      });
    }
  }
  window.addEventListener("blur", (event) => {
    log.push(
      [
        event.constructor.name,
        event.isTrusted,
        event.composed,
        document.activeElement === outer,
        outerRoot.activeElement === inner,
        innerRoot.activeElement === frame
      ].join(" ")
    );
  });
  frame.focus();
  frame.focus();
  frame.blur();
  frame.blur();
  expect(log).toEqual([
    "parent blur",
    "Event true false true true true",
    "child focus",
    "frame focus",
    "frame focusin",
    "child blur",
    "parent focus",
    "frame blur",
    "frame focusout"
  ]);
});

it("defers parent window focus after a focused iframe is removed", () => {
  const window = new Window();
  const { document } = window;
  const frame = document.createElement("iframe") as HTMLIFrameElement;
  document.body.append(frame);
  const child = frame.contentWindow!;
  expect(child.document.hasFocus()).toBe(false);
  frame.focus();
  expect(child.document.hasFocus()).toBe(true);
  expect(document.hasFocus()).toBe(true);

  const log: string[] = [];
  child.addEventListener("blur", () => log.push("child blur"));
  window.addEventListener("focus", () => log.push("parent focus"));
  window.addEventListener("blur", () => log.push("parent blur"));
  frame.remove();
  expect(log).toEqual(["child blur"]);
  expect(document.hasFocus()).toBe(false);
  expect(child.document.hasFocus()).toBe(false);
  document.body.append(frame);
  expect(frame.contentWindow).not.toBe(child);
  frame.focus();
  expect(log).toEqual(["child blur", "parent focus", "parent blur"]);
  expect(document.hasFocus()).toBe(true);
  expect(frame.contentDocument!.hasFocus()).toBe(true);
});

it("focuses an element in an iframe that lost focus while another element was focused", () => {
  const window = new Window("<button></button><iframe></iframe>");
  const button = window.document.querySelector("button") as HTMLElement;
  const frame = window.document.querySelector("iframe") as HTMLIFrameElement;
  const child = frame.contentDocument!;
  child.body.innerHTML = "<button id=a></button><button id=b></button>";
  const log: string[] = [];
  frame.contentWindow!.addEventListener("focus", () => log.push("child focus"));
  frame.focus();
  (child.getElementById("a") as HTMLElement).focus();
  button.focus();
  expect(child.hasFocus()).toBe(false);
  log.length = 0;
  (child.getElementById("b") as HTMLElement).focus();
  expect(log).toEqual(["child focus"]);
  expect(child.activeElement?.id).toBe("b");
});

it("moves the parent's focus to the iframe when script focuses an element inside it", () => {
  const window = new Window("<button></button><iframe></iframe>");
  const { document } = window;
  const button = document.querySelector("button") as HTMLElement;
  const frame = document.querySelector("iframe") as HTMLIFrameElement;
  const child = frame.contentDocument!;
  child.body.innerHTML = "<input>";
  const input = child.querySelector("input") as HTMLElement;
  const log: string[] = [];
  for (const [name, target] of [
    ["parent", window],
    ["child", frame.contentWindow!],
    ["frame", frame],
    ["button", button],
    ["input", input]
  ] as const) {
    for (const type of ["focus", "blur", "focusin", "focusout"]) {
      target.addEventListener(type, (event) => {
        if (event.target === target) {
          const related = (event as unknown as { relatedTarget: Element | null }).relatedTarget;
          log.push(`${name} ${type}${related ? " from or to " + related.localName : ""}`);
        }
      });
    }
  }
  button.focus();
  log.length = 0;

  input.focus();
  expect(log).toEqual([
    "button blur",
    "button focusout",
    "parent blur",
    "child focus",
    "input focus",
    "input focusin"
  ]);
  expect(document.activeElement).toBe(frame);
  expect(child.activeElement).toBe(input);
  expect(document.hasFocus()).toBe(true);
  expect(child.hasFocus()).toBe(true);
  expect(button.matches(":focus")).toBe(false);

  log.length = 0;
  button.focus();
  expect(log).toEqual([
    "input blur",
    "input focusout",
    "child blur",
    "parent focus",
    "button focus",
    "button focusin"
  ]);
  expect(child.activeElement).toBe(child.body);
  expect(document.activeElement).toBe(button);
  expect(child.hasFocus()).toBe(false);
});

it("enters an outer frame first when script focuses an element in a nested frame", () => {
  const window = new Window("<button></button><iframe></iframe>");
  const { document } = window;
  const button = document.querySelector("button") as HTMLElement;
  const outer = document.querySelector("iframe") as HTMLIFrameElement;
  const middle = outer.contentDocument!;
  middle.body.innerHTML = "<iframe></iframe>";
  const inner = middle.querySelector("iframe") as HTMLIFrameElement;
  inner.contentDocument!.body.innerHTML = "<input>";
  const input = inner.contentDocument!.querySelector("input") as HTMLElement;
  button.focus();

  input.focus();
  expect(document.activeElement).toBe(outer);
  expect(middle.activeElement).toBe(inner);
  expect(inner.contentDocument!.activeElement).toBe(input);
  expect(middle.hasFocus()).toBe(true);
  expect(inner.contentDocument!.hasFocus()).toBe(true);
});

it("keeps focus in the parent when its blur handler moves focus there", () => {
  const window = new Window("<button id=a></button><button id=b></button><iframe></iframe>");
  const { document } = window;
  const a = document.getElementById("a") as HTMLElement;
  const b = document.getElementById("b") as HTMLElement;
  const frame = document.querySelector("iframe") as HTMLIFrameElement;
  const child = frame.contentDocument!;
  child.body.innerHTML = "<input>";
  const input = child.querySelector("input") as HTMLElement;
  a.focus();
  a.addEventListener("blur", () => b.focus(), { once: true });

  input.focus();
  expect(document.activeElement).toBe(b);
  expect(child.hasFocus()).toBe(false);
  expect(child.activeElement).toBe(child.body);
});

it("does not fire focus on an iframe if window blur redirected focus", () => {
  const window = new Window("<button></button><iframe></iframe>");
  const button = window.document.querySelector("button") as HTMLElement;
  const frame = window.document.querySelector("iframe") as HTMLIFrameElement;
  const log: string[] = [];
  window.addEventListener("blur", () => button.focus());
  frame.addEventListener("focus", () => log.push("frame"));
  frame.focus();
  expect(window.document.activeElement).toBe(button);
  expect(log).toEqual([]);
});

it("supports basic image elements", () => {
  const window = new Window("", "https://example.test/base/page.html");
  const image = window.document.createElement("img") as HTMLImageElement;

  expect(image).toBeInstanceOf(window.HTMLImageElement);
  expect(image).toBeInstanceOf(window.HTMLElement);
  expect(image.alt).toBe("");
  expect(image.src).toBe("");
  expect(image.currentSrc).toBe("");
  expect(image.complete).toBe(false);
  expect(image.naturalWidth).toBe(0);
  expect(image.naturalHeight).toBe(0);
  expect(image.width).toBe(0);
  expect(image.height).toBe(0);
  expect(image.loading).toBe("auto");
  expect(image.decoding).toBe("auto");
  expect(image.crossOrigin).toBeNull();
  expect(image.referrerPolicy).toBe("");

  image.alt = "Alt";
  image.src = "/image.png";
  image.width = 320;
  image.height = 240;
  image.loading = "lazy";
  image.decoding = "async";
  image.crossOrigin = "anonymous";
  image.referrerPolicy = "no-referrer";
  image.sizes = "100vw";
  image.srcset = "/small.png 1x, /large.png 2x";

  expect(image.src).toBe("https://example.test/image.png");
  expect(image.currentSrc).toBe("https://example.test/image.png");
  expect(image.getAttribute("src")).toBe("/image.png");
  expect(image.width).toBe(320);
  expect(image.height).toBe(240);
  expect(image.outerHTML).toBe(
    '<img alt="Alt" src="/image.png" width="320" height="240" loading="lazy" decoding="async" crossorigin="anonymous" referrerpolicy="no-referrer" sizes="100vw" srcset="/small.png 1x, /large.png 2x">'
  );

  const constructed = new window.Image(10, 20);

  expect(constructed).toBeInstanceOf(window.Image);
  expect(constructed).toBeInstanceOf(window.HTMLImageElement);
  expect(constructed.width).toBe(10);
  expect(constructed.height).toBe(20);
  expect(constructed.outerHTML).toBe('<img width="10" height="20">');
});

it("defines Image and Audio as legacy factory functions", () => {
  const window = new Window("", "https://example.test/");

  expect(window.Image.prototype).toBe(window.HTMLImageElement.prototype);
  expect(window.Audio.prototype).toBe(window.HTMLAudioElement.prototype);
  expect(Object.getOwnPropertyDescriptor(window.Image, "prototype")).toMatchObject({
    configurable: false,
    enumerable: false,
    writable: false
  });
  expect(window.Image.name).toBe("Image");
  expect(window.Image.length).toBe(0);
  expect(window.Audio.length).toBe(0);
  expect(new window.Image().constructor).toBe(window.HTMLImageElement);
  expect(new window.Image()).not.toBe(new window.Image());
  expect(new window.Image().ownerDocument).toBe(window.document);
  expect(() => (window.Image as unknown as () => unknown)()).toThrow(TypeError);
  expect(() => (window.Audio as unknown as () => unknown)()).toThrow(TypeError);
  expect(new window.Audio().outerHTML).toBe('<audio preload="auto"></audio>');
  expect(new window.Audio("a.mp3").outerHTML).toBe('<audio preload="auto" src="a.mp3"></audio>');
});

it("focuses a frame window without focusing the owner element, and blurs its control first", () => {
  const parent = new Window("<button></button><iframe></iframe>");
  const frame = parent.document.querySelector("iframe") as HTMLIFrameElement;
  const button = parent.document.querySelector("button") as HTMLElement;
  const child = frame.contentWindow!;
  const input = child.document.createElement("input") as HTMLElement;
  child.document.body.append(input);
  const events: string[] = [];
  for (const [name, target] of [
    ["frame", frame],
    ["parent", parent],
    ["child", child],
    ["button", button],
    ["input", input]
  ] as const) {
    for (const type of ["blur", "focus", "focusin", "focusout"]) {
      target.addEventListener(type, (event) => {
        if (event.target === target) events.push(name + " " + type);
      });
    }
  }
  button.focus();
  events.length = 0;
  child.focus();
  child.focus();
  expect(parent.document.activeElement).toBe(frame);
  expect(child.document.activeElement).toBe(child.document.body);
  expect(child.document.hasFocus()).toBe(true);
  expect(events).toEqual(["button blur", "button focusout", "parent blur", "child focus"]);

  input.focus();
  events.length = 0;
  child.focus();
  expect(child.document.activeElement).toBe(input);
  button.focus();
  expect(events).toEqual([
    "input blur",
    "input focusout",
    "child blur",
    "parent focus",
    "button focus",
    "button focusin"
  ]);
  expect(child.document.hasFocus()).toBe(false);
  expect(child.document.activeElement).toBe(child.document.body);

  child.focus();
  events.length = 0;
  parent.focus();
  expect(events).toEqual(["child blur", "parent focus"]);
  expect(parent.document.activeElement).toBe(parent.document.body);
  frame.remove();
  child.focus();
  expect(child.document.hasFocus()).toBe(false);
});

it("cancels window focus if a parent blur handler removes or redirects the target", () => {
  for (const remove of [true, false]) {
    const parent = new Window("<input><button></button><iframe></iframe>");
    const frame = parent.document.querySelector("iframe") as HTMLIFrameElement;
    const input = parent.document.querySelector("input") as HTMLElement;
    const button = parent.document.querySelector("button") as HTMLElement;
    const child = frame.contentWindow!;
    input.focus();
    input.addEventListener("blur", () => (remove ? frame.remove() : button.focus()));
    child.focus();
    expect(child.document.hasFocus()).toBe(false);
    expect(parent.document.activeElement).toBe(remove ? parent.document.body : button);
  }
});

it("rechecks a nested frame removed while entering its parent", () => {
  const window = new Window("<iframe></iframe>");
  const outer = window.document.querySelector("iframe") as HTMLIFrameElement;
  const middle = outer.contentWindow!;
  const inner = middle.document.createElement("iframe") as HTMLIFrameElement;
  middle.document.body.append(inner);
  const child = inner.contentWindow!;
  const events: string[] = [];
  child.addEventListener("focus", () => events.push("focus"));
  middle.addEventListener("focus", () => inner.remove(), { once: true });
  child.focus();
  expect(events).toEqual([]);
  expect(child.document.hasFocus()).toBe(false);
  expect(middle.document.activeElement).toBe(middle.document.body);
});

it("fires trusted load events at iframes and load and error events at images (Chromium)", async () => {
  const window = new Window();
  const { document } = window;
  const log: unknown[] = [];
  const blank = document.createElement("iframe");
  blank.addEventListener("load", (event) => log.push(["blank", event.isTrusted]));
  document.body.append(blank);
  const srcdoc = document.createElement("iframe") as HTMLIFrameElement & { srcdoc: string };
  srcdoc.srcdoc = "<p>hi</p>";
  const srcdocLoad = new Promise((resolve) =>
    srcdoc.addEventListener("load", (event) => resolve(["srcdoc", event.isTrusted]))
  );
  document.body.append(srcdoc);
  log.push(await srcdocLoad);
  const image = document.createElement("img") as HTMLImageElement;
  const imageError = new Promise((resolve) =>
    image.addEventListener("error", (event) => resolve(["img", event.isTrusted]))
  );
  image.src = "data:image/png;base64,AAAA";
  log.push(await imageError);
  expect(log).toEqual([
    ["blank", true],
    ["srcdoc", true],
    ["img", true]
  ]);
  window.close();
});
