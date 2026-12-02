import { describe, expect, it } from "vite-plus/test";
import { HAPPY_DOM_API } from "./internal-symbols.js";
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
  HTMLSlotElement,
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
  Window
} from "./index.js";
import { getRuntimeStats, resetRuntimeStats } from "./stats.js";

describe("runtime events", () => {
  const eventTargetNodeName = (event: NativeEvent): string =>
    (event.target as unknown as { nodeName: string }).nodeName;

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

  it("routes events from slotted nodes through their slot, as Chromium does", () => {
    // Expected paths were read from Chromium.
    const names = (path: readonly unknown[]) =>
      path.map((node) => (node as { nodeName?: string }).nodeName ?? "Window").join(">");
    for (const mode of ["open", "closed"] as const) {
      const window = new Window();
      const { document } = window;
      const host = document.createElement("div");
      const root = host.attachShadow({ mode });
      root.innerHTML = "<p><slot name=a></slot><slot></slot></p>";
      const child = document.createElement("span");
      child.setAttribute("slot", "a");
      const text = document.createTextNode("t");
      host.append(child, text);
      document.body.append(host);
      const slot = root.querySelector("slot") as unknown as HTMLSlotElement;
      const seen: string[] = [];
      child.addEventListener("x", (event) => seen.push(`child ${names(event.composedPath())}`));
      slot.addEventListener("x", (event) => seen.push(`slot ${names(event.composedPath())}`));
      host.addEventListener("x", (event) =>
        seen.push(
          `host ${names(event.composedPath())} ${(event.target as unknown as { nodeName: string }).nodeName}`
        )
      );
      child.dispatchEvent(new window.Event("x", { bubbles: true }));
      const full = "SPAN>SLOT>P>#document-fragment>DIV>BODY>HTML>#document>Window";
      // Listeners outside a closed tree do not see its nodes.
      const outside = mode === "open" ? full : "SPAN>DIV>BODY>HTML>#document>Window";
      expect(seen).toEqual([`child ${outside}`, `slot ${full}`, `host ${outside} SPAN`]);
      expect(child.assignedSlot).toBe(mode === "open" ? slot : null);
      expect(text.assignedSlot).toBe(
        mode === "open" ? root.querySelectorAll("slot").item(1) : null
      );
      expect(slot.assignedNodes()).toEqual([child]);

      // Moved out of the host, the node is no longer slotted.
      document.body.append(child);
      seen.length = 0;
      child.dispatchEvent(new window.Event("x", { bubbles: true }));
      expect(seen).toEqual(["child SPAN>BODY>HTML>#document>Window"]);
    }
  });

  it("ignores duplicate listeners on long lists, also after they shrink and grow", () => {
    const target = new Window().document.createElement("div");
    let calls = 0;
    const early = () => calls++;
    target.addEventListener("x", early);
    const others = Array.from({ length: 40 }, () => () => {});
    for (const other of others) target.addEventListener("x", other);
    target.addEventListener("x", early);
    target.dispatchEvent(new NativeEvent("x"));
    expect(calls).toBe(1);
    for (const other of others) target.removeEventListener("x", other);
    const late = () => calls++;
    target.addEventListener("x", late);
    for (const other of others) target.addEventListener("x", other);
    target.addEventListener("x", late);
    target.addEventListener("x", early);
    calls = 0;
    target.dispatchEvent(new NativeEvent("x"));
    expect(calls).toBe(2);
  });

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

  it("ignores click() on an element whose click() is in progress, as Chromium does", () => {
    const window = new Window("<div id=outer><button>Go</button></div>");
    const outer = window.document.getElementById("outer") as HTMLElement;
    const button = window.document.querySelector("button") as HTMLElement;
    const calls: string[] = [];

    button.addEventListener("click", () => {
      calls.push("button");
      // The button's flag is set, so this click() returns; outer's isn't, so its click() fires.
      button.click();
      outer.click();
    });
    outer.addEventListener("click", (event) => {
      calls.push(`outer:${event.target === button ? "button" : "outer"}`);
      button.click();
    });

    button.click();
    // Chromium 158 logs the same sequences.
    expect(calls).toEqual(["button", "outer:outer", "outer:button"]);

    calls.length = 0;
    outer.click();
    expect(calls).toEqual(["outer:outer", "button", "outer:button"]);

    // The flag is cleared after a listener throws.
    calls.length = 0;
    const throwing = () => {
      throw new Error("boom");
    };
    window.addEventListener("error", (event) => event.preventDefault(), { once: true });
    button.addEventListener("click", throwing, { once: true });
    button.click();
    button.click();
    expect(calls.filter((call) => call === "button")).toHaveLength(2);
  });

  it("dispatches plain click events without activating form controls", () => {
    const window = new Window('<form><input type="checkbox"><button>Save</button></form>');
    const form = window.document.querySelector("form")!;
    const checkbox = form.querySelector("input") as HTMLInputElement;
    const button = form.querySelector("button")!;
    const clicked: unknown[] = [];
    const submitters: unknown[] = [];

    form.addEventListener("click", (event) => clicked.push(event.target));
    form.addEventListener("submit", (event) => {
      submitters.push((event as InstanceType<typeof window.SubmitEvent>).submitter);
      event.preventDefault();
    });

    checkbox.dispatchEvent(new window.Event("click", { bubbles: true }));
    button.dispatchEvent(new window.Event("click", { bubbles: true }));
    expect(clicked).toEqual([checkbox, button]);
    expect(checkbox.checked).toBe(false);
    expect(submitters).toEqual([]);

    checkbox.click();
    button.dispatchEvent(new window.MouseEvent("click", { bubbles: true }));
    expect(checkbox.checked).toBe(true);
    expect(submitters).toEqual([button]);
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

    let pathDuringDispatch: string[] = [];
    button.addEventListener(
      "activate",
      (event) => {
        pathDuringDispatch = event
          .composedPath()
          .map((target) => (target instanceof window.Node ? target.nodeName : "window"));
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
    expect(pathDuringDispatch).toEqual([
      "BUTTON",
      "SECTION",
      "BODY",
      "HTML",
      "#document",
      "window"
    ]);
    // As in the DOM standard and Chromium, the path is cleared after dispatch.
    expect(event.composedPath()).toEqual([]);
    expect(calls).toEqual([
      "parent-capture:1:true",
      "button-capture:2:true",
      "button-object:2:true",
      "button-once:2",
      "parent-bubble:3:true",
      "parent-capture:1:true",
      "button-capture:2:true",
      "button-object:2:true",
      "parent-bubble:3:true"
    ]);
  });

  it("runs target capture listeners at AT_TARGET and stops propagation before later listeners", () => {
    const window = new Window();
    const parent = window.document.createElement("section");
    const button = window.document.createElement("button");
    let calls: string[] = [];
    window.document.body.appendChild(parent);
    parent.appendChild(button);

    const listen = (node: HTMLElement, name: string, capture: boolean, stop = false): void => {
      node.addEventListener(
        "ping",
        (event) => {
          calls.push(`${name}:${event.eventPhase}`);
          if (stop) {
            event.stopPropagation();
          }
        },
        capture
      );
    };
    const dispatch = (init: EventInit = { bubbles: true }): string[] => {
      calls = [];
      button.dispatchEvent(new window.Event("ping", init));
      return calls;
    };

    // Capture listeners on the target run first, even when registered last.
    listen(button, "button-bubble", false);
    listen(button, "button-capture", true);
    listen(parent, "parent-bubble", false);
    expect(dispatch()).toEqual(["button-capture:2", "button-bubble:2", "parent-bubble:3"]);
    expect(dispatch({ bubbles: false })).toEqual(["button-capture:2", "button-bubble:2"]);

    // stopPropagation() lets the target's other capture listeners run, but not its
    // non-capture listeners.
    listen(button, "button-capture-stop", true, true);
    listen(button, "button-capture-after", true);
    expect(dispatch()).toEqual([
      "button-capture:2",
      "button-capture-stop:2",
      "button-capture-after:2"
    ]);

    // Stopping on an ancestor skips every target listener.
    listen(parent, "parent-capture-stop", true, true);
    expect(dispatch()).toEqual(["parent-capture-stop:1"]);
  });

  it("runs shadow host listeners at AT_TARGET in both passes", () => {
    const window = new Window();
    const host = window.document.createElement("section");
    const root = host.attachShadow({ mode: "open" });
    const button = window.document.createElement("button");
    const calls: string[] = [];
    root.appendChild(button);
    window.document.body.appendChild(host);

    for (const [name, node] of [
      ["body", window.document.body],
      ["host", host],
      ["root", root]
    ] as const) {
      node.addEventListener("ping", (event) => calls.push(`${name}-capture:${event.eventPhase}`), {
        capture: true
      });
      node.addEventListener("ping", (event) => calls.push(`${name}-bubble:${event.eventPhase}`));
    }

    button.dispatchEvent(new window.Event("ping", { bubbles: true, composed: true }));
    expect(calls.splice(0)).toEqual([
      "body-capture:1",
      "host-capture:2",
      "root-capture:1",
      "root-bubble:3",
      "host-bubble:2",
      "body-bubble:3"
    ]);

    // A non-bubbling event still reaches the host, which is its retargeted target.
    button.dispatchEvent(new window.Event("ping", { composed: true }));
    expect(calls).toEqual(["body-capture:1", "host-capture:2", "root-capture:1", "host-bubble:2"]);
  });

  it("defines event attributes and constants as in WebIDL", () => {
    const window = new Window("<p></p>");
    const event = new window.Event("ping", { bubbles: true, cancelable: true });

    expect(Object.keys(event)).toEqual([]);
    for (const name of ["type", "target", "currentTarget", "eventPhase", "defaultPrevented"]) {
      expect(typeof Object.getOwnPropertyDescriptor(window.Event.prototype, name)?.get).toBe(
        "function"
      );
    }
    for (const owner of [window.Event, window.Event.prototype]) {
      expect(Object.getOwnPropertyDescriptor(owner, "BUBBLING_PHASE")).toEqual({
        configurable: false,
        enumerable: true,
        value: 3,
        writable: false
      });
    }
    expect(event.AT_TARGET).toBe(2);

    const paragraph = window.document.querySelector("p")!;
    paragraph.addEventListener("ping", (received) => {
      expect(received.srcElement).toBe(paragraph);
      // initEvent does nothing while the event is being dispatched.
      received.initEvent("other", false, false);
      received.preventDefault();
    });
    expect(paragraph.dispatchEvent(event)).toBe(false);
    expect(event.type).toBe("ping");
    expect(event.defaultPrevented).toBe(true);

    event.initEvent("other", false, false);
    expect([event.type, event.bubbles, event.defaultPrevented, event.target]).toEqual([
      "other",
      false,
      false,
      null
    ]);
  });

  it("deduplicates listeners per target and capture flag", () => {
    const window = new Window();
    const outer = window.document.createElement("div");
    const inner = window.document.createElement("span");
    outer.appendChild(inner);
    window.document.body.appendChild(outer);
    const calls: string[] = [];
    const listener = (event: NativeEvent) => {
      const current = event.currentTarget as unknown as { nodeName: string };
      calls.push(current.nodeName);
    };
    const handler = { handleEvent: () => calls.push("object") };

    outer.addEventListener("ping", listener);
    inner.addEventListener("ping", listener);
    inner.addEventListener("ping", listener);
    inner.addEventListener("ping", listener, { capture: true });
    inner.addEventListener("ping", listener, true);
    inner.addEventListener("ping", handler);
    inner.addEventListener("ping", handler, { once: true });
    inner.dispatchEvent(new window.Event("ping", { bubbles: true }));
    expect(calls).toEqual(["SPAN", "SPAN", "object", "DIV"]);

    calls.length = 0;
    inner.removeEventListener("ping", listener);
    inner.addEventListener("ping", listener);
    inner.dispatchEvent(new window.Event("ping", { bubbles: true }));
    expect(calls).toEqual(["SPAN", "object", "SPAN", "DIV"]);
  });

  it("removes a listener when the signal it was added with aborts", () => {
    const window = new Window();
    const target = window.document.body;
    const calls: string[] = [];
    const click = () => target.dispatchEvent(new window.MouseEvent("click"));

    const aborted = new window.AbortController();
    aborted.abort();
    target.addEventListener("click", () => calls.push("pre-aborted"), { signal: aborted.signal });
    const controller = new window.AbortController();
    target.addEventListener("click", () => calls.push("signal"), { signal: controller.signal });
    click();
    controller.abort();
    click();
    expect(calls).toEqual(["signal"]);

    // An abort removes only the registration made with that signal, not a later one of the
    // same callback (Mantine's useWindowEvent re-adds a listener with a new signal).
    calls.length = 0;
    const first = new window.AbortController();
    const second = new window.AbortController();
    const listener = () => calls.push("listener");
    target.addEventListener("click", listener, { signal: first.signal });
    target.removeEventListener("click", listener);
    target.addEventListener("click", listener, { signal: second.signal });
    first.abort();
    click();
    second.abort();
    click();
    expect(calls).toEqual(["listener"]);

    expect(() =>
      target.addEventListener("click", listener, { signal: null as unknown as AbortSignal })
    ).toThrow(TypeError);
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
    // listenerOne removed listenerTwo, so it does not run, as in the DOM standard.
    expect(calls).toEqual(["one:false", "legacy"]);

    target.detachEvent("onclick", legacy);
    target.dispatchEvent(new window.Event("click"));
    expect(calls).toEqual(["one:false", "legacy", "one:false"]);

    (target as unknown as { onclick: () => void }).onclick = () => calls.push("property");
    target.dispatchEvent(new window.Event("click"));
    expect(calls).toEqual(["one:false", "legacy", "one:false", "one:false"]);

    (target as unknown as Record<symbol, () => void>)[Symbol.for("destroy")]();
    target.dispatchEvent(new window.Event("click"));
    expect(calls).toEqual(["one:false", "legacy", "one:false", "one:false"]);
  });

  it("runs an event handler property in its listener slot", () => {
    const window = new Window();
    const button = window.document.createElement("button") as unknown as HTMLElement & {
      onclick: (() => unknown) | null;
    };
    const calls: string[] = [];
    button.addEventListener("click", () => calls.push("before"));
    button.onclick = () => calls.push("handler");
    button.addEventListener("click", () => calls.push("after"));
    button.dispatchEvent(new window.Event("click"));
    expect(calls).toEqual(["before", "handler", "after"]);

    // Replacing the handler keeps its slot; clearing it gives the slot up.
    calls.length = 0;
    button.onclick = () => calls.push("replaced");
    button.dispatchEvent(new window.Event("click"));
    expect(calls).toEqual(["before", "replaced", "after"]);
    calls.length = 0;
    button.onclick = null;
    button.onclick = () => calls.push("again");
    button.dispatchEvent(new window.Event("click"));
    expect(calls).toEqual(["before", "after", "again"]);

    // Its slot is in the bubbling phase, and stopImmediatePropagation skips it.
    calls.length = 0;
    button.addEventListener("click", () => calls.push("capture"), true);
    button.addEventListener("click", (event) => event.stopImmediatePropagation(), {
      capture: false,
      once: true
    });
    button.onclick = null;
    button.onclick = () => calls.push("stopped");
    button.dispatchEvent(new window.Event("click"));
    expect(calls).toEqual(["capture", "before", "after"]);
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

  it("builds composed paths through shadow roots only for composed events", () => {
    const window = new Window();
    const parent = window.document.createElement("article");
    const host = window.document.createElement("section");
    const root = host.attachShadow({ mode: "open" });
    const wrapper = window.document.createElement("div");
    const leaf = window.document.createElement("span");
    const seen: string[][] = [];
    const targets: string[] = [];

    wrapper.appendChild(leaf);
    root.appendChild(wrapper);
    parent.appendChild(host);
    window.document.body.appendChild(parent);

    parent.addEventListener("click", (event) => {
      targets.push(eventTargetNodeName(event));
      seen.push(
        event
          .composedPath()
          .map((target) => (target instanceof window.Node ? target.nodeName : "window"))
      );
    });
    root.addEventListener("focus", (event) => {
      targets.push(eventTargetNodeName(event));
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
    expect(targets).toEqual(["SECTION", "SPAN"]);
  });

  it("retargets composed events across nested shadow boundaries", () => {
    const window = new Window();
    const outerHost = window.document.createElement("section");
    const outerRoot = outerHost.attachShadow({ mode: "open" });
    const innerHost = window.document.createElement("article");
    const innerRoot = innerHost.attachShadow({ mode: "open" });
    const button = window.document.createElement("button");
    const targets: string[] = [];

    innerRoot.appendChild(button);
    outerRoot.appendChild(innerHost);
    window.document.body.appendChild(outerHost);

    innerRoot.addEventListener("click", (event) => {
      targets.push(`inner-root:${eventTargetNodeName(event)}`);
    });
    innerHost.addEventListener("click", (event) => {
      targets.push(`inner-host:${eventTargetNodeName(event)}`);
    });
    outerRoot.addEventListener("click", (event) => {
      targets.push(`outer-root:${eventTargetNodeName(event)}`);
    });
    outerHost.addEventListener("click", (event) => {
      targets.push(`outer-host:${eventTargetNodeName(event)}`);
    });
    window.document.body.addEventListener("click", (event) => {
      targets.push(`body:${eventTargetNodeName(event)}`);
    });

    button.dispatchEvent(new window.MouseEvent("click", { bubbles: true, composed: true }));

    expect(targets).toEqual([
      "inner-root:BUTTON",
      "inner-host:ARTICLE",
      "outer-root:ARTICLE",
      "outer-host:SECTION",
      "body:SECTION"
    ]);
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

  it("propagates to the window only from its own document", () => {
    const window = new Window("<main></main>");
    const document = window.document;
    const hits: string[] = [];
    window.addEventListener("ping", (event) =>
      hits.push((event.target as unknown as { nodeName: string }).nodeName)
    );

    document.createElement("p").dispatchEvent(new window.Event("ping", { bubbles: true }));
    const fragment = document.createDocumentFragment();
    fragment.append(document.createElement("span"));
    fragment.firstChild!.dispatchEvent(new window.Event("ping", { bubbles: true }));
    const parsed = new window.DOMParser().parseFromString("<b></b>", "text/html");
    parsed.querySelector("b")!.dispatchEvent(new window.Event("ping", { bubbles: true }));
    expect(hits).toEqual([]);

    document.querySelector("main")!.dispatchEvent(new window.Event("ping", { bubbles: true }));
    expect(hits).toEqual(["MAIN"]);
  });

  it("reaches ancestors that were never wrapped", () => {
    const window = new Window("<main><ul><li><button>Go</button></li></ul></main>");
    const document = window.document;
    const button = document.querySelector("button")!;
    const names = (path: readonly unknown[]): string[] =>
      path.map((target) => (target instanceof window.Node ? target.nodeName : "window"));
    const calls: string[] = [];

    button.addEventListener("click", (event) => {
      calls.push(names(event.composedPath()).join(">"));
      // A listener added to an ancestor during dispatch still sees the bubbling event.
      button.parentNode!.addEventListener("click", () => calls.push("li"));
    });
    button.dispatchEvent(new window.Event("click", { bubbles: true }));
    expect(calls).toEqual(["BUTTON>LI>UL>MAIN>BODY>HTML>#document>window", "li"]);

    calls.length = 0;
    document.querySelector("ul")!.addEventListener("click", (event) => {
      calls.push(
        `ul:${(event.currentTarget as unknown as { nodeName: string }).nodeName}:${event.eventPhase}`
      );
    });
    button.dispatchEvent(new window.Event("click", { bubbles: true }));
    // The button's listener adds a second LI listener on each dispatch.
    expect(calls).toEqual(["BUTTON>LI>UL>MAIN>BODY>HTML>#document>window", "li", "li", "ul:UL:3"]);
  });

  it("keeps the original event path when a listener adopts its target", () => {
    const source = new Window("<main><section><button>Go</button></section></main>");
    const destination = new Window("<div></div>");
    const button = source.document.querySelector("button")!;
    let path: readonly unknown[] = [];
    source.addEventListener(
      "ping",
      (event) => {
        destination.document.adoptNode(button);
        path = event.composedPath();
      },
      { capture: true }
    );

    button.dispatchEvent(new source.Event("ping"));

    expect(button.ownerDocument).toBe(destination.document);
    const expected = [
      button,
      source.document.querySelector("section"),
      source.document.querySelector("main"),
      source.document.body,
      source.document.documentElement,
      source.document,
      source
    ];
    expect(path).toHaveLength(expected.length);
    expected.forEach((target, index) => expect(path[index]).toBe(target));
  });

  it("finds attribute event handlers added after a dispatch saw none", () => {
    const window = new Window("<main><button id='b'>Go</button></main>");
    const state = window as Window & { calls?: string[] };
    state.calls = [];
    const button = window.document.getElementById("b")!;
    const main = window.document.querySelector("main")!;

    button.dispatchEvent(new window.Event("click", { bubbles: true }));
    expect(state.calls).toEqual([]);

    main.setAttribute("onclick", "calls.push('main')");
    button.dispatchEvent(new window.Event("click", { bubbles: true }));
    expect(state.calls).toEqual(["main"]);

    main.removeAttribute("onclick");
    main.innerHTML = "<span onclick=\"calls.push('span')\"></span>";
    main.querySelector("span")!.dispatchEvent(new window.Event("click", { bubbles: true }));
    expect(state.calls).toEqual(["main", "span"]);

    const parsed = new Window("<button onclick=\"calls.push('parsed')\"></button>");
    (parsed as Window & { calls?: string[] }).calls = state.calls;
    parsed.document.querySelector("button")!.dispatchEvent(new parsed.Event("click"));
    expect(state.calls).toEqual(["main", "span", "parsed"]);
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
    expect(error.message).toBe("sync");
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

    expect(events).toEqual(["error microtask", "error timer", "unhandledrejection async timer"]);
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
    expect(calls).toEqual([["sync", "", 0, 0, thrown]]);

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
    expect(events.map((event) => event.message).sort()).toEqual(["microtask", "timer"]);
    expect(window[HAPPY_DOM_API].virtualConsolePrinter.readAsString()).toContain("Error: timer");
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
    expect(event.touches).toEqual([touch]);
    expect(event.targetTouches).toEqual([touch]);
    expect(event.changedTouches).toEqual([touch]);
    expect(new window.TouchEvent("touchstart").touches).toEqual([]);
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
});

describe("removing the focused element", () => {
  // Chromium's behavior, checked against it: the HTML Standard's focus fixup fires nothing.
  it("blurs it first, while it is still connected", () => {
    const window = new Window();
    const { document } = window;
    type Node = NonNullable<ReturnType<typeof document.getElementById>>;
    const removals: [string, (p: Node, b: Node) => void][] = [
      ["removeChild", (p, b) => p.removeChild(b)],
      ["innerHTML", (p) => (p.innerHTML = "")],
      ["textContent", (p) => (p.textContent = "")],
      ["replaceChildren", (p) => p.replaceChildren()],
      ["outerHTML", (p) => (p.outerHTML = "<i></i>")]
    ];
    for (const [, remove] of removals) {
      document.body.innerHTML = `<div id=p><button id=b>b</button></div>`;
      const p = document.getElementById("p")!;
      const b = document.getElementById("b")!;
      const log: string[] = [];
      for (const type of ["blur", "focusout"]) {
        b.addEventListener(type, (event) =>
          log.push(
            `${type} ${(event as unknown as { relatedTarget: unknown }).relatedTarget} ${document.activeElement?.tagName} ${b.isConnected}`
          )
        );
      }
      p.addEventListener("focusout", () => log.push("bubbled"));
      b.focus();
      remove(p, b);
      expect(log).toEqual(["blur null BODY true", "focusout null BODY true", "bubbled"]);
      expect(document.activeElement).toBe(document.body);
    }
  });

  // Checked against Chromium 158: after a `disabled` change, focus fixup runs at the end
  // of the next rendering step, after animation frame callbacks and resize observations,
  // and fires blur and focusout.
  it("blurs a focused control that becomes disabled, at the end of the rendering step", async () => {
    const window = new Window();
    const { document } = window;
    document.body.innerHTML = `<fieldset id=f><div id=p><button id=b>b</button></div></fieldset><input id=i>`;
    const b = document.getElementById("b") as unknown as HTMLButtonElement;
    const log: string[] = [];
    const active = () => document.activeElement?.id || document.activeElement?.tagName;
    for (const type of ["blur", "focusout"]) {
      b.addEventListener(type, () => log.push(`${type} ${active()}`));
    }
    document.getElementById("p")!.addEventListener("focusout", () => log.push("bubbled"));
    const frame = () => new Promise((resolve) => window.requestAnimationFrame(resolve));
    const task = async () => {
      await frame();
      await frame();
    };

    b.focus();
    b.disabled = true;
    log.push(`sync ${active()}`);
    window.setTimeout(() => log.push(`timeout ${active()}`), 0);
    window.requestAnimationFrame(() => log.push(`raf ${active()}`));
    new window.ResizeObserver(() => log.push(`ro ${active()}`)).observe(
      document.documentElement as never
    );
    await task();
    expect(log).toEqual([
      "sync b",
      "timeout b",
      "raf b",
      "ro b",
      "blur BODY",
      "focusout BODY",
      "bubbled"
    ]);
    expect(document.activeElement).toBe(document.body);

    // Re-enabled before the rendering step: focus stays.
    log.length = 0;
    b.disabled = false;
    b.focus();
    b.disabled = true;
    b.disabled = false;
    await task();
    expect(log).toEqual([]);
    expect(document.activeElement).toBe(b);

    // A fieldset that becomes disabled blurs the control in it at once, as Chromium 158.
    document.getElementById("f")!.setAttribute("disabled", "");
    expect(log).toEqual(["blur BODY", "focusout BODY", "bubbled"]);
    log.length = 0;
    await task();
    expect(log).toEqual([]);

    // Other elements keep focus: `disabled` does not apply to them.
    const div = document.createElement("div");
    div.tabIndex = 0;
    document.body.append(div);
    div.focus();
    div.setAttribute("disabled", "");
    await task();
    expect(document.activeElement).toBe(div);
  });
});

describe("focus fixup", () => {
  // Checked against Chromium 158: like a `disabled` change, a change that leaves the
  // focused element unfocusable moves focus to the body at the end of the next
  // rendering step, with blur and focusout. A `hidden` attribute on the element, and a
  // `tabindex` or `contenteditable` change that leaves it unfocusable, blur at once.
  it("blurs a focused element that stops being focusable", async () => {
    const window = new Window();
    const { document } = window;
    const frame = () => new Promise((resolve) => window.requestAnimationFrame(resolve));
    const task = async () => {
      await frame();
      await frame();
    };
    const cases: [string, (element: HTMLElement) => void, boolean][] = [
      ["<button id=e>b</button>", (e) => (e.style.display = "none"), false],
      ["<div><button id=e>b</button></div>", (e) => (e.parentElement!.className = "gone"), false],
      [
        "<div><button id=e>b</button></div>",
        (e) => ((e.parentElement as unknown as HTMLElement).hidden = true),
        false
      ],
      ["<button id=e>b</button>", (e) => (e.style.visibility = "hidden"), false],
      ["<input id=e>", (e) => ((e as unknown as { inert: boolean }).inert = true), false],
      ["<input id=e>", (e) => e.setAttribute("type", "hidden"), false],
      ["<a id=e href=#>a</a>", (e) => e.removeAttribute("href"), false],
      ["<button id=e>b</button>", (e) => (e.hidden = true), true],
      ["<button id=e style='display: block'>b</button>", (e) => (e.hidden = true), true],
      ["<div id=e tabindex=0>d</div>", (e) => e.removeAttribute("tabindex"), true],
      ["<div id=e tabindex=0>d</div>", (e) => e.setAttribute("tabindex", "x"), true],
      ["<div id=e contenteditable>d</div>", (e) => (e.contentEditable = "false"), true],
      ["<div id=e contenteditable>d</div>", (e) => e.removeAttribute("contenteditable"), true]
    ];
    for (const [html, change, sync] of cases) {
      document.body.innerHTML = `<style>.gone { display: none }</style>${html}`;
      const element = document.getElementById("e") as unknown as HTMLElement;
      const log: string[] = [];
      for (const type of ["blur", "focusout"]) {
        element.addEventListener(type, () =>
          log.push(`${type} ${document.activeElement?.tagName}`)
        );
      }
      element.focus();
      expect(document.activeElement, html).toBe(element);
      change(element);
      expect(log, html).toEqual(sync ? ["blur BODY", "focusout BODY"] : []);
      await task();
      expect(log, html).toEqual(["blur BODY", "focusout BODY"]);
      expect(document.activeElement, html).toBe(document.body);
    }

    // Changes that leave it focusable keep focus.
    document.body.innerHTML = `<button id=e tabindex=0>b</button><div id=d tabindex=0>d</div>`;
    const div = document.getElementById("d") as unknown as HTMLElement;
    div.focus();
    div.tabIndex = -1;
    div.hidden = false;
    await task();
    expect(document.activeElement).toBe(div);
    div.setAttribute("hidden", "");
    div.removeAttribute("hidden");
    expect(document.activeElement).toBe(document.body);
    const keep = document.getElementById("e") as unknown as HTMLElement;
    keep.focus();
    keep.removeAttribute("tabindex");
    expect(document.activeElement).toBe(keep);
    const button = keep;
    button.focus();
    button.style.display = "none";
    button.style.display = "";
    button.textContent = "c";
    await task();
    expect(document.activeElement).toBe(button);
  });
});

describe("link activation", () => {
  // Checked against Chromium.
  it("follows same-document links by changing the fragment", async () => {
    const window = new Window({ url: "http://localhost:9/page" });
    const { document } = window;
    document.body.innerHTML =
      `<a id=a href="#target"><span id=s>go</span></a><a id=c href="#other" onclick="event.preventDefault()">c</a>` +
      `<a id=d href="#other" target="_blank">d</a><a id=e href="/elsewhere#x">e</a><div id=target></div>`;
    let changes = 0;
    window.addEventListener("hashchange", () => changes++);
    const click = async (id: string) => {
      (document.getElementById(id) as unknown as { click(): void }).click();
      await new Promise((resolve) => setTimeout(resolve, 10));
      return [window.location.hash, changes];
    };
    expect(await click("s")).toEqual(["#target", 1]);
    expect(await click("c")).toEqual(["#target", 1]);
    expect(await click("d")).toEqual(["#target", 1]);
    expect(await click("e")).toEqual(["#target", 1]);
  });
});

describe(":focus-visible", () => {
  const setup = () => {
    const window = new Window();
    const { document } = window;
    document.body.innerHTML = `<button id=a>a</button><button id=b>b</button><input id=t><div id=c tabindex=0>c</div>`;
    const get = (id: string) => document.getElementById(id) as unknown as HTMLElement;
    const visible = (id: string) => get(id).matches(":focus-visible");
    // The user's input as the browser-mode shim reports it.
    const userInput = (input: object) =>
      (window as unknown as Record<symbol, (input: object) => void>)[
        Symbol.for("nativeDom.userInput")
      ](input);
    const press = (id: string | null) =>
      userInput({ type: "press", focus: id === null ? null : get(id) });
    const key = (key: string, init: object = {}) => userInput({ type: "keydown", key, ...init });
    const tab = (id: string) => {
      key("Tab");
      get(id).focus();
      userInput({ type: "tabFocus" });
    };
    return { window, get, visible, press, key, tab };
  };

  // Checked against Chromium 158 with real input: Playwright's mouse and keyboard.
  it("follows Chromium's heuristics for the user's input", () => {
    const { get, visible, press, key, tab } = setup();
    const results: boolean[] = [];
    get("a").focus();
    results.push(visible("a"));
    press("b");
    results.push(visible("b"));
    get("a").focus();
    results.push(visible("a"));
    get("b").focus();
    results.push(visible("b"));
    press("t");
    results.push(visible("t"));
    tab("c");
    results.push(visible("c"));
    get("a").focus();
    results.push(visible("a"));
    get("b").focus({ focusVisible: false } as FocusOptions);
    results.push(visible("b"));
    press("c");
    get("a").focus({ focusVisible: true } as FocusOptions);
    results.push(visible("a"));
    expect(results).toEqual([true, false, false, false, true, true, true, false, true]);
  });

  it("counts a key press since the last pointer focus, as Chromium", () => {
    const { get, visible, press, key, tab } = setup();
    const after = (input: () => void) => {
      press("a");
      input();
      get("b").focus();
      return visible("b");
    };
    expect({
      key: after(() => key("x")),
      shift: after(() => key("Shift")),
      capsLock: after(() => key("CapsLock")),
      control: after(() => key("Control", { ctrlKey: true })),
      alt: after(() => key("Alt", { altKey: true })),
      chord: after(() => key("c", { ctrlKey: true })),
      // A press anywhere forgets earlier keys, but pressing a non-focusable area
      // doesn't move focus, so focus Tab moved still shows.
      keyThenPressOutside: after(() => {
        key("x");
        press(null);
      }),
      tabThenPressOutside: after(() => {
        tab("c");
        press(null);
      })
    }).toEqual({
      key: true,
      shift: true,
      capsLock: true,
      control: false,
      alt: false,
      chord: false,
      keyThenPressOutside: false,
      tabThenPressOutside: true
    });
  });

  // Chromium 158 ignores dispatched (untrusted) input events here, so fireEvent and
  // user-event don't hide the focus ring of a later focus().
  it("ignores dispatched input events, as Chromium", () => {
    const { window, get, visible, press } = setup();
    const after = (dispatch: () => void) => {
      (window.document.activeElement as HTMLElement | null)?.blur();
      dispatch();
      get("b").focus();
      return visible("b");
    };
    const fire = (event: object) => get("a").dispatchEvent(event as never);
    expect({
      pointerdown: after(() => fire(new window.PointerEvent("pointerdown", { bubbles: true }))),
      mousedown: after(() => fire(new window.MouseEvent("mousedown", { bubbles: true }))),
      pointerdownThenFocus: after(() => {
        fire(new window.PointerEvent("pointerdown", { bubbles: true }));
        get("a").focus();
      }),
      keydownAfterPress: after(() => {
        press("a");
        fire(new window.KeyboardEvent("keydown", { key: "x", bubbles: true }));
      })
    }).toEqual({
      pointerdown: true,
      mousedown: true,
      pointerdownThenFocus: true,
      keydownAfterPress: false
    });
  });
});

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

describe("focusing elements that are not rendered", () => {
  // Checked against Chromium.
  it("does nothing under display: none or with visibility other than visible", () => {
    const window = new Window();
    const { document } = window;
    document.body.innerHTML =
      `<button id=a style="visibility: hidden">a</button><div style="visibility: hidden"><button id=b>b</button></div>` +
      `<div style="display: none"><button id=c>c</button></div><div tabindex=-1 id=d style="opacity: 0">d</div>` +
      `<div style="visibility: hidden"><div id=e tabindex=-1 style="visibility: visible">e</div></div>`;
    const focuses = (id: string) => {
      const element = document.getElementById(id) as unknown as { focus(): void };
      element.focus();
      return document.activeElement === (element as unknown);
    };
    expect(["a", "b", "c", "d", "e"].map(focuses)).toEqual([false, false, false, true, true]);
  });

  it("follows Chromium for display: contents, content-visibility and image map areas", () => {
    const window = new Window();
    const { document } = window;
    document.body.innerHTML =
      `<div id=a tabindex=-1 style="display: contents">a</div><div style="display: contents"><button id=b>b</button></div>` +
      `<div style="content-visibility: hidden"><button id=c>c</button></div><button id=d style="content-visibility: hidden">d</button>` +
      `<map name=m><area id=e href="#" shape=rect coords="0,0,10,10"></map><img usemap="#m" width=20 height=20>` +
      `<map name=n><area id=f href="#" shape=rect coords="0,0,10,10"></map>`;
    const focuses = (id: string) => {
      const element = document.getElementById(id) as unknown as { focus(): void };
      element.focus();
      return document.activeElement === (element as unknown);
    };
    expect(["a", "b", "c", "d", "e", "f"].map(focuses)).toEqual([
      false,
      true,
      false,
      true,
      true,
      false
    ]);
  });

  it("gives which as Chromium 158: a key's keyCode, a button plus one, else 0", () => {
    const window = new Window();
    const w = window as unknown as Record<string, new (type: string, init?: object) => any>;
    expect(new w.KeyboardEvent("keydown", { keyCode: 65 }).which).toBe(65);
    // Chromium ignores the init's which.
    expect(new w.KeyboardEvent("keydown", { which: 65 }).which).toBe(0);
    expect(new w.MouseEvent("click", { button: 2 }).which).toBe(3);
    expect(new w.PointerEvent("pointermove", { button: -1 }).which).toBe(0);
    expect(new w.FocusEvent("focus").which).toBe(0);
    expect(new w.InputEvent("input").which).toBe(0);
    expect(Object.getOwnPropertyNames(w.UIEvent.prototype)).toContain("which");
  });

  it("runs execCommand's insertText, undo and redo on the focused text control", () => {
    const window = new Window();
    const document = window.document;
    document.body.innerHTML = `<input id=a value=12345><button id=b>b</button>`;
    const input = document.getElementById("a") as unknown as HTMLInputElement;
    const events: string[] = [];
    for (const type of ["beforeinput", "input"]) {
      input.addEventListener(type, (event) => {
        const { inputType, data } = event as unknown as { inputType: string; data: string };
        events.push(`${type}:${inputType}:${data}:${input.value}`);
      });
    }
    expect(document.queryCommandEnabled("undo")).toBe(false);
    // Nothing editable focused.
    expect(document.execCommand("insertText", false, "XY")).toBe(false);
    input.focus();
    input.setSelectionRange(1, 3);
    expect(document.execCommand("insertText", false, "XY")).toBe(true);
    expect([input.value, input.selectionStart]).toEqual(["1XY45", 3]);
    expect(document.queryCommandEnabled("undo")).toBe(true);
    expect(document.execCommand("undo")).toBe(true);
    expect([input.value, input.selectionStart, input.selectionEnd]).toEqual(["12345", 1, 3]);
    expect(document.execCommand("redo")).toBe(true);
    expect(input.value).toBe("1XY45");
    // execCommand fires input only, as in Chromium.
    expect(events).toEqual([
      "input:insertText:XY:1XY45",
      "input:historyUndo:null:12345",
      "input:historyRedo:null:1XY45"
    ]);
    // A value script set since makes the undo a no-op that still fires input.
    input.value = "zz";
    expect(document.execCommand("undo")).toBe(true);
    expect(input.value).toBe("zz");
  });

  it("moves focus in sequential navigation order through the user-input hook", () => {
    const window = new Window();
    const document = window.document;
    document.body.innerHTML =
      `<input id=a><button id=b tabindex=2>b</button><div id=c tabindex=0>c</div>` +
      `<div style="display:none"><input id=d></div><button id=e tabindex=1>e</button>` +
      `<input type=radio name=r id=f><input type=radio name=r id=g checked><input id=h>`;
    const hook = (window as unknown as Record<symbol, (input: object) => unknown>)[
      Symbol.for("nativeDom.userInput")
    ].bind(window);
    const order: string[] = [];
    for (let i = 0; i < 7; i++) {
      hook({ type: "tab", shift: false });
      const active = document.activeElement as unknown as { id: string; localName: string };
      order.push(active.id || active.localName);
    }
    // Positive tabindex first, then tree order; one stop per radio group; past the end
    // focus leaves the page, and the next Tab starts over.
    expect(order).toEqual(["e", "b", "a", "c", "g", "h", "body"]);
    hook({ type: "tab", shift: true });
    expect((document.activeElement as unknown as { id: string }).id).toBe("h");
  });
});
