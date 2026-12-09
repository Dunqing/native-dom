import { expect, it } from "vite-plus/test";
import { Window } from "../index.js";

it("exposes touch interfaces without ontouch* handlers, as desktop Chromium does", () => {
  const window = new Window();
  const element = window.document.createElement("div");
  let calls = 0;

  for (const target of [window, window.document, element]) {
    for (const type of ["touchstart", "touchend", "touchmove", "touchcancel"]) {
      expect(`on${type}` in target).toBe(false);
    }
  }
  element.setAttribute("ontouchstart", "this.dataset.ran = '1'");
  element.addEventListener("touchstart", () => calls++);
  element.dispatchEvent(new window.TouchEvent("touchstart"));
  expect(calls).toBe(1);
  expect(element.dataset.ran).toBeUndefined();
  expect(window.navigator.maxTouchPoints).toBe(0);
  for (const name of ["TouchEvent", "touchevent", "TOUCHEVENT"]) {
    expect(() => window.document.createEvent(name)).toThrow("is not supported");
  }
});

it("reads modifiers, coalesced events and the real clock as Chromium does", () => {
  const window = new Window();
  const mouse = new window.MouseEvent("mousedown", { ctrlKey: true, modifierCapsLock: true });
  expect(mouse.getModifierState("Control")).toBe(true);
  expect(mouse.getModifierState("CapsLock")).toBe(true);
  expect(mouse.getModifierState("NumLock")).toBe(false);
  expect(new window.PointerEvent("pointermove").getCoalescedEvents()).toEqual([]);
  expect(new window.PointerEvent("pointermove").getPredictedEvents()).toEqual([]);
  expect(window.document.body.attributes.constructor).toBe(window.NamedNodeMap);

  // Fake timers replace performance.now(); event time stamps keep the real clock.
  const now = performance.now;
  performance.now = () => 0;
  try {
    expect(new window.Event("x").timeStamp).toBeGreaterThan(0);
  } finally {
    performance.now = now;
  }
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
  dataTransfer.dropEffect = "copy";
  dataTransfer.effectAllowed = "copyMove";
  dataTransfer.dropEffect = "bad";
  dataTransfer.effectAllowed = "bad";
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
  expect(clipboard.clipboardData?.dropEffect).toBe("copy");
  expect(clipboard.clipboardData?.effectAllowed).toBe("copyMove");
  expect(clipboard.clipboardData?.types).toEqual(["text/plain", "text/uri-list", "Files"]);
  expect(clipboard.clipboardData?.files).toHaveLength(1);
  expect(clipboard.clipboardData?.items[0].getAsFile()).toBeNull();
  expect(clipboard.clipboardData?.items[0].kind).toBe("string");
  expect(dataTransfer.items.item(0)).toBe(dataTransfer.items[0]);
  expect(dataTransfer.items.item(-1)).toBeNull();
  expect(() => dataTransfer.items.add("duplicate", "text/plain")).toThrow(/same type/);
  dataTransfer.items.remove(-1);
  expect(dataTransfer.items.length).toBe(3);
  dataTransfer.items.remove(100);
  expect(dataTransfer.items.length).toBe(3);
  dataTransfer.items.remove(0);
  expect(dataTransfer.getData("text/plain")).toBe("");
  expect(dataTransfer.files).toHaveLength(1);
  dataTransfer.clearData();
  expect(dataTransfer.files).toHaveLength(1);
  // No DOM API reads the drag image, so it does nothing beyond Chromium's argument checks.
  expect(dataTransfer.setDragImage(button, 0, 0)).toBeUndefined();
  const setDragImage = dataTransfer.setDragImage as (...args: unknown[]) => void;
  expect(() => setDragImage.call(dataTransfer)).toThrow(
    new TypeError(
      "Failed to execute 'setDragImage' on 'DataTransfer': 3 arguments required, but only 0 present."
    )
  );
  expect(() => setDragImage.call(dataTransfer, {}, 0, 0)).toThrow(
    new TypeError(
      "Failed to execute 'setDragImage' on 'DataTransfer': parameter 1 is not of type 'Element'."
    )
  );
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
  // TouchLists, as in Chromium: item() and indices.
  expect([...event.touches]).toEqual([touch]);
  expect([...event.targetTouches]).toEqual([touch]);
  expect(event.changedTouches.item(0)).toBe(touch);
  expect(event.touches[0]).toBe(touch);
  expect(event.touches.item(1)).toBeNull();
  expect(Object.prototype.toString.call(event.touches)).toBe("[object TouchList]");
  expect(new window.TouchEvent("touchstart").touches.length).toBe(0);
});

it("reads movementX and movementY from the init dictionary as WebIDL longs, as Chromium does", () => {
  const window = new Window();
  const pointer = new window.PointerEvent("pointermove", { movementX: 5, movementY: -3 });
  expect([pointer.movementX, pointer.movementY]).toEqual([5, -3]);
  const mouse = new window.MouseEvent("mousemove", { movementX: 1.7, movementY: -2.5 });
  expect([mouse.movementX, mouse.movementY]).toEqual([1, -2]);
  expect(new window.MouseEvent("mousemove", { movementX: Number.NaN }).movementX).toBe(0);
  expect(new window.WheelEvent("wheel").movementY).toBe(0);
});

it("computes toElement and fromElement as Chromium does, and leaves them null on a PointerEvent", () => {
  const window = new Window();
  const target = window.document.createElement("div");
  const related = window.document.createElement("span");
  window.document.body.append(target, related);
  const read = (event: InstanceType<typeof window.MouseEvent>) => {
    target.dispatchEvent(event);
    return [event.toElement, event.fromElement];
  };

  for (const type of ["mouseout", "mouseleave"]) {
    expect(read(new window.MouseEvent(type, { relatedTarget: related }))).toEqual([
      related,
      target
    ]);
    expect(read(new window.MouseEvent(type))).toEqual([null, target]);
  }
  for (const type of ["mouseover", "mouseenter", "click", "pointerout"]) {
    expect(read(new window.MouseEvent(type, { relatedTarget: related }))).toEqual([
      target,
      related
    ]);
  }
  expect(read(new window.WheelEvent("mouseleave"))).toEqual([null, target]);
  // Each is null unless it is a node.
  const onWindow = new window.MouseEvent("mouseover", { relatedTarget: window });
  window.dispatchEvent(onWindow);
  expect([onWindow.toElement, onWindow.fromElement]).toEqual([null, null]);
  // React's enter/leave plugin falls back to toElement when a pointerout has no relatedTarget,
  // as Testing Library's fireEvent.pointerLeave dispatches it; a target there cancels the leave.
  for (const type of ["pointerout", "pointerover", "mouseout"]) {
    expect(read(new window.PointerEvent(type, { relatedTarget: related }))).toEqual([null, null]);
    expect(read(new window.PointerEvent(type))).toEqual([null, null]);
  }
});
