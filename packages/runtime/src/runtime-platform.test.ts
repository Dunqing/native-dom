import { Transform, Writable } from "node:stream";
import { HAPPY_DOM_API } from "./internal-symbols.js";
import { describe, expect, it, vi } from "vite-plus/test";
import {
  CSSMediaRule,
  CSSStyleRule,
  CharacterData,
  Comment,
  DocumentType,
  DocumentFragment,
  DOMMatrix,
  DOMMatrixReadOnly,
  DOMPoint,
  DOMPointReadOnly,
  DOMRect,
  DOMRectList,
  EventTarget,
  HTMLButtonElement,
  HTMLCanvasElement,
  HTMLDocument,
  HTMLFormElement,
  HTMLElement,
  HTMLImageElement,
  HTMLInputElement,
  HTMLLinkElement,
  HTMLScriptElement,
  HTMLStyleElement,
  HTMLTableCellElement,
  HTMLTableElement,
  HTMLTableRowElement,
  HTMLTableSectionElement,
  HTMLTemplateElement,
  HTMLTitleElement,
  type MediaQueryListEvent,
  PopStateEvent,
  ScreenDetailed,
  ScreenDetails,
  ShadowRoot,
  Text,
  Window,
  XMLHttpRequestEventTarget,
  type ShadowRootInit
} from "./index.js";
import { resetWindow } from "./window-reset.js";
import { integerTimerIdsOption, type WindowOptions } from "./window-options.js";

describe("runtime platform", () => {
  it("supports adjacent insertion, outerHTML replacement, toggleAttribute, and innerText", () => {
    const window = new Window("<section><div id='target'><span>A</span></div></section>");
    const section = window.document.querySelector("section") as HTMLElement;
    const target = window.document.getElementById("target") as HTMLElement;
    const before = window.document.createElement("i");
    const after = window.document.createElement("b");

    expect(target.insertAdjacentElement("beforebegin", before)).toBe(before);
    target.insertAdjacentText("afterbegin", "Start ");
    target.insertAdjacentText("afterbegin", "");
    target.insertAdjacentHTML("beforeend", "<em>B</em> End");
    expect(target.insertAdjacentElement("afterend", after)).toBe(after);
    expect(target.toggleAttribute("hidden")).toBe(true);
    expect(target.toggleAttribute("hidden", false)).toBe(false);
    target.innerText = "Plain";
    target.outerHTML = "<article id='next'>Next</article><aside>Side</aside>";

    expect(section.innerHTML).toBe(
      '<i></i><article id="next">Next</article><aside>Side</aside><b></b>'
    );
    expect((window.document.getElementById("next") as HTMLElement).innerText).toBe("Next");
    expect(() => section.insertAdjacentHTML("middle", "<p></p>")).toThrow(window.DOMException);
  });

  it("supports DOM geometry value objects", () => {
    const window = new Window();
    const point = new DOMPoint(1, 2, 3, 4);
    const defaultPoint = DOMPointReadOnly.fromPoint({ x: 5 });
    const matrix = new DOMMatrixReadOnly("matrix(1, 2, 3, 4, 5, 6)");
    const mutableMatrix = new DOMMatrix(matrix);
    const rect = new DOMRect(null as unknown as number, null as unknown as number, 3, 4);
    const rectList = new DOMRectList(Symbol.for("illegalConstructor"), [rect]);

    expect(point).toBeInstanceOf(DOMPointReadOnly);
    expect(point.toJSON()).toEqual({ x: 1, y: 2, z: 3, w: 4 });
    point.x = 10;
    expect(point.x).toBe(10);
    expect(defaultPoint.toJSON()).toEqual({ x: 5, y: 0, z: 0, w: 1 });
    expect(matrix.transformPoint({ x: 10, y: 20 })).toEqual(new DOMPoint(75, 106, 0, 1));
    expect(new DOMPoint(10, 20).matrixTransform(matrix)).toEqual(new DOMPoint(75, 106, 0, 1));
    expect(new DOMPointReadOnly(1, 1).matrixTransform({ a: 2, d: 3, e: 1 })).toEqual(
      new DOMPoint(3, 3, 0, 1)
    );
    expect(new DOMPoint(1, 2).matrixTransform()).toEqual(new DOMPoint(1, 2, 0, 1));
    expect(matrix.translate(10, 20).toString()).toBe("matrix(1, 2, 3, 4, 75, 106)");
    mutableMatrix.a = 10;
    expect(mutableMatrix.m11).toBe(10);
    expect(mutableMatrix.multiplySelf(new DOMMatrix([1, 0, 0, 1, 1, 2]))).toBe(mutableMatrix);
    expect(rect.toJSON()).toEqual({
      x: 0,
      y: 0,
      width: 3,
      height: 4,
      top: 0,
      right: 3,
      bottom: 4,
      left: 0
    });
    rect.width = 7;
    expect(rect.right).toBe(7);
    expect(rectList).toBeInstanceOf(Array);
    expect(rectList).toBeInstanceOf(DOMRectList);
    expect(rectList.item(0)).toBe(rect);
    expect(rectList.item(1)).toBeNull();
    expect(() => new DOMRectList()).toThrow(TypeError);
    expect(window.DOMPoint).toBe(DOMPoint);
    expect(window.DOMPointReadOnly).toBe(DOMPointReadOnly);
    expect(window.DOMMatrix).toBe(DOMMatrix);
    expect(window.DOMMatrixReadOnly).toBe(DOMMatrixReadOnly);
    expect(window.DOMRectList).toBe(DOMRectList);
  });

  it("exposes CharacterData as the text-like node base class", () => {
    const window = new Window();
    const text = window.document.createTextNode("hello");
    const comment = window.document.createComment("note");
    const instruction = window.document.createProcessingInstruction("xml", "value");

    expect(window.CharacterData).toBe(CharacterData);
    expect(() => new (window.CharacterData as unknown as { new (): CharacterData })()).toThrow(
      TypeError
    );
    expect(text).toBeInstanceOf(window.CharacterData);
    expect(comment).toBeInstanceOf(window.CharacterData);
    expect(instruction).toBeInstanceOf(window.CharacterData);
    text.replaceData(1, 3, "ey");
    comment.appendData("!");
    instruction.insertData(0, "prefix:");

    expect(text.data).toBe("heyo");
    expect(comment.substringData(0, 4)).toBe("note");
    expect(instruction.data).toBe("prefix:value");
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
    expect([
      window.navigator.platform,
      window.navigator.vendor,
      window.navigator.productSub
    ]).toEqual([platform, "Google Inc.", "20030107"]);
    expect(window.screen).toBeInstanceOf(EventTarget);
    expect(window.screen.orientation.type).toBe("landscape-primary");
    expect(window.screen.onchange).toBeNull();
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
    expect(Object.getOwnPropertyNames(window.Window.prototype)).toEqual(
      expect.arrayContaining(["addEventListener", "dispatchEvent", "onmessage", "onload"])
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
    expect(window.document.styleSheets).toEqual([]);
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
    expect(window.document.title).toBe("Hello  world");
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

  it("exposes screen.orientation as a ScreenOrientation EventTarget, as Chromium does", async () => {
    const window = new Window();
    const orientation = window.screen.orientation;
    expect(orientation).toBeInstanceOf(window.ScreenOrientation);
    expect(orientation).toBeInstanceOf(EventTarget);
    expect(() => new window.ScreenOrientation()).toThrow(TypeError);
    expect(orientation.angle).toBe(0);
    expect(orientation.type).toBe("landscape-primary");
    expect(orientation.onchange).toBeNull();
    const events: string[] = [];
    orientation.onchange = () => events.push("handler");
    orientation.addEventListener("change", () => events.push("listener"));
    orientation.dispatchEvent(new window.Event("change"));
    expect(events.sort()).toEqual(["handler", "listener"]);
    await expect(orientation.lock("portrait")).rejects.toMatchObject({ name: "NotSupportedError" });
    await expect(orientation.lock("sideways")).rejects.toBeInstanceOf(TypeError);
    expect(orientation.unlock()).toBeUndefined();
  });

  it("ignores nodes outside the document in selection changes, as Chromium does", () => {
    const window = new Window();
    const { document } = window;
    document.body.innerHTML = "<p>in</p>";
    const inside = document.querySelector("p")!.firstChild!;
    const detached = document.createElement("div");
    detached.textContent = "hello";
    const outside = detached.firstChild!;
    const selection = window.getSelection()!;

    selection.setBaseAndExtent(outside, 5, outside, 5);
    selection.collapse(outside, 1);
    selection.selectAllChildren(detached);
    const range = document.createRange();
    range.setStart(outside, 0);
    selection.addRange(range);
    expect(selection.rangeCount).toBe(0);

    selection.collapse(inside, 1);
    selection.extend(outside, 2);
    expect([selection.rangeCount, selection.focusNode, selection.focusOffset]).toEqual([
      1,
      inside,
      1
    ]);
    expect(selection.containsNode(outside)).toBe(false);

    // A connected shadow tree stays selectable.
    const host = document.createElement("div");
    document.body.append(host);
    const shadowText = host
      .attachShadow({ mode: "open" })
      .appendChild(document.createTextNode("x"));
    selection.collapse(shadowText, 1);
    expect(selection.rangeCount).toBe(1);
  });

  it("queues one selectionchange per batch of document selection changes, as Chromium does", async () => {
    const window = new Window();
    const { document } = window;
    document.body.innerHTML = "<p>one</p><p>two</p>";
    const [first, second] = document.querySelectorAll("p");
    const selection = window.getSelection()!;
    let events = 0;
    document.addEventListener("selectionchange", () => events++);
    const nextTask = () => new Promise((resolve) => setTimeout(resolve, 0));

    selection.collapse(first!.firstChild, 1);
    selection.extend(second!.firstChild!, 2);
    expect(events).toBe(0);
    await nextTask();
    expect(events).toBe(1);

    // The same selection again changes nothing.
    selection.setBaseAndExtent(first!.firstChild!, 1, second!.firstChild!, 2);
    selection.removeAllRanges();
    selection.removeAllRanges();
    await nextTask();
    expect(events).toBe(2);
    selection.removeAllRanges();
    selection.collapse(first!.firstChild, 1);
    selection.collapse(first!.firstChild, 1);
    await nextTask();
    expect(events).toBe(3);
    selection.collapse(first!.firstChild, 1);
    await nextTask();
    expect(events).toBe(3);

    // A changed direction is a change.
    selection.setBaseAndExtent(first!.firstChild!, 1, second!.firstChild!, 2);
    await nextTask();
    selection.setBaseAndExtent(second!.firstChild!, 2, first!.firstChild!, 1);
    await nextTask();
    expect(events).toBe(5);
  });

  it("checks Selection arguments and ignores nodes outside the document, as Chromium does", () => {
    const window = new Window();
    const { document } = window;
    document.body.innerHTML = "<p>one</p>";
    const text = document.querySelector("p")!.firstChild!;
    const detached = document.createElement("p");
    const selection = window.getSelection()!;

    expect(() => selection.collapse(text, -1)).toThrow(
      expect.objectContaining({ name: "IndexSizeError" })
    );
    selection.collapse(detached, 0);
    expect(selection.rangeCount).toBe(0);
    const outside = document.createRange();
    outside.setStart(detached, 0);
    selection.addRange(outside);
    expect(selection.rangeCount).toBe(0);
    expect(() => selection.removeRange(null as never)).toThrow(TypeError);

    selection.collapse(text, 1);
    expect(selection.direction).toBe("none");
    selection.extend(detached, 0);
    expect(selection.focusOffset).toBe(1);
    expect(() => selection.extend(text, 9)).toThrow(
      expect.objectContaining({ name: "IndexSizeError" })
    );
    selection.extend(text, 0);
    expect(selection.direction).toBe("backward");
    expect([selection.anchorOffset, selection.focusOffset]).toEqual([1, 0]);
    selection.selectAllChildren(detached);
    expect(selection.anchorOffset).toBe(1);
    expect(() =>
      (selection.setBaseAndExtent as (...args: unknown[]) => void)(text, 0, text)
    ).toThrow(TypeError);

    // Moving the selection's range out of the document removes it.
    const range = selection.getRangeAt(0);
    range.setStart(detached, 0);
    expect(selection.rangeCount).toBe(0);
  });

  it("keeps a selection across shadow boundaries for getComposedRanges, as Chromium does", () => {
    const window = new Window();
    const { document } = window;
    document.body.innerHTML = "a<div></div>b";
    const host = document.querySelector("div")!;
    const shadowRoot = host.attachShadow({ mode: "closed" });
    shadowRoot.innerHTML = "hello, world";
    const shadowText = shadowRoot.firstChild!;
    const selection = window.getSelection()!;

    selection.setBaseAndExtent(shadowText, 7, document.body, 2);
    expect(selection.direction).toBe("forward");
    // The live range collapses, as a range's start and end in two trees do.
    expect(selection.isCollapsed).toBe(true);
    const [rescoped] = selection.getComposedRanges();
    expect([rescoped!.startContainer, rescoped!.startOffset]).toEqual([document.body, 1]);
    expect([rescoped!.endContainer, rescoped!.endOffset]).toEqual([document.body, 2]);
    const [composed] = selection.getComposedRanges({ shadowRoots: [shadowRoot] });
    expect([composed!.startContainer, composed!.startOffset]).toEqual([shadowText, 7]);
    expect(() => selection.getComposedRanges({ shadowRoots: [host] } as never)).toThrow(TypeError);
    selection.setBaseAndExtent(shadowText, 7, document.body, 1);
    expect(selection.direction).toBe("backward");
  });

  it("moves the selection with modify() by character, word and line boundary", () => {
    const window = new Window();
    const { document } = window;
    document.body.innerHTML =
      "<div contenteditable>Test, these are <b> strong </b>words<br>next</div><p>outside</p>";
    const [first, bold, words, , next] = document.querySelector("div")!.childNodes;
    const strong = bold!.firstChild!;
    const selection = window.getSelection()!;

    selection.collapse(strong, 4);
    selection.modify("extend", "backward", "word");
    expect([selection.focusNode, selection.focusOffset]).toEqual([strong, 1]);
    expect(selection.direction).toBe("backward");
    selection.collapse(first, 16);
    // The collapsed space at the start of " strong " is skipped.
    selection.modify("move", "forward", "character");
    expect([selection.focusNode, selection.focusOffset]).toEqual([strong, 2]);
    selection.modify("move", "forward", "lineboundary");
    expect([selection.focusNode, selection.focusOffset]).toEqual([words, 5]);
    selection.modify("move", "forward", "character");
    expect([selection.focusNode, selection.focusOffset]).toEqual([next, 0]);
    // The editing host bounds the caret.
    selection.modify("extend", "forward", "documentboundary");
    selection.modify("extend", "forward", "word");
    expect([selection.focusNode, selection.focusOffset]).toEqual([next, 4]);
    // Line moves need layout and do nothing.
    selection.modify("move", "forward", "line");
    expect(selection.isCollapsed).toBe(false);
  });

  it("supports screen details and navigator beacons", async () => {
    const window = new Window();
    const fetchCalls: Array<[string, RequestInit | undefined]> = [];
    (window as unknown as { fetch: typeof window.fetch }).fetch = (
      input: string | URL | globalThis.Request,
      init?: RequestInit
    ) => {
      fetchCalls.push([String(input), init]);
      return Promise.resolve(new Response(null));
    };

    const details = await window.getScreenDetails();
    expect(details).toBeInstanceOf(ScreenDetails);
    expect(details).toBeInstanceOf(EventTarget);
    expect(details.currentScreen).toBeInstanceOf(ScreenDetailed);
    expect(details.currentScreen.width).toBe(1024);
    expect(details.currentScreen.devicePixelRatio).toBe(1);
    expect(details.currentScreen.availLeft).toBe(0);
    expect(details.screens).toEqual([details.currentScreen]);

    expect(window.navigator.sendBeacon("https://example.test/beacon", "payload")).toBe(true);
    expect(fetchCalls).toEqual([
      [
        "https://example.test/beacon",
        {
          body: "payload",
          keepalive: true,
          method: "POST"
        }
      ]
    ]);
  });

  it("supports clipboard items and permission denial", async () => {
    const window = new Window();
    const item = new window.ClipboardItem({
      "text/html": new window.Blob(["<b>ignored</b>"], { type: "text/html" }),
      "text/plain": "plain"
    });

    await window.navigator.clipboard.write([item]);

    expect(await window.navigator.clipboard.read()).toEqual([item]);
    expect(await window.navigator.clipboard.readText()).toBe("plain");
    expect(await (await item.getType("text/plain")).text()).toBe("plain");

    const permission = await window.navigator.permissions.query({ name: "clipboard-read" });
    expect(await window.navigator.permissions.query({ name: "clipboard-read" })).toBe(permission);
    expect(() => window.navigator.permissions.query({ name: "invalid" })).toThrow(
      "not a valid enum value of type PermissionName"
    );
    permission.state = "denied";
    await expect(window.navigator.clipboard.readText()).rejects.toThrow(
      "Failed to execute 'readText' on 'Clipboard': The request is not allowed"
    );
  });

  it("supports FileReader data URL, binary string, and Blob validation", async () => {
    const window = new Window();
    const dataReader = new window.FileReader();
    const binaryReader = new window.FileReader();
    const blob = new window.Blob(["TEST"], { type: "text/plain;charset=utf-8" });

    dataReader.readAsDataURL(blob);
    binaryReader.readAsBinaryString(blob);
    await window[HAPPY_DOM_API].waitUntilComplete();

    expect(dataReader.result).toBe("data:text/plain;charset=utf-8;base64,VEVTVA==");
    expect(binaryReader.result).toBe("TEST");
    expect(() => dataReader.readAsText("invalid" as unknown as Blob)).toThrow(
      "Failed to execute 'readAsText' on 'FileReader': parameter 1 is not of type 'Blob'."
    );
    expect(() => dataReader.readAsArrayBuffer("invalid" as unknown as Blob)).toThrow(
      "Failed to execute 'readAsArrayBuffer' on 'FileReader': parameter 1 is not of type 'Blob'."
    );
  });

  it("supports window scroll APIs through the document element", async () => {
    const window = new Window();
    window.scroll(50, 60);
    expect(window.document.documentElement.scrollLeft).toBe(50);
    expect(window.document.documentElement.scrollTop).toBe(60);
    expect(window.scrollX).toBe(50);
    expect(window.pageXOffset).toBe(50);
    expect(window.scrollY).toBe(60);
    expect(window.pageYOffset).toBe(60);

    window.scrollTo({ left: 10 });
    expect(window.document.documentElement.scrollLeft).toBe(10);
    expect(window.document.documentElement.scrollTop).toBe(60);

    window.scrollBy({ left: 5, top: -20 });
    expect(window.scrollX).toBe(15);
    expect(window.scrollY).toBe(40);
    expect(() => (window.scroll as (value: number) => void)(10)).toThrow(
      "Failed to execute 'scroll' on 'Window': The provided value is not of type 'ScrollToOptions'."
    );

    window.scrollTo({ left: 100, top: 120, behavior: "smooth" });
    expect(window.scrollX).toBe(15);
    expect(window.scrollY).toBe(40);
    await window[HAPPY_DOM_API].waitUntilComplete();
    expect(window.scrollX).toBe(100);
    expect(window.scrollY).toBe(120);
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
    expect(window.WritableStream).toBe(Writable);
    expect(window.TransformStream).toBe(Transform);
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
    expect(() => new Window({ innerWidth: 640 } as unknown as WindowOptions)).toThrow(
      "the Window option `innerWidth` was removed; use `width`"
    );
    expect(() => new Window({ innerHeight: 360 } as unknown as WindowOptions)).toThrow(
      "the Window option `innerHeight` was removed; use `height`"
    );
    expect(() => new Window({ timers: "window" } as unknown as WindowOptions)).toThrow(
      'the Window option `timers: "window"` was removed'
    );
  });

  // A documented leniency (docs/migration.md, "Assigning navigator properties"): Chromium
  // throws a TypeError for this assignment; jsdom-era stubs rely on it here.
  it("lets Object.assign replace navigator.clipboard, unlike Chromium", () => {
    const window = new Window();
    const stub = { read: () => Promise.resolve([]) } as unknown as Clipboard;

    expect(() => Object.assign(window.navigator, { clipboard: stub })).not.toThrow();
    expect(window.navigator.clipboard).toBe(stub);
    const other = new Window();
    expect(other.navigator.clipboard).toBeInstanceOf(other.Clipboard);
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

  it("supports URL constructors and blob object URLs", () => {
    const window = new Window();
    const url = new window.URL("/items?filter=all", "https://example.test/base");
    const params = new window.URLSearchParams("a=1&a=2");
    const blob = new window.Blob(["hello"], { type: "text/plain" });
    const firstObjectUrl = window.URL.createObjectURL(blob);
    const secondObjectUrl = window.URL.createObjectURL(blob);
    const file = new window.File(["abc"], "a.txt", {
      lastModified: 123,
      type: "text/plain"
    });

    expect(url.href).toBe("https://example.test/items?filter=all");
    expect(url.origin).toBe("https://example.test");
    expect(url.searchParams.get("filter")).toBe("all");
    expect(params.getAll("a")).toEqual(["1", "2"]);
    expect(blob.size).toBe(5);
    expect(blob.type).toBe("text/plain");
    expect(firstObjectUrl.startsWith("blob:")).toBe(true);
    expect(secondObjectUrl.startsWith("blob:")).toBe(true);
    expect(secondObjectUrl).not.toBe(firstObjectUrl);
    expect(window.URL.revokeObjectURL(firstObjectUrl)).toBeUndefined();
    expect(window.URL.revokeObjectURL(firstObjectUrl)).toBeUndefined();
    expect(file).toBeInstanceOf(window.File);
    expect(file).toBeInstanceOf(window.Blob);
    expect(file.name).toBe("a.txt");
    expect(file.type).toBe("text/plain");
    expect(file.size).toBe(3);
    expect(file.lastModified).toBe(123);
  });

  it("supports basic Fetch API globals", async () => {
    const window = new Window();
    const headers = new window.Headers({ "x-test": "1" });
    const request = new window.Request("data:text/plain,hello", { headers });
    const response = new window.Response("ok", {
      headers: { "content-type": "text/plain" },
      status: 201
    });
    const fetched = await window.fetch("data:text/plain,hello");

    expect(headers.get("x-test")).toBe("1");
    expect(request.url).toBe("data:text/plain,hello");
    expect(request.headers.get("x-test")).toBe("1");
    expect(response.status).toBe(201);
    expect(response.headers.get("content-type")).toBe("text/plain");
    await expect(response.text()).resolves.toBe("ok");
    expect(fetched.status).toBe(200);
    expect(fetched.ok).toBe(true);
    expect(fetched.headers.get("content-type")).toBe("text/plain");
    await expect(fetched.text()).resolves.toBe("hello");
    expect(new window.AbortController().signal.aborted).toBe(false);
    expect(window.AbortSignal.abort("reason").reason).toBe("reason");
    expect(window.AbortSignal.timeout(1)).toBeInstanceOf(window.AbortSignal);
  });

  it("resolves relative window.fetch URLs against the window location", async () => {
    const originalFetch = globalThis.fetch;
    const calls: Array<[string, RequestInit | undefined]> = [];
    Object.defineProperty(globalThis, "fetch", {
      configurable: true,
      value: (input: RequestInfo | URL, init?: RequestInit) => {
        calls.push([String(input), init]);
        return Promise.resolve(new Response("ok"));
      }
    });
    try {
      const window = new Window("", "https://example.test/base/page.html");
      const init = { method: "POST" };

      await window.fetch("child?x=1", init);

      expect(calls).toEqual([["https://example.test/base/child?x=1", init]]);
    } finally {
      Object.defineProperty(globalThis, "fetch", {
        configurable: true,
        value: originalFetch
      });
    }
  });

  it("still uses the host transport when window.fetch is installed globally", async () => {
    const window = new Window();
    const originalFetch = Object.getOwnPropertyDescriptor(globalThis, "fetch")!;
    Object.defineProperty(globalThis, "fetch", {
      ...originalFetch,
      value: window.fetch.bind(window)
    });
    try {
      const response = await globalThis.fetch("data:text/plain,hello");
      await expect(response.text()).resolves.toBe("hello");
    } finally {
      Object.defineProperty(globalThis, "fetch", originalFetch);
    }
  });

  it("supports basic XMLHttpRequest requests", async () => {
    const window = new Window();
    const xhr = new window.XMLHttpRequest();
    const events: string[] = [];

    expect(window.XMLHttpRequestEventTarget).toBe(XMLHttpRequestEventTarget);
    expect(xhr).toBeInstanceOf(window.XMLHttpRequestEventTarget);
    expect(xhr.upload).toBeInstanceOf(window.XMLHttpRequestEventTarget);

    xhr.onreadystatechange = () => {
      events.push(`state:${xhr.readyState}`);
    };
    xhr.addEventListener("load", (event) => {
      expect(event).toBeInstanceOf(window.ProgressEvent);
      events.push("load");
    });
    xhr.addEventListener("progress", (event) => {
      expect(event).toBeInstanceOf(window.ProgressEvent);
      events.push(`progress:${(event as unknown as ProgressEvent).loaded}`);
    });
    xhr.open("GET", "data:application/json,%7B%22ok%22%3Atrue%7D");
    xhr.responseType = "json";
    const done = new Promise<void>((resolve) => {
      xhr.onloadend = (event) => {
        expect(event).toBeInstanceOf(window.ProgressEvent);
        resolve();
      };
    });
    xhr.send();
    await done;

    expect(xhr.status).toBe(200);
    expect(xhr.readyState).toBe(window.XMLHttpRequest.DONE);
    expect(xhr.response).toEqual({ ok: true });
    expect(() => xhr.responseText).toThrow(/responseText/);
    expect(() => xhr.responseXML).toThrow(/responseXML/);
    expect(xhr.getResponseHeader("content-type")).toBe("application/json");
    expect(xhr.getAllResponseHeaders()).toContain("content-type: application/json");
    expect(events).toContain("state:1");
    expect(events).toContain("state:4");
    expect(events).toContain("progress:11");
    expect(events).toContain("load");
  });

  it("dispatches basic XMLHttpRequest upload progress events", async () => {
    const window = new Window("", "https://example.test/base/page.html");
    const xhr = new window.XMLHttpRequest();
    const uploadEvents: string[] = [];

    Object.defineProperty(window, "fetch", {
      configurable: true,
      value: (_input: RequestInfo | URL, init?: RequestInit) => {
        expect(init?.body).toBe("payload");
        return Promise.resolve(new Response("ok"));
      }
    });

    expect(xhr.upload).toBeInstanceOf(window.XMLHttpRequestUpload);
    xhr.upload.addEventListener("loadstart", (event) => {
      expect(event).toBeInstanceOf(window.ProgressEvent);
      uploadEvents.push(`loadstart:${(event as unknown as ProgressEvent).loaded}`);
    });
    xhr.upload.addEventListener("progress", (event) => {
      expect(event).toBeInstanceOf(window.ProgressEvent);
      uploadEvents.push(`progress:${(event as unknown as ProgressEvent).loaded}`);
    });
    xhr.upload.addEventListener("load", (event) => {
      expect(event).toBeInstanceOf(window.ProgressEvent);
      uploadEvents.push(`load:${(event as unknown as ProgressEvent).loaded}`);
    });
    xhr.upload.addEventListener("loadend", (event) => {
      expect(event).toBeInstanceOf(window.ProgressEvent);
      uploadEvents.push(`loadend:${(event as unknown as ProgressEvent).loaded}`);
    });
    const done = new Promise<void>((resolve) => {
      xhr.onloadend = () => resolve();
    });

    xhr.open("POST", "submit");
    xhr.send("payload");
    await done;

    expect(uploadEvents).toEqual(["loadstart:0", "progress:7", "load:7", "loadend:7"]);
  });

  it("supports XMLHttpRequest document responses and JSON parse failures", async () => {
    const window = new Window();
    const documentXhr = new window.XMLHttpRequest();
    const documentDone = new Promise<void>((resolve) => {
      documentXhr.onloadend = () => resolve();
    });

    documentXhr.open("GET", "data:text/xml,%3Cmain%3Eok%3C%2Fmain%3E");
    documentXhr.responseType = "document";
    documentXhr.send();
    await documentDone;

    expect(documentXhr.response).toBe(documentXhr.responseXML);
    expect(documentXhr.responseXML?.documentElement.localName).toBe("main");
    expect(() => documentXhr.responseText).toThrow(/responseText/);

    const jsonXhr = new window.XMLHttpRequest();
    const events: string[] = [];
    const jsonDone = new Promise<void>((resolve) => {
      jsonXhr.onload = () => events.push("load");
      jsonXhr.onerror = () => events.push("error");
      jsonXhr.onloadend = () => resolve();
    });
    jsonXhr.open("GET", "data:application/json,not-json");
    jsonXhr.responseType = "json";
    jsonXhr.send();
    await jsonDone;

    expect(jsonXhr.response).toBeNull();
    expect(events).toEqual(["load"]);
  });

  it("supports aborting XMLHttpRequest", async () => {
    const window = new Window("", "https://example.test/");
    let rejectFetch!: (error: Error) => void;
    Object.defineProperty(window, "fetch", {
      configurable: true,
      value: () =>
        new Promise<Response>((_resolve, reject) => {
          rejectFetch = reject;
        })
    });
    const xhr = new window.XMLHttpRequest();
    const events: string[] = [];
    xhr.onabort = () => {
      events.push("abort");
    };
    const done = new Promise<void>((resolve) => {
      xhr.onloadend = () => resolve();
    });

    xhr.open("GET", "/slow");
    xhr.send();
    xhr.abort();
    rejectFetch(new Error("aborted"));
    await done;

    expect(xhr.readyState).toBe(window.XMLHttpRequest.DONE);
    expect(events).toEqual(["abort"]);
  });

  it("supports basic document cookies", () => {
    const window = new Window();

    expect(window.navigator.cookieEnabled).toBe(true);
    expect(window.document.cookie).toBe("");

    window.document.cookie = "a=1";
    window.document.cookie = "b = two words";
    window.document.cookie = "a=2";
    window.document.cookie = "bad";
    window.document.cookie = "empty=";

    expect(window.document.cookie).toBe("b=two words; a=2; bad; empty=");

    window[HAPPY_DOM_API].setURL("https://sub.test.com/path/to/cookie/");
    window.document.cookie = "a=3; domain=invalid.com";
    expect(window.document.cookie).toBe("b=two words; a=2; bad; empty=");
    window.document.cookie = "a=3; domain=test.com";
    window.document.cookie = "a";
    window.document.cookie = "a=4";
    window.document.cookie = "a";
    expect(window.document.cookie).toBe("b=two words; bad; empty=; a=4; a");
    window.document.cookie = "path=bad; path=/cookie/";
    expect(window.document.cookie).toBe("b=two words; bad; empty=; a=4; a");
    window.document.cookie = "path=ok; path=path/to";
    expect(window.document.cookie).toBe("b=two words; bad; empty=; a=4; a; path=ok");
    window.document.cookie = "a=; expires=Thu, 01 Jan 1970 00:00:00 GMT";
    window.document.cookie = "a; expires=Thu, 01 Jan 1970 00:00:00 GMT";
    expect(window.document.cookie).toBe("b=two words; bad; empty=; path=ok");
  });

  it("supports a basic customElements registry", async () => {
    const window = new Window();
    const whenDefined = window.customElements.whenDefined("x-el");
    class CustomElement extends window.HTMLElement {
      static observedAttributes = ["data-x"];

      constructor() {
        super();
        (this as any).constructed = true;
      }

      connectedCallback(): void {
        (this as any).connected = true;
      }

      disconnectedCallback(): void {
        (this as any).disconnected = true;
      }

      attributeChangedCallback(
        name: string,
        oldValue: string | null,
        newValue: string | null
      ): void {
        (this as any).attributeChange = [name, oldValue, newValue];
      }
    }

    expect(window.customElements).toBeInstanceOf(window.CustomElementRegistry);
    expect(window.customElements.get("x-el")).toBeUndefined();
    expect(window.customElements.define("x-el", CustomElement)).toBeUndefined();
    await expect(whenDefined).resolves.toBe(CustomElement);
    expect(window.customElements.get("x-el")).toBe(CustomElement);
    expect(window.customElements.getName(CustomElement)).toBe("x-el");
    expect(() => window.customElements.define("x-el", CustomElement)).toThrow(window.DOMException);

    const element = window.document.createElement("x-el") as any;

    expect(element).toBeInstanceOf(CustomElement);
    expect(element).toBeInstanceOf(window.HTMLElement);
    expect(element.constructed).toBe(true);
    expect(element.connected).toBeUndefined();

    window.document.body.appendChild(element);
    expect(element.connected).toBe(true);
    element.setAttribute("data-x", "1");
    expect(element.attributeChange).toEqual(["data-x", null, "1"]);
    element.removeAttribute("data-x");
    expect(element.attributeChange).toEqual(["data-x", "1", null]);
    element.remove();
    expect(element.disconnected).toBe(true);
  });

  it("matches :defined for built-in and defined custom elements", () => {
    const window = new Window();
    const { document } = window;
    document.body.innerHTML =
      "<div></div><x-later></x-later><x-never></x-never><svg><x-svg></x-svg></svg>";
    const matching = () =>
      Array.from(document.body.querySelectorAll(":defined"), (element) => element.localName);
    expect(matching()).toEqual(["div", "svg", "x-svg"]);
    expect(document.querySelector("x-later:not(:defined)")?.localName).toBe("x-later");
    window.customElements.define("x-later", class extends window.HTMLElement {});
    expect(matching()).toEqual(["div", "x-later", "svg", "x-svg"]);
  });

  it("matches :defined by each element's custom element state, as Chromium does", () => {
    const window = new Window();
    const { document } = window;
    document.body.innerHTML = '<button is="x-button"></button><div is="plain"></div>';
    const defined = (element: { matches(selector: string): boolean }) =>
      element.matches(":defined");
    const loose = document.createElement("x-loose");
    const withIs = document.createElement("div", { is: "x-div" });
    const withIsNS = document.createElementNS("http://www.w3.org/1999/xhtml", "p", { is: "x-p" });
    expect(Array.from(document.body.children, defined)).toEqual([false, false]);
    expect([defined(loose), defined(withIs), defined(withIsNS)]).toEqual([false, false, false]);
    // Reserved and uppercase names are not custom element names.
    expect(defined(document.createElement("font-face"))).toBe(true);
    expect(defined(document.createElementNS("http://www.w3.org/1999/xhtml", "X-LOOSE"))).toBe(true);

    // define() upgrades connected elements only; a disconnected one stays
    // undefined until it is upgraded, and so does its clone.
    window.customElements.define("x-loose", class extends window.HTMLElement {});
    expect(defined(loose)).toBe(false);
    expect(defined(loose.cloneNode() as typeof loose)).toBe(true);
    window.customElements.upgrade(loose);
    expect(defined(loose)).toBe(true);
    expect(defined(document.createElement("x-loose"))).toBe(true);
    expect(document.querySelectorAll(":not(:defined)")).toHaveLength(2);
    document.body.append(withIs);
    expect(document.querySelectorAll(":not(:defined)")).toHaveLength(3);
  });

  it("matches :state() and :dir() from runtime state, as Chromium does", () => {
    const window = new Window();
    const { document } = window;
    class Toggle extends window.HTMLElement {
      internals = this.attachInternals();
    }
    window.customElements.define("x-toggle", Toggle);
    const toggle = new Toggle();
    document.body.append(toggle);
    expect(document.querySelector(":state(on)")).toBeNull();
    toggle.internals.states.add("on");
    // Chromium accepts any string as a state.
    toggle.internals.states.add("two words");
    expect(document.querySelector(":state(on)")).toBe(toggle);
    expect(toggle.matches(":state(two\\ words)")).toBe(true);
    expect(toggle.matches(":state(ON)")).toBe(false);
    toggle.internals.states.delete("on");
    expect(toggle.matches(":state(on)")).toBe(false);
    toggle.internals.states.clear();
    expect(toggle.matches(":state(two\\ words)")).toBe(false);

    // dir=auto reads an input's current value, in or out of the document.
    const input = document.createElement("input");
    input.setAttribute("dir", "auto");
    expect(input.matches(":dir(ltr)")).toBe(true);
    input.value = "\u05EA";
    expect(input.matches(":dir(rtl)")).toBe(true);
    document.body.append(input);
    input.value = "abc";
    expect(document.querySelector("input:dir(rtl)")).toBeNull();
    input.value = "\u05EA";
    expect(document.querySelector("input:dir(rtl)")).toBe(input);
  });

  it("reports custom element constructor errors and leaves inert trees un-upgraded, as Chromium does", () => {
    const window = new Window(
      '<x-bad id="a"></x-bad><x-good id="g"></x-good><x-bad id="b"></x-bad>'
    );
    const { document } = window;
    const errors: string[] = [];
    window.addEventListener("error", (event) =>
      errors.push((event as unknown as { message: string }).message)
    );
    let runs = 0;
    const constructed: string[] = [];
    class Bad extends window.HTMLElement {
      constructor() {
        super();
        runs++;
        throw new Error(`bad ${runs}`);
      }
    }
    class Good extends window.HTMLElement {
      constructor() {
        super();
        constructed.push(this.id);
      }
    }
    window.customElements.define("x-good", Good);
    // Each failed upgrade is reported; define() returns and the rest upgrade.
    window.customElements.define("x-bad", Bad);
    expect(errors).toEqual(["bad 1", "bad 2"]);
    expect(constructed).toEqual(["g"]);
    // A failed element is not constructed again.
    window.customElements.define("x-other", class extends window.HTMLElement {});
    window.customElements.upgrade(document.body);
    document.body.append(document.getElementById("a")!);
    expect(runs).toBe(2);
    expect(document.querySelectorAll("x-bad:not(:defined)")).toHaveLength(2);
    // createElement() reports and returns an HTMLUnknownElement that failed.
    const created = document.createElement("x-bad");
    expect(errors).toHaveLength(3);
    expect(created).toBeInstanceOf(window.HTMLUnknownElement);
    expect(created.localName).toBe("x-bad");
    expect(created.matches(":defined")).toBe(false);
    expect(() => new Bad()).toThrow("bad 4");

    // Template contents and parsed documents have no registry.
    const template = document.createElement("template") as unknown as {
      innerHTML: string;
      content: DocumentFragment;
    };
    template.innerHTML = '<x-good id="t"></x-good>';
    const inTemplate = template.content.firstElementChild!;
    expect(inTemplate).not.toBeInstanceOf(Good);
    expect(inTemplate.matches(":defined")).toBe(false);
    const parsed = new window.DOMParser()
      .parseFromString("<x-good></x-good>", "text/html")
      .querySelector("x-good")!;
    expect(parsed).not.toBeInstanceOf(Good);
    expect(parsed.matches(":defined")).toBe(false);
    expect(constructed).toEqual(["g"]);
    // importNode() upgrades its copy once the attributes are in place, and an
    // element moved out of template contents is upgraded on insertion.
    const imported = document.importNode(template.content, true).firstElementChild!;
    expect(imported).toBeInstanceOf(Good);
    document.body.append(inTemplate);
    expect(document.getElementById("t")).toBeInstanceOf(Good);
    expect(constructed).toEqual(["g", "t", "t"]);
  });

  it("keeps a shadow root across an upgrade and clones only clonable shadow roots", () => {
    const window = new Window();
    const { document } = window;
    const seen: Array<string | undefined> = [];
    class Plain extends window.HTMLElement {
      constructor() {
        super();
        this.attachShadow({ mode: "open" });
      }
    }
    class Clonable extends window.HTMLElement {
      constructor() {
        super();
        seen.push(this.shadowRoot?.innerHTML);
        if (!this.shadowRoot) {
          this.attachShadow({ mode: "open", clonable: true });
        }
      }
    }
    class Failing extends window.HTMLElement {
      constructor() {
        super();
        throw new Error("upgrade failed");
      }
    }
    const plain = document.createElement("x-plain");
    plain.attachShadow({ mode: "open" }).innerHTML = "<b>plain</b>";
    const clonable = document.createElement("x-clonable");
    clonable.attachShadow({ mode: "open", clonable: true }).innerHTML = "<b>clonable</b>";
    const failing = document.createElement("x-failing");
    failing.attachShadow({ mode: "open" }).innerHTML = "<b>failing</b>";
    document.body.append(clonable, failing);
    const errors: unknown[] = [];
    window.addEventListener("error", (event) => {
      errors.push((event as InstanceType<typeof window.ErrorEvent>).error);
      event.preventDefault();
    });

    window.customElements.define("x-clonable", Clonable);
    window.customElements.define("x-failing", Failing);
    // The upgrade's constructor sees the element's shadow root.
    expect(seen).toEqual(["<b>clonable</b>"]);
    const upgraded = document.querySelector("x-clonable") as HTMLElement;
    expect(upgraded).toBeInstanceOf(Clonable);
    expect(upgraded.shadowRoot?.host).toBe(upgraded);
    // A failed upgrade keeps the element's wrapper and its shadow root.
    expect(document.querySelector("x-failing")).toBe(failing);
    expect(failing.shadowRoot?.innerHTML).toBe("<b>failing</b>");
    expect(failing.shadowRoot?.host).toBe(failing);
    expect(errors).toHaveLength(1);

    window.customElements.define("x-plain", Plain);
    const plainClone = plain.cloneNode(true) as HTMLElement;
    // A shadow root that is not clonable is not copied, so the constructor attaches its own.
    expect(plainClone).toBeInstanceOf(Plain);
    expect(plainClone.shadowRoot?.innerHTML).toBe("");
    const clonableClone = upgraded.cloneNode(true) as HTMLElement;
    expect(seen).toEqual(["<b>clonable</b>", "<b>clonable</b>"]);
    expect(clonableClone.shadowRoot?.innerHTML).toBe("<b>clonable</b>");
    expect(clonableClone.shadowRoot?.host).toBe(clonableClone);
  });

  it("upgrades clones of custom elements before cloneNode() and importNode() return", () => {
    const window = new Window();
    const { document } = window;
    class FancyTemplate extends window.HTMLTemplateElement {}
    class FancyButton extends window.HTMLButtonElement {}
    class Autonomous extends window.HTMLElement {}
    class Other extends window.HTMLElement {}
    window.customElements.define("fancy-template", FancyTemplate, { extends: "template" });
    window.customElements.define("fancy-button", FancyButton, { extends: "button" });
    window.customElements.define("x-autonomous", Autonomous);
    window.customElements.define("x-other", Other);

    const template = new FancyTemplate();
    expect(template.content).toBeInstanceOf(window.DocumentFragment);
    expect(template.cloneNode()).toBeInstanceOf(FancyTemplate);
    // The is value is not an attribute, yet clones and imports keep it.
    const button = document.createElement("button", { is: "fancy-button" });
    expect(button.cloneNode()).toBeInstanceOf(FancyButton);
    expect(document.importNode(button)).toBeInstanceOf(FancyButton);
    const host = document.createElement("div");
    host.append(button);
    const hostClone = host.cloneNode(true) as unknown as InstanceType<typeof window.Element>;
    expect(hostClone.firstElementChild).toBeInstanceOf(FancyButton);
    // An autonomous definition for the local name wins over the is value.
    const autonomous = document.createElement("x-autonomous", { is: "x-other" });
    expect(autonomous.cloneNode()).toBeInstanceOf(Autonomous);
    const prefixed = document.createElementNS("http://www.w3.org/1999/xhtml", "p:x-autonomous");
    expect(prefixed).toBeInstanceOf(Autonomous);
    expect(prefixed.cloneNode()).toBeInstanceOf(Autonomous);
  });

  it("runs a clone's constructor before attributeChangedCallback, as Chromium does", () => {
    const window = new Window();
    const { document } = window;
    const log: string[] = [];
    class Observed extends window.HTMLElement {
      static observedAttributes = ["a", "b"];
      ready = false;
      constructor() {
        super();
        // An upgrade's constructor doesn't run attributeChangedCallback.
        this.setAttribute("b", "ctor");
        this.ready = true;
        log.push("constructor");
      }
      attributeChangedCallback(name: string, oldValue: string | null, value: string | null) {
        log.push(`${name}: ${oldValue} -> ${value}${this.ready ? "" : " before constructor"}`);
      }
      connectedCallback() {
        log.push("connected");
      }
    }
    window.customElements.define("x-observed", Observed);
    const template = document.createElement("template") as unknown as {
      innerHTML: string;
      content: DocumentFragment;
    };
    template.innerHTML = '<x-observed a="1" c="2"></x-observed>';

    // Lit's template clone: importNode() of the template's inert contents.
    const imported = document.importNode(template.content, true).firstElementChild;
    expect(imported).toBeInstanceOf(Observed);
    expect(log).toEqual(["constructor", "a: null -> 1", "b: null -> ctor"]);

    log.length = 0;
    const clone = (imported as InstanceType<typeof window.HTMLElement>).cloneNode(true);
    expect(clone).toBeInstanceOf(Observed);
    expect(log).toEqual(["constructor", "a: null -> 1", "b: null -> ctor"]);

    // Once connected, the copy's attribute changes run the callback directly.
    log.length = 0;
    document.body.append(clone);
    (clone as InstanceType<typeof window.HTMLElement>).setAttribute("a", "3");
    expect(log).toEqual(["connected", "a: 1 -> 3"]);
  });

  it("runs connected and disconnected callbacks only for upgraded elements, as Chromium does", () => {
    const window = new Window();
    const { document } = window;
    const log: string[] = [];
    class Lifecycle extends window.HTMLElement {
      ready = false;
      constructor() {
        super();
        this.ready = true;
        log.push("constructor");
      }
      connectedCallback() {
        log.push(this.ready ? "connected" : "connected before constructor");
      }
      disconnectedCallback() {
        log.push(this.ready ? "disconnected" : "disconnected before constructor");
      }
    }
    window.customElements.define("x-lifecycle", Lifecycle);
    const template = document.createElement("template") as unknown as {
      innerHTML: string;
      content: DocumentFragment;
    };
    template.innerHTML = "<x-lifecycle></x-lifecycle>";

    // Moving the inert element out of template contents upgrades it on insertion.
    const element = template.content.firstElementChild!;
    expect(element).not.toBeInstanceOf(Lifecycle);
    document.body.append(element);
    expect(log).toEqual(["constructor", "connected"]);

    // An un-upgraded element in the document (one whose constructor threw) gets none.
    log.length = 0;
    element.remove();
    expect(log).toEqual(["disconnected"]);
    const pending = document.createElement("x-pending");
    document.body.append(pending);
    window.addEventListener("error", (event) => event.preventDefault());
    window.customElements.define(
      "x-pending",
      class extends window.HTMLElement {
        constructor() {
          super();
          throw new Error("failed");
        }
        connectedCallback() {
          log.push("pending connected");
        }
        disconnectedCallback() {
          log.push("pending disconnected");
        }
      }
    );
    pending.remove();
    document.body.append(pending);
    expect(log).toEqual(["disconnected"]);
  });

  it("upgrades a custom element in place, keeping its object identity, as Chromium does", () => {
    const window = new Window();
    const { document } = window;
    const seen: unknown[] = [];
    class Upgraded extends window.HTMLElement {
      ready = true;
      constructor() {
        super();
        seen.push(this, this.shadowRoot);
      }
    }
    const element = document.createElement("x-upgraded") as HTMLElement & { early?: number };
    element.early = 1;
    const root = element.attachShadow({ mode: "open" });
    document.body.append(element);
    expect(element).not.toBeInstanceOf(Upgraded);
    window.customElements.define("x-upgraded", Upgraded);
    expect(seen).toEqual([element, root]);
    expect(element).toBeInstanceOf(Upgraded);
    expect((element as unknown as Upgraded).ready).toBe(true);
    expect(element.early).toBe(1);
    expect(document.querySelector("x-upgraded")).toBe(element);
    expect(element.matches(":defined")).toBe(true);

    // A customized built-in upgrades in place too.
    class Fancy extends window.HTMLButtonElement {}
    document.body.insertAdjacentHTML("beforeend", '<button is="x-fancy"></button>');
    const button = document.body.lastElementChild!;
    expect(button).not.toBeInstanceOf(Fancy);
    window.customElements.define("x-fancy", Fancy, { extends: "button" });
    expect(button).toBeInstanceOf(Fancy);
    expect(document.body.lastElementChild).toBe(button);

    // A constructor that throws after super() leaves the same object, failed.
    window.addEventListener("error", (event) => event.preventDefault());
    const failed = document.createElement("x-failed");
    document.body.append(failed);
    window.customElements.define(
      "x-failed",
      class extends window.HTMLElement {
        constructor() {
          super();
          throw new Error("failed");
        }
      }
    );
    expect(document.body.lastElementChild).toBe(failed);
    expect(failed.matches(":defined")).toBe(false);
  });

  it("runs attributeChangedCallback for an innerHTML-parsed element's attributes, as Chromium does", () => {
    const window = new Window();
    const { document } = window;
    const log: string[] = [];
    class Parsed extends window.HTMLElement {
      static observedAttributes = ["a", "b"];
      constructor() {
        super();
        log.push("constructor");
      }
      attributeChangedCallback(name: string, oldValue: string | null, value: string | null) {
        log.push(`${name}: ${oldValue} -> ${value}`);
      }
      connectedCallback() {
        log.push("connected");
      }
    }
    window.customElements.define("x-parsed", Parsed);
    document.body.innerHTML = '<x-parsed a="1" c="2" b="3"></x-parsed>';
    expect(document.body.firstElementChild).toBeInstanceOf(Parsed);
    expect(log).toEqual(["constructor", "a: null -> 1", "b: null -> 3", "connected"]);
  });

  it("reports a TypeError when an upgrade's constructor misuses the construction stack", () => {
    const window = new Window();
    const errors: unknown[] = [];
    window.addEventListener("error", (event) =>
      errors.push((event as InstanceType<typeof window.ErrorEvent>).error)
    );
    let mode = "";
    class Element extends window.HTMLElement {
      constructor(nested = false) {
        if (mode === "before" && !nested) {
          new Element(true);
        }
        super();
        if (mode === "after" && !nested) {
          new Element(true);
        }
        if (mode === "other") {
          return window.document.createElement("span") as unknown as Element;
        }
      }
    }
    window.customElements.define("x-stack", Element);
    const instance = new Element();
    // The upgrade constructs the clone itself, so once a super() call took it
    // (the nested one in "before") it keeps the class's prototype, failed, as
    // in Chromium.
    for (mode of ["before", "after", "other"]) {
      const clone = instance.cloneNode() as HTMLElement;
      expect(clone).toBeInstanceOf(Element);
      expect(clone.matches(":defined")).toBe(false);
    }
    expect(errors.map((error) => (error as Error).name)).toEqual([
      "TypeError",
      "TypeError",
      "TypeError"
    ]);
  });

  it("creates the defined element for new on a custom element constructor", () => {
    const window = new Window();
    const { document } = window;
    const log: string[] = [];
    class Leaf extends window.HTMLElement {
      connectedCallback(): void {
        log.push(`connected ${this.localName}`);
      }
    }
    class FancyButton extends window.HTMLButtonElement {}
    window.customElements.define("x-leaf", Leaf);
    window.customElements.define("fancy-button", FancyButton, { extends: "button" });

    const leaf = new Leaf();
    expect(leaf.localName).toBe("x-leaf");
    expect(leaf.ownerDocument).toBe(document);

    // The constructed object is the element's wrapper, so the tree and the
    // lifecycle callbacks reach it, not a second wrapper for the node.
    const host = document.createElement("div");
    host.append(leaf);
    document.body.append(host);
    expect(host.firstChild).toBe(leaf);
    expect(document.querySelector("x-leaf")).toBe(leaf);
    expect(log).toEqual(["connected x-leaf"]);

    const button = new FancyButton();
    expect(button.localName).toBe("button");
    expect((button as unknown as Record<symbol, unknown>)[Symbol.for("isValue")]).toBe(
      "fancy-button"
    );
    // The is value serializes as an attribute, as in browsers, and clones keep it.
    expect(button.outerHTML).toBe('<button is="fancy-button"></button>');
    expect((button.cloneNode() as typeof button).outerHTML).toBe(
      '<button is="fancy-button"></button>'
    );
    const created = document.createElement("div", { is: "x-div" });
    expect(created.outerHTML).toBe('<div is="x-div"></div>');
    created.setAttribute("is", "other");
    expect(created.outerHTML).toBe('<div is="other"></div>');
  });

  it("notifies custom elements when moved between connected and detached parents", () => {
    const window = new Window();
    const calls: string[] = [];

    class MovingElement extends window.HTMLElement {
      connectedCallback(): void {
        calls.push("connected");
      }

      disconnectedCallback(): void {
        calls.push("disconnected");
      }
    }

    window.customElements.define("x-moving", MovingElement);
    const element = window.document.createElement("x-moving");
    const provider = window.document.createElement("div");
    const connectedParent = window.document.createElement("section");

    window.document.body.appendChild(element);
    provider.appendChild(element);
    window.document.body.appendChild(provider);
    window.document.body.appendChild(connectedParent);
    connectedParent.appendChild(element);

    expect(calls).toEqual(["connected", "disconnected", "connected", "disconnected", "connected"]);
  });

  it("runs callbacks for custom elements deep in shadow trees and plain markup only", () => {
    const window = new Window();
    const { document } = window;
    const calls: string[] = [];

    class LoggingElement extends window.HTMLElement {
      connectedCallback(): void {
        calls.push(`connected ${this.id}`);
      }

      disconnectedCallback(): void {
        calls.push(`disconnected ${this.id}`);
      }
    }
    class LoggingButton extends window.HTMLButtonElement {
      connectedCallback(): void {
        calls.push(`connected ${this.id}`);
      }

      disconnectedCallback(): void {
        calls.push(`disconnected ${this.id}`);
      }
    }

    window.customElements.define("x-logging", LoggingElement);
    window.customElements.define("x-logging-button", LoggingButton, { extends: "button" });
    // Plain elements have no callbacks, as in Chromium, whatever properties they have.
    const plain = document.createElement("div");
    (plain as unknown as { connectedCallback: () => void }).connectedCallback = () => {
      calls.push("plain connected");
    };
    const tree = document.createElement("section");
    tree.innerHTML = '<p>text<x-logging id="a"></x-logging></p><div><span id="host"></span></div>';
    const host = tree.querySelector("#host")!;
    const shadow = host.attachShadow({ mode: "open" });
    shadow.innerHTML = '<b><x-logging id="b"></x-logging></b>';
    const button = document.createElement("button", { is: "x-logging-button" });
    button.id = "c";
    host.appendChild(button);
    const plainTree = document.createElement("div");
    plainTree.innerHTML = "<p><span>only</span> plain <i>markup</i></p>";

    document.body.append(plain, plainTree, tree);
    plainTree.remove();
    document.body.insertBefore(tree, plain);
    tree.remove();

    expect(calls).toEqual([
      "connected a",
      "connected b",
      "connected c",
      "disconnected a",
      "disconnected b",
      "disconnected c",
      "connected a",
      "connected b",
      "connected c",
      "disconnected a",
      "disconnected b",
      "disconnected c"
    ]);
  });

  it("connects custom elements in an adopted shadow host's shadow tree", () => {
    const window = new Window();
    const calls: string[] = [];

    class AdoptedElement extends window.HTMLElement {
      connectedCallback(): void {
        calls.push("connected");
      }

      disconnectedCallback(): void {
        calls.push("disconnected");
      }

      adoptedCallback(): void {
        calls.push("adopted");
      }
    }

    window.customElements.define("x-adopted-shadow", AdoptedElement);
    const host = window.document.createElement("div");
    host.attachShadow({ mode: "open" }).appendChild(new AdoptedElement());
    window.document.body.appendChild(host);
    const other = window.document.implementation.createHTMLDocument();
    other.body.appendChild(host);

    expect(calls).toEqual(["connected", "disconnected", "adopted", "connected"]);
  });

  it("uses lifecycle callbacks captured when a custom element is defined", () => {
    const window = new Window();
    const calls: string[] = [];

    class StableCallbacksElement extends window.HTMLElement {
      connectedCallback(): void {
        calls.push("defined-connected");
      }

      disconnectedCallback(): void {
        calls.push("defined-disconnected");
      }
    }

    window.customElements.define("x-stable-callbacks", StableCallbacksElement);
    const element = window.document.createElement("x-stable-callbacks");
    (element as unknown as { connectedCallback: () => void }).connectedCallback = () => {
      calls.push("instance-connected");
    };
    (element as unknown as { disconnectedCallback: () => void }).disconnectedCallback = () => {
      calls.push("instance-disconnected");
    };

    window.document.body.appendChild(element);
    element.remove();

    expect(calls).toEqual(["defined-connected", "defined-disconnected"]);
  });

  it("upgrades parsed custom elements when wrappers are created", () => {
    const window = new Window();
    const calls: string[] = [];

    class ParsedElement extends window.HTMLElement {
      connectedCallback(): void {
        calls.push("connected");
        this.attachShadow({ mode: "open" }).innerHTML = "<span>Shadow</span>";
      }
    }

    window.customElements.define("x-parsed", ParsedElement);
    window.document.body.innerHTML = "<x-parsed></x-parsed>";
    const element = window.document.body.firstElementChild as HTMLElement;

    expect(element).toBeInstanceOf(ParsedElement);
    expect(calls).toEqual(["connected"]);
    expect(element.shadowRoot?.innerHTML).toBe("<span>Shadow</span>");
  });

  it("supports form-associated custom element internals", () => {
    const window = new Window();

    class FieldElement extends window.HTMLElement {
      static formAssociated = true;
      internals: InstanceType<typeof window.ElementInternals>;

      constructor() {
        super();
        this.internals = this.attachInternals();
      }
    }

    window.customElements.define("x-field", FieldElement);
    const form = window.document.createElement("form");
    form.innerHTML = '<input name="before" value="1"><x-field name="custom"></x-field>';
    window.document.body.appendChild(form);
    const field = form.querySelector("x-field") as FieldElement;

    expect(field.internals).toBeInstanceOf(window.ElementInternals);
    // The element itself has no form members; its internals report them.
    expect("form" in field).toBe(false);
    expect(field.internals.form).toBe(form);
    expect(form.elements?.namedItem("custom")).toBe(field);
    expect(field.internals.states).toBeInstanceOf(window.CustomStateSet);
    field.internals.states.add("ready");
    expect(field.internals.states.has("ready")).toBe(true);
    // Chromium accepts any string as a custom state.
    field.internals.states.add("bad state");
    expect(field.internals.states.has("bad state")).toBe(true);
    (field.internals as unknown as { ariaLabel: string | null; role: string | null }).ariaLabel =
      "Custom field";
    (field.internals as unknown as { ariaLabel: string | null; role: string | null }).role =
      "textbox";
    expect(
      (field.internals as unknown as { ariaLabel: string | null; role: string | null }).ariaLabel
    ).toBe("Custom field");
    expect(
      (field.internals as unknown as { ariaLabel: string | null; role: string | null }).role
    ).toBe("textbox");
    const label = window.document.createElement("span");
    const description = window.document.createElement("span");
    // Explicitly set elements count while they share the field's tree.
    form.append(label, description);
    const references = field.internals as unknown as {
      ariaActiveDescendantElement: HTMLElement | null;
      ariaDescribedByElements: HTMLElement[] | null;
    };
    references.ariaActiveDescendantElement = label;
    references.ariaDescribedByElements = [label, description];
    expect(references.ariaActiveDescendantElement).toBe(label);
    expect(references.ariaDescribedByElements).toEqual([label, description]);
    // The same frozen array while its contents stay the same.
    expect(references.ariaDescribedByElements).toBe(references.ariaDescribedByElements);
    references.ariaDescribedByElements = null;
    expect(references.ariaDescribedByElements).toBeNull();
    expect(field.getAttribute("aria-label")).toBeNull();

    field.internals.setFormValue("value");
    expect([...new window.FormData(form).entries()]).toEqual([
      ["before", "1"],
      ["custom", "value"]
    ]);

    field.internals.setValidity({ valueMissing: true }, "Required");
    expect(field.internals.validity.valueMissing).toBe(true);
    expect(field.internals.validationMessage).toBe("Required");
    expect(field.internals.checkValidity()).toBe(false);
    expect(form.checkValidity()).toBe(false);
    field.internals.setValidity();
    expect(form.checkValidity()).toBe(true);
  });

  it("converts setValidity flags as a WebIDL dictionary and checks the anchor", () => {
    const window = new Window();

    class CustomField extends window.HTMLElement {
      static formAssociated = true;
      internals = this.attachInternals();
    }

    window.customElements.define("custom-field", CustomField);
    const field = window.document.createElement("custom-field") as CustomField;
    window.document.body.append(field);

    // Members that aren't ValidityStateFlags flags are ignored (Chromium), so
    // {valid: true} sets no flag and needs no message.
    field.internals.setValidity({ valid: true } as ValidityStateFlags);
    expect(field.internals.validity.valid).toBe(true);
    expect(field.internals.validationMessage).toBe("");
    field.internals.setValidity(
      { valid: false, valueMissing: 1 } as unknown as ValidityStateFlags,
      "Required"
    );
    expect(field.internals.validity.valueMissing).toBe(true);
    expect(field.internals.validationMessage).toBe("Required");
    field.internals.setValidity(null as unknown as ValidityStateFlags);
    expect(field.internals.validity.valid).toBe(true);
    expect(() => field.internals.setValidity(1 as unknown as ValidityStateFlags)).toThrow(
      TypeError
    );

    const child = window.document.createElement("span");
    field.attachShadow({ mode: "open" }).append(child);
    field.internals.setValidity({ customError: true }, "Bad", child);
    field.internals.setValidity({ customError: true }, "Bad", field);
    expect(() =>
      field.internals.setValidity({ customError: true }, "Other", window.document.body)
    ).toThrow(expect.objectContaining({ name: "NotFoundError" }));
    // The failed call left the earlier state unchanged.
    expect(field.internals.validationMessage).toBe("Bad");
    const foreign = window.document.createElementNS("urn:x", "foo");
    field.append(foreign);
    expect(() =>
      field.internals.setValidity({ customError: true }, "Bad", foreign as unknown as HTMLElement)
    ).toThrow(TypeError);
  });

  it("returns one live ElementInternals.validity", () => {
    const window = new Window();

    class CustomField extends window.HTMLElement {
      static formAssociated = true;
      internals = this.attachInternals();
    }

    window.customElements.define("custom-field", CustomField);
    const field = window.document.createElement("custom-field") as CustomField;
    const validity = field.internals.validity;
    expect(field.internals.validity).toBe(validity);
    expect(validity.valid).toBe(true);
    field.internals.setValidity({ tooLong: true }, "Too long");
    expect(validity.tooLong).toBe(true);
    expect(validity.valid).toBe(false);
    field.internals.setValidity({});
    expect(validity.tooLong).toBe(false);
    expect(validity.valid).toBe(true);
    // Attributes are prototype getters, as WebIDL defines them.
    expect(Object.keys(validity)).toEqual([]);
  });

  it("throws NotSupportedError from form members of non-form-associated internals", () => {
    const window = new Window();

    class PlainElement extends window.HTMLElement {
      internals = this.attachInternals();
    }

    window.customElements.define("plain-element", PlainElement);
    const { internals } = window.document.createElement("plain-element") as PlainElement;
    const notSupported = expect.objectContaining({ name: "NotSupportedError" });
    expect(() => internals.form).toThrow(notSupported);
    expect(() => internals.labels).toThrow(notSupported);
    expect(() => internals.validity).toThrow(notSupported);
    expect(() => internals.validationMessage).toThrow(notSupported);
    expect(() => internals.willValidate).toThrow(notSupported);
    expect(() => internals.checkValidity()).toThrow(notSupported);
    expect(() => internals.reportValidity()).toThrow(notSupported);
    expect(() => internals.setFormValue("")).toThrow(notSupported);
    expect(() => internals.setValidity({})).toThrow(notSupported);
    // Argument conversion comes first, so a bad anchor is still a TypeError.
    expect(() =>
      internals.setValidity({}, "", window.document.createElementNS("urn:x", "foo") as never)
    ).toThrow(TypeError);
    // Members that don't need form association keep working.
    internals.states.add("on");
    expect(internals.states.has("on")).toBe(true);
  });

  it("keeps form named properties live for form-associated custom elements", () => {
    const window = new Window();

    class CustomField extends window.HTMLElement {
      static formAssociated = true;

      constructor() {
        super();
        this.attachInternals();
      }
    }

    window.customElements.define("custom-field", CustomField);
    const form = window.document.createElement("form");
    const first = window.document.createElement("custom-field") as CustomField;
    const second = window.document.createElement("custom-field") as CustomField;

    first.setAttribute("name", "field");
    second.setAttribute("name", "field");
    form.append(first, second);
    window.document.body.appendChild(form);

    const fields = (form as unknown as Record<string, CustomField[]>).field;
    expect(fields).toBeInstanceOf(window.RadioNodeList);
    expect([...fields]).toEqual([first, second]);
    expect(form.elements?.namedItem("field")).toBeInstanceOf(window.RadioNodeList);

    first.setAttribute("name", "primary");
    expect((form as unknown as Record<string, CustomField>).primary).toBe(first);
    expect((form as unknown as Record<string, CustomField>).field).toBe(second);

    second.setAttribute("id", "secondary");
    expect((form as unknown as Record<string, CustomField>).secondary).toBe(second);
    second.remove();
    expect((form as unknown as Record<string, unknown>).field).toBeUndefined();
    expect((form as unknown as Record<string, unknown>).secondary).toBeUndefined();
  });

  it("keeps form named properties live after a customized built-in form upgrades", () => {
    const window = new Window();
    const host = window.document.createElement("div");
    host.innerHTML = '<form is="upgraded-form"><input name="field"><input name="status"></form>';
    window.document.body.appendChild(host);
    expect("field" in (host.firstElementChild as HTMLElement)).toBe(true);

    class UpgradedForm extends window.HTMLFormElement {
      get status(): string {
        return "class member";
      }
    }

    window.customElements.define("upgraded-form", UpgradedForm, { extends: "form" });
    const form = host.firstElementChild as UpgradedForm;
    const named = form as unknown as Record<string, unknown>;

    expect(form).toBeInstanceOf(UpgradedForm);
    expect(named.field).toBe(form.querySelector('[name="field"]'));
    expect(form.status).toBe("class member");

    form.querySelector('[name="field"]')?.remove();
    expect(form.elements?.length).toBe(1);
    expect("field" in form).toBe(false);
  });

  it("constructs customized built-in elements created with is options", () => {
    const window = new Window();

    class FancyButton extends window.HTMLButtonElement {
      constructed = true;
    }

    window.customElements.define("fancy-button", FancyButton, { extends: "button" });
    const button = window.document.createElement("button", { is: "fancy-button" });

    expect(button).toBeInstanceOf(FancyButton);
    expect(button).toBeInstanceOf(window.HTMLButtonElement);
    expect((button as unknown as Record<symbol, unknown>)[Symbol.for("isValue")]).toBe(
      "fancy-button"
    );
    expect((button as FancyButton).constructed).toBe(true);
  });

  it("late-upgrades connected customized built-in elements", () => {
    const window = new Window();
    const calls: string[] = [];

    const host = window.document.createElement("div");
    host.innerHTML = '<button is="late-button">Save</button>';
    window.document.body.appendChild(host);

    class LateButton extends window.HTMLButtonElement {
      constructed = true;

      connectedCallback(): void {
        calls.push(`connected:${this.textContent}`);
      }
    }

    expect(host.firstElementChild).toBeInstanceOf(window.HTMLButtonElement);
    expect(host.firstElementChild).not.toBeInstanceOf(LateButton);

    window.customElements.define("late-button", LateButton, { extends: "button" });
    const button = host.firstElementChild;

    expect(button).toBeInstanceOf(LateButton);
    expect((button as LateButton).constructed).toBe(true);
    expect(calls).toEqual(["connected:Save"]);
  });

  it("upgrades detached customized built-in subtrees on demand", () => {
    const window = new Window();
    const calls: string[] = [];
    const fragment = window.document.createDocumentFragment();
    const button = window.document.createElement("button", { is: "manual-button" });

    button.textContent = "Detached";
    fragment.appendChild(button);

    class ManualButton extends window.HTMLButtonElement {
      constructed = true;

      connectedCallback(): void {
        calls.push("connected");
      }
    }

    window.customElements.define("manual-button", ManualButton, { extends: "button" });
    expect(fragment.firstElementChild).not.toBeInstanceOf(ManualButton);

    window.customElements.upgrade(fragment);
    const upgraded = fragment.firstElementChild;

    expect(upgraded).toBeInstanceOf(ManualButton);
    expect((upgraded as ManualButton).constructed).toBe(true);
    expect(calls).toEqual([]);

    window.document.body.appendChild(fragment);
    expect(calls).toEqual(["connected"]);
  });

  it("creates object URLs while its URL is the global URL", () => {
    const window = new Window();
    const hostURL = globalThis.URL;
    // The Vitest environment installs the window's URL as the global one.
    globalThis.URL = window.URL as unknown as typeof globalThis.URL;
    try {
      const url = window.URL.createObjectURL(new window.Blob(["x"]));
      expect(url.startsWith("blob:")).toBe(true);
      expect(() => window.URL.revokeObjectURL(url)).not.toThrow();
    } finally {
      globalThis.URL = hostURL;
    }
  });

  it("sizes the root element's client area to the viewport", () => {
    const window = new Window();
    const root = window.document.documentElement;
    // Chromium reports the viewport for the root and keeps the visual viewport equal.
    expect([root.clientWidth, root.clientHeight]).toEqual([window.innerWidth, window.innerHeight]);
    window.resizeTo(640, 480);
    expect([root.clientWidth, root.clientHeight]).toEqual([640, 480]);
    expect([window.visualViewport.width, window.visualViewport.height]).toEqual([640, 480]);
  });

  it("exposes the visual viewport, tied to the window size and scroll", () => {
    const window = new Window();
    const viewport = window.visualViewport;
    expect(viewport).toBe(window.visualViewport);
    expect(viewport).toBeInstanceOf(window.VisualViewport);
    expect(Object.prototype.toString.call(viewport)).toBe("[object VisualViewport]");
    // It excludes scrollbars, so it matches the root element's client size.
    const root = window.document.documentElement;
    expect([viewport.width, viewport.height]).toEqual([root.clientWidth, root.clientHeight]);
    expect([viewport.scale, viewport.offsetLeft, viewport.offsetTop]).toEqual([1, 0, 0]);
    expect([viewport.pageLeft, viewport.pageTop]).toEqual([window.scrollX, window.scrollY]);
    expect(() => new window.VisualViewport()).toThrow(TypeError);

    const events: string[] = [];
    viewport.addEventListener("resize", () => events.push("resize listener"));
    viewport.onresize = () => events.push("onresize");
    viewport.onscroll = () => events.push("onscroll");
    window.resizeTo(500, 300);
    window.dispatchEvent(new window.Event("scroll"));
    // Events from elements do not reach the viewport.
    window.document.body.dispatchEvent(new window.Event("resize", { bubbles: true }));
    expect(events).toEqual(["resize listener", "onresize", "onscroll"]);
  });

  it("runs Web Animations on the document timeline", async () => {
    const window = new Window();
    const { document } = window;
    document.body.innerHTML = "<div><span></span></div>";
    const div = document.querySelector("div")!;
    const span = document.querySelector("span")!;

    const animation = span.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 20, id: "fade" });
    expect(animation).toBeInstanceOf(window.Animation);
    expect(animation.id).toBe("fade");
    expect(animation.effect).toBeInstanceOf(window.KeyframeEffect);
    expect(animation.timeline).toBe(document.timeline);
    expect(animation.playState).toBe("running");
    expect(animation.pending).toBe(true);
    expect(document.getAnimations()).toEqual([animation]);
    expect(span.getAnimations()).toEqual([animation]);
    expect(div.getAnimations()).toEqual([]);
    expect(div.getAnimations({ subtree: true })).toEqual([animation]);

    await animation.ready;
    expect(animation.pending).toBe(false);
    expect(animation.startTime).not.toBeNull();
    const events: string[] = [];
    animation.onfinish = (event) => events.push(`onfinish ${event.currentTime}`);
    animation.addEventListener("finish", () => events.push("finish"));
    expect(await animation.finished).toBe(animation);
    expect(animation.playState).toBe("finished");
    expect(animation.currentTime).toBe(20);
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(events).toEqual(["finish", "onfinish 20"]);
    // A finished animation without fill is no longer relevant, until a seek back.
    expect(document.getAnimations()).toEqual([]);
    animation.currentTime = 5;
    expect(document.getAnimations()).toEqual([animation]);
    animation.cancel();

    // pause(), currentTime seeks, finish(), and cancel().
    const infinite = span.animate(
      { transform: ["none", "scale(2)"] },
      { duration: 50, iterations: Infinity }
    );
    expect(infinite.effect?.getComputedTiming().activeDuration).toBe(Infinity);
    infinite.pause();
    await infinite.ready;
    expect(infinite.playState).toBe("paused");
    infinite.currentTime = 30;
    expect(infinite.currentTime).toBe(30);
    expect(() => infinite.finish()).toThrow(window.DOMException);
    const cancelled = infinite.finished.catch((error: Error) => error.name);
    infinite.cancel();
    expect(infinite.playState).toBe("idle");
    expect(await cancelled).toBe("AbortError");

    const finishedEarly = span.animate(null, 1000);
    finishedEarly.finish();
    expect(finishedEarly.playState).toBe("finished");
    expect(await finishedEarly.finished).toBe(finishedEarly);
    expect(
      (finishedEarly.effect as InstanceType<typeof window.KeyframeEffect>).getKeyframes()
    ).toEqual([]);
  });

  it("applies Web Animations effects in computed style", async () => {
    const window = new Window();
    const { document } = window;
    document.body.innerHTML =
      "<div style='translate: -100px; width: 10px; color: red'><span>a</span></div>";
    const div = document.querySelector("div")!;
    const span = document.querySelector("span")!;
    const style = window.getComputedStyle(div);

    const move = div.animate([{ transform: "none" }, { transform: "translateX(100px)" }], {
      duration: 100,
      iterations: Infinity
    });
    move.pause();
    move.currentTime = 25;
    expect(style.transform).toBe("matrix(1, 0, 0, 1, 25, 0)");
    // The effect does not replace other properties.
    expect(style.getPropertyValue("translate")).toBe("-100px");
    move.currentTime = 150;
    expect(style.transform).toBe("matrix(1, 0, 0, 1, 50, 0)");
    // The effect follows its target when it is removed and reinserted, or retargeted.
    div.remove();
    expect(style.transform).toBe("");
    document.body.append(div);
    expect(style.transform).toBe("matrix(1, 0, 0, 1, 50, 0)");
    const moveEffect = move.effect as InstanceType<typeof window.KeyframeEffect>;
    const other = document.body.appendChild(document.createElement("div"));
    moveEffect.target = other;
    expect(style.transform).toBe("none");
    expect(window.getComputedStyle(other).transform).toBe("matrix(1, 0, 0, 1, 50, 0)");
    moveEffect.target = div;
    other.remove();
    expect(style.transform).toBe("matrix(1, 0, 0, 1, 50, 0)");

    // Implicit from keyframes take the underlying value; inherited values reach children.
    const grow = div.animate({ width: "20px", color: "blue" }, { duration: 100, fill: "forwards" });
    grow.pause();
    grow.currentTime = 50;
    expect(style.width).toBe("15px");
    expect(window.getComputedStyle(span).color).toBe("rgb(128, 0, 128)");
    div.style.width = "30px";
    expect(style.width).toBe("25px");

    // Direction, easing, delay and fill.
    grow.effect!.updateTiming({ direction: "reverse", easing: "steps(2, end)" });
    grow.currentTime = 10;
    expect(style.width).toBe("25px");
    grow.currentTime = 60;
    expect(style.width).toBe("30px");
    grow.effect!.updateTiming({ direction: "normal", easing: "linear", delay: 50 });
    grow.currentTime = 10;
    expect(style.width).toBe("30px");
    grow.finish();
    expect(style.width).toBe("20px");
    grow.cancel();
    expect(style.width).toBe("30px");
    move.cancel();
    expect(style.transform).toBe("none");

    // Offsets, keyframe easings, and composite.
    const keyed = div.animate(
      [{ opacity: 0 }, { opacity: 0.8, offset: 0.8, easing: "steps(1, start)" }, { opacity: 1 }],
      { duration: 100 }
    );
    keyed.pause();
    keyed.currentTime = 40;
    expect(style.opacity).toBe("0.4");
    keyed.currentTime = 85;
    expect(style.opacity).toBe("1");
    keyed.cancel();
    const added = div.animate({ translate: ["0px", "10px"] }, { duration: 100, composite: "add" });
    added.pause();
    added.currentTime = 50;
    expect(style.getPropertyValue("translate")).toBe("-95px");
    added.cancel();
    expect(style.getPropertyValue("translate")).toBe("-100px");
  });

  it("runs idle callbacks after animation frames with a deadline", async () => {
    const window = new Window();
    const calls: string[] = [];
    // Resolved by the last callback, so the check below does not depend on
    // how many timer turns the frame and both idle periods take.
    let nextPeriod!: () => void;
    const ranNextPeriod = new Promise<void>((resolve) => (nextPeriod = resolve));
    window.requestAnimationFrame(() => calls.push("frame"));
    const cancelled = window.requestIdleCallback(() => calls.push("cancelled"));
    window.requestIdleCallback((deadline) => {
      calls.push(`idle ${deadline.didTimeout} ${deadline.timeRemaining() > 0}`);
      // Requested during an idle period, so it waits for the next one.
      window.requestIdleCallback(() => {
        calls.push("next period");
        nextPeriod();
      });
    });
    window.cancelIdleCallback(cancelled);
    expect(calls).toEqual([]);
    await ranNextPeriod;
    expect(calls).toEqual(["frame", "idle false true", "next period"]);
    expect(Object.prototype.toString.call(new window.IdleDeadline(0, false, performance))).toBe(
      "[object IdleDeadline]"
    );
    expect(() => window.requestIdleCallback("x" as never)).toThrow(TypeError);

    // Fake timers drive idle periods.
    vi.useFakeTimers();
    try {
      const faked: string[] = [];
      window.requestIdleCallback(() => faked.push("idle"));
      window.requestIdleCallback((deadline) => faked.push(`timeout ${deadline.didTimeout}`), {
        timeout: 5
      });
      expect(faked).toEqual([]);
      vi.advanceTimersByTime(0);
      expect(faked).toEqual(["idle", "timeout false"]);
    } finally {
      vi.useRealTimers();
    }

    // Closing the window drops pending callbacks.
    window.requestIdleCallback(() => calls.push("after close"));
    window.close();
    await new Promise((resolve) => setTimeout(resolve, 5));
    expect(calls).not.toContain("after close");
  });

  it("runs animation frames on the next task with frame semantics", async () => {
    const window = new Window();
    const calls: Array<[string, number]> = [];
    let nested = 0;
    const cancelled = window.requestAnimationFrame(() => calls.push(["cancelled", 0]));
    window.requestAnimationFrame((time) => {
      calls.push(["first", time]);
      // Requested during a frame: runs in the next one.
      window.requestAnimationFrame((nextTime) => calls.push(["nested", nextTime]));
      nested = window.requestAnimationFrame(() => calls.push(["cancelled-nested", 0]));
      window.cancelAnimationFrame(third);
    });
    const third = window.requestAnimationFrame(() => calls.push(["cancelled-in-frame", 0]));
    window.requestAnimationFrame((time) => {
      calls.push(["second", time]);
      throw new Error("frame errors are reported, not fatal");
    });
    window.requestAnimationFrame((time) => calls.push(["after-error", time]));
    window.cancelAnimationFrame(cancelled);
    const errors: unknown[] = [];
    window.addEventListener("error", (event) =>
      errors.push((event as unknown as ErrorEvent).error)
    );

    // The frame task was queued first, so it has run once this one runs.
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(calls.map(([name]) => name)).toEqual(["first", "second", "after-error"]);
    const frameTime = calls[0][1];
    expect(calls.every(([, time]) => time === frameTime)).toBe(true);
    expect(errors).toHaveLength(1);

    window.cancelAnimationFrame(nested);
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(calls.map(([name]) => name)).toEqual(["first", "second", "after-error", "nested"]);
    expect(calls[3][1]).toBeGreaterThanOrEqual(frameTime);

    // Timer handles are Node's Timeout objects by default, and clear the timer they name.
    const fired: string[] = [];
    const nodeTimeout = window.setTimeout(() => fired.push("node timeout"), 0);
    const nodeInterval = window.setInterval(() => fired.push("node interval"), 0);
    expect(typeof (nodeTimeout as unknown as NodeJS.Timeout).unref).toBe("function");
    expect(typeof (nodeInterval as unknown as NodeJS.Timeout).unref).toBe("function");
    window.clearTimeout(nodeTimeout);
    window.clearInterval(nodeInterval);
    await new Promise((resolve) => setTimeout(resolve, 5));
    expect(fired).toEqual([]);

    // The internal integer-id mode (browser mode's) returns integers, as Chromium does,
    // which clear the timer they name.
    const windowTimers = new Window({ [integerTimerIdsOption]: true } as WindowOptions);
    const timeout = windowTimers.setTimeout(() => fired.push("cleared timeout"), 0);
    const interval = windowTimers.setInterval(() => fired.push("cleared interval"), 0);
    expect([typeof timeout, typeof interval]).toEqual(["number", "number"]);
    expect(Number.isInteger(timeout) && timeout > 0 && timeout !== interval).toBe(true);
    windowTimers.clearTimeout(timeout);
    windowTimers.clearInterval(interval);
    await new Promise((resolve) => setTimeout(resolve, 5));
    expect(fired).toEqual([]);
    windowTimers.close();

    // A zero-delay timeout set before a frame was requested runs first.
    const order: string[] = [];
    window.setTimeout(() => order.push("timeout"), 0);
    window.requestAnimationFrame(() => {
      order.push("frame");
      window.requestAnimationFrame(() => order.push("second frame"));
    });
    await new Promise((resolve) => setTimeout(resolve, 0));
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(order).toEqual(["timeout", "frame", "second frame"]);

    // Also when a frame was already scheduled for rendering work before the timeout was
    // set: observe() asks for a rendering step (element-plus's dropdown opens on a
    // zero-delay timeout and expects it to run before the test's next frame).
    order.length = 0;
    new window.ResizeObserver(() => {}).observe(window.document.body);
    window.setTimeout(() => order.push("timeout"), 0);
    window.requestAnimationFrame(() => order.push("frame"));
    await new Promise((resolve) => setTimeout(resolve, 0));
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(order).toEqual(["timeout", "frame"]);

    // Nothing runs once the window is closed.
    window.requestAnimationFrame(() => calls.push(["closed", 0]));
    window.close();
    await new Promise((resolve) => setTimeout(resolve, 5));
    expect(calls).toHaveLength(4);
  });

  it("stops counting a timer as pending however it is cleared", () => {
    // A Node Timeout handle, its id (which docs/migration.md recommends) and the id as a
    // string all clear the timer; so do the Timeout's own close() and [Symbol.dispose](),
    // and, as in Chromium, the other clear function.
    const ways: Array<[string, (window: Window, handle: NodeJS.Timeout) => void]> = [
      ["handle", (window, handle) => window.clearTimeout(handle as unknown as number)],
      ["id", (window, handle) => window.clearTimeout(Number(handle))],
      ["string id", (window, handle) => window.clearTimeout(String(Number(handle)) as never)],
      ["close()", (_window, handle) => handle.close()],
      ["[Symbol.dispose]()", (_window, handle) => handle[Symbol.dispose]()],
      ["clearInterval", (window, handle) => window.clearInterval(handle as unknown as number)]
    ];
    for (const [name, clear] of ways) {
      const window = new Window();
      const timeout = window.setTimeout(() => {}, 1000) as unknown as NodeJS.Timeout;
      const interval = window.setInterval(() => {}, 1000) as unknown as NodeJS.Timeout;
      clear(window, timeout);
      clear(window, interval);
      expect([name, resetWindow(window)]).toMatchObject([name, { timeouts: 0, intervals: 0 }]);
      window.close();
    }
  });

  it("defines alert, confirm, and prompt as dismissed dialogs", () => {
    const window = new Window();
    expect(typeof window.alert).toBe("function");
    expect(window.alert("hello")).toBeUndefined();
    expect(window.confirm("sure?")).toBe(false);
    expect(window.prompt("name?", "default")).toBeNull();
    expect(Object.getOwnPropertyNames(Object.getPrototypeOf(window))).toEqual(
      expect.arrayContaining(["alert", "confirm", "prompt"])
    );
  });

  it("supports basic shadow roots", () => {
    const window = new Window();
    const host = window.document.createElement("div");

    expect(host.shadowRoot).toBeNull();

    // Only the standard `delegatesFocus` name counts, as in browsers.
    const misspelled = window.document.createElement("div").attachShadow({
      mode: "open",
      delegateFocus: true
    } as ShadowRootInit & { delegateFocus: true });
    expect(misspelled.delegatesFocus).toBe(false);

    const root = host.attachShadow({ mode: "open", delegatesFocus: true });

    expect(root).toBeInstanceOf(ShadowRoot);
    expect(root).toBeInstanceOf(window.ShadowRoot);
    expect(root.host).toBe(host);
    expect(root.mode).toBe("open");
    expect(root.delegatesFocus).toBe(true);
    expect(root.clonable).toBe(false);
    expect(root.serializable).toBe(false);
    expect(root.slotAssignment).toBe("named");
    expect(root.fullscreenElement).toBeNull();
    expect(root.pictureInPictureElement).toBeNull();
    expect(root.pointerLockElement).toBeNull();
    expect(root.getAnimations()).toEqual([]);
    expect(host.shadowRoot).toBe(root);
    expect(root.nodeType).toBe(window.Node.DOCUMENT_FRAGMENT_NODE);
    expect(root.isConnected).toBe(false);
    expect(Object.getOwnPropertyNames(window.ShadowRoot.prototype)).toEqual(
      expect.arrayContaining([
        "clonable",
        "delegatesFocus",
        "host",
        "innerHTML",
        "mode",
        "onslotchange",
        "serializable",
        "slotAssignment"
      ])
    );
    const slotEvents: string[] = [];
    root.onslotchange = (event) => slotEvents.push(event.type);
    root.dispatchEvent(new window.Event("slotchange"));
    expect(slotEvents).toEqual(["slotchange"]);

    root.innerHTML = '<span id="x">Shadow</span>';
    expect(root.innerHTML).toBe('<span id="x">Shadow</span>');
    expect(root.textContent).toBe("Shadow");
    expect(root.querySelector("#x")?.textContent).toBe("Shadow");
    root.adoptedStyleSheets = [new window.CSSStyleSheet()];
    expect(root.adoptedStyleSheets).toHaveLength(1);
    root.setHTMLUnsafe("<button>Focus</button>");
    const button = root.querySelector("button") as HTMLElement;
    expect(root.innerHTML).toBe("<button>Focus</button>");
    expect(root.activeElement).toBeNull();
    window.document.body.appendChild(host);
    button.focus();
    expect(root.activeElement).toBe(button);
    host.remove();
    expect(root.activeElement).toBeNull();
    expect(host.outerHTML).toBe("<div></div>");
    expect(() => host.attachShadow({ mode: "open" })).toThrow(window.DOMException);

    const closedHost = window.document.createElement("div");
    const closedRoot = closedHost.attachShadow({
      mode: "closed",
      clonable: true,
      serializable: true,
      slotAssignment: "manual"
    } as ShadowRootInit);

    expect(closedRoot.mode).toBe("closed");
    expect(closedRoot.host).toBe(closedHost);
    expect(closedRoot.clonable).toBe(true);
    expect(closedRoot.serializable).toBe(true);
    expect(closedRoot.slotAssignment).toBe("manual");
    expect(closedHost.shadowRoot).toBeNull();

    const serialHost = window.document.createElement("article");
    const serialRoot = serialHost.attachShadow({
      mode: "open",
      clonable: true,
      serializable: true
    } as ShadowRootInit);
    serialRoot.innerHTML = '<span data-label="a&b">Shadow</span>';
    window.document.body.appendChild(serialHost);

    expect(window.document.body.getInnerHTML({ includeShadowRoots: true })).toContain(
      '<article><template shadowrootmode="open" shadowrootserializable="" shadowrootclonable=""><span data-label="a&amp;b">Shadow</span></template></article>'
    );
    expect(window.document.body.getHTML()).not.toContain("shadowrootmode");
    expect(window.document.body.getHTML({ serializableShadowRoots: true })).toContain(
      '<template shadowrootmode="open" shadowrootserializable="" shadowrootclonable="">'
    );

    const manualHost = window.document.createElement("aside");
    const manualRoot = manualHost.attachShadow({ mode: "open" });
    manualRoot.innerHTML = "<button>Manual</button>";
    window.document.body.appendChild(manualHost);

    expect(window.document.body.getHTML({ serializableShadowRoots: true })).not.toContain(
      "<button>Manual</button>"
    );
    expect(window.document.body.getHTML({ shadowRoots: [manualRoot] })).toContain(
      '<aside><template shadowrootmode="open"><button>Manual</button></template></aside>'
    );
  });

  it("clones element symbol metadata and clonable shadow roots", () => {
    const window = new Window();
    const host = window.document.createElement("div");
    const root = host.attachShadow({ mode: "open", clonable: true } as ShadowRootInit);

    (host as unknown as Record<symbol, string>)[Symbol.for("tagName")] = "tagName";
    (host as unknown as Record<symbol, string>)[Symbol.for("namespaceURI")] = "namespaceURI";
    root.innerHTML = "<span>Shadow</span>";

    const clone = host.cloneNode(true) as HTMLElement;

    expect(clone.tagName).toBe("tagName");
    expect(clone.namespaceURI).toBe("namespaceURI");
    expect(clone.shadowRoot?.innerHTML).toBe("<span>Shadow</span>");
    expect(clone.shadowRoot?.host).toBe(clone);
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

  it("supports basic table element collections and mutations", () => {
    const window = new Window();
    const table = window.document.createElement("table") as HTMLTableElement;

    expect(table).toBeInstanceOf(window.HTMLTableElement);
    expect(table.rows).toHaveLength(0);
    expect(table.tBodies).toHaveLength(0);
    expect(table.tHead).toBeNull();
    expect(table.caption).toBeNull();

    const caption = table.createCaption();
    const foot = table.createTFoot();
    const head = table.createTHead();
    const headRow = head.insertRow();
    const headCell = headRow.insertCell();
    const body = table.createTBody();
    const row = table.insertRow();
    const secondCell = row.insertCell();
    const firstCell = row.insertCell(0);

    caption.textContent = "Summary";
    foot.insertRow().insertCell().textContent = "F";
    headCell.textContent = "H";
    firstCell.textContent = "A";
    secondCell.textContent = "B";
    firstCell.colSpan = 2;
    firstCell.abbr = "Alpha";
    firstCell.headers = "h1 h2";
    firstCell.scope = "row";
    secondCell.rowSpan = 3;

    expect(caption).toBeInstanceOf(window.HTMLTableCaptionElement);
    expect(head).toBeInstanceOf(window.HTMLTableSectionElement);
    expect(foot).toBeInstanceOf(window.HTMLTableSectionElement);
    expect(row).toBeInstanceOf(window.HTMLTableRowElement);
    expect(firstCell).toBeInstanceOf(window.HTMLTableCellElement);
    expect(table.rows).toHaveLength(3);
    expect(table.tBodies).toHaveLength(1);
    expect(table.caption).toBe(caption);
    expect(table.tFoot).toBe(foot);
    expect(head.rows).toHaveLength(1);
    expect(body.rows).toHaveLength(1);
    expect(row.cells).toHaveLength(2);
    expect(row.rowIndex).toBe(1);
    expect(row.sectionRowIndex).toBe(0);
    expect(firstCell.cellIndex).toBe(0);
    expect(secondCell.cellIndex).toBe(1);
    expect(firstCell.colSpan).toBe(2);
    expect(firstCell.abbr).toBe("Alpha");
    expect(firstCell.headers).toBe("h1 h2");
    expect(firstCell.scope).toBe("row");
    expect(secondCell.rowSpan).toBe(3);
    expect([...table.rows].map((entry) => entry.textContent)).toEqual(["H", "AB", "F"]);
    expect(table.outerHTML).toBe(
      '<table><caption>Summary</caption><thead><tr><td>H</td></tr></thead><tfoot><tr><td>F</td></tr></tfoot><tbody><tr><td colspan="2" abbr="Alpha" headers="h1 h2" scope="row">A</td><td rowspan="3">B</td></tr></tbody></table>'
    );

    expect(() => table.insertRow(99)).toThrowError(window.DOMException);
    expect(() => row.insertCell(99)).toThrowError(window.DOMException);

    table.deleteRow(0);
    table.deleteCaption();
    table.deleteTFoot();
    row.deleteCell(-1);

    expect(table.rows).toHaveLength(1);
    expect(table.caption).toBeNull();
    expect(table.tFoot).toBeNull();
    expect(row.cells).toHaveLength(1);
    expect(table.outerHTML).toBe(
      '<table><thead></thead><tbody><tr><td colspan="2" abbr="Alpha" headers="h1 h2" scope="row">A</td></tr></tbody></table>'
    );
  });

  it("preserves document type nodes", () => {
    const window = new Window("<!DOCTYPE html><html><body><p>Hello</p></body></html>");
    const doctype = window.document.doctype;
    const created = window.document.implementation.createDocumentType("html", "pub", "sys");

    expect(doctype).toBeInstanceOf(DocumentType);
    expect(doctype?.nodeType).toBe(window.Node.DOCUMENT_TYPE_NODE);
    expect(doctype?.nodeName).toBe("html");
    expect(doctype?.name).toBe("html");
    expect(doctype?.publicId).toBe("");
    expect(doctype?.systemId).toBe("");
    expect(doctype?.nodeValue).toBeNull();
    expect(doctype?.textContent).toBeNull();
    expect(doctype?.outerHTML).toBe("<!DOCTYPE html>");
    expect([...window.document.childNodes].map((node) => node.nodeName)).toEqual(["html", "HTML"]);
    expect(created).toBeInstanceOf(DocumentType);
    expect(created.ownerDocument).toBe(window.document);
    expect(created.publicId).toBe("pub");
    expect(created.systemId).toBe("sys");
  });

  it("supports media queries and owned timers", async () => {
    const window = new Window();
    const mediaQuery = window.matchMedia("(min-width: 1px)");
    const narrowQuery = window.matchMedia("(max-width: 1px)");
    const landscapeQuery = window.matchMedia("(orientation: landscape)");
    const printQuery = window.matchMedia("print and (min-width: 1px)");
    const changes: string[] = [];
    let fired = false;

    mediaQuery.addListener((event) => changes.push(event.type));
    mediaQuery.dispatchEvent(new window.MediaQueryListEvent("change", { media: mediaQuery.media }));
    window.setTimeout(() => {
      fired = true;
    }, 0);
    window.close();
    await new Promise((resolve) => globalThis.setTimeout(resolve, 5));

    expect(mediaQuery.matches).toBe(true);
    expect(narrowQuery.matches).toBe(false);
    expect(landscapeQuery.matches).toBe(true);
    expect(printQuery.matches).toBe(false);
    expect(changes).toEqual(["change"]);
    expect(fired).toBe(false);
  });

  it("applies sheet media from the window's own state, not a stubbed matchMedia", () => {
    const window = new Window({ width: 1024, height: 768 });
    const { document } = window;
    document.body.innerHTML =
      '<style media="(min-width: 1025px)">p { color: red }</style>' +
      '<style media="(max-width: 1024px)">p { background-color: green }</style><p>x</p>';
    const adopted = new window.CSSStyleSheet({ media: "(min-width: 2000px)" });
    adopted.replaceSync("p { outline-color: red }");
    document.adoptedStyleSheets = [adopted];
    const paragraph = document.querySelector("p")!;
    const read = () => {
      const style = window.getComputedStyle(paragraph);
      return [style.color, style.backgroundColor, style.outlineColor];
    };
    const expected = read();
    expect(expected[1]).toBe("rgb(0, 128, 0)");
    expect(expected[0]).not.toBe("rgb(255, 0, 0)");
    expect(expected[2]).not.toBe("rgb(255, 0, 0)");

    for (const matches of [true, false]) {
      const stub = vi.fn((media: string) => ({ media, matches }));
      window.matchMedia = stub as unknown as typeof window.matchMedia;
      // Invalidate the pushed sheets so the media lists are evaluated again.
      document.head.append(document.createElement("style"));
      expect(read()).toEqual(expected);
      expect(stub).not.toHaveBeenCalled();
    }
    // The Vitest environments make defaultView the global object, where tests stub
    // matchMedia (vi.stubGlobal): that doesn't change the sheets either.
    const stub = vi.fn((media: string) => ({ media, matches: true }));
    const vitestGlobal = { matchMedia: stub };
    Object.defineProperty(document, "defaultView", { configurable: true, get: () => vitestGlobal });
    document.head.append(document.createElement("style"));
    expect(read()).toEqual(expected);
    expect(stub).not.toHaveBeenCalled();
    Object.defineProperty(document, "defaultView", { value: window });
  });

  it("updates media query lists on Happy DOM viewport changes", () => {
    const window = new Window({ width: 1024, height: 768 });
    const query = window.matchMedia("(min-width: 1025px)");
    const printWindow = new Window({
      settings: { device: { mediaType: "print", prefersColorScheme: "dark" } }
    });
    let changed: MediaQueryListEvent | null = null;

    query.addEventListener("change", (event) => {
      changed = event as MediaQueryListEvent;
    });
    window[HAPPY_DOM_API].setInnerWidth(1025);
    const changedEvent = changed as MediaQueryListEvent | null;

    expect(query.media).toBe("(min-width: 1025px)");
    expect(query.matches).toBe(true);
    expect(changedEvent?.matches).toBe(true);
    expect(printWindow.matchMedia("print and (prefers-color-scheme: dark)").matches).toBe(true);
  });

  it("computes pseudo-element styles for getComputedStyle's pseudoElt", () => {
    const window = new Window();
    const { document } = window;
    const style = document.createElement("style");
    style.textContent =
      "input::placeholder { color: rgb(4, 5, 6) } div::before { content: 'x'; color: rgb(1, 2, 3) }";
    document.head.append(style);
    document.body.innerHTML = "<div style='color: rgb(9, 9, 9)'></div><input placeholder=p>";
    const div = document.querySelector("div")!;
    const input = document.querySelector("input")!;

    expect(window.getComputedStyle(input, "::placeholder").color).toBe("rgb(4, 5, 6)");
    expect(window.getComputedStyle(div, "::before").content).toBe('"x"');
    expect(window.getComputedStyle(div, ":before").color).toBe("rgb(1, 2, 3)");
    expect(window.getComputedStyle(div, "::after").color).toBe("rgb(9, 9, 9)");
    expect(window.getComputedStyle(div, "").color).toBe("rgb(9, 9, 9)");
    expect(window.getComputedStyle(div, "::unknown")).toHaveLength(0);
  });

  it("parses getComputedStyle's pseudoElt as Chromium does", () => {
    const window = new Window();
    const { document } = window;
    const style = document.createElement("style");
    style.textContent =
      "div { color: rgb(9, 9, 9) } div::before { content: 'x'; color: rgb(1, 2, 3) } li::marker { color: rgb(0, 128, 0) }";
    document.head.append(style);
    document.body.innerHTML = "<div></div><ul><li>Item</li></ul>";
    const div = document.querySelector("div")!;
    const li = document.querySelector("li")!;

    // Chromium, unlike the CSSOM spec: without a leading colon, one ident naming a legacy
    // pseudo-element is that pseudo-element. Another ASCII ident, or another first
    // token, is the element; a non-ASCII ident or an ident with anything after it, none.
    for (const pseudo of ["before", "BEFORE", "bef\\oRE", "\\62 efore", "before/**/"]) {
      expect(window.getComputedStyle(div, pseudo).color, pseudo).toBe("rgb(1, 2, 3)");
    }
    for (const pseudo of ["totallynotapseudo", "marker", " before", "before(", "1", "-", "#x"]) {
      expect(window.getComputedStyle(div, pseudo).color, pseudo).toBe("rgb(9, 9, 9)");
    }
    for (const pseudo of ["before ", "before\t", "x y", "before,after", "é", "\\", "beforé"]) {
      expect(window.getComputedStyle(div, pseudo), pseudo).toHaveLength(0);
    }
    // CSS syntax, including escapes.
    expect(window.getComputedStyle(div, ":bef\\oRE").color).toBe("rgb(1, 2, 3)");
    expect(window.getComputedStyle(div, "::\\000062efore").color).toBe("rgb(1, 2, 3)");
    // Trailing tokens, and one colon for a pseudo-element that isn't legacy, name none.
    for (const pseudo of ["::before ", "::before,::after", ":before0", ":marker"]) {
      expect(window.getComputedStyle(div, pseudo), pseudo).toHaveLength(0);
    }
    expect(window.getComputedStyle(li, "::marker").color).toBe("rgb(0, 128, 0)");
  });

  it("makes getComputedStyle's declarations read-only", () => {
    const window = new Window();
    const { document } = window;
    document.body.innerHTML = "<div></div>";
    const div = document.querySelector("div")!;

    for (const pseudo of [undefined, "::before", "::totallynotapseudo"]) {
      const computed = window.getComputedStyle(div, pseudo);
      for (const write of [
        () => (computed.color = "red"),
        () => computed.setProperty("margin", "1px"),
        () => computed.removeProperty("color"),
        () => (computed.cssText = "color: red")
      ]) {
        expect(write, String(pseudo)).toThrow(
          expect.objectContaining({ name: "NoModificationAllowedError" })
        );
      }
    }
    expect(window.getComputedStyle(div).color).toBe("rgb(0, 0, 0)");
  });

  it("applies prefers-reduced-motion stylesheet rules from the device setting", () => {
    const css =
      "div { transition-duration: 1s } " +
      "@media (prefers-reduced-motion: reduce) { div { transition-duration: 0s } } " +
      "@media (prefers-reduced-motion: no-preference) { div { color: rgb(1, 2, 3) } }";
    const styled = (window: Window) => {
      const style = window.document.createElement("style");
      style.textContent = css;
      window.document.head.append(style);
      const div = window.document.createElement("div");
      window.document.body.append(div);
      return { style, computed: window.getComputedStyle(div) };
    };
    const reduced = styled(
      new Window({ settings: { device: { prefersReducedMotion: "reduce" } } })
    );
    const plain = styled(new Window());

    expect(reduced.computed.transitionDuration).toBe("0s");
    expect(reduced.computed.color).toBe("rgb(0, 0, 0)");
    expect(plain.computed.transitionDuration).toBe("1s");
    expect(plain.computed.color).toBe("rgb(1, 2, 3)");
    const { sheet } = reduced.style as unknown as { sheet: { cssRules: CSSMediaRule[] } };
    expect(sheet.cssRules[1].media.mediaText).toBe("(prefers-reduced-motion: reduce)");
  });

  it("reports media query changes only relative to the last viewport change", () => {
    const window = new Window({ width: 1024, height: 768 });
    const late = window.matchMedia("(min-width: 1025px)");
    const handled = window.matchMedia("(min-width: 1025px)");
    const once = window.matchMedia("(min-width: 1025px)");
    const lateChanges: boolean[] = [];
    const handledChanges: boolean[] = [];
    const onceChanges: boolean[] = [];

    // No listener yet: the list still answers live, and the change to 1025
    // happened before anyone listened, so it is not reported later.
    window[HAPPY_DOM_API].setInnerWidth(1025);
    expect(late.matches).toBe(true);
    late.addEventListener("change", (event) =>
      lateChanges.push((event as MediaQueryListEvent).matches)
    );
    handled.onchange = (event) => handledChanges.push(event.matches);
    once.addEventListener(
      "change",
      (event) => onceChanges.push((event as MediaQueryListEvent).matches),
      { once: true }
    );
    window[HAPPY_DOM_API].setInnerWidth(1030);
    window[HAPPY_DOM_API].setInnerWidth(1000);
    window[HAPPY_DOM_API].setInnerWidth(1100);

    expect(lateChanges).toEqual([false, true]);
    expect(handledChanges).toEqual([false, true]);
    expect(onceChanges).toEqual([false]);

    handled.onchange = null;
    window[HAPPY_DOM_API].setInnerWidth(900);
    expect(handledChanges).toEqual([false, true]);
    expect(lateChanges).toEqual([false, true, false]);
  });

  it("constructs text, comments, and fragments from the active document", () => {
    const window = new Window();
    const hadDocument = "document" in globalThis;
    const previousDocument = (globalThis as { document?: unknown }).document;
    Object.defineProperty(globalThis, "document", {
      configurable: true,
      writable: true,
      value: window.document
    });

    try {
      const fragment = new DocumentFragment();
      fragment.appendChild(new Text("Hello"));
      fragment.appendChild(new Comment("note"));

      expect(fragment.ownerDocument).toBe(window.document);
      expect(fragment.textContent).toBe("Hello");
      expect(fragment.lastChild?.nodeType).toBe(window.Node.COMMENT_NODE);
    } finally {
      if (hadDocument) {
        Object.defineProperty(globalThis, "document", {
          configurable: true,
          writable: true,
          value: previousDocument
        });
      } else {
        Reflect.deleteProperty(globalThis, "document");
      }
    }
  });

  it("supports tree walking and scroll stubs", () => {
    const window = new Window("<main><p>A</p><!--note--><span>B</span></main>");
    const main = window.document.querySelector("main") as HTMLElement;
    const walker = window.document.createTreeWalker(main, window.NodeFilter.SHOW_ELEMENT);

    expect(walker.whatToShow).toBe(window.NodeFilter.SHOW_ELEMENT);
    expect(walker.nextNode()).toBe(main.firstChild);
    expect(walker.nextNode()).toBe(main.lastChild);
    expect(walker.nextNode()).toBeNull();

    const defaultWalker = window.document.createTreeWalker(main);
    expect(defaultWalker.whatToShow).toBe(0xffffffff);

    const rejectingWalker = window.document.createTreeWalker(main, window.NodeFilter.SHOW_ALL, {
      acceptNode: (node) =>
        node.nodeName === "P" ? window.NodeFilter.FILTER_REJECT : window.NodeFilter.FILTER_ACCEPT
    });
    expect(rejectingWalker.nextNode()).toBe(main.childNodes.item(1));

    const documentWalker = window.document.createTreeWalker(
      window.document,
      window.NodeFilter.SHOW_ELEMENT | window.NodeFilter.SHOW_COMMENT
    );
    expect(documentWalker.nextNode()).toBe(window.document.documentElement);
    expect(main.scrollIntoView()).toBeUndefined();
  });

  it("moves a NodeIterator's reference when its node is removed", () => {
    const window = new Window("<main><p>A</p><p>B</p><p>C</p></main>");
    const main = window.document.querySelector("main") as HTMLElement;
    const [first, second, third] = main.children;
    const iterator = window.document.createNodeIterator(main, window.NodeFilter.SHOW_ELEMENT);
    iterator.nextNode();
    iterator.nextNode();
    expect(iterator.nextNode()).toBe(second);

    second.remove();
    // The last node before the removed one, which is the first paragraph's text.
    expect(iterator.referenceNode).toBe(first.firstChild);
    expect(iterator.pointerBeforeReferenceNode).toBe(false);
    expect(iterator.nextNode()).toBe(third);
  });

  it("supports NodeIterator basics", () => {
    const window = new Window("<main><p>A</p><p>B</p><!--note--></main>");
    const main = window.document.querySelector("main") as HTMLElement;
    const iterator = window.document.createNodeIterator(main, window.NodeFilter.SHOW_ELEMENT);

    expect(window.NodeIterator).toBeTypeOf("function");
    expect(iterator.root).toBe(main);
    expect(iterator.nextNode()).toBe(main);
    expect(iterator.nextNode()).toBe(main.firstElementChild);
    expect(iterator.nextNode()).toBe(main.lastElementChild);
    expect(iterator.nextNode()).toBeNull();
    // The pointer is after the last node, so going back returns it first.
    expect(iterator.previousNode()).toBe(main.lastElementChild);
    expect(iterator.previousNode()).toBe(main.firstElementChild);

    const filtered = window.document.createNodeIterator(main, window.NodeFilter.SHOW_ALL, {
      acceptNode: (node) =>
        node.nodeType === window.Node.TEXT_NODE
          ? window.NodeFilter.FILTER_ACCEPT
          : window.NodeFilter.FILTER_SKIP
    });
    expect([filtered.nextNode()?.textContent, filtered.nextNode()?.textContent]).toEqual([
      "A",
      "B"
    ]);
    expect(filtered.nextNode()).toBeNull();
  });

  it("preserves non-html attribute casing", () => {
    const window = new Window();
    const svg = window.document.createElementNS("http://www.w3.org/2000/svg", "svg");
    const div = window.document.createElement("div");

    svg.setAttribute("viewBox", "0 0 16 16");
    div.setAttribute("DATA-State", "ready");

    expect(svg.getAttribute("viewBox")).toBe("0 0 16 16");
    expect(svg.outerHTML).toContain('viewBox="0 0 16 16"');
    expect(div.getAttribute("data-state")).toBe("ready");
    expect(div.outerHTML).toBe('<div data-state="ready"></div>');
  });

  it("imports nodes inserted from another document", () => {
    const window = new Window("<main></main>");
    const otherWindow = new Window("<section><p>External</p></section>");
    const main = window.document.querySelector("main") as HTMLElement;
    const external = otherWindow.document.querySelector("section") as HTMLElement;

    const inserted = main.appendChild(external);

    expect(inserted.ownerDocument).toBe(window.document);
    expect(main.innerHTML).toBe("<section><p>External</p></section>");
  });

  it("rejects documents as children without changing either document", () => {
    const window = new Window("<main><p>Kept</p></main>");
    const otherWindow = new Window("<section>External</section>");
    const { document } = window;
    const other = otherWindow.document;
    const main = document.querySelector("main") as HTMLElement;
    const kept = main.firstElementChild as HTMLElement;
    const errorFrom = (insert: () => unknown): unknown => {
      try {
        insert();
      } catch (error) {
        return error;
      }
      return null;
    };

    for (const insert of [
      () => main.appendChild(other),
      () => main.insertBefore(other, kept),
      () => main.replaceChild(other, kept),
      () => main.append("text", other),
      () => main.prepend(other),
      () => main.replaceChildren(other),
      () => kept.before(other),
      () => kept.after(other),
      () => kept.replaceWith(other),
      () => main.appendChild(document),
      () => document.createDocumentFragment().appendChild(document)
    ]) {
      const error = errorFrom(insert);
      expect(error).toBeInstanceOf(window.DOMException);
      expect((error as DOMException).name).toBe("HierarchyRequestError");
    }

    expect(main.innerHTML).toBe("<p>Kept</p>");
    expect(document.body.firstElementChild).toBe(main);
    expect(other.body.innerHTML).toBe("<section>External</section>");
    expect(other.querySelector("section")?.ownerDocument).toBe(other);
    expect(other.createElement("div").ownerDocument).toBe(other);
  });

  it("makes the window's and document's location and Location's members unforgeable", () => {
    // [LegacyUnforgeable], as in Chromium: own, non-configurable properties.
    const window = new Window({ url: "http://localhost/start" });
    for (const key of ["window", "document", "location", "top"]) {
      const descriptor = Object.getOwnPropertyDescriptor(window, key);
      expect(descriptor, key).toMatchObject({ configurable: false, enumerable: true });
      expect(typeof descriptor?.get, key).toBe("function");
    }
    expect(window.window).toBe(window);
    expect(window.top).toBe(window);
    expect(() => Object.defineProperty(window, "location", { value: {} })).toThrow(TypeError);
    expect(Reflect.deleteProperty(window, "location")).toBe(false);
    expect(Reflect.set(window, "document", null)).toBe(false);
    // [PutForwards=href]: assigning location navigates, which in native-dom changes the URL.
    (window as unknown as { location: unknown }).location = new URL("http://localhost/next");
    expect(window.location.href).toBe("http://localhost/next");
    (window as unknown as { location: unknown }).location = "#next";
    expect(window.location.hash).toBe("#next");

    const { document } = window;
    expect(Object.getOwnPropertyDescriptor(document, "location")).toMatchObject({
      configurable: false,
      enumerable: true
    });
    expect(document.location).toBe(window.location);
    expect(Reflect.deleteProperty(document, "location")).toBe(false);
    (document as unknown as { location: unknown }).location = "#from-document";
    expect(window.location.hash).toBe("#from-document");
    const created = document.implementation.createHTMLDocument();
    expect(created.location).toBeNull();
    (created as unknown as { location: unknown }).location = "/ignored";
    expect(window.location.hash).toBe("#from-document");

    const { location } = window;
    expect(Object.getOwnPropertyNames(window.Location.prototype)).toEqual(["constructor"]);
    for (const key of ["href", "origin", "protocol", "host", "hostname", "port"]) {
      expect(Object.getOwnPropertyDescriptor(location, key), key).toMatchObject({
        configurable: false,
        enumerable: true
      });
    }
    for (const key of ["pathname", "search", "hash", "assign", "replace", "reload", "toString"]) {
      expect(Object.getOwnPropertyDescriptor(location, key), key).toMatchObject({
        configurable: false,
        enumerable: true
      });
    }
    expect(Object.getOwnPropertyDescriptor(location, "assign")?.writable).toBe(false);
    expect(() => vi.spyOn(location, "reload")).toThrow(TypeError);
    expect(Object.getOwnPropertyDescriptor(location, "valueOf")).toEqual({
      value: Object.prototype.valueOf,
      writable: false,
      enumerable: false,
      configurable: false
    });
    expect(Object.getOwnPropertyDescriptor(location, Symbol.toPrimitive)).toEqual({
      value: undefined,
      writable: false,
      enumerable: false,
      configurable: false
    });
    expect(String(location)).toBe("http://localhost/next#from-document");
  });

  it("supports location and history state basics", async () => {
    const window = new Window();
    const states: unknown[] = [];
    const hashChanges: InstanceType<typeof window.HashChangeEvent>[] = [];

    window.addEventListener("popstate", (event) => {
      states.push((event as PopStateEvent).state);
    });
    window.addEventListener("hashchange", (event) => {
      hashChanges.push(event as InstanceType<typeof window.HashChangeEvent>);
    });

    window[HAPPY_DOM_API].setURL("http://localhost/base");
    expect(window.location.origin).toBe("http://localhost");
    expect(window.location.protocol).toBe("http:");
    expect(window.location.host).toBe("localhost");
    expect(window.location.pathname).toBe("/base");

    window.history.replaceState({ page: 1 }, "", "/first?tab=a#top");
    expect(window.history.length).toBe(1);
    expect(window.history.state).toEqual({ page: 1 });
    expect(window.location.href).toBe("http://localhost/first?tab=a#top");
    expect(window.location.search).toBe("?tab=a");
    expect(window.location.hash).toBe("#top");

    window.history.pushState({ page: 2 }, "", "/second");
    expect(window.history.length).toBe(2);
    expect(window.history.state).toEqual({ page: 2 });
    expect(window.location.pathname).toBe("/second");

    window.history.back();
    expect(window.history.state).toEqual({ page: 1 });
    expect(window.location.pathname).toBe("/first");
    expect(states).toEqual([{ page: 1 }]);

    // Navigation to another URL only changes the URL: the document stays, and history
    // gets no entry (happy-dom's Window does the same).
    const document = window.document;
    window.location.assign("/assigned");
    expect(window.location.href).toBe("http://localhost/assigned");
    window.location.href = "https://other.test/page?x=1";
    expect(window.location.origin).toBe("https://other.test");
    window.location.pathname = "/path";
    window.location.search = "?q=1";
    expect(window.location.href).toBe("https://other.test/path?q=1");
    // A different path with a fragment is not a fragment navigation: no hashchange.
    window.location.replace("/replaced#hash");
    expect(window.location.href).toBe("https://other.test/replaced#hash");
    (window as unknown as { location: string }).location = "http://localhost/first?tab=a#top";
    expect(window.location.href).toBe("http://localhost/first?tab=a#top");
    expect(window.document).toBe(document);
    expect(window.history.length).toBe(2);

    // A reload or a javascript: URL would need a load or script: NotSupportedError, and the
    // URL stays as it was.
    for (const navigate of [
      () => window.location.reload(),
      () => (window.location.href = "javascript:void 0"),
      () => window.location.assign("JavaScript:void 0")
    ]) {
      expect(navigate).toThrow(
        expect.objectContaining({
          name: "NotSupportedError",
          message: expect.stringContaining("migration.md#navigation")
        })
      );
    }
    expect(window.location.href).toBe("http://localhost/first?tab=a#top");
    window.history.replaceState(null, "", "/replaced");

    // A fragment navigation updates the URL and fires hashchange.
    window.location.replace("#hash");
    expect(window.location.href).toBe("http://localhost/replaced#hash");
    window.location.hash = "#next";
    expect(window.location.href).toBe("http://localhost/replaced#next");
    expect(hashChanges).toEqual([]);
    await window[HAPPY_DOM_API].waitUntilComplete();

    expect(hashChanges.map((event) => [event.oldURL, event.newURL])).toEqual([
      ["http://localhost/replaced", "http://localhost/replaced#hash"],
      ["http://localhost/replaced#hash", "http://localhost/replaced#next"]
    ]);
    expect(hashChanges[0]).toBeInstanceOf(window.HashChangeEvent);
  });

  it("provides in-memory web storage", () => {
    const window = new Window();

    expect(window.localStorage).toBeInstanceOf(window.Storage);
    expect(window.localStorage.length).toBe(0);

    window.localStorage.setItem("theme", "dark");
    window.localStorage.setItem("count", "1");

    expect(window.localStorage.getItem("theme")).toBe("dark");
    expect(window.localStorage.key(1)).toBe("count");
    expect(window.localStorage.length).toBe(2);
    const storageProperties = window.localStorage as unknown as Record<string, string>;
    expect(storageProperties.theme).toBe("dark");
    expect(Object.keys(window.localStorage)).toEqual(["theme", "count"]);

    storageProperties.count = "2";
    storageProperties.mode = "compact";
    expect(window.localStorage.getItem("count")).toBe("2");
    expect(window.localStorage.getItem("mode")).toBe("compact");
    expect(window.localStorage.length).toBe(3);
    storageProperties.length = "ignored";
    expect(window.localStorage.length).toBe(3);

    window.localStorage.removeItem("theme");
    expect(window.localStorage.getItem("theme")).toBeNull();
    expect(storageProperties.theme).toBeUndefined();

    window.localStorage.clear();
    expect(window.localStorage.length).toBe(0);
  });

  it("supports basic document ranges", () => {
    const window = new Window("<section><p>A</p><p>B</p></section>");
    const section = window.document.querySelector("section") as HTMLElement;
    const first = section.firstChild as HTMLElement;
    const range = window.document.createRange();

    range.selectNodeContents(section);

    expect(range.startContainer).toBe(section);
    expect(range.startOffset).toBe(0);
    expect(range.endContainer).toBe(section);
    expect(range.endOffset).toBe(2);
    expect(range.collapsed).toBe(false);
    expect(range.commonAncestorContainer).toBe(section);
    expect(String(range)).toBe("AB");
    expect([...range.cloneContents().childNodes].map((node) => node.nodeName)).toEqual(["P", "P"]);

    const fragment = range.createContextualFragment("<em>C</em>text");
    expect([...fragment.childNodes].map((node) => `${node.nodeName}:${node.textContent}`)).toEqual([
      "EM:C",
      "#text:text"
    ]);

    range.selectNode(first);
    expect(range.startContainer).toBe(section);
    expect(range.endOffset).toBe(1);
    range.collapse(true);
    expect(range.collapsed).toBe(true);
  });
});

describe("file inputs and DataTransfer", () => {
  // Checked against Chromium.
  it("assign a DataTransfer's files to a file input", () => {
    const window = new Window();
    const { document } = window;
    const transfer = new window.DataTransfer();
    transfer.items.add(new window.File(["x"], "a.txt"));
    expect(transfer.items[0].webkitGetAsEntry()).toBe(null);
    expect(transfer.files).toBe(transfer.files);
    const text = document.createElement("input") as unknown as { files: unknown };
    expect(text.files).toBe(null);
    const input = document.createElement("input") as unknown as {
      type: string;
      files: unknown;
      value: string;
    };
    input.type = "file";
    input.files = transfer.files;
    expect(input.files).toBe(transfer.files);
    expect(input.value).toBe("C:\\fakepath\\a.txt");
    input.files = null;
    expect(input.files).toBe(transfer.files);
    expect(() => (input.files = [1])).toThrow(TypeError);
  });
});
