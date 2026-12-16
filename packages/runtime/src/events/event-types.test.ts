import { expect, it } from "vite-plus/test";
import { Window } from "../index.js";

it("reports each event interface through Object.prototype.toString", () => {
  const window = new Window();
  const windowRecord = window as unknown as Record<string, new (type: string) => Event>;
  for (const name of [
    "Event",
    "CustomEvent",
    "UIEvent",
    "MouseEvent",
    "PointerEvent",
    "KeyboardEvent",
    "FocusEvent",
    "InputEvent",
    "MessageEvent",
    "ClipboardEvent",
    "TouchEvent"
  ]) {
    const event = new windowRecord[name]("custom");
    expect(Object.prototype.toString.call(event)).toBe(`[object ${name}]`);
    expect(
      Object.prototype.propertyIsEnumerable.call(windowRecord[name].prototype, Symbol.toStringTag)
    ).toBe(false);
  }
});

it("exposes specialized event constructors", () => {
  const window = new Window();
  const target = new window.EventTarget();
  const beforeInput = new window.BeforeInputEvent("beforeinput", {
    data: "a",
    inputType: "insertText"
  });
  const mutation = new window.MutationEvent("DOMAttrModified", {
    attrChange: window.MutationEvent.MODIFICATION,
    attrName: "class",
    newValue: "active",
    prevValue: "",
    relatedNode: target
  });
  const text = new window.TextEvent("textInput", { data: "hello", view: window });
  const time = new window.TimeEvent("beginEvent", { detail: 2, view: window });
  const track = { kind: "captions" };
  const trackEvent = new window.TrackEvent("addtrack", { track });
  const webgl = new window.WebGLContextEvent("webglcontextlost", {
    statusMessage: "lost"
  });

  expect(beforeInput).toBeInstanceOf(window.InputEvent);
  expect(beforeInput.data).toBe("a");
  expect(beforeInput.inputType).toBe("insertText");
  expect(mutation.relatedNode).toBe(target);
  expect(mutation.attrChange).toBe(window.MutationEvent.MODIFICATION);
  expect(text.data).toBe("hello");
  expect(time.detail).toBe(2);
  expect(trackEvent.track).toBe(track);
  expect(webgl.statusMessage).toBe("lost");
  expect(window.document.createEvent("TextEvent")).toBeInstanceOf(window.TextEvent);
  expect(() => window.document.createEvent("WebGLContextEvent")).toThrow("is not supported");
});

it("accepts Chromium's createEvent interface names", () => {
  const window = new Window();
  const create = (name: string) => window.document.createEvent(name);

  expect(create("KeyboardEvents")).toBeInstanceOf(window.KeyboardEvent);
  expect(create("TransitionEvent")).toBeInstanceOf(window.TransitionEvent);
  expect(create("DeviceMotionEvent")).toBeInstanceOf(window.DeviceMotionEvent);
  expect(create("DeviceOrientationEvent")).toBeInstanceOf(window.DeviceOrientationEvent);
  expect(create("transitionevent").type).toBe("");
  expect(() => create("TransitionEvents")).toThrow("is not supported");
});

it("creates legacy events", () => {
  const window = new Window();
  const event = window.document.createEvent("Event");
  const compositionEvent = window.document.createEvent("CompositionEvent");
  const customEvent = window.document.createEvent("CustomEvent") as any;
  const dragEvent = window.document.createEvent("DragEvent");
  const hashChangeEvent = window.document.createEvent("HashChangeEvent");
  const messageEvent = window.document.createEvent("MessageEvent") as any;
  const detail = { id: 1 };

  // As in the DOM standard and Chromium, the event is not initialized until initEvent().
  expect(() => window.document.dispatchEvent(event)).toThrow("has not been initialized");
  event.initEvent("click", true, true);
  customEvent.initCustomEvent("save", true, true, detail);
  messageEvent.initMessageEvent("message", true, true, "data", "https://example.test", "1");

  expect(event).toBeInstanceOf(window.Event);
  expect(event.type).toBe("click");
  expect(event.bubbles).toBe(true);
  expect(event.cancelable).toBe(true);
  expect(window.document.dispatchEvent(event)).toBe(true);
  expect(compositionEvent).toBeInstanceOf(window.CompositionEvent);
  expect((compositionEvent as InstanceType<typeof window.CompositionEvent>).data).toBe("");
  expect(customEvent).toBeInstanceOf(window.CustomEvent);
  expect(customEvent.type).toBe("save");
  expect(customEvent.detail).toBe(detail);
  expect(dragEvent).toBeInstanceOf(window.DragEvent);
  expect((dragEvent as InstanceType<typeof window.DragEvent>).dataTransfer).toBeNull();
  expect(hashChangeEvent).toBeInstanceOf(window.HashChangeEvent);
  expect((hashChangeEvent as InstanceType<typeof window.HashChangeEvent>).oldURL).toBe("");
  expect((hashChangeEvent as InstanceType<typeof window.HashChangeEvent>).newURL).toBe("");
  expect(messageEvent).toBeInstanceOf(window.MessageEvent);
  expect(messageEvent.type).toBe("message");
  expect(messageEvent.data).toBe("data");
  expect(messageEvent.origin).toBe("https://example.test");
  expect(messageEvent.lastEventId).toBe("1");
  // Interfaces outside Chromium's createEvent table are only constructible.
  for (const name of ["AnimationEvent", "CloseEvent", "ErrorEvent", "WheelEvent"]) {
    expect(() => window.document.createEvent(name)).toThrow("is not supported");
  }
});

it("supports common event constructors", () => {
  const window = new Window();
  const input = window.document.createElement("input");
  const button = window.document.createElement("button");
  const animation = new window.AnimationEvent("animationend", {
    animationName: "fade",
    elapsedTime: 1.5,
    pseudoElement: "::before"
  });
  const close = new window.CloseEvent("close", {
    code: 1000,
    reason: "done",
    wasClean: true
  });
  const composition = new window.CompositionEvent("compositionupdate", {
    data: "ime",
    detail: 3,
    view: window
  });
  const dragData = new window.DataTransfer();
  const drag = new window.DragEvent("drag", {
    dataTransfer: dragData,
    clientX: 10
  });
  const message = new window.MessageEvent("message", {
    data: { ok: true },
    lastEventId: "last",
    origin: "https://example.test",
    source: window
  });
  const error = new window.ErrorEvent("error", {
    colno: 2,
    error: new Error("boom"),
    filename: "app.js",
    lineno: 1,
    message: "boom"
  });
  const hashChange = new window.HashChangeEvent("hashchange", {
    newURL: "https://example.test/#new",
    oldURL: "https://example.test/#old"
  });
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
  const transition = new window.TransitionEvent("transitionend", {
    elapsedTime: 0.25,
    propertyName: "opacity",
    pseudoElement: "::after"
  });
  const ui = new window.UIEvent("scroll", { bubbles: true, detail: 7, view: window });
  const wheel = new window.WheelEvent("wheel", {
    deltaMode: window.WheelEvent.DOM_DELTA_LINE,
    deltaX: 1,
    deltaY: 2,
    deltaZ: 3
  });
  const calls: string[] = [];

  input.addEventListener("keydown", (event) => {
    calls.push(`${event.type}:${event instanceof window.KeyboardEvent}`);
  });
  input.dispatchEvent(keyboard);

  expect(ui.detail).toBe(7);
  expect(ui.view).toBe(window);
  expect(close).toBeInstanceOf(window.Event);
  expect(animation).toBeInstanceOf(window.Event);
  expect(animation.animationName).toBe("fade");
  expect(animation.elapsedTime).toBe(1.5);
  expect(animation.pseudoElement).toBe("::before");
  expect(close.code).toBe(1000);
  expect(close.reason).toBe("done");
  expect(close.wasClean).toBe(true);
  expect(composition).toBeInstanceOf(window.UIEvent);
  expect(composition.data).toBe("ime");
  expect(composition.detail).toBe(3);
  expect(composition.view).toBe(window);
  expect(drag).toBeInstanceOf(window.MouseEvent);
  expect(drag.dataTransfer).toBe(dragData);
  expect(drag.clientX).toBe(10);
  expect(message).toBeInstanceOf(window.Event);
  expect(message.data).toEqual({ ok: true });
  expect(message.origin).toBe("https://example.test");
  expect(message.lastEventId).toBe("last");
  expect(message.source).toBe(window);
  expect(message.ports).toEqual([]);
  expect(error).toBeInstanceOf(window.Event);
  expect(error.message).toBe("boom");
  expect(error.filename).toBe("app.js");
  expect(error.lineno).toBe(1);
  expect(error.colno).toBe(2);
  expect((error.error as Error).message).toBe("boom");
  expect(hashChange).toBeInstanceOf(window.Event);
  expect(hashChange.oldURL).toBe("https://example.test/#old");
  expect(hashChange.newURL).toBe("https://example.test/#new");
  expect(wheel).toBeInstanceOf(window.MouseEvent);
  expect(wheel.deltaMode).toBe(window.WheelEvent.DOM_DELTA_LINE);
  expect(wheel.deltaX).toBe(1);
  expect(wheel.deltaY).toBe(2);
  expect(wheel.deltaZ).toBe(3);
  expect(wheel.DOM_DELTA_PAGE).toBe(2);
  expect(keyboard.key).toBe("A");
  expect(keyboard.code).toBe("KeyA");
  expect(keyboard.location).toBe(1);
  expect(keyboard.repeat).toBe(true);
  expect(keyboard.isComposing).toBe(true);
  expect(keyboard.keyCode).toBe(0);
  expect(keyboard.which).toBe(0);
  expect(keyboard.getModifierState("Control")).toBe(true);
  expect(keyboard.getModifierState("Shift")).toBe(true);
  // Key names are case-sensitive, as in Chromium.
  expect(keyboard.getModifierState("control")).toBe(false);
  expect(keyboard.getModifierState("AltGraph")).toBe(false);
  expect(keyboard.getModifierState("Alt")).toBe(false);
  expect(() => (keyboard.getModifierState as () => boolean)()).toThrow(TypeError);
  expect(inputEvent.data).toBe("x");
  expect(inputEvent.inputType).toBe("insertText");
  expect(inputEvent.dataTransfer).toBeNull();
  expect(inputEvent.isComposing).toBe(true);
  expect(focus.relatedTarget).toBe(button);
  expect(submit.submitter).toBe(button);
  expect(transition).toBeInstanceOf(window.Event);
  expect(transition.propertyName).toBe("opacity");
  expect(transition.elapsedTime).toBe(0.25);
  expect(transition.pseudoElement).toBe("::after");
  expect(calls).toEqual(["keydown:true"]);
});

it("accepts only a window or a MessagePort as a MessageEvent's source (Chromium)", () => {
  const window = new Window() as any;
  const { port1 } = new MessageChannel();
  const thrown = (create: () => unknown): string | null => {
    try {
      create();
      return null;
    } catch (error) {
      return (error as Error).constructor.name;
    }
  };
  expect([
    thrown(() => new window.MessageEvent("message", { source: {} })),
    thrown(() => new window.MessageEvent("message", { source: window.document.body })),
    thrown(() => new window.MessageEvent("message", { ports: [{}] })),
    thrown(() => new window.MessageEvent("message", { ports: null })),
    thrown(() => new window.MessageEvent("x").initMessageEvent("m", false, false, null, "", "", {}))
  ]).toEqual(["TypeError", "TypeError", "TypeError", "TypeError", "TypeError"]);
  // A failed initMessageEvent() leaves the event as it was.
  const initialized = new window.MessageEvent("x", { data: 1 });
  expect(thrown(() => initialized.initMessageEvent("m", true, false, 2, "", "", null, [{}]))).toBe(
    "TypeError"
  );
  expect([initialized.type, initialized.bubbles, initialized.data]).toEqual(["x", false, 1]);
  const withPort = new window.MessageEvent("message", { source: port1, ports: [port1] });
  expect([withPort.source, withPort.ports]).toEqual([port1, [port1]]);
  expect(new window.MessageEvent("message", { source: undefined }).source).toBeNull();
  expect(new window.MessageEvent("message", { source: window }).source).toBe(window);
  port1.close();
  window.close();
});
