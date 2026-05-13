import { describe, expect, it } from "vite-plus/test";
import {
  CSSMediaRule,
  CSSStyleRule,
  Comment,
  DocumentType,
  DocumentFragment,
  Event as NativeEvent,
  HTMLButtonElement,
  HTMLCanvasElement,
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
  PopStateEvent,
  ShadowRoot,
  Text,
  Window,
  getRuntimeStats,
  resetRuntimeStats
} from "./index.js";

describe("runtime events", () => {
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

  it("supports event phases, listener options, and composed paths", () => {
    const window = new Window();
    const parent = window.document.createElement("section");
    const button = window.document.createElement("button");
    const calls: string[] = [];

    window.document.body.appendChild(parent);
    parent.appendChild(button);

    parent.addEventListener(
      "activate",
      (event) => {
        calls.push(`parent-capture:${event.eventPhase}:${event.currentTarget === parent}`);
      },
      true
    );
    parent.addEventListener("activate", (event) => {
      calls.push(`parent-bubble:${event.eventPhase}:${event.currentTarget === parent}`);
    });
    button.addEventListener(
      "activate",
      (event) => {
        calls.push(`button-capture:${event.eventPhase}:${event.currentTarget === button}`);
      },
      { capture: true }
    );
    button.addEventListener("activate", {
      handleEvent(event) {
        calls.push(`button-object:${event.eventPhase}:${event.currentTarget === button}`);
      }
    });
    button.addEventListener(
      "activate",
      (event) => {
        calls.push(`button-once:${event.eventPhase}`);
        event.preventDefault();
      },
      { once: true }
    );

    const event = new window.CustomEvent("activate", {
      bubbles: true,
      cancelable: true,
      composed: true,
      detail: { id: "save" }
    });

    expect(button.dispatchEvent(event)).toBe(false);
    button.dispatchEvent(new window.CustomEvent("activate", { bubbles: true }));

    expect(event.defaultPrevented).toBe(true);
    expect(event.detail).toEqual({ id: "save" });
    expect(event.eventPhase).toBe(window.Event.NONE);
    expect(event.currentTarget).toBeNull();
    expect(
      event
        .composedPath()
        .map((target) => (target instanceof window.Node ? target.nodeName : "window"))
    ).toEqual(["BUTTON", "SECTION", "BODY", "HTML", "#document", "window"]);
    expect(calls).toEqual([
      "parent-capture:1:true",
      "button-capture:1:true",
      "button-object:2:true",
      "button-once:2",
      "parent-bubble:3:true",
      "parent-capture:1:true",
      "button-capture:1:true",
      "button-object:2:true",
      "parent-bubble:3:true"
    ]);
  });

  it("supports legacy event state, listener snapshots, and attachEvent aliases", () => {
    const window = new Window();
    const target = new window.EventTarget();
    const event = new window.Event("click", { bubbles: true, cancelable: true });
    const eventState = event as unknown as Record<symbol, boolean>;
    const calls: string[] = [];
    const listenerOne = (received: NativeEvent): void => {
      calls.push(`one:${received.cancelBubble}`);
      target.removeEventListener("click", listenerTwo);
      received.stopPropagation();
    };
    const listenerTwo = (received: NativeEvent): void => {
      calls.push(`two:${received.cancelBubble}`);
    };
    const legacy = (): void => {
      calls.push("legacy");
    };

    expect(event.cancelBubble).toBe(false);
    event.stopImmediatePropagation();
    expect(event.cancelBubble).toBe(true);
    expect(eventState[Symbol.for("immediatePropagationStopped")]).toBe(true);
    event.initEvent("click", true, true);
    expect(event.cancelBubble).toBe(false);
    expect(eventState[Symbol.for("propagationStopped")]).toBe(false);

    target.addEventListener("click", listenerOne);
    target.addEventListener("click", listenerTwo);
    target.attachEvent("onclick", legacy);
    expect(target.dispatchEvent(event)).toBe(true);
    expect(eventState[Symbol.for("dispatching")]).toBe(false);
    expect(calls).toEqual(["one:false", "two:true", "legacy"]);

    target.detachEvent("onclick", legacy);
    target.dispatchEvent(new window.Event("click"));
    expect(calls).toEqual(["one:false", "two:true", "legacy", "one:false"]);

    (target as unknown as { onclick: () => void }).onclick = () => calls.push("property");
    target.dispatchEvent(new window.Event("click"));
    expect(calls).toEqual(["one:false", "two:true", "legacy", "one:false", "one:false"]);

    (target as unknown as Record<symbol, () => void>)[Symbol.for("destroy")]();
    target.dispatchEvent(new window.Event("click"));
    expect(calls).toEqual(["one:false", "two:true", "legacy", "one:false", "one:false"]);
  });

  it("builds composed paths through shadow roots only for composed events", () => {
    const window = new Window();
    const parent = window.document.createElement("article");
    const host = window.document.createElement("section");
    const root = host.attachShadow({ mode: "open" });
    const wrapper = window.document.createElement("div");
    const leaf = window.document.createElement("span");
    const seen: string[][] = [];

    wrapper.appendChild(leaf);
    root.appendChild(wrapper);
    parent.appendChild(host);
    window.document.body.appendChild(parent);

    parent.addEventListener("click", (event) => {
      seen.push(
        event
          .composedPath()
          .map((target) => (target instanceof window.Node ? target.nodeName : "window"))
      );
    });
    root.addEventListener("focus", (event) => {
      seen.push(
        event
          .composedPath()
          .map((target) => (target instanceof window.Node ? target.nodeName : "window"))
      );
    });

    leaf.dispatchEvent(new window.Event("click", { bubbles: true, composed: true }));
    leaf.dispatchEvent(new window.Event("focus", { bubbles: true }));

    expect(seen).toEqual([
      [
        "SPAN",
        "DIV",
        "#document-fragment",
        "SECTION",
        "ARTICLE",
        "BODY",
        "HTML",
        "#document",
        "window"
      ],
      ["SPAN", "DIV", "#document-fragment"]
    ]);
  });

  it("creates legacy events", () => {
    const window = new Window();
    const event = window.document.createEvent("Event");
    const customEvent = window.document.createEvent("CustomEvent") as any;
    const detail = { id: 1 };

    event.initEvent("click", true, true);
    customEvent.initCustomEvent("save", true, true, detail);

    expect(event).toBeInstanceOf(window.Event);
    expect(event.type).toBe("click");
    expect(event.bubbles).toBe(true);
    expect(event.cancelable).toBe(true);
    expect(customEvent).toBeInstanceOf(window.CustomEvent);
    expect(customEvent.type).toBe("save");
    expect(customEvent.detail).toBe(detail);
  });

  it("continues bubbling after a listener redefines currentTarget", () => {
    const window = new Window("<button>Save</button>");
    const button = window.document.querySelector("button") as HTMLElement;
    const calls: string[] = [];

    window.document.addEventListener("click", (event) => {
      calls.push("document");
      Object.defineProperty(event, "currentTarget", {
        configurable: true,
        get() {
          return window.document;
        }
      });
    });
    window.addEventListener("click", () => calls.push("window"));

    expect(() => button.click()).not.toThrow();
    expect(calls).toEqual(["document", "window"]);
  });

  it("supports stopImmediatePropagation and mouse event coordinates", () => {
    const window = new Window();
    const button = window.document.createElement("button");
    const calls: string[] = [];

    button.addEventListener("click", (event) => {
      calls.push(`${event.eventPhase}:${(event as typeof event & { clientX: number }).clientX}`);
      event.stopImmediatePropagation();
    });
    button.addEventListener("click", () => {
      calls.push("skipped");
    });

    const event = new window.MouseEvent("click", {
      bubbles: true,
      button: 1,
      clientX: 12,
      clientY: 34
    });

    expect(button.dispatchEvent(event)).toBe(true);
    expect(event.button).toBe(1);
    expect(event.clientY).toBe(34);
    expect(calls).toEqual(["2:12"]);
  });

  it("evaluates attribute event handlers against the DOM window", () => {
    const window = new Window();
    const button = window.document.createElement("button");
    const state = window as Window & { clicked?: boolean; skipped?: boolean };

    button.setAttribute("onclick", "clicked = event.type === 'click'");
    button.dispatchEvent(new window.Event("click"));
    expect(state.clicked).toBe(true);

    button.addEventListener("click", (event) => event.stopImmediatePropagation());
    button.setAttribute("onclick", "skipped = true");
    button.dispatchEvent(new window.Event("click"));
    expect(state.skipped).toBeUndefined();
  });

  it("reports sync and async listener errors to window error events", async () => {
    const window = new Window();
    const button = window.document.createElement("button");
    const errors: unknown[] = [];

    window.addEventListener("error", (event) => {
      errors.push((event as typeof event & { error?: unknown }).error);
    });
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

    expect(errors.map((error) => (error as Error).message)).toEqual(["sync", "async"]);
    expect(window.happyDOM.virtualConsolePrinter.readAsString()).toContain("Error: sync");
  });

  it("reports timer and microtask callback errors to window error events", async () => {
    const window = new Window();
    const errors: unknown[] = [];

    window.addEventListener("error", (event) => {
      errors.push((event as typeof event & { error?: unknown }).error);
    });
    window.setTimeout(() => {
      throw new window.Error("timer");
    });
    window.queueMicrotask(async () => {
      await Promise.resolve();
      throw new window.Error("microtask");
    });

    await new Promise((resolve) => setTimeout(resolve, 20));

    expect(errors.map((error) => (error as Error).message).sort()).toEqual([
      "microtask",
      "timer"
    ]);
    expect(window.happyDOM.virtualConsolePrinter.readAsString()).toContain("Error: timer");
  });

  it("does not run queued microtasks after the window closes", async () => {
    const window = new Window();
    let called = false;

    window.queueMicrotask(() => {
      called = true;
    });
    window.close();
    await Promise.resolve();

    expect(called).toBe(false);
  });

  it("supports common event constructors", () => {
    const window = new Window();
    const input = window.document.createElement("input");
    const button = window.document.createElement("button");
    const keyboard = new window.KeyboardEvent("keydown", {
      bubbles: true,
      cancelable: true,
      key: "A",
      code: "KeyA",
      location: 1,
      repeat: true,
      isComposing: true,
      ctrlKey: true,
      shiftKey: true
    });
    const inputEvent = new window.InputEvent("input", {
      bubbles: true,
      data: "x",
      inputType: "insertText",
      isComposing: true
    });
    const focus = new window.FocusEvent("focusin", { bubbles: true, relatedTarget: button });
    const submit = new window.SubmitEvent("submit", {
      bubbles: true,
      cancelable: true,
      submitter: button
    });
    const ui = new window.UIEvent("scroll", { bubbles: true, detail: 7, view: window });
    const calls: string[] = [];

    input.addEventListener("keydown", (event) => {
      calls.push(`${event.type}:${event instanceof window.KeyboardEvent}`);
    });
    input.dispatchEvent(keyboard);

    expect(ui.detail).toBe(7);
    expect(ui.view).toBe(window);
    expect(keyboard.key).toBe("A");
    expect(keyboard.code).toBe("KeyA");
    expect(keyboard.location).toBe(1);
    expect(keyboard.repeat).toBe(true);
    expect(keyboard.isComposing).toBe(true);
    expect(keyboard.keyCode).toBe(0);
    expect(keyboard.which).toBe(0);
    expect(keyboard.getModifierState("Control")).toBe(true);
    expect(keyboard.getModifierState("Shift")).toBe(true);
    expect(keyboard.getModifierState("control")).toBe(true);
    expect(keyboard.getModifierState("AltGraph")).toBe(false);
    expect(keyboard.getModifierState("Alt")).toBe(false);
    expect(() => (keyboard.getModifierState as () => boolean)()).toThrow(TypeError);
    expect(inputEvent.data).toBe("x");
    expect(inputEvent.inputType).toBe("insertText");
    expect(inputEvent.dataTransfer).toBeNull();
    expect(inputEvent.isComposing).toBe(true);
    expect(focus.relatedTarget).toBe(button);
    expect(submit.submitter).toBe(button);
    expect(calls).toEqual(["keydown:true"]);
  });

  it("supports pointer and clipboard events", () => {
    const window = new Window();
    const button = window.document.createElement("button");
    const dataTransfer = new window.DataTransfer();
    const pointer = new window.PointerEvent("pointerdown", {
      button: 1,
      buttons: 2,
      clientX: 11,
      clientY: 12,
      height: 3,
      isPrimary: true,
      pointerId: 7,
      pointerType: "pen",
      pressure: 0.5,
      tangentialPressure: 0.25,
      tiltX: 10,
      tiltY: -10,
      twist: 45,
      width: 2
    });

    dataTransfer.setData("text/plain", "hello");
    dataTransfer.setData("text", "plain");
    dataTransfer.setData("url", "https://example.test/");
    dataTransfer.items.add(new window.File(["file"], "a.txt", { type: "text/plain" }));
    const clipboard = new window.ClipboardEvent("copy", {
      bubbles: true,
      clipboardData: dataTransfer
    });

    expect(pointer).toBeInstanceOf(window.MouseEvent);
    expect(pointer.pointerId).toBe(7);
    expect(pointer.pointerType).toBe("pen");
    expect(pointer.pressure).toBe(0.5);
    expect(pointer.tangentialPressure).toBe(0.25);
    expect(pointer.width).toBe(2);
    expect(pointer.height).toBe(3);
    expect(pointer.tiltX).toBe(10);
    expect(pointer.tiltY).toBe(-10);
    expect(pointer.twist).toBe(45);
    expect(pointer.isPrimary).toBe(true);
    expect(pointer.clientX).toBe(11);
    expect(clipboard).toBeInstanceOf(window.Event);
    expect(clipboard.clipboardData?.getData("text/plain")).toBe("plain");
    expect(clipboard.clipboardData?.getData("TEXT")).toBe("plain");
    expect(clipboard.clipboardData?.getData("URL")).toBe("https://example.test/");
    expect(clipboard.clipboardData?.types).toEqual(["text/plain", "text/uri-list"]);
    expect(clipboard.clipboardData?.files).toHaveLength(1);
    expect(clipboard.clipboardData?.items[0].getAsFile()).toBeNull();
    expect(clipboard.clipboardData?.items[0].kind).toBe("string");
    expect(() => dataTransfer.setDragImage(button, 0, 0)).toThrow("Not implemented.");
    expect(new window.ClipboardEvent("copy").clipboardData).toBeNull();
  });

  it("supports touch events", () => {
    const window = new Window();
    const target = window.document.createElement("button");
    const touch = new window.Touch({
      clientX: 11,
      clientY: 12,
      force: 0.5,
      identifier: 7,
      pageX: 13,
      pageY: 14,
      radiusX: 2,
      radiusY: 3,
      rotationAngle: 45,
      screenX: 15,
      screenY: 16,
      target
    });
    const event = new window.TouchEvent("touchstart", {
      altKey: true,
      changedTouches: [touch],
      ctrlKey: true,
      metaKey: true,
      shiftKey: true,
      targetTouches: [touch],
      touches: [touch]
    });
    const legacy = window.document.createEvent("TouchEvent");

    expect(touch.identifier).toBe(7);
    expect(touch.target).toBe(target);
    expect(touch.clientX).toBe(11);
    expect(touch.radiusY).toBe(3);
    expect(touch.rotationAngle).toBe(45);
    expect(event).toBeInstanceOf(window.UIEvent);
    expect(event.altKey).toBe(true);
    expect(event.ctrlKey).toBe(true);
    expect(event.metaKey).toBe(true);
    expect(event.shiftKey).toBe(true);
    expect(event.touches).toEqual([touch]);
    expect(event.targetTouches).toEqual([touch]);
    expect(event.changedTouches).toEqual([touch]);
    expect(legacy).toBeInstanceOf(window.TouchEvent);
    expect(new window.TouchEvent("touchstart").touches).toEqual([]);
  });
});
