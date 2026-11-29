import { describe, expect, it } from "vite-plus/test";
import {
  compareWithHappyDom,
  compareWithHappyDomAsync,
  createHappyWindow,
  createNativeWindow,
  type WindowLike
} from "./happy-dom-compat-helpers.js";

describe("happy-dom selected event compatibility", () => {
  it("matches basic click bubbling", () => {
    compareWithHappyDom((window) => {
      const parent = window.document.createElement("section");
      const button = window.document.createElement("button");
      const calls: string[] = [];

      button.addEventListener("click", (event: any) => {
        calls.push(`button:${event.target === button}:${event.currentTarget === button}`);
      });
      parent.addEventListener("click", (event: any) => {
        calls.push(`parent:${event.target === button}:${event.currentTarget === parent}`);
      });

      parent.appendChild(button);
      window.document.body.appendChild(parent);
      button.click();

      return calls;
    });
  });

  it("matches event phases, listener options, and composed paths", () => {
    compareWithHappyDom((window) => {
      const parent = window.document.createElement("section");
      const button = window.document.createElement("button");
      const calls: string[] = [];

      window.document.body.appendChild(parent);
      parent.appendChild(button);

      parent.addEventListener(
        "activate",
        (event: any) => {
          calls.push(`parent-capture:${event.eventPhase}:${event.currentTarget === parent}`);
        },
        true
      );
      parent.addEventListener("activate", (event: any) => {
        calls.push(`parent-bubble:${event.eventPhase}:${event.currentTarget === parent}`);
      });
      button.addEventListener(
        "activate",
        (event: any) => {
          // The phase is left out: the DOM standard runs capture listeners on the target at
          // AT_TARGET, which native-dom follows, while happy-dom reports CAPTURING_PHASE.
          calls.push(`button-capture:${event.currentTarget === button}`);
        },
        { capture: true }
      );
      button.addEventListener("activate", {
        handleEvent(event: any) {
          calls.push(`button-object:${event.eventPhase}:${event.currentTarget === button}`);
        }
      });
      button.addEventListener(
        "activate",
        (event: any) => {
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

      const firstDispatch = button.dispatchEvent(event);
      const secondDispatch = button.dispatchEvent(
        new window.CustomEvent("activate", { bubbles: true })
      );

      return {
        firstDispatch,
        secondDispatch,
        defaultPrevented: event.defaultPrevented,
        detail: event.detail,
        eventPhase: event.eventPhase,
        currentTarget: event.currentTarget,
        calls
      };
    });
  });

  // A deliberate difference: as the DOM standard and Chromium have it, composedPath() is
  // empty once dispatch ends; happy-dom keeps the path.
  it("clears the composed path after dispatch, as Chromium does", () => {
    const window = createNativeWindow();
    const button = window.document.body.appendChild(window.document.createElement("button"));
    let during: unknown[] = [];
    button.addEventListener("activate", (event: any) => {
      during = event.composedPath();
    });
    const event = new window.Event("activate", { bubbles: true });
    button.dispatchEvent(event);
    expect(during.length).toBe(5);
    expect(event.composedPath()).toEqual([]);
  });

  it("matches legacy document.createEvent basics", () => {
    compareWithHappyDom((window) => {
      const event = window.document.createEvent("Event");
      const customEvent = window.document.createEvent("CustomEvent");
      const detail = { id: "save" };

      event.initEvent("click", true, true);
      customEvent.initCustomEvent("activate", true, true, detail);

      return {
        eventInstance: event instanceof window.Event,
        eventType: event.type,
        eventBubbles: event.bubbles,
        eventCancelable: event.cancelable,
        customInstance: customEvent instanceof window.CustomEvent,
        customType: customEvent.type,
        customBubbles: customEvent.bubbles,
        customCancelable: customEvent.cancelable,
        customDetail: customEvent.detail === detail
      };
    });
  });

  it("matches stopImmediatePropagation and MouseEvent coordinates", () => {
    compareWithHappyDom((window) => {
      const button = window.document.createElement("button");
      const calls: string[] = [];

      button.addEventListener("click", (event: any) => {
        calls.push(`${event.eventPhase}:${event.clientX}:${event.clientY}:${event.button}`);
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

      return {
        result: button.dispatchEvent(event),
        button: event.button,
        clientX: event.clientX,
        clientY: event.clientY,
        calls
      };
    });
  });

  it("matches pointer and clipboard event constructors", () => {
    compareWithHappyDom((window) => {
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
      const clipboard = new window.ClipboardEvent("copy", {
        bubbles: true,
        clipboardData: dataTransfer
      });

      return {
        pointerInstance: pointer instanceof window.PointerEvent,
        mouseInstance: pointer instanceof window.MouseEvent,
        pointerId: pointer.pointerId,
        pointerType: pointer.pointerType,
        pressure: pointer.pressure,
        tangentialPressure: pointer.tangentialPressure,
        width: pointer.width,
        height: pointer.height,
        tiltX: pointer.tiltX,
        tiltY: pointer.tiltY,
        twist: pointer.twist,
        isPrimary: pointer.isPrimary,
        clientX: pointer.clientX,
        clipboardInstance: clipboard instanceof window.ClipboardEvent,
        clipboardBubbles: clipboard.bubbles,
        clipboardText: clipboard.clipboardData?.getData("text/plain"),
        emptyClipboard: new window.ClipboardEvent("copy").clipboardData
      };
    });
  });

  it("matches touch event constructors", () => {
    compareWithHappyDom((window) => {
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
        bubbles: true,
        changedTouches: [touch],
        ctrlKey: true,
        metaKey: true,
        shiftKey: true,
        targetTouches: [touch],
        touches: [touch]
      });
      const legacy = window.document.createEvent("TouchEvent");
      const empty = new window.TouchEvent("touchstart");

      return {
        touchConstructor: touch.constructor === window.Touch,
        touchIdentifier: touch.identifier,
        touchTargetName: (touch.target as Element).tagName,
        touchClientX: touch.clientX,
        touchClientY: touch.clientY,
        touchScreenX: touch.screenX,
        touchScreenY: touch.screenY,
        touchPageX: touch.pageX,
        touchPageY: touch.pageY,
        touchRadiusX: touch.radiusX,
        touchRadiusY: touch.radiusY,
        touchRotationAngle: touch.rotationAngle,
        touchForce: touch.force,
        touchInstance: event instanceof window.TouchEvent,
        uiInstance: event instanceof window.UIEvent,
        bubbles: event.bubbles,
        altKey: event.altKey,
        ctrlKey: event.ctrlKey,
        metaKey: event.metaKey,
        shiftKey: event.shiftKey,
        touchesLength: event.touches.length,
        targetTouchesLength: event.targetTouches.length,
        changedTouchesLength: event.changedTouches.length,
        legacyInstance: legacy instanceof window.TouchEvent,
        emptyAltKey: empty.altKey,
        emptyTouchesLength: empty.touches.length,
        emptyTargetTouchesLength: empty.targetTouches.length,
        emptyChangedTouchesLength: empty.changedTouches.length
      };
    });
  });

  it("matches common event constructors", () => {
    compareWithHappyDom((window) => {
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
      const input = new window.InputEvent("input", {
        bubbles: true,
        data: "x",
        inputType: "insertText",
        isComposing: true
      });
      const focus = new window.FocusEvent("focusin", {
        bubbles: true,
        relatedTarget: button
      });
      const submit = new window.SubmitEvent("submit", {
        bubbles: true,
        cancelable: true,
        submitter: button
      });
      const ui = new window.UIEvent("scroll", { bubbles: true, detail: 7, view: window });

      return {
        ui: {
          bubbles: ui.bubbles,
          detail: ui.detail,
          view: ui.view === window
        },
        keyboard: {
          bubbles: keyboard.bubbles,
          cancelable: keyboard.cancelable,
          key: keyboard.key,
          code: keyboard.code,
          location: keyboard.location,
          repeat: keyboard.repeat,
          isComposing: keyboard.isComposing,
          ctrl: keyboard.getModifierState("Control"),
          shift: keyboard.getModifierState("Shift"),
          alt: keyboard.getModifierState("Alt"),
          keyCode: keyboard.keyCode,
          which: keyboard.which
        },
        input: {
          bubbles: input.bubbles,
          data: input.data,
          inputType: input.inputType,
          dataTransfer: input.dataTransfer,
          isComposing: input.isComposing
        },
        focus: {
          bubbles: focus.bubbles,
          relatedTarget: focus.relatedTarget === button
        },
        submit: {
          bubbles: submit.bubbles,
          cancelable: submit.cancelable,
          submitter: submit.submitter === button
        }
      };
    });
  });
});
