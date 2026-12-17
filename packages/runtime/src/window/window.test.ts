import { expect, it } from "vite-plus/test";
import {
  Element,
  Event,
  EventTarget,
  HTMLDocument,
  HTMLIFrameElement,
  HTMLTitleElement,
  ScreenDetailed,
  ScreenDetails,
  Window
} from "../index.js";
import { HAPPY_DOM_API } from "../internal-symbols.js";

/**
 * Runs `body` with the process's uncaught exception and unhandled rejection listeners
 * replaced by ones that record what reaches them, so the errors don't fail this run.
 */
async function captureHostErrors(body: () => Promise<void>): Promise<string[]> {
  const reported: string[] = [];
  const kinds = ["uncaughtException", "unhandledRejection"] as const;
  const saved = kinds.map((kind) => [kind, process.listeners(kind)] as const);
  const record = (kind: string) => (error: unknown) =>
    reported.push(`${kind} ${(error as Error).message}`);
  for (const kind of kinds) {
    process.removeAllListeners(kind);
    process.on(kind, record(kind));
  }
  try {
    await body();
    // Node reports unhandled rejections after the microtask queue drains.
    await new Promise((resolve) => setImmediate(resolve));
  } finally {
    for (const [kind, listeners] of saved) {
      process.removeAllListeners(kind);
      for (const listener of listeners) {
        process.on(kind, listener as (...args: unknown[]) => void);
      }
    }
  }
  return reported;
}

it("exposes connected id elements as window named properties", () => {
  const window = new Window("<main id='app'></main>");
  const namedWindow = window as Window & Record<string, unknown>;
  const app = window.document.getElementById("app");

  expect(namedWindow.app).toBe(app);
  expect(window.opener).toBeNull();

  const panel = window.document.createElement("section");
  panel.id = "panel";
  expect(namedWindow.panel).toBeUndefined();

  window.document.body.appendChild(panel);
  expect(namedWindow.panel).toBe(panel);

  panel.remove();
  expect(namedWindow.panel).toBeUndefined();

  const first = window.document.createElement("div");
  const second = window.document.createElement("span");
  first.id = "shared";
  second.id = "shared";
  window.document.body.append(first, second);

  const shared = namedWindow.shared as {
    item(index: number): Element | null;
    length: number;
  };
  expect(shared).toBeInstanceOf(window.HTMLCollection);
  expect(shared.length).toBe(2);
  expect(shared.item(0)).toBe(first);
  expect(shared.item(1)).toBe(second);

  first.id = "renamed";
  expect(namedWindow.shared).toBe(second);
  expect(namedWindow.renamed).toBe(first);

  const opener = window.document.createElement("div");
  opener.id = "opener";
  window.document.body.appendChild(opener);
  expect(window.opener).toBeNull();
});

it("gives an environment global the window's named objects, live", () => {
  const window = new Window("<div id='container'></div>");
  const document = window.document;
  const global: Record<string, unknown> = {};
  const restore = window._installNamedPropertiesObject(global);
  // A bare identifier, as a test script reads it from the global.
  const bare = (name: string): unknown =>
    new Function(
      "global",
      `with (global) { return typeof ${name} === "undefined" ? undefined : ${name}; }`
    )(global);

  expect(global.container).toBe(document.getElementById("container"));
  const container = document.getElementById("container")!;
  container.innerHTML = "<div id=host>Second</div>";
  const host = document.getElementById("host");
  expect(bare("host")).toBe(host);
  expect("host" in global).toBe(true);

  // Removal and renaming update the names, with no stale property left behind.
  container.innerHTML = "";
  expect("host" in global).toBe(false);
  expect(bare("host")).toBeUndefined();
  container.insertAdjacentHTML("beforeend", "<p id=one></p>");
  const one = document.getElementById("one")!;
  one.id = "two";
  expect("one" in global).toBe(false);
  expect(global.two).toBe(one);
  // A name no element has had isn't there.
  expect("never" in global).toBe(false);

  // The names of embed, form, img and object elements count, in tree order with ids.
  container.innerHTML = "<img name=n><div name=n></div><form name=n></form><b id=n></b>";
  const named = global.n as HTMLCollection;
  expect(named).toBeInstanceOf(window.HTMLCollection);
  expect([...named].map((element) => element.localName)).toEqual(["img", "form", "b"]);
  container.querySelector("img")!.setAttribute("name", "m");
  expect([...named].map((element) => element.localName)).toEqual(["form", "b"]);
  expect(global.m).toBe(container.querySelector("img"));

  // The first frame by name gives its window.
  const iframe = document.createElement("iframe") as HTMLIFrameElement;
  iframe.name = "frame";
  container.append(iframe);
  expect(global.frame).toBe(iframe.contentWindow);

  // Shadow trees are not searched.
  const shadow = document.createElement("div");
  container.append(shadow);
  shadow.attachShadow({ mode: "open" }).innerHTML = "<span id=inside></span>";
  expect("inside" in global).toBe(false);

  // The global's own properties shadow named ones.
  global.two = 5;
  expect(global.two).toBe(5);

  // Replacing the document, as Vitest resets the window between files, drops the old names.
  document._replaceWithHtml("<p id=fresh></p>");
  expect("n" in global).toBe(false);
  expect(global.fresh).toBe(document.getElementById("fresh"));

  restore();
  expect("fresh" in global).toBe(false);
});

it("drops a named property when its last element goes, as Chromium", () => {
  const window = new Window("<div id=app></div>");
  const document = window.document;
  const app = document.getElementById("app")!;
  const global: Record<string, unknown> = {};
  const restore = window._installNamedPropertiesObject(global);
  const named = window as unknown as Record<string, unknown>;
  const has = (name: string): [boolean, boolean] => [name in global, name in window];

  // Removing the element, by any path.
  const img = document.createElement("img");
  app.append(img);
  img.id = "removed";
  expect(named.removed).toBe(img);
  img.remove();
  expect(has("removed")).toEqual([false, false]);
  app.innerHTML = "<span><b id=nested></b></span>";
  app.textContent = "";
  expect(has("nested")).toEqual([false, false]);

  // Changing or removing the id or exposed name.
  app.innerHTML = "<img id=old name=old-name>";
  const image = app.firstElementChild!;
  image.id = "new";
  image.setAttribute("name", "new-name");
  expect(has("old")).toEqual([false, false]);
  expect(has("old-name")).toEqual([false, false]);
  expect([named.new, named["new-name"]]).toEqual([image, image]);
  image.removeAttribute("id");
  image.removeAttribute("name");
  expect(has("new")).toEqual([false, false]);
  expect(has("new-name")).toEqual([false, false]);

  // A name another element, or another attribute, still has stays.
  app.innerHTML = "<p id=twice></p><img id=both name=both><p id=twice></p>";
  app.firstElementChild!.remove();
  expect(named.twice).toBe(app.lastElementChild);
  app.firstElementChild!.id = "other";
  expect(named.both).toBe(app.firstElementChild);

  // A non-HTML element's id counts; its name doesn't keep the name.
  const svg = document.createElementNS("http://www.w3.org/2000/svg", "img");
  svg.setAttribute("id", "svg-name");
  svg.setAttribute("name", "svg-name");
  app.append(svg);
  expect(named["svg-name"]).toBe(svg);
  svg.setAttribute("id", "svg-other");
  expect(has("svg-name")).toEqual([false, false]);

  // A moved element keeps its name, and a name that comes back is found again.
  const moved = document.createElement("div");
  moved.id = "moved";
  app.append(moved);
  app.prepend(moved);
  expect(named.moved).toBe(moved);
  moved.remove();
  expect(has("moved")).toEqual([false, false]);
  app.append(moved);
  expect(has("moved")).toEqual([true, true]);
  expect([global.moved, named.moved]).toEqual([moved, moved]);

  // Once gone, a strict assignment to the name throws again.
  moved.remove();
  expect(() =>
    new Function("global", 'with (global) { return (() => { "use strict"; moved = 1; })(); }')(
      global
    )
  ).toThrow(ReferenceError);

  // An element removed from a detached tree had no name to drop.
  const detached = document.createElement("div");
  detached.innerHTML = "<p id=detached></p>";
  detached.textContent = "";
  expect(has("detached")).toEqual([false, false]);
  restore();
});

it("lists the document-tree iframes' windows as window.frames, without cycles", () => {
  const window = new Window("<div id=app></div>");
  const document = window.document;
  const app = document.getElementById("app")!;
  expect(window.length).toBe(0);
  expect(Array.from(window.frames)).toEqual([]);

  // Inserted inside a subtree, as a framework renders them, and in a shadow tree and a
  // template, which give no child navigable of the window.
  app.innerHTML = "<section><iframe></iframe></section><template><iframe></iframe></template>";
  const host = document.createElement("div");
  host.attachShadow({ mode: "open" }).innerHTML = "<iframe></iframe>";
  const second = document.createElement("iframe") as HTMLIFrameElement;
  app.append(host, second);
  const first = app.querySelector("iframe") as HTMLIFrameElement;
  expect(window.frames[0]).toBe(first.contentWindow);
  expect(window.frames[1]).toBe(second.contentWindow);
  expect(window.frames[2]).toBeUndefined();
  expect(window.length).toBe(2);
  expect(Object.keys(window).filter((key) => /^\d/.test(key))).toEqual(["0", "1"]);

  // Parsed frames have indices before anything reads length, and other windows have none.
  const parsed = new Window("<div><iframe></iframe></div>");
  expect(parsed.frames[0]).toBe(
    (parsed.document.querySelector("iframe") as HTMLIFrameElement).contentWindow
  );
  expect(parsed.frames[0]).toBeInstanceOf(Window);
  expect("0" in new Window()).toBe(false);

  // A frame's own frames are those of its document, so walking frames ends (Ariakit's
  // addGlobalEventListener recursed until the stack overflowed when an index read undefined).
  first.contentDocument!.body.append(first.contentDocument!.createElement("iframe"));
  const walk = (scope: Window): Window[] =>
    Array.from(scope.frames).flatMap((frame) => [frame, ...walk(frame)]);
  expect(walk(window)).toEqual([
    first.contentWindow,
    first.contentWindow!.frames[0],
    second.contentWindow
  ]);
  expect(first.contentWindow!.frames[0]).toBeInstanceOf(Window);

  // An environment global reads the same frames, before its named properties.
  const global: Record<string, unknown> = {};
  const restore = window._installNamedPropertiesObject(global);
  // Vitest's environment makes the global the document's defaultView.
  Object.defineProperty(document, "defaultView", { configurable: true, value: global });
  app.insertAdjacentHTML("beforeend", "<p id=1></p>");
  expect(global[0]).toBe(first.contentWindow);
  expect(global[1]).toBe(second.contentWindow);
  expect(window.frames[1]).toBe(second.contentWindow);

  const third = document.createElement("iframe") as HTMLIFrameElement;
  app.append(third);
  expect(global[2]).toBe(third.contentWindow);
  expect(window.frames[2]).toBe(third.contentWindow);
  third.remove();

  // Past the frames, the index is a name again.
  second.remove();
  expect(window.length).toBe(1);
  expect(window.frames[1]).toBe(document.getElementById("1"));
  expect(global[1]).toBe(document.getElementById("1"));
  document.getElementById("1")!.remove();
  expect(window.frames[1]).toBeUndefined();
  restore();

  // A document without a browsing context gives its iframes no window.
  const fromParser = new window.DOMParser().parseFromString("<iframe></iframe>", "text/html");
  expect(fromParser.defaultView).toBeNull();
  expect((fromParser.querySelector("iframe") as HTMLIFrameElement).contentWindow).toBeNull();
  const created = document.implementation.createHTMLDocument();
  created.body.append(created.createElement("iframe"));
  expect((created.querySelector("iframe") as HTMLIFrameElement).contentDocument).toBeNull();
});

it("shares window accessors without mixing up windows", () => {
  const first = new Window("<main id='app'>first</main>");
  const second = new Window("<main id='app'>second</main>");
  const firstNamed = first as Window & Record<string, unknown>;
  const secondNamed = second as Window & Record<string, unknown>;
  const getter = (window: Window, name: string) =>
    Object.getOwnPropertyDescriptor(window, name)?.get;

  // Identical getters keep every window on one V8 hidden class instead of dictionary mode.
  expect(getter(first, "app")).toBe(getter(second, "app"));
  expect(getter(first, "scrollX")).toBe(getter(second, "scrollX"));
  expect(firstNamed.app).toBe(first.document.getElementById("app"));
  expect(secondNamed.app).toBe(second.document.getElementById("app"));
  second.scroll(5, 7);
  expect([first.scrollX, first.pageYOffset]).toEqual([0, 0]);
  expect([second.scrollX, second.pageYOffset]).toEqual([5, 7]);

  firstNamed.app = "replaced";
  expect(firstNamed.app).toBe("replaced");
  expect(secondNamed.app).toBe(second.document.getElementById("app"));
});

it("supports basic window and document metadata", () => {
  const window = new Window();

  expect(window.window).toBe(window);
  expect(window.self).toBe(window);
  expect(window.globalThis).toBe(window);
  expect("global" in window).toBe(true);
  expect("GLOBAL" in window).toBe(true);
  expect("root" in window).toBe(true);
  expect(window.top).toBe(window);
  expect(window.parent).toBe(window);
  expect(window.frames).toBe(window);
  expect(window.location.href).toBe("about:blank");
  expect(window.location.origin).toBe("null");
  expect(window.location.toString()).toBe("about:blank");
  expect(window.location.protocol).toBe("about:");
  expect(window.location.host).toBe("");
  expect(window.location.pathname).toBe("blank");
  expect(window.closed).toBe(false);
  // Chromium's reduced user agent and platform for the host OS.
  const [userAgentOS, platform] =
    process.platform === "darwin"
      ? ["Macintosh; Intel Mac OS X 10_15_7", "MacIntel"]
      : process.platform === "win32"
        ? ["Windows NT 10.0; Win64; x64", "Win32"]
        : ["X11; Linux x86_64", "Linux x86_64"];
  expect(window.navigator.userAgent).toMatch(
    new RegExp(
      `^Mozilla/5\\.0 \\(${userAgentOS.replace(/[.()]/g, "\\$&")}\\) AppleWebKit/537\\.36 \\(KHTML, like Gecko\\) Chrome/\\d+\\.0\\.0\\.0 Safari/537\\.36$`
    )
  );
  expect([window.navigator.platform, window.navigator.vendor, window.navigator.productSub]).toEqual(
    [platform, "Google Inc.", "20030107"]
  );
  expect(window.screen).toBeInstanceOf(EventTarget);
  expect(window.screen.orientation.type).toBe("landscape-primary");
  expect(window.screen.onchange).toBeNull();
  // WebIDL attributes, so jest.spyOn(screen, "width", "get") can replace them.
  const Screen = window.Screen;
  expect(
    ["width", "height", "availWidth", "availHeight", "colorDepth", "pixelDepth", "orientation"].map(
      (name) => [
        Object.hasOwn(window.screen, name),
        typeof Object.getOwnPropertyDescriptor(Screen.prototype, name)?.get
      ]
    )
  ).toEqual(Array(7).fill([false, "function"]));
  expect([window.screen.width, window.screen.availHeight, window.screen.colorDepth]).toEqual([
    1024, 768, 24
  ]);
  expect(window.print()).toBeUndefined();
  expect(window.innerWidth).toBe(1024);
  expect(window.setTimeout).toBeTypeOf("function");
  expect(window.clearTimeout).toBeTypeOf("function");
  expect(window.parseInt("10", 10)).toBe(10);
  expect(window.parseFloat("1.5")).toBe(1.5);
  expect(window.isNaN(Number.NaN)).toBe(true);
  expect(window.isFinite(1)).toBe(true);
  expect(window.encodeURI("https://example.test/a b")).toBe("https://example.test/a%20b");
  expect(window.decodeURI("https://example.test/a%20b")).toBe("https://example.test/a b");
  expect(window.encodeURIComponent("a b")).toBe("a%20b");
  expect(window.decodeURIComponent("a%20b")).toBe("a b");
  expect(window.escape("a b")).toBe("a%20b");
  expect(window.unescape("a%20b")).toBe("a b");
  expect(window.focus()).toBeUndefined();
  expect(window.blur()).toBeUndefined();
  // As in Chromium: EventTarget's methods on its prototype, Window's operations own
  // properties of the window ([Global]), and the event handlers on Window.prototype.
  expect(Object.hasOwn(window.Window.prototype, "addEventListener")).toBe(false);
  expect(typeof window.addEventListener).toBe("function");
  expect(Object.getOwnPropertyNames(window.Window.prototype)).toEqual(
    expect.arrayContaining(["onmessage", "onload"])
  );
  const windowEvents: string[] = [];
  (window as Window & { onmessage: ((event: Event) => void) | null }).onmessage = (event) =>
    windowEvents.push(event.type);
  window.dispatchEvent(new window.Event("message"));
  expect(windowEvents).toEqual(["message"]);
  expect(window.document.URL).toBe("about:blank");
  expect(window.document.documentURI).toBe("about:blank");
  expect(window.document.location).toBe(window.location);
  expect(window.document.baseURI).toBe("about:blank");
  expect(window.document.characterSet).toBe("UTF-8");
  expect(window.document.contentType).toBe("text/html");
  expect(window.document.referrer).toBe("");
  expect(window.document.children.item(0)).toBe(window.document.documentElement);
  expect(window.document.scrollingElement).toBe(window.document.documentElement);
  expect(window.document.readyState).toBe("interactive");
  expect(window.document.visibilityState).toBe("visible");
  expect(window.document.hidden).toBe(false);
  expect(window.document.hasFocus()).toBe(true);
  expect([...window.document.styleSheets]).toEqual([]);
  expect(window.NodeFilter.SHOW_ELEMENT).toBe(1);
  expect(new window.ResizeObserver(() => {}).disconnect()).toBeUndefined();
  expect(new window.IntersectionObserver(() => {}).takeRecords()).toEqual([]);
  const unitValue = window.CSS.px(12);
  const keywordValue = new window.CSSKeywordValue("block");
  const styleMap = new window.StylePropertyMap();
  styleMap.set("display", keywordValue);
  styleMap.append("margin-left", window.CSS.percent(5), "auto");
  expect(unitValue).toBeInstanceOf(window.CSSUnitValue);
  expect(unitValue.value).toBe(12);
  expect(unitValue.unit).toBe("px");
  expect(unitValue.toString()).toBe("12px");
  expect(window.CSS.supports("display", "grid")).toBe(true);
  // As Chromium answers: what Stylo parses, behind the prefs native-core enables.
  expect(window.CSS.supports("display", "nonsense")).toBe(false);
  expect(window.CSS.supports("frobnicate", "1")).toBe(false);
  expect(window.CSS.supports("display", "grid !important")).toBe(false);
  expect(window.CSS.supports("zoom", "2")).toBe(true);
  expect(window.CSS.supports("text-emphasis: filled")).toBe(true);
  expect(window.CSS.supports("(display: grid) and selector(:has(a))")).toBe(true);
  expect(window.CSS.supports("not (line-clamp: 2)")).toBe(true);
  expect(keywordValue.toString()).toBe("block");
  expect(styleMap.get("display")).toBe(keywordValue);
  expect(styleMap.getAll("margin-left").map(String)).toEqual(["5percent", "auto"]);
  const sheet = new window.CSSStyleSheet();
  sheet.replaceSync(
    "@supports (display: grid) { .grid { display: grid; } } @font-face { font-family: Test; } @keyframes fade { from { opacity: 0; } to { opacity: 1; } }"
  );
  expect(sheet.cssRules[0]).toBeInstanceOf(window.CSSSupportsRule);
  expect(sheet.cssRules[0]).toBeInstanceOf(window.CSSConditionRule);
  expect(sheet.cssRules[0]).toBeInstanceOf(window.CSSGroupingRule);
  expect(sheet.cssRules[1]).toBeInstanceOf(window.CSSFontFaceRule);
  expect(sheet.cssRules[2]).toBeInstanceOf(window.CSSKeyframesRule);
  const keyframesRule = sheet.cssRules[2] as InstanceType<typeof window.CSSKeyframesRule>;
  expect(keyframesRule.findRule("to")).toBeInstanceOf(window.CSSKeyframeRule);
  const mediaRuleIndex = sheet.insertRule("@media screen, print { .card { color: red; } }");
  const mediaRule = sheet.cssRules[mediaRuleIndex] as InstanceType<typeof window.CSSMediaRule>;
  expect(mediaRule.media).toBeInstanceOf(window.MediaList);
  expect(mediaRule.media.mediaText).toBe("screen, print");
  expect(mediaRule.media.item(1)).toBe("print");
  mediaRule.media.appendMedium("speech");
  expect(mediaRule.media.mediaText).toBe("screen, print, speech");
  mediaRule.media.deleteMedium("print");
  expect(mediaRule.media.mediaText).toBe("screen, speech");
  const blobEvent = new window.BlobEvent("data", {
    data: new window.Blob(["payload"]),
    timecode: 12
  });
  const storageEvent = new window.StorageEvent("storage", {
    key: "token",
    newValue: "next",
    oldValue: "previous",
    storageArea: window.localStorage,
    url: window.location.href
  });
  expect(new window.BeforeUnloadEvent("beforeunload", { returnValue: "leave" }).returnValue).toBe(
    "leave"
  );
  expect(blobEvent.data.size).toBe(7);
  expect(blobEvent.timecode).toBe(12);
  expect(new window.PageTransitionEvent("pageshow", { persisted: true }).persisted).toBe(true);
  expect(storageEvent.key).toBe("token");
  expect(storageEvent.oldValue).toBe("previous");
  expect(storageEvent.newValue).toBe("next");
  expect(storageEvent.storageArea).toBe(window.localStorage);
  const windowRecord = window as unknown as Record<string, unknown>;
  for (const name of [
    "Boolean",
    "Number",
    "String",
    "Symbol",
    "BigInt",
    "Date",
    "Promise",
    "Map",
    "Set",
    "WeakMap",
    "WeakSet",
    "RegExp",
    "Math",
    "JSON",
    "Reflect",
    "Intl",
    "DataView",
    "Int8Array",
    "Uint8Array",
    "Float64Array",
    "BigInt64Array",
    "BigUint64Array",
    "BroadcastChannel",
    "MessageChannel",
    "MessagePort",
    "WebSocket"
  ]) {
    expect(windowRecord[name]).toBe((globalThis as unknown as Record<string, unknown>)[name]);
  }
  for (const name of [
    "AudioProcessingEvent",
    "CSSFontFaceLoadEvent",
    "DeviceLightEvent",
    "DeviceMotionEvent",
    "DeviceOrientationEvent",
    "DeviceProximityEvent",
    "DOMTransactionEvent",
    "EditingBeforeInputEvent",
    "FetchEvent",
    "GamepadEvent",
    "IDBVersionChangeEvent",
    "MediaStreamEvent",
    "OfflineAudioCompletionEvent",
    "OverconstrainedError",
    "PaymentRequestUpdateEvent",
    "RelatedEvent",
    "RTCDataChannelEvent",
    "RTCIdentityErrorEvent",
    "RTCIdentityEvent",
    "RTCPeerConnectionIceEvent",
    "SensorEvent",
    "SVGEvent",
    "SVGZoomEvent",
    "UserProximityEvent"
  ]) {
    expect(windowRecord[name]).toBe(window.Event);
  }
  for (const name of [
    "HTMLBRElement",
    "HTMLHeadElement",
    "HTMLHeadingElement",
    "HTMLHRElement",
    "HTMLMenuElement",
    "HTMLParagraphElement",
    "HTMLPictureElement",
    "HTMLPreElement"
  ]) {
    expect(windowRecord[name]).not.toBe(window.HTMLElement);
    expect(Object.getPrototypeOf(windowRecord[name])).toBe(window.HTMLElement);
  }
  for (const [tagName, name] of [
    ["label", "HTMLLabelElement"],
    ["param", "HTMLParamElement"],
    ["ul", "HTMLUListElement"]
  ] as const) {
    const element = window.document.createElement(tagName);
    expect(window[name]).not.toBe(window.HTMLElement);
    expect(element).toBeInstanceOf(window[name]);
    expect(Object.getPrototypeOf(window[name].prototype)).toBe(window.HTMLElement.prototype);
    expect(window.document.createElement("div")).not.toBeInstanceOf(window[name]);
    expect(Object.prototype.toString.call(element)).toBe(`[object ${name}]`);
  }
  expect(window.HTMLFormControlCollection).toBe(window.HTMLCollection);
  expect(window.HTMLOptionsCollection).toBe(window.HTMLCollection);
  for (const name of [
    "SVGCircleElement",
    "SVGDefsElement",
    "SVGEllipseElement",
    "SVGForeignObjectElement",
    "SVGGElement",
    "SVGLineElement",
    "SVGPolygonElement",
    "SVGRectElement",
    "SVGTextElement",
    "SVGUseElement"
  ]) {
    // Each is its own interface, deriving from SVGElement.
    expect(windowRecord[name]).not.toBe(window.SVGElement);
    expect((windowRecord[name] as { prototype: object }).prototype).toBeInstanceOf(
      window.SVGElement
    );
  }
  const circle = window.document.createElementNS("http://www.w3.org/2000/svg", "circle");
  expect(circle).toBeInstanceOf(window.SVGCircleElement);

  window.document.title = "Native DOM";

  expect(window.document.title).toBe("Native DOM");
  expect(window.document.head.innerHTML).toBe("<title>Native DOM</title>");
  window[HAPPY_DOM_API].setURL("https://example.test/base/page.html");
  expect(window.document.baseURI).toBe("https://example.test/base/page.html");
  const base = window.document.createElement("base");
  base.setAttribute("href", "https://cdn.example.test/assets/");
  window.document.head.appendChild(base);
  expect(window.document.baseURI).toBe("https://cdn.example.test/assets/");
  window.document.head.innerHTML = "";
  const nestedTitle = window.document.createElement("title");
  const nestedSpan = window.document.createElement("span");
  nestedSpan.textContent = "ignored";
  nestedTitle.append(" Hello ", nestedSpan, " world ");
  window.document.head.appendChild(nestedTitle);
  expect(nestedTitle).toBeInstanceOf(HTMLTitleElement);
  expect(nestedTitle.text).toBe(" Hello  world ");
  // document.title strips and collapses ASCII whitespace (HTML; Chromium does the same).
  expect(window.document.title).toBe("Hello world");
  nestedTitle.innerHTML = "<span>ignored</span>Raw";
  expect(nestedTitle.childNodes.length).toBe(1);
  expect(nestedTitle.text).toBe("<span>ignored</span>Raw");
  expect(window.document.title).toBe("<span>ignored</span>Raw");
  expect(nestedTitle.innerHTML).toBe("&lt;span&gt;ignored&lt;/span&gt;Raw");

  window.document.write(
    '<html><head><meta charset="windows-1252"><title>Written</title></head><body><main>Body</main></body></html>'
  );
  expect(window.document.characterSet).toBe("windows-1252");
  expect(window.document.title).toBe("Written");
  expect(window.document.body.innerHTML).toBe("<main>Body</main>");
  window.document.write("<span>More</span>");
  expect(window.document.body.innerHTML).toBe("<main>Body</main><span>More</span>");
  expect(window.document.open()).toBe(window.document);
  window.document.write("<p>Reset</p>");
  window.document.close();
  expect(window.document.body.innerHTML).toBe("<p>Reset</p>");

  const created = window.document.implementation.createHTMLDocument("Title");
  // Chromium requires the namespace and qualified name.
  expect(() =>
    (window.document.implementation.createDocument as unknown as () => Document)()
  ).toThrow(TypeError);
  const createdXml = window.document.implementation.createDocument(null, null);
  const createdType = window.document.implementation.createDocumentType(
    "svg",
    "-//W3C//DTD SVG 1.1//EN",
    "http://www.w3.org/Graphics/SVG/1.1/DTD/svg11.dtd"
  );
  const createdSvg = window.document.implementation.createDocument(
    "http://www.w3.org/2000/svg",
    "svg",
    createdType
  );

  expect(created).toBeInstanceOf(HTMLDocument);
  expect(created.defaultView).toBe(null);
  expect(created.doctype?.name).toBe("html");
  expect(created.documentElement.outerHTML).toBe(
    "<html><head><title>Title</title></head><body></body></html>"
  );
  expect(createdXml).toBeInstanceOf(HTMLDocument);
  expect(createdXml.defaultView).toBe(null);
  expect(createdSvg.defaultView).toBe(null);
  // A null name, as WPT's dom/common.js passes, creates no document element.
  const onlyType = window.document.implementation.createDocumentType("only", "", "");
  const doctypeOnly = window.document.implementation.createDocument(null, null, onlyType);
  // The doctype itself is appended and adopted, as the DOM standard has it.
  expect([...doctypeOnly.childNodes]).toEqual([onlyType]);
  expect(onlyType.ownerDocument).toBe(doctypeOnly);
  expect(doctypeOnly.documentElement).toBeNull();
  expect(createdSvg.doctype?.ownerDocument).toBe(createdSvg);
  expect(createdSvg.doctype?.name).toBe("svg");
  expect(createdSvg.doctype?.publicId).toBe("-//W3C//DTD SVG 1.1//EN");
  expect(createdSvg.documentElement).toBeInstanceOf(window.SVGSVGElement);
  expect(createdSvg.documentElement.namespaceURI).toBe("http://www.w3.org/2000/svg");
  expect(new window.XMLSerializer().serializeToString(createdSvg)).toContain(
    '<svg xmlns="http://www.w3.org/2000/svg"/>'
  );
  expect(window.getSelection()).toBe(window.document.getSelection());
  expect(window.getSelection().rangeCount).toBe(0);
  expect(window.ScreenDetails).toBe(ScreenDetails);
  expect(window.ScreenDetailed).toBe(ScreenDetailed);
  const dataTransfer = new window.DataTransfer();
  const file = new window.File(["file"], "file.txt", { type: "text/plain" });
  dataTransfer.setData("text/plain", "hello");
  dataTransfer.items.add(file);
  expect(dataTransfer.getData("text/plain")).toBe("hello");
  expect(dataTransfer.items.length).toBe(2);
  expect([...dataTransfer.files]).toEqual([file]);
  expect(dataTransfer.files).toBeInstanceOf(window.FileList);
  expect(dataTransfer.files.item(0)).toBe(file);
});

it("uses browser-compatible base64 helpers", () => {
  const window = new Window();

  expect(window.btoa("hello my native dom!")).toBe("aGVsbG8gbXkgbmF0aXZlIGRvbSE=");
  expect(window.atob("aGVsbG8gbXkgbmF0aXZlIGRvbSE=")).toBe("hello my native dom!");
  expect(window.atob(" YQ==\n")).toBe("a");
  expect(() => window.atob("\u0100")).toThrow(window.DOMException);
  expect(() => window.atob("\x11GVsbG8=")).toThrow(
    "Failed to execute 'atob' on 'Window': The string to be decoded is not correctly encoded."
  );
  expect(() => window.btoa("\u0100")).toThrow(
    "Failed to execute 'btoa' on 'Window': The string to be encoded contains characters outside of the Latin1 range."
  );
});

it("accepts happy-dom style window options", () => {
  const customConsole = globalThis.console;
  const window = new Window({
    console: customConsole,
    height: 600,
    settings: {
      navigator: { userAgent: "CustomAgent/1.0" },
      viewport: { width: 1920, height: 1080 }
    },
    url: "https://example.test/base/page.html",
    width: 800
  });
  const viewportWindow = new Window({
    settings: { viewport: { width: 320, height: 480 } }
  });
  const request = new window.Request("child?x=1");

  expect(window.innerWidth).toBe(800);
  expect(window.innerHeight).toBe(600);
  expect(window.outerWidth).toBe(800);
  expect(window.outerHeight).toBe(600);
  expect(window.screenLeft).toBe(0);
  expect(window.screenX).toBe(0);
  expect(window.screenTop).toBe(0);
  expect(window.screenY).toBe(0);
  const resizes: string[] = [];
  window.addEventListener("resize", () => {
    resizes.push(`${window.innerWidth}x${window.innerHeight}`);
  });
  expect(window.resizeTo(100, 200)).toBeUndefined();
  expect(window.innerWidth).toBe(100);
  expect(window.innerHeight).toBe(200);
  expect(window.outerWidth).toBe(100);
  expect(window.outerHeight).toBe(200);
  window.resizeBy(20, -50);
  expect(window.innerWidth).toBe(120);
  expect(window.innerHeight).toBe(150);
  expect(window.screen.width).toBe(800);
  expect(window.screen.height).toBe(600);
  expect(resizes).toEqual(["100x200", "120x150"]);
  // innerWidth and innerHeight are [Replaceable], as in Chromium: assigning one shadows
  // it with a data property and doesn't resize.
  window.innerWidth = 50;
  window.innerHeight = "tall" as unknown as number;
  expect([window.innerWidth, window.innerHeight]).toEqual([50, "tall"]);
  expect(Object.getOwnPropertyDescriptor(window, "innerWidth")).toEqual({
    configurable: true,
    enumerable: true,
    value: 50,
    writable: true
  });
  expect(window.matchMedia("(min-width: 100px)").matches).toBe(true);
  expect(resizes).toEqual(["100x200", "120x150"]);
  expect(window.console).toBe(customConsole);
  expect(window.name).toBe("");
  window.name = "test-window";
  expect(window.name).toBe("test-window");
  expect(window.ArrayBuffer).toBe(globalThis.ArrayBuffer);
  expect(window.TextEncoder).toBe(globalThis.TextEncoder);
  expect(window.ReadableStream).toBe(globalThis.ReadableStream);
  // WHATWG streams, as in Chromium, not node:stream's Writable and Transform.
  expect(window.WritableStream).toBe(globalThis.WritableStream);
  expect(window.TransformStream).toBe(globalThis.TransformStream);
  expect(window.PerformanceObserver).toBe(globalThis.PerformanceObserver);
  expect(window.PerformanceEntry).toBe(globalThis.PerformanceEntry);
  expect(window.PerformanceObserverEntryList.name).toBe("PerformanceObserverEntryList");
  expect(() => new window.PerformanceObserverEntryList()).toThrow(
    new TypeError("Illegal constructor")
  );
  expect(window.navigator.appCodeName).toBe("Mozilla");
  expect(window.navigator.appName).toBe("Netscape");
  expect(window.navigator.appVersion).toBe("CustomAgent/1.0");
  expect(Object.getOwnPropertyNames(window.Navigator.prototype)).toEqual(
    expect.arrayContaining([
      "appCodeName",
      "appName",
      "appVersion",
      "clipboard",
      "cookieEnabled",
      "credentials",
      "doNotTrack",
      "geolocation",
      "hardwareConcurrency",
      "language",
      "languages",
      "locks",
      "maxTouchPoints",
      "mimeTypes",
      "onLine",
      "permissions",
      "platform",
      "plugins",
      "product",
      "productSub",
      "toString",
      "userAgent",
      "vendor",
      "vendorSub",
      "webdriver"
    ])
  );
  expect(window.navigator.toString()).toBe("[object Navigator]");
  expect(window.navigator.credentials).toBeNull();
  expect(window.navigator.permissions).toBeInstanceOf(window.Permissions);
  expect(window.navigator.clipboard).toBeInstanceOf(window.Clipboard);
  expect(window.navigator.plugins).toBeInstanceOf(window.PluginArray);
  expect(window.navigator.plugins.length).toBe(0);
  expect(window.navigator.plugins.item(0)).toBeNull();
  expect(window.navigator.plugins.namedItem("missing")).toBeNull();
  expect(window.navigator.plugins.refresh()).toBeUndefined();
  expect(window.navigator.mimeTypes).toBeInstanceOf(window.MimeTypeArray);
  expect(window.navigator.mimeTypes.length).toBe(0);
  expect(window.navigator.mimeTypes.item(0)).toBeNull();
  expect(window.navigator.mimeTypes.namedItem("missing")).toBeNull();
  const plugin = new window.Plugin([], "description", "plugin.so", "Plugin");
  const mimeType = new window.MimeType("text", plugin, "txt", "text/plain");
  const pluginArray = new window.PluginArray([plugin]);
  const mimeTypeArray = new window.MimeTypeArray([mimeType]);
  expect(plugin.description).toBe("description");
  expect(pluginArray.item(0)).toBe(plugin);
  expect(pluginArray.namedItem("Plugin")).toBe(plugin);
  expect(mimeType.enabledPlugin).toBe(plugin);
  expect(mimeTypeArray.item(0)).toBe(mimeType);
  expect(mimeTypeArray.namedItem("text/plain")).toBe(mimeType);
  // Indexed getter and length: Array's values() is the @@iterator, as in Chromium.
  expect([...pluginArray]).toEqual([plugin]);
  expect([...mimeTypeArray]).toEqual([mimeType]);
  expect([...new window.Plugin([mimeType])]).toEqual([mimeType]);
  expect(window.PluginArray.prototype[Symbol.iterator]).toBe(Array.prototype.values);
  expect(window.navigator.webdriver).toBe(true);
  expect(window.atob(window.btoa("native-dom"))).toBe("native-dom");
  expect(window.navigator.userAgent).toBe("CustomAgent/1.0");
  // Chromium has no window.happyDOM; only the happy-dom compatibility shim adds one.
  expect("happyDOM" in window).toBe(false);
  expect(window[HAPPY_DOM_API].settings.navigator).toEqual({ userAgent: "CustomAgent/1.0" });
  expect(window[HAPPY_DOM_API].settings.device).toEqual({
    mediaType: "screen",
    prefersColorScheme: "light"
  });
  expect(window[HAPPY_DOM_API].settings.enableJavaScriptEvaluation).toBe(false);
  expect(window.location.href).toBe("https://example.test/base/page.html");
  window[HAPPY_DOM_API].setURL("https://example.test/next");
  expect(window.location.href).toBe("https://example.test/next");
  expect(request.url).toBe("https://example.test/base/child?x=1");
  expect(viewportWindow.innerWidth).toBe(320);
  expect(viewportWindow.innerHeight).toBe(480);
});

it("supports basic window open and closed lifecycle", () => {
  const window = new Window("", "https://example.test/base/page.html");
  const popup = window.open("child?q=1", "popup", "width=320,height=240");

  expect(popup).toBeInstanceOf(Window);
  expect(popup?.location.href).toBe("https://example.test/base/child?q=1");
  expect(popup?.name).toBe("popup");
  expect(popup?.opener).toBe(window);
  expect(popup?.innerWidth).toBe(320);
  expect(popup?.innerHeight).toBe(240);
  expect(popup?.closed).toBe(false);

  popup?.close();
  expect(popup?.closed).toBe(true);

  expect(window.open("/private", "_blank", "noopener")).toBeNull();
  // Navigating this window only changes its URL; nothing loads.
  const document = window.document;
  expect(window.open("/self", "_self")).toBeNull();
  expect(window.location.href).toBe("https://example.test/self");
  expect(window.document).toBe(document);
  expect(window.open("#self", "_self")).toBeNull();
  expect(window.location.hash).toBe("#self");
});

it("defines alert, confirm, and prompt as dismissed dialogs", () => {
  const window = new Window();
  expect(typeof window.alert).toBe("function");
  expect(window.alert("hello")).toBeUndefined();
  expect(window.confirm("sure?")).toBe(false);
  expect(window.prompt("name?", "default")).toBeNull();
  expect(Object.getOwnPropertyNames(window)).toEqual(
    expect.arrayContaining(["alert", "confirm", "prompt"])
  );
});

it("reports a listener's exception as an error and its rejection as an unhandledrejection", async () => {
  // As Chromium: the listener's return value is ignored, so a rejected promise is an
  // unhandled rejection, not an exception.
  const window = new Window();
  const button = window.document.createElement("button");
  const events: Event[] = [];

  window.addEventListener("error", (event) => events.push(event));
  window.addEventListener("unhandledrejection", (event) => events.push(event));
  button.addEventListener("click", () => {
    throw new Error("sync");
  });
  button.addEventListener("focus", async () => {
    await Promise.resolve();
    throw new Error("async");
  });

  expect(() => button.dispatchEvent(new window.Event("click"))).not.toThrow();
  button.dispatchEvent(new window.Event("focus"));
  await new Promise((resolve) => setTimeout(resolve, 0));

  expect(events.map((event) => event.type)).toEqual(["error", "unhandledrejection"]);
  const [error, rejection] = events as [
    InstanceType<typeof window.ErrorEvent>,
    InstanceType<typeof window.PromiseRejectionEvent>
  ];
  expect(error).toBeInstanceOf(window.ErrorEvent);
  expect(error.message).toBe("Uncaught Error: sync");
  expect(error.cancelable).toBe(true);
  expect(rejection).toBeInstanceOf(window.PromiseRejectionEvent);
  expect((rejection.reason as Error).message).toBe("async");
  expect(rejection.promise).toBeInstanceOf(Promise);
  expect(rejection.cancelable).toBe(true);
  expect(window[HAPPY_DOM_API].virtualConsolePrinter.readAsString()).toContain("Error: sync");
});

it("reports timer exceptions as errors and their rejections as unhandledrejections", async () => {
  const window = new Window();
  const events: string[] = [];
  window.addEventListener("error", (event) =>
    events.push(`error ${(event as InstanceType<typeof window.ErrorEvent>).message}`)
  );
  window.addEventListener("unhandledrejection", (event) =>
    events.push(
      `unhandledrejection ${((event as InstanceType<typeof window.PromiseRejectionEvent>).reason as Error).message}`
    )
  );

  window.setTimeout(() => {
    throw new Error("timer");
  }, 0);
  window.setTimeout(async () => {
    throw new Error("async timer");
  }, 0);
  window.queueMicrotask(() => {
    throw new Error("microtask");
  });
  await new Promise((resolve) => setTimeout(resolve, 10));

  expect(events).toEqual([
    "error Uncaught Error: microtask",
    "error Uncaught Error: timer",
    "unhandledrejection async timer"
  ]);
});

it("reports uncaught errors to the host only with uncaughtErrors: host", async () => {
  const reported = await captureHostErrors(async () => {
    for (const uncaughtErrors of ["console", "host"] as const) {
      const window = new Window({ uncaughtErrors });
      window.setTimeout(() => {
        throw new Error(`timer ${uncaughtErrors}`);
      }, 0);
      const button = window.document.createElement("button");
      button.addEventListener("click", async () => {
        throw new Error(`listener ${uncaughtErrors}`);
      });
      button.click();
      await new Promise((resolve) => setTimeout(resolve, 10));
    }
  });

  // The listener's rejection is reported once microtasks drain, before the timer runs.
  expect(reported.sort()).toEqual([
    "uncaughtException timer host",
    "unhandledRejection listener host"
  ]);
});

it("doesn't report a returned promise that other code handles", async () => {
  // Chromium 158 ignores a listener's or timer callback's return value, so a rejected
  // promise handled elsewhere, or a returned thenable, is never reported.
  const events: string[] = [];
  const handled: string[] = [];
  const reported = await captureHostErrors(async () => {
    const window = new Window({ uncaughtErrors: "host" });
    window.addEventListener("error", () => events.push("error"));
    window.addEventListener("unhandledrejection", () => events.push("unhandledrejection"));
    const button = window.document.createElement("button");
    button.addEventListener("click", () => {
      const promise = Promise.reject(new Error("listener"));
      promise.catch((error: Error) => handled.push(error.message));
      return promise;
    });
    button.click();
    window.setTimeout(() => {
      const promise = Promise.reject(new Error("timer"));
      promise.catch((error: Error) => handled.push(error.message));
      return promise;
    }, 0);
    let thenCalled = false;
    window.setTimeout(
      () => ({
        then(_resolve: unknown, reject: (error: Error) => void) {
          thenCalled = true;
          reject(new Error("thenable"));
        }
      }),
      0
    );
    await new Promise((resolve) => setTimeout(resolve, 10));
    expect(thenCalled).toBe(false);
  });

  expect(handled).toEqual(["listener", "timer"]);
  expect(events).toEqual([]);
  expect(reported).toEqual([]);
});

it("keeps errors a page handler cancels from the host", async () => {
  const reported = await captureHostErrors(async () => {
    const window = new Window({ uncaughtErrors: "host" });
    window.addEventListener("error", (event) => event.preventDefault());
    window.addEventListener("unhandledrejection", (event) => event.preventDefault());
    window.setTimeout(() => {
      throw new Error("timer");
    }, 0);
    window.setTimeout(async () => {
      throw new Error("async timer");
    }, 0);
    await new Promise((resolve) => setTimeout(resolve, 10));
  });

  expect(reported).toEqual([]);
});

it("calls window.onerror with the error's fields and cancels on true", () => {
  const window = new Window();
  const button = window.document.createElement("button");
  const thrown = new Error("sync");
  const calls: unknown[][] = [];
  const defaultPrevented: boolean[] = [];
  window.addEventListener("error", (event) => {
    queueMicrotask(() => defaultPrevented.push(event.defaultPrevented));
  });
  (window as unknown as { onerror: unknown }).onerror = (...args: unknown[]) => {
    calls.push(args);
    return true;
  };
  button.addEventListener("click", () => {
    throw thrown;
  });
  button.dispatchEvent(new window.Event("click"));
  expect(calls).toEqual([["Uncaught Error: sync", "", 0, 0, thrown]]);

  // Other targets' onerror handlers still get the event.
  const seen: unknown[] = [];
  (button as unknown as { onerror: unknown }).onerror = (event: Event) => seen.push(event);
  const event = new window.ErrorEvent("error", { message: "m" });
  button.dispatchEvent(event);
  expect(seen).toEqual([event]);
});

it("reports timer and microtask callback errors to window error events", async () => {
  const window = new Window();
  const events: InstanceType<typeof window.ErrorEvent>[] = [];

  window.addEventListener("error", (event) => {
    events.push(event as InstanceType<typeof window.ErrorEvent>);
  });
  window.setTimeout(() => {
    throw new window.Error("timer");
  });
  window.queueMicrotask(() => {
    throw new window.Error("microtask");
  });

  await new Promise((resolve) => setTimeout(resolve, 20));

  expect(events.every((event) => event instanceof window.ErrorEvent)).toBe(true);
  expect(events.map((event) => (event.error as Error).message).sort()).toEqual([
    "microtask",
    "timer"
  ]);
  expect(events.map((event) => event.message).sort()).toEqual([
    "Uncaught Error: microtask",
    "Uncaught Error: timer"
  ]);
  expect(window[HAPPY_DOM_API].virtualConsolePrinter.readAsString()).toContain("Error: timer");
});

it("supports window.postMessage", async () => {
  const window = new Window("", "https://example.test/path");
  const payload = { nested: { ok: true } };
  const messages: InstanceType<typeof window.MessageEvent>[] = [];

  window.addEventListener("message", (event) => {
    messages.push(event as InstanceType<typeof window.MessageEvent>);
  });
  window.postMessage(payload, "https://example.test");

  expect(messages).toEqual([]);
  await window[HAPPY_DOM_API].waitUntilComplete();

  expect(messages).toHaveLength(1);
  expect(messages[0]).toBeInstanceOf(window.MessageEvent);
  expect(messages[0].data).toEqual(payload);
  expect(messages[0].data).not.toBe(payload);
  expect(messages[0].origin).toBe("https://example.test");
  expect(messages[0].source).toBe(window);
  expect(messages[0].lastEventId).toBe("");
  expect(messages[0].ports).toEqual([]);

  window.postMessage(undefined);
  await window[HAPPY_DOM_API].waitUntilComplete();

  expect(messages).toHaveLength(2);
  expect(messages[1].data).toBeUndefined();
});

it("validates window.postMessage target origin and payload serialization", () => {
  const window = new Window("", "https://example.test/path");

  expect(() => window.postMessage("x", "https://other.test")).toThrow(window.DOMException);
  try {
    window.postMessage("x", "https://other.test");
  } catch (error) {
    expect((error as Error).name).toBe("SecurityError");
  }

  expect(() => window.postMessage(() => undefined)).toThrow(window.DOMException);
  try {
    window.postMessage(() => undefined);
  } catch (error) {
    expect((error as Error).name).toBe("InvalidStateError");
  }
});

it("reports an error with reportError() as an uncaught exception", async () => {
  // Expected values were read from Chromium 158.
  const reported = await captureHostErrors(async () => {
    const window = new Window({ uncaughtErrors: "host" });
    const events: unknown[] = [];
    const error = new Error("re");
    window.addEventListener("error", (event) => {
      const { message, error: value, cancelable } = event as InstanceType<typeof window.ErrorEvent>;
      events.push(message, value, cancelable);
    });
    window.reportError(error);
    expect(events).toEqual(["Uncaught Error: re", error, true]);
    expect(() => (window.reportError as () => void)()).toThrow(
      "Failed to execute 'reportError' on 'Window': 1 argument required, but only 0 present."
    );
    window.close();
  });
  // Nothing canceled it, so the host sees it.
  expect(reported).toEqual(["uncaughtException re"]);
});

it("resumes a promise a frame callback resolves before the frame's later callbacks", async () => {
  // Order read from Chromium 158. A test helper's two nested frames are requested before
  // the two a framework requests from a microtask (Vue's Transition): the awaiting test
  // resumes in the checkpoint after the helper's second callback, before the framework's.
  const window = new Window();
  const log: string[] = [];
  const helper = new Promise<void>((resolve) =>
    window.requestAnimationFrame(() => {
      log.push("A1");
      window.requestAnimationFrame(() => {
        log.push("A2");
        resolve();
      });
    })
  );
  window.queueMicrotask(() =>
    window.requestAnimationFrame(() => {
      log.push("V1");
      window.requestAnimationFrame(() => log.push("V2"));
    })
  );
  await helper;
  log.push("resumed");
  await new Promise((resolve) => setTimeout(resolve, 0));
  expect(log).toEqual(["A1", "V1", "A2", "resumed", "V2"]);
  window.close();
});

it("makes Window's operations own properties and scroll offsets [Replaceable], as Chromium", () => {
  const window = new Window();
  for (const name of [
    "requestIdleCallback",
    "setTimeout",
    "getComputedStyle",
    "matchMedia",
    "structuredClone"
  ]) {
    const descriptor = Object.getOwnPropertyDescriptor(window, name)!;
    expect([descriptor.configurable, descriptor.writable, typeof descriptor.value]).toEqual([
      true,
      true,
      "function"
    ]);
    expect(Object.hasOwn(window.Window.prototype, name)).toBe(false);
  }
  const record = window as unknown as Record<string, unknown>;
  delete record.requestIdleCallback;
  expect(typeof record.requestIdleCallback).toBe("undefined");
  for (const name of ["scrollX", "scrollY", "pageXOffset", "pageYOffset", "visualViewport"]) {
    record[name] = 100;
    expect(record[name]).toBe(100);
  }
  expect(new Window().scrollY).toBe(0);
});

it("has the window members and small APIs Chromium has", async () => {
  const window = new Window({ url: "http://localhost:3000/" });
  const record = window as unknown as Record<string, unknown>;
  for (const name of [
    "locationbar",
    "menubar",
    "personalbar",
    "scrollbars",
    "statusbar",
    "toolbar"
  ]) {
    expect((record[name] as { visible: boolean }).visible).toBe(true);
    expect(Object.prototype.toString.call(record[name])).toBe("[object BarProp]");
  }
  expect(record.origin).toBe("http://localhost:3000");
  expect(record.length).toBe(0);
  window.document.body.append(window.document.createElement("iframe"));
  expect(record.length).toBe(1);
  expect(typeof (record.external as { AddSearchProvider: unknown }).AddSearchProvider).toBe(
    "function"
  );
  expect([record.isSecureContext, record.crossOriginIsolated, record.status]).toEqual([
    true,
    false,
    ""
  ]);
  for (const name of ["DOMImplementation", "AbstractRange", "BarProp", "TouchList"]) {
    expect(() => new (record[name] as new () => unknown)()).toThrow(TypeError);
  }
  expect(window.document.createRange()).toBeInstanceOf(record.AbstractRange as typeof Object);

  const canvas = window.document.createElement("canvas") as unknown as {
    getContext(type: "2d"): CanvasRenderingContext2D;
  };
  const context = canvas.getContext("2d");
  context.roundRect(0, 0, 10, 10, [2, 4]);
  expect(() => context.roundRect(0, 0, 10, 10, -1)).toThrow(RangeError);
  expect(() => context.roundRect(0, 0, 10, 10, [1, 2, 3, 4, 5])).toThrow(RangeError);

  const fonts = (window.document as unknown as { fonts: FontFaceSet }).fonts;
  expect(await fonts.ready).toBe(fonts);
  expect([fonts.status, fonts.size, fonts.check("12px serif")]).toEqual(["loaded", 0, true]);
  const face = new (record.FontFace as typeof FontFace)("x", "url(x.woff2)");
  fonts.add(face);
  expect([fonts.size, face.status]).toEqual([1, "unloaded"]);
  expect(await face.load()).toBe(face);

  const trustedTypes = record.trustedTypes as {
    createPolicy(
      name: string,
      options: { createHTML?: (value: string) => string }
    ): { createHTML(value: string): object; createScript(value: string): object };
    isHTML(value: unknown): boolean;
  };
  const policy = trustedTypes.createPolicy("p", { createHTML: (value: string) => value });
  const html = policy.createHTML("<b>x</b>");
  expect([html.constructor.name, String(html), trustedTypes.isHTML(html)]).toEqual([
    "TrustedHTML",
    "<b>x</b>",
    true
  ]);
  window.document.body.innerHTML = html as unknown as string;
  expect(window.document.body.innerHTML).toBe("<b>x</b>");
  expect(() => policy.createScript("x")).toThrow(TypeError);
});

it("unpins the document timeline if a rendering-step observation throws", async () => {
  const window = new Window({ width: 800, height: 600 });
  const { document } = window;
  const element = document.body.appendChild(document.createElement("div"));
  const observer = new window.ResizeObserver(() => {});
  element.getBoundingClientRect = () => {
    throw new Error("rect boom");
  };
  const reported = await captureHostErrors(async () => {
    observer.observe(element);
    window.requestAnimationFrame(() => {});
    await new Promise((resolve) => setTimeout(resolve, 35));
  });
  observer.disconnect();
  expect(reported).toContain("uncaughtException rect boom");
  expect(document._framePinned).toBe(false);
  const before = document.timeline.currentTime as number;
  await new Promise((resolve) => setTimeout(resolve, 25));
  expect((document.timeline.currentTime as number) - before).toBeGreaterThan(0);
  window.close();
});

it("a quirks-mode document scrolls through its body unless the body can scroll", () => {
  // Chromium 158, for a document written into an iframe.
  const window = new Window();
  const cases: Array<[string, string, string]> = [
    ["", "", "body"],
    ["", "html, body { overflow: hidden }", "null"],
    ["", "body { overflow: hidden }", "body"],
    ["", "html { overflow: hidden }", "body"],
    ["", "html { overflow: clip } body { overflow: hidden }", "null"],
    ["", "html, body { overflow: hidden } body { display: none }", "body"],
    ["<!doctype html>", "html, body { overflow: hidden }", "html"]
  ];
  for (const [doctype, css, expected] of cases) {
    const frame = window.document.createElement("iframe") as HTMLIFrameElement;
    window.document.body.append(frame);
    const doc = frame.contentDocument!;
    doc.open();
    doc.write(`${doctype}<html><style>${css}</style><body>x</body></html>`);
    doc.close();
    expect([css, doc.scrollingElement?.localName ?? "null"]).toEqual([css, expected]);
    frame.remove();
  }
});
