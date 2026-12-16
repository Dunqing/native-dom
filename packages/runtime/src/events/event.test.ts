import { addAbortListener, getEventListeners } from "node:events";
import { setTimeout as delay } from "node:timers/promises";
import { expect, it, vi } from "vite-plus/test";
import { HTMLElement, HTMLSlotElement, Event as NativeEvent, Window } from "../index.js";
import { getRuntimeStats, resetRuntimeStats } from "../stats.js";
import { typeTableGet } from "../type-table.js";
import { eventListenersFor, trustedEvent } from "./event.js";

const eventTargetNodeName = (event: NativeEvent): string =>
  (event.target as unknown as { nodeName: string }).nodeName;

it("allows proxied nodes to register and dispatch listeners", () => {
  const window = new Window();
  const element = window.document.createElement("button");
  const proxy = new Proxy(element, {});
  const calls: string[] = [];

  proxy.addEventListener("click", () => calls.push("clicked"));
  element.dispatchEvent(new window.Event("click"));

  expect(calls).toEqual(["clicked"]);
});

it("keeps a node's own listeners and those its proxy adds later", () => {
  const window = new Window();
  const element = window.document.createElement("button");
  const proxy = new Proxy(element, {});
  const calls: string[] = [];

  element.addEventListener("click", () => calls.push("own"));
  proxy.addEventListener("click", () => calls.push("proxied"));
  element.dispatchEvent(new window.Event("click"));
  proxy.addEventListener("click", () => calls.push("proxied again"));
  element.dispatchEvent(new window.Event("click"));

  expect(calls).toEqual(["own", "proxied", "own", "proxied", "proxied again"]);
});

it("keeps listeners and on* handlers of many types on one target", () => {
  // A target's first types share a flat table, which becomes a Map past eight types.
  const window = new Window();
  const element = window.document.createElement("div");
  const calls: string[] = [];
  const types = Array.from({ length: 12 }, (_value, index) => `t${index}`);
  for (const type of types) {
    element.addEventListener(type, () => calls.push(`${type} first`));
    element.addEventListener(type, () => calls.push(`${type} second`));
  }
  element.removeEventListener("t3", () => {});
  for (const type of types) {
    element.dispatchEvent(new window.Event(type));
  }
  expect(calls).toEqual(types.flatMap((type) => [`${type} first`, `${type} second`]));

  const handlers = [
    "click",
    "input",
    "focus",
    "blur",
    "keydown",
    "keyup",
    "change",
    "submit",
    "reset",
    "scroll"
  ];
  const target = element as unknown as Record<string, unknown>;
  for (const name of handlers) {
    target[`on${name}`] = () => calls.push(name);
  }
  target.onfocus = null;
  calls.length = 0;
  for (const name of handlers) {
    element.dispatchEvent(new window.Event(name));
  }
  expect(calls).toEqual(handlers.filter((name) => name !== "focus"));
  expect([typeof target.onclick, target.onfocus, typeof target.onscroll]).toEqual([
    "function",
    null,
    "function"
  ]);
});

it("keeps a proxy's listeners when the node's own types outgrow the flat table", () => {
  const window = new Window();
  const element = window.document.createElement("button");
  const proxy = new Proxy(element, {});
  const calls: string[] = [];
  element.addEventListener("a", () => calls.push("own a"));
  proxy.addEventListener("b", () => calls.push("proxied b"));
  element.dispatchEvent(new window.Event("a"));
  element.dispatchEvent(new window.Event("b"));
  for (let index = 0; index < 10; index++) {
    element.addEventListener(`more${index}`, () => {});
  }
  proxy.addEventListener("b", () => calls.push("proxied b again"));
  element.addEventListener("b", () => calls.push("own b"));
  element.dispatchEvent(new window.Event("b"));
  expect(calls).toEqual(["own a", "proxied b", "proxied b", "proxied b again", "own b"]);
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
    expect(text.assignedSlot).toBe(mode === "open" ? root.querySelectorAll("slot").item(1) : null);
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

it("bubbles through Lit's function-valued listener options and removes by capture", () => {
  const window = new Window();
  const parent = window.document.createElement("div");
  const child = parent.appendChild(window.document.createElement("button"));
  const phases: number[] = [];
  const handler = (event: NativeEvent) => {
    phases.push(event.eventPhase);
    event.stopPropagation();
  };
  const listener = { handleEvent: handler };
  const options = handler as AddEventListenerOptions;
  parent.addEventListener("click", listener, options);
  child.addEventListener("click", (event) => phases.push(event.eventPhase));
  child.click();
  expect(phases).toEqual([2, 3]);

  parent.addEventListener("click", listener, true);
  parent.removeEventListener("click", listener, options);
  child.click();
  expect(phases).toEqual([2, 3, 1]);
});

it("reads callable listener options once in dictionary order and only capture on removal", () => {
  const window = new Window();
  const controller = new window.AbortController();
  const target = new window.EventTarget();
  const reads: string[] = [];
  const handler = Object.assign(() => {}, {
    capture: true,
    once: true,
    passive: true,
    signal: controller.signal
  });
  const options = new Proxy(handler, {
    get(target, key) {
      reads.push(String(key));
      return Reflect.get(target, key);
    }
  });
  let calls = 0;
  const listener = (event: NativeEvent) => {
    calls++;
    event.preventDefault();
  };
  const fire = () => target.dispatchEvent(new NativeEvent("x", { cancelable: true }));
  target.addEventListener("x", listener, options);
  expect(reads).toEqual(["capture", "once", "passive", "signal"]);
  expect(fire()).toBe(true);
  fire();
  expect(calls).toBe(1);
  target.addEventListener("x", listener, options);
  reads.length = 0;
  target.removeEventListener("x", listener, options);
  expect(reads).toEqual(["capture"]);
  fire();
  target.addEventListener("x", listener, options);
  controller.abort();
  fire();
  expect(calls).toBe(1);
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
  expect(pathDuringDispatch).toEqual(["BUTTON", "SECTION", "BODY", "HTML", "#document", "window"]);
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

  // isTrusted is [LegacyUnforgeable]: an own accessor of each event, as in Chromium.
  expect(Object.keys(event)).toEqual(["isTrusted"]);
  expect(Object.keys(new window.MouseEvent("click"))).toEqual(["isTrusted"]);
  expect(Object.getOwnPropertyDescriptor(event, "isTrusted")?.configurable).toBe(false);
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

it("shares one abort subscription and drops empty listener types", () => {
  const window = new Window();
  const target = new window.EventTarget();
  const proxy = new Proxy(target, {});
  const { signal } = new AbortController();
  const controller = new AbortController();
  const callback = () => {};
  target.addEventListener("removed", callback, { signal });
  target.removeEventListener("removed", callback);
  expect(getEventListeners(signal, "abort")).toHaveLength(0);
  expect(typeTableGet(eventListenersFor(target), "removed")).toBeUndefined();

  target.addEventListener("once", callback, { once: true, signal: controller.signal });
  target.addEventListener("merged", callback, { signal: controller.signal });
  const called = () => {};
  proxy.addEventListener("merged", called, { signal: controller.signal });
  proxy.addEventListener("proxy", called, { signal: controller.signal });
  expect(getEventListeners(controller.signal, "abort")).toHaveLength(1);
  target.dispatchEvent(new window.Event("once"));
  expect(typeTableGet(eventListenersFor(target), "once")).toBeUndefined();

  controller.abort();
  for (const type of ["merged", "proxy"]) {
    expect(typeTableGet(eventListenersFor(target), type)).toBeUndefined();
    expect(typeTableGet(eventListenersFor(proxy), type)).toBeUndefined();
  }
  window.close();
});

it("keeps a target's listener table out of its enumerable keys and works when frozen", () => {
  const window = new Window();
  const target = new window.EventTarget();
  const other = new window.EventTarget();
  target.addEventListener("x", () => {});
  // Vitest's toEqual and pretty-format read own enumerable symbols.
  expect(
    Object.getOwnPropertySymbols(target).filter((key) =>
      Object.prototype.propertyIsEnumerable.call(target, key)
    )
  ).toEqual([]);
  expect(target).toEqual(other);
  expect(window.EventTarget.length).toBe(0);
  const list = window.matchMedia("(min-width: 1px)");
  expect(
    Object.getOwnPropertySymbols(list).filter((key) =>
      Object.prototype.propertyIsEnumerable.call(list, key)
    )
  ).toEqual([]);

  const frozen = Object.freeze(new window.EventTarget());
  const calls: string[] = [];
  const first = () => calls.push("first");
  frozen.addEventListener("x", first);
  frozen.addEventListener("y", () => calls.push("second"));
  frozen.dispatchEvent(new window.Event("x"));
  frozen.dispatchEvent(new window.Event("y"));
  frozen.removeEventListener("x", first);
  frozen.dispatchEvent(new window.Event("x"));
  expect(calls).toEqual(["first", "second"]);
  window.close();
});

it("runs MediaQueryList's emptied-list hook on an object that borrows EventTarget's methods", () => {
  const window = new Window();
  const borrowed = Object.create(window.MediaQueryList.prototype) as EventTarget;
  const { addEventListener, removeEventListener } = window.EventTarget.prototype;
  const listener = () => {};
  addEventListener.call(borrowed, "change", listener);
  expect(() => removeEventListener.call(borrowed, "change", listener)).not.toThrow();
  window.close();
});

it("shares a target's listeners with its proxy", () => {
  // A Proxy reads the target's own listener table (EVENT_LISTENERS), so the target's
  // listener counts as a duplicate and a dispatch through the Proxy runs it.
  const window = new Window();
  const target = new window.EventTarget();
  const proxy = new Proxy(target, {});
  const calls: string[] = [];
  const shared = () => calls.push("shared");
  target.addEventListener("x", shared);
  proxy.addEventListener("x", shared);
  proxy.addEventListener("x", () => calls.push("proxied"));
  proxy.dispatchEvent(new window.Event("x"));
  target.dispatchEvent(new window.Event("x"));
  expect(calls).toEqual(["shared", "proxied", "shared", "proxied"]);
  target.removeEventListener("x", shared);
  proxy.dispatchEvent(new window.Event("x"));
  expect(calls.slice(4)).toEqual(["proxied"]);
  window.close();
});

it("removes a once listener before nested dispatch and keeps its new registration", () => {
  const window = new Window();
  const target = new window.EventTarget();
  const calls: string[] = [];
  const dispatch = () => target.dispatchEvent(new window.Event("ping"));
  let reentered = false;
  const once = () => {
    calls.push("once");
    if (!reentered) {
      reentered = true;
      target.addEventListener("ping", once, { once: true });
      dispatch();
    }
  };
  target.addEventListener("ping", once, { once: true });
  target.addEventListener("ping", () => calls.push("regular"));
  dispatch();
  dispatch();
  expect(calls).toEqual(["once", "regular", "once", "regular", "regular"]);
  window.close();
});

it("keeps a re-registered animation listener ahead of the prefixed fallback", () => {
  const window = new Window();
  const target = new window.EventTarget();
  const calls: string[] = [];
  const newer = () => calls.push("new");
  target.addEventListener("webkitAnimationEnd", () => calls.push("prefixed"));
  target.addEventListener(
    "animationend",
    () => {
      calls.push("once");
      target.addEventListener("animationend", newer);
    },
    { once: true }
  );
  target.dispatchEvent(trustedEvent(new window.Event("animationend")));
  target.dispatchEvent(trustedEvent(new window.Event("animationend")));
  expect(calls).toEqual(["once", "new"]);
  window.close();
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

it("reads on* content attributes only from elements", () => {
  const window = new Window();
  const { document } = window;
  // A ProcessingInstruction has its own getAttribute() but no on* handlers.
  const pi = document.createProcessingInstruction("t", "a='1' onclick='1'");
  expect("onclick" in pi).toBe(false);
  document.body.innerHTML = "<button onclick='window.clicks = (window.clicks ?? 0) + 1'></button>";
  const button = document.body.firstChild as unknown as HTMLElement & { onclick: unknown };
  expect(pi.dispatchEvent(new window.Event("click"))).toBe(true);
  document.body.append(pi);
  expect(pi.dispatchEvent(new window.Event("click", { bubbles: true }))).toBe(true);
  expect(typeof button.onclick).toBe("function");
  button.dispatchEvent(new window.Event("click"));
  expect((window as unknown as { clicks: number }).clicks).toBe(1);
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

// user-event cancels an event, then shadows `defaultPrevented` and `preventDefault` on it
// before dispatching; Chromium 158 still sees it canceled.
function canceledWithShadowedFlag(window: Window): NativeEvent {
  const event = new window.MouseEvent("click", { bubbles: true, cancelable: true });
  event.preventDefault();
  Object.defineProperty(event, "defaultPrevented", { get: () => false });
  return event as unknown as NativeEvent;
}

it("returns and acts on the canceled flag, not a shadowed defaultPrevented", async () => {
  const window = new Window({ url: "http://localhost/" });
  const { document } = window;
  document.body.innerHTML =
    '<label id=l><span>x</span><input id=i type=checkbox></label><a id=a href="#jump">a</a>' +
    "<input type=checkbox id=c>";
  const byId = (id: string) => document.getElementById(id) as unknown as HTMLElement;
  const checked = (id: string) => (byId(id) as unknown as { checked: boolean }).checked;

  expect([byId("l").dispatchEvent(canceledWithShadowedFlag(window)), checked("i")]).toEqual([
    false,
    false
  ]);
  expect([byId("c").dispatchEvent(canceledWithShadowedFlag(window)), checked("c")]).toEqual([
    false,
    false
  ]);
  expect(byId("a").dispatchEvent(canceledWithShadowedFlag(window))).toBe(false);
  await new Promise((resolve) => setTimeout(resolve, 20));
  expect(window.location.hash).toBe("");
  window.close();
});

it("cancels and stops through returnValue and cancelBubble without the replaced methods", () => {
  const window = new Window();
  const element = window.document.createElement("div");
  window.document.body.append(element);
  const calls: string[] = [];
  element.addEventListener("click", (event) => {
    Object.defineProperty(event, "preventDefault", { value: () => calls.push("preventDefault") });
    Object.defineProperty(event, "stopPropagation", {
      value: () => calls.push("stopPropagation")
    });
    event.returnValue = false;
    event.cancelBubble = true;
  });
  window.document.body.addEventListener("click", () => calls.push("body"));

  const result = element.dispatchEvent(
    new window.Event("click", { bubbles: true, cancelable: true })
  );

  expect([result, calls]).toEqual([false, []]);
});

it("dispatches by the event's type, not a shadowed type property", () => {
  const window = new Window();
  const element = window.document.createElement("div");
  const calls: string[] = [];
  element.addEventListener("click", () => calls.push("click"));
  element.addEventListener("other", () => calls.push("other"));
  const event = new window.Event("click");
  Object.defineProperty(event, "type", { value: "other" });

  element.dispatchEvent(event);

  expect(calls).toEqual(["click"]);
});

it("computes composedPath() from the current target, not a shadowed currentTarget", () => {
  // Solid's event delegation shadows currentTarget; expected path read from Chromium 158.
  const window = new Window();
  const { document } = window;
  document.body.innerHTML = "<div id=outside></div><div id=host></div>";
  const shadowRoot = document.getElementById("host")!.attachShadow({ mode: "closed" });
  const button = shadowRoot.appendChild(document.createElement("button"));
  button.id = "b";
  let path: unknown[] = [];
  shadowRoot.addEventListener("click", (event) => {
    Object.defineProperty(event, "currentTarget", {
      configurable: true,
      value: document.getElementById("outside")
    });
    path = event
      .composedPath()
      .map((node) => (node as { id?: string }).id || (node as { nodeName?: string }).nodeName);
  });

  button.click();

  expect(path).toEqual(["b", "#document-fragment", "host", "BODY", "HTML", "#document", undefined]);
});

it("runs a detached EventTarget method on the environment's window, as WebIDL does", () => {
  // Chromium 158 calls an operation whose `this` is undefined on the global object.
  const window = new Window({ uncaughtErrors: "host" });
  const body = window.document.body!;
  const { addEventListener, removeEventListener, dispatchEvent } = body;
  const calls: unknown[] = [];
  const listener = (event: Event) => calls.push(event.currentTarget);
  addEventListener("ping", listener);
  removeEventListener.call(undefined, "pong", listener);
  expect(dispatchEvent(new window.Event("ping"))).toBe(true);
  expect(calls).toEqual([window]);
  removeEventListener("ping", listener);
  window.dispatchEvent(new window.Event("ping"));
  expect(calls).toEqual([window]);
  window.close();
});

it("cancels an event whose handler returns false, as the HTML Standard's handlers do", () => {
  // Expected values were read from Chromium 158.
  const window = new Window();
  const { document } = window;
  document.body!.innerHTML = "<form id=f><button id=b>b</button><span id=s>s</span></form>";
  type WithHandlers = EventTarget & { onclick: unknown; onsubmit: unknown };
  const button = document.getElementById("b") as unknown as WithHandlers;
  const span = document.getElementById("s") as unknown as WithHandlers & Element;
  const form = document.getElementById("f") as unknown as WithHandlers;
  const dispatch = (target: EventTarget, type: string, cancelable = true) => {
    const event = new window.MouseEvent(type, { bubbles: true, cancelable });
    return [target.dispatchEvent(event), event.defaultPrevented];
  };

  button.onclick = () => false;
  expect(dispatch(button, "click")).toEqual([false, true]);
  // A non-cancelable event stays uncanceled, and only false itself cancels.
  expect(dispatch(button, "click", false)).toEqual([true, false]);
  const results = [0, "", null, undefined, "false", true].map((value) => {
    button.onclick = () => value;
    return dispatch(button, "click")[0];
  });
  expect(results).toEqual([true, true, true, true, true, true]);

  span.setAttribute("onclick", "return false");
  expect(dispatch(span, "click")).toEqual([false, true]);

  form.onsubmit = () => false;
  expect(dispatch(form, "submit")).toEqual([false, true]);
  window.close();
});

it("takes a beforeunload handler's return value as the event's returnValue", () => {
  // Expected values were read from Chromium 158: any non-null value cancels the event, and
  // becomes its returnValue while that is empty. A plain Event is left alone.
  const window = new Window();
  const handlers = window as unknown as { onbeforeunload: (() => unknown) | null };
  const results = ["x", "", null, undefined, false].map((value) => {
    handlers.onbeforeunload = () => value;
    const event = window.document.createEvent("BeforeUnloadEvent");
    event.initEvent("beforeunload", false, true);
    window.dispatchEvent(event);
    return [event.defaultPrevented, (event as unknown as { returnValue: string }).returnValue];
  });
  expect(results).toEqual([
    [true, "x"],
    [true, ""],
    [false, ""],
    [false, ""],
    [true, "false"]
  ]);
  handlers.onbeforeunload = () => "x";
  const plain = new window.Event("beforeunload", { cancelable: true });
  expect(window.dispatchEvent(plain)).toBe(true);
  window.close();
});

it("reports a throwing listener of a target without a window and goes on dispatching", () => {
  // Chromium 158 reports it at the listener's global, runs the later listeners, and leaves
  // the event ready to dispatch again.
  const window = new Window();
  const messages: string[] = [];
  window.addEventListener("error", (event) => {
    messages.push((event as unknown as InstanceType<typeof window.ErrorEvent>).message);
    event.preventDefault();
  });
  class Store extends window.EventTarget {}
  const calls: string[] = [];
  for (const target of [new window.EventTarget(), new Store()]) {
    target.addEventListener("x", () => {
      calls.push("a");
      throw new TypeError("boom");
    });
    target.addEventListener("x", () => calls.push("b"));
    const event = new window.Event("x");
    expect(target.dispatchEvent(event)).toBe(true);
    expect(event.eventPhase).toBe(0);
    expect(() => target.dispatchEvent(event)).not.toThrow();
  }
  // So is one of a node in a document without a browsing context.
  const detached = window.document.implementation.createHTMLDocument("").createElement("div");
  detached.addEventListener("x", () => {
    throw "detached";
  });
  detached.addEventListener("x", () => calls.push("c"));
  detached.dispatchEvent(new window.Event("x"));

  expect(calls).toEqual(["a", "b", "a", "b", "a", "b", "a", "b", "c"]);
  expect(messages).toEqual([
    "Uncaught TypeError: boom",
    "Uncaught TypeError: boom",
    "Uncaught TypeError: boom",
    "Uncaught TypeError: boom",
    "Uncaught detached"
  ]);
  window.close();
});

it("prefixes an error event's message with Uncaught, as Chromium does", () => {
  // Expected values were read from Chromium 158.
  const window = new Window();
  const reported: unknown[] = [];
  window.addEventListener("error", (event) => {
    const { message, error } = event as unknown as InstanceType<typeof window.ErrorEvent>;
    reported.push(message, error);
    event.preventDefault();
  });
  const custom = new Error("x");
  custom.name = "Custom";
  const values = [new TypeError("boom"), "str", null, { a: 1 }, Object.create(null), custom];
  const div = window.document.createElement("div");
  for (const value of values) {
    div.addEventListener("x", () => {
      throw value;
    });
  }
  div.dispatchEvent(new window.Event("x"));
  expect(reported.filter((_, index) => index % 2 === 0)).toEqual([
    "Uncaught TypeError: boom",
    "Uncaught str",
    "Uncaught null",
    "Uncaught [object Object]",
    "Uncaught [object Object]",
    "Uncaught Custom: x"
  ]);
  expect(reported.filter((_, index) => index % 2 === 1)).toEqual(values);
  // Chromium's ErrorEventInit has no default error.
  expect(new window.ErrorEvent("error").error).toBeUndefined();
  expect(new window.ErrorEvent("error", { error: null }).error).toBeNull();
  window.close();
});

it("rejects a listener that is neither an object nor null, as WebIDL's EventListener does", () => {
  const window = new Window();
  const body = window.document.body!;
  const results = [5, "s", true, 0, Symbol.iterator, null, undefined, {}].map((value) => {
    try {
      body.addEventListener("x", value as never);
      body.removeEventListener("x", value as never);
      return "ok";
    } catch (error) {
      return (error as Error).message;
    }
  });
  const message =
    "Failed to execute 'addEventListener' on 'EventTarget': parameter 2 is not of type 'Object'.";
  expect(results).toEqual([message, message, message, message, message, "ok", "ok", "ok"]);
  window.close();
});

it("doesn't take a load event fired in a document to its window", () => {
  // The HTML Standard's Document "get the parent" is null for load, as in Chromium 158.
  const window = new Window();
  const { document } = window;
  const calls: string[] = [];
  const listener = (event: Event) => calls.push(`${event.eventPhase}`);
  window.addEventListener("load", listener, true);
  window.addEventListener("load", listener);
  const image = document.createElement("img");
  document.body!.append(image);
  let pathLength = 0;
  image.addEventListener("load", (event) => (pathLength = event.composedPath().length));
  image.dispatchEvent(new window.Event("load", { bubbles: true }));
  document.dispatchEvent(new window.Event("load", { bubbles: true }));
  expect(calls).toEqual([]);
  expect(pathLength).toBe(4);
  // Fired at the window, it reaches the window's listeners.
  window.removeEventListener("load", listener, true);
  window.addEventListener("load", (event) => calls.push(`${event.composedPath().length}`));
  window.dispatchEvent(new window.Event("load"));
  expect(calls).toEqual(["2", "1"]);
  window.close();
});

it("tags a subclass of EventTarget with the interface it extends", () => {
  const window = new Window();
  class Store extends window.EventTarget {}
  class SubStore extends Store {}
  const tag = (value: unknown) => Object.prototype.toString.call(value);
  expect([new Store(), new SubStore(), new window.EventTarget()].map(tag)).toEqual([
    "[object EventTarget]",
    "[object EventTarget]",
    "[object EventTarget]"
  ]);
  expect(
    [window.document, window.document.createDocumentFragment(), window.Node.prototype].map(tag)
  ).toEqual(["[object Document]", "[object DocumentFragment]", "[object Node]"]);
  window.close();
});

it("runs no on* field of a page's own EventTarget subclass, as Chromium", () => {
  // bits-ui's avatar test stubs Image this way; calling onload twice set two timers.
  const window = new Window();
  const calls: string[] = [];
  class FakeImage extends window.EventTarget {
    onload: ((event: Event) => void) | null = () => calls.push("onload");
    constructor() {
      super();
      this.addEventListener("load", (event) => this.onload?.(event as unknown as Event));
    }
  }
  class SubImage extends FakeImage {}
  new FakeImage().dispatchEvent(new window.Event("load"));
  new SubImage().dispatchEvent(new window.Event("load"));
  expect(calls).toEqual(["onload", "onload"]);
  // A runtime interface's on* property is still its handler.
  const query = window.matchMedia("(min-width: 1px)");
  query.onchange = () => calls.push("onchange");
  query.dispatchEvent(new window.Event("change"));
  const fonts = window.document.fonts as unknown as {
    dispatchEvent(event: unknown): boolean;
    onloadingdone: (() => void) | null;
  };
  fonts.onloadingdone = () => calls.push("onloadingdone");
  fonts.dispatchEvent(new window.Event("loadingdone"));
  expect(calls).toEqual(["onload", "onload", "onchange", "onloadingdone"]);
  window.close();
});

it("activates a link, label or button for a click at any node inside it, as Chromium", () => {
  const window = new Window(
    "<form id=f><button id=sb><svg id=icon><path id=p></path></svg><span id=sp>go</span></button></form>" +
      "<label><svg id=licon></svg><input type=checkbox id=cb></label>" +
      "<a id=a href='#frag'><svg id=aicon></svg></a>"
  );
  const document = window.document;
  const submits: string[] = [];
  document.getElementById("f")!.addEventListener("submit", (event) => {
    submits.push((event as unknown as { submitter: { id: string } }).submitter.id);
    event.preventDefault();
  });
  const click = (node: { dispatchEvent(event: NativeEvent): boolean }) =>
    node.dispatchEvent(
      new window.MouseEvent("click", { bubbles: true, cancelable: true }) as unknown as NativeEvent
    );

  click(document.getElementById("icon")!);
  click(document.getElementById("p")!);
  click(document.getElementById("sp")!.firstChild!);
  expect(submits).toEqual(["sb", "sb", "sb"]);

  click(document.getElementById("licon")!);
  expect((document.getElementById("cb") as unknown as { checked: boolean }).checked).toBe(true);

  click(document.getElementById("aicon")!);
  expect(window.location.hash).toBe("#frag");

  // A click that doesn't bubble only activates its target, and only a MouseEvent activates.
  document
    .getElementById("p")!
    .dispatchEvent(new window.MouseEvent("click", { cancelable: true }) as unknown as NativeEvent);
  document
    .getElementById("p")!
    .dispatchEvent(new window.Event("click", { bubbles: true }) as unknown as NativeEvent);
  expect(submits).toEqual(["sb", "sb", "sb"]);
});

it("finds a click's activation target among ancestors without wrappers", () => {
  const window = new Window("<main></main>");
  const document = window.document;
  const main = document.querySelector("main")!;
  main.innerHTML =
    "<form><div><button><div><div><svg><path id=p></path></svg></div></div></button></div></form>" +
    "<div><div><div><svg><path id=q></path></svg></div></div></div>";
  const submits: string[] = [];
  main.addEventListener("submit", (event) => {
    submits.push("submit");
    event.preventDefault();
  });
  const click = () =>
    new window.MouseEvent("click", { bubbles: true, cancelable: true }) as unknown as NativeEvent;
  document.getElementById("p")!.dispatchEvent(click());
  expect(submits).toEqual(["submit"]);

  // The search reads the names of ancestors without wrappers rather than wrapping them.
  const path = document.getElementById("q")!;
  resetRuntimeStats(true);
  path.dispatchEvent(click());
  const created = getRuntimeStats().wrappers.created;
  resetRuntimeStats(false);
  expect(created).toBe(0);
});

it("dispatches composed events without wrapping ancestors when no shadow root exists", () => {
  const window = new Window("<main></main>");
  const main = window.document.querySelector("main")!;
  main.innerHTML = "<div><div><div><div><span></span></div></div></div></div>";
  const span = main.querySelector("span")!;
  const seen: string[] = [];
  main.addEventListener("x", (event) => seen.push(eventTargetNodeName(event)));
  resetRuntimeStats(true);
  span.dispatchEvent(new window.Event("x", { bubbles: true, composed: true }));
  span.dispatchEvent(new window.Event("x", { bubbles: true, composed: true }));
  const created = getRuntimeStats().wrappers.created;
  resetRuntimeStats(false);
  expect(seen).toEqual(["SPAN", "SPAN"]);
  expect(created).toBe(0);
});

it("compiles a handler content attribute once per value, with Chromium's scope", () => {
  const window = new Window(
    "<form id=f><input id=txt name=txt value=v></form><button id=b onclick='return 1'>b</button>"
  );
  const document = window.document;
  type WithHandler = { onclick: ((event: unknown) => unknown) | null };
  const button = document.getElementById("b")! as unknown as WithHandler & Element;
  const handler = button.onclick;
  expect(String(handler)).toBe("function onclick(event) {\nreturn 1\n}");
  document.body!.appendChild(document.createElement("i"));
  expect(button.onclick).toBe(handler);
  button.setAttribute("onclick", "return 1");
  expect(button.onclick).toBe(handler);
  button.setAttribute("onclick", "return 2");
  expect(button.onclick).not.toBe(handler);

  // The element, its form owner, then the document are in scope, before the window.
  const state = window as Window & { result?: unknown[] };
  const input = document.getElementById("txt")!;
  input.setAttribute(
    "onclick",
    "result = [value, form.id, typeof getElementById, typeof event, this === txt]"
  );
  input.dispatchEvent(new window.MouseEvent("click") as unknown as NativeEvent);
  expect(state.result).toEqual(["v", "f", "function", "object", true]);

  // An SVG element's handler names its parameter evt.
  const svg = document.createElementNS("http://www.w3.org/2000/svg", "svg");
  svg.setAttribute("onclick", "return evt.type");
  expect(String((svg as unknown as WithHandler).onclick)).toBe(
    "function onclick(evt) {\nreturn evt.type\n}"
  );
});

it("reports a syntax error in a handler content attribute and leaves no handler", () => {
  const window = new Window("<button id=b>b</button>");
  const button = window.document.getElementById("b")! as unknown as Element & {
    onclick: unknown;
  };
  const errors: string[] = [];
  window.addEventListener("error", (event) => {
    errors.push((event as unknown as { error: Error }).error.name);
    event.preventDefault();
  });
  button.setAttribute("onclick", "this is not js (");
  expect(button.onclick).toBeNull();
  expect(errors).toEqual(["SyntaxError"]);
  // A source that would close the function early is a syntax error too.
  button.setAttribute("onclick", "}; (function () {");
  expect(button.onclick).toBeNull();
  expect(errors).toEqual(["SyntaxError", "SyntaxError"]);
});

it("lets a content attribute set after the property replace the handler", () => {
  const window = new Window("<button id=b>b</button>");
  const button = window.document.getElementById("b")! as unknown as Element & {
    onclick: unknown;
  };
  const state = window as Window & { x?: number };
  const calls: string[] = [];
  button.onclick = () => calls.push("property");
  button.setAttribute("onclick", "x = 1");
  button.dispatchEvent(new window.MouseEvent("click") as unknown as NativeEvent);
  expect([calls, state.x, typeof button.onclick]).toEqual([[], 1, "function"]);

  // A namespaced onclick attribute is no handler attribute.
  button.removeAttribute("onclick");
  const property = () => calls.push("property");
  button.onclick = property;
  button.setAttributeNS("https://example.com/attributes", "onclick", "x = 2");
  expect(button.onclick).toBe(property);
  button.removeAttributeNS("https://example.com/attributes", "onclick");

  // Removing the attribute removes the handler, whichever set it last.
  button.setAttribute("onclick", "x = 3");
  button.onclick = () => calls.push("again");
  button.removeAttribute("onclick");
  expect(button.onclick).toBeNull();
  button.dispatchEvent(new window.MouseEvent("click") as unknown as NativeEvent);
  expect(calls).toEqual([]);
});

it("runs only the handlers an interface defines, as Chromium 158", () => {
  const window = new Window();
  const document = window.document as unknown as Record<string, unknown> & {
    dispatchEvent(event: unknown): boolean;
  };
  const calls: string[] = [];
  document.onfreeze = () => calls.push("freeze");
  document.onwebkitanimationend = () => calls.push("webkitAnimationEnd");
  document.onexpando = () => calls.push("expando");
  document.dispatchEvent(new window.Event("freeze"));
  // A prefixed handler listens for its camel-cased type only.
  document.dispatchEvent(new window.Event("webkitanimationend"));
  document.dispatchEvent(new window.Event("webkitAnimationEnd"));
  // An on* property no interface defines is an expando, not a handler.
  document.dispatchEvent(new window.Event("expando"));
  expect(calls).toEqual(["freeze", "webkitAnimationEnd"]);
});

it("retargets an internal relatedTarget under an own getter, as Chromium 158", () => {
  // @ariakit/test shadows event members with own getter-only properties; dispatch
  // retargets the internal relatedTarget and listeners see the own getter.
  const window = new Window();
  const { document } = window;
  document.body.innerHTML = "<div id=host></div><button id=btn></button>";
  const host = document.getElementById("host")!;
  const button = document.getElementById("btn")!;
  const root = host.attachShadow({ mode: "open" });
  root.innerHTML = "<span id=a>a</span><span id=b>b</span>";
  const a = root.getElementById("a")!;
  const b = root.getElementById("b")!;
  const log: string[] = [];
  const name = (target: unknown) => (target as { id?: string } | null)?.id ?? String(target);
  for (const [label, target] of [
    ["doc", document],
    ["root", root],
    ["host", host]
  ] as const) {
    for (const type of ["mouseover", "focusin"]) {
      target.addEventListener(type, (event) => {
        const related = (event as unknown as MouseEvent).relatedTarget;
        log.push(`${type}:${label}:${name(event.target)}:${name(related)}`);
      });
    }
  }
  for (const [Ctor, type] of [
    [window.MouseEvent, "mouseover"],
    [window.FocusEvent, "focusin"]
  ] as const) {
    expect(typeof Object.getOwnPropertyDescriptor(Ctor.prototype, "relatedTarget")?.get).toBe(
      "function"
    );
    const event = new Ctor(type, { bubbles: true, composed: true, relatedTarget: b as never });
    expect(Object.keys(event)).not.toContain("relatedTarget");
    Object.defineProperty(event, "relatedTarget", { configurable: true, get: () => button });
    expect(() => a.dispatchEvent(event)).not.toThrow();
    expect([event.target, event.relatedTarget]).toEqual([null, button]);
  }
  expect(log).toEqual(["mouseover:root:a:btn", "focusin:root:a:btn"]);
});

it("retargets relatedTarget and stops the path at its host, as Chromium 158", () => {
  const window = new Window();
  const { document } = window;
  document.body.innerHTML = "<div id=host></div><button id=btn></button>";
  const host = document.getElementById("host")!;
  const button = document.getElementById("btn")!;
  const root = host.attachShadow({ mode: "open" });
  root.innerHTML = "<span id=a>a</span><span id=b>b</span>";
  const a = root.getElementById("a")!;
  const b = root.getElementById("b")!;
  const log: string[] = [];
  const name = (target: unknown) => (target as { id?: string } | null)?.id ?? String(target);
  const listen = (label: string, target: EventTarget) =>
    target.addEventListener("mouseover", (event) => {
      const mouse = event as MouseEvent;
      log.push(`${label}:${name(mouse.target)}:${name(mouse.relatedTarget)}`);
    });
  listen("doc", document);
  listen("root", root);
  listen("host", host);
  const over = (target: { dispatchEvent(event: NativeEvent): boolean }, relatedTarget: object) => {
    const event = new window.MouseEvent("mouseover", {
      bubbles: true,
      composed: true,
      relatedTarget: relatedTarget as never
    });
    const result = target.dispatchEvent(event);
    return { event, result };
  };

  // Within one shadow tree: the path stops at the shadow root.
  const inside = over(a, b).event;
  expect(log).toEqual(["root:a:b"]);
  // After dispatch, targets in a shadow tree are cleared.
  expect([inside.target, inside.relatedTarget]).toEqual([null, null]);

  log.length = 0;
  const out = over(a, button).event;
  expect(log).toEqual(["root:a:btn", "host:host:btn", "doc:host:btn"]);
  expect([out.target, out.relatedTarget]).toEqual([host, button]);

  log.length = 0;
  const into = over(button, a).event;
  expect(log).toEqual(["doc:btn:host"]);
  expect(into.relatedTarget).toBe(host);

  // At the host from inside its shadow tree, nothing runs.
  log.length = 0;
  const atHost = over(host, a);
  expect(log).toEqual([]);
  expect(atHost.result).toBe(true);
  expect(atHost.event.target).toBeNull();
});

it("keeps focus events between two elements of one shadow tree inside it", () => {
  const window = new Window();
  const { document } = window;
  document.body.innerHTML = "<div id=host></div><input id=outside>";
  const host = document.getElementById("host")!;
  const root = host.attachShadow({ mode: "open" });
  root.innerHTML = "<input id=a><input id=b>";
  const log: string[] = [];
  const name = (target: unknown) => (target as { id?: string } | null)?.id ?? "null";
  document.addEventListener("focusin", (event) => {
    log.push(`doc:${name(event.target)}:${name((event as unknown as FocusEvent).relatedTarget)}`);
  });
  root.addEventListener("focusin", (event) => {
    log.push(`root:${name(event.target)}:${name((event as unknown as FocusEvent).relatedTarget)}`);
  });
  (root.getElementById("a") as HTMLElement).focus();
  (root.getElementById("b") as HTMLElement).focus();
  (document.getElementById("outside") as HTMLElement).focus();
  expect(log).toEqual(["root:a:null", "doc:host:null", "root:b:a", "doc:outside:host"]);
});

it("leaves a composed event's target at the host after dispatch, and a closed one's null", () => {
  const window = new Window();
  const { document } = window;
  const host = document.body.appendChild(document.createElement("div"));
  const root = host.attachShadow({ mode: "closed" });
  const inner = root.appendChild(document.createElement("span"));
  const composed = new window.Event("x", { bubbles: true, composed: true });
  inner.dispatchEvent(composed);
  const local = new window.Event("x", { bubbles: true });
  inner.dispatchEvent(local);
  expect(composed.target).toBe(host);
  expect(local.target).toBeNull();
  // A detached host too.
  const detached = document.createElement("div");
  const detachedInner = detached
    .attachShadow({ mode: "open" })
    .appendChild(document.createElement("b"));
  const event = new window.Event("x", { bubbles: true, composed: true });
  detachedInner.dispatchEvent(event);
  expect(event.target).toBe(detached);
});

it("converts event init members as WebIDL does and keeps attributes on the prototypes", () => {
  const window = new Window();
  const event = new window.MouseEvent("click", {
    clientX: "10",
    clientY: 1.5,
    button: "1",
    buttons: 2.7,
    ctrlKey: 1,
    detail: "3",
    screenX: null,
    bubbles: "yes"
  } as unknown as Record<string, never>);
  expect([
    event.clientX,
    event.clientY,
    event.button,
    event.buttons,
    event.ctrlKey,
    event.detail,
    event.screenX,
    event.bubbles
  ]).toEqual([10, 1, 1, 2, true, 3, 0, true]);
  expect(Object.keys(event)).toEqual(["isTrusted"]);
  for (const name of ["clientX", "button", "altKey"]) {
    expect(typeof Object.getOwnPropertyDescriptor(window.MouseEvent.prototype, name)?.get).toBe(
      "function"
    );
  }
  expect([event.layerX, event.movementX, event.sourceCapabilities]).toEqual([10, 0, null]);
  // A pointer event keeps fractional coordinates, as in Chromium.
  expect(new window.PointerEvent("pointermove", { clientX: 1.5 }).clientX).toBe(1.5);
  const wheel = new window.WheelEvent("wheel", { deltaY: 120 });
  expect([wheel.wheelDeltaY, wheel.wheelDelta, wheel.DOM_DELTA_LINE]).toEqual([-120, -120, 1]);
  expect(Object.hasOwn(wheel, "DOM_DELTA_LINE")).toBe(false);
  const pointer = new window.PointerEvent("pointerdown");
  expect([pointer.altitudeAngle, pointer.azimuthAngle, pointer.width]).toEqual([Math.PI / 2, 0, 1]);
  expect(new window.InputEvent("input").getTargetRanges()).toEqual([]);
  const composition = new window.CompositionEvent("compositionstart");
  composition.initCompositionEvent("compositionend", true, false, null, "x");
  expect([composition.type, composition.data]).toEqual(["compositionend", "x"]);
  expect(new window.StorageEvent("storage").key).toBeNull();
  expect(new window.CustomEvent("c", { detail: { a: 1 } }).detail).toEqual({ a: 1 });
});

it("dispatches the original event on a signal without running abort steps", () => {
  const window = new Window();
  const controller = new window.AbortController();
  const { signal } = controller;
  const event = new window.Event("abort", { cancelable: true });
  const request = new window.Request("https://example.org", { signal });
  const dependent = window.AbortSignal.any([signal]);
  const seen: unknown[] = [];
  const target = new window.EventTarget();
  signal.addEventListener("abort", () => target.dispatchEvent(new window.Event("check")));
  target.addEventListener("check", () => seen.push("check"), { signal });
  signal.onabort = (e) =>
    seen.push([
      e === (event as unknown),
      e.target === signal,
      e.currentTarget === signal,
      e.isTrusted,
      signal.aborted
    ]);
  signal.addEventListener("abort", (e) => e.preventDefault(), { once: true });
  expect(signal.dispatchEvent(event)).toBe(false);
  expect(event.target).toBe(signal);
  expect(event.currentTarget).toBeNull();
  expect(signal.aborted).toBe(false);
  expect(request.signal.aborted).toBe(false);
  expect(dependent.aborted).toBe(false);
  target.dispatchEvent(new window.Event("check"));
  controller.abort("reason");
  controller.abort();
  target.dispatchEvent(new window.Event("check"));
  expect(seen).toEqual([
    "check",
    [true, true, true, false, false],
    "check",
    [false, true, true, true, true]
  ]);
  expect(request.signal.reason).toBe("reason");
  expect(dependent.reason).toBe("reason");
  expect(signal).toBeInstanceOf(globalThis.AbortSignal);
  const host = new globalThis.AbortController();
  expect(host.signal.dispatchEvent(new globalThis.Event("abort"))).toBe(true);
  expect(host.signal.dispatchEvent).toBe(globalThis.AbortSignal.prototype.dispatchEvent);
  window.close();
});

it("fires the source abort before its already-aborted dependents", () => {
  const window = new Window();
  const controller = new window.AbortController();
  const { signal } = controller;
  const dependent = window.AbortSignal.any([signal]);
  const calls: string[] = [];
  const listener = () => calls.push(`source: ${dependent.aborted}`);
  signal.addEventListener("abort", listener);
  dependent.addEventListener("abort", () => {
    calls.push("dependent");
    signal.removeEventListener("abort", listener);
  });
  controller.abort();
  expect(calls).toEqual(["source: true", "dependent"]);
  window.close();
});

it("keeps a wrapped signal's request active across synthetic window and Node events", () => {
  const window = new Window();
  const controller = new window.AbortController();
  const { signal } = controller;
  const add = signal.addEventListener.bind(signal);
  signal.addEventListener = (...args: Parameters<typeof add>) => add(...args);
  const request = new window.Request("https://example.org", { signal });
  const calls: string[] = [];
  signal.addEventListener("abort", () => calls.push("listener"));
  signal.onabort = (e) => {
    calls.push("handler");
    e.preventDefault();
  };
  for (const Event of [window.Event, globalThis.Event]) {
    const event = new Event("abort", { cancelable: true });
    expect(signal.dispatchEvent(event)).toBe(false);
    expect(event.defaultPrevented).toBe(true);
    expect(calls.splice(0)).toEqual(["listener", "handler"]);
    expect(signal.aborted).toBe(false);
    expect(request.signal.aborted).toBe(false);
  }
  controller.abort("done");
  expect(request.signal.reason).toBe("done");
  expect(calls).toEqual(["listener", "handler"]);
  window.close();
});

it("isolates forwarded Node cancellation listeners from script observers", async () => {
  const window = new Window();
  const controller = new window.AbortController();
  const { signal } = controller;
  const target = new globalThis.EventTarget();
  const calls: string[] = [];
  const add = signal.addEventListener.bind(signal);
  const observe = () => calls.push("observer");
  signal.addEventListener = (...args: Parameters<typeof add>) => {
    add("abort", observe, { once: true });
    add(...args);
  };
  const request = new globalThis.Request("https://example.org", { signal });
  const timer = delay(1, "live", { signal });
  target.addEventListener("ping", () => calls.push("ping"), { signal });
  addAbortListener(signal, () => calls.push("canceled"));
  signal.dispatchEvent(new window.Event("abort"));
  target.dispatchEvent(new globalThis.Event("ping"));
  expect(await timer).toBe("live");
  expect(request.signal.aborted).toBe(false);
  expect(calls).toEqual(["observer", "ping"]);
  const pending = delay(1000, null, { signal });
  controller.abort("done");
  await expect(pending).rejects.toMatchObject({ name: "AbortError", cause: "done" });
  target.dispatchEvent(new globalThis.Event("ping"));
  expect(request.signal.reason).toBe("done");
  expect(calls).toEqual(["observer", "ping", "canceled", "observer"]);
  window.close();
});

it("dispatches original host events without consuming Node abort subscriptions", () => {
  const window = new Window();
  const controller = new window.AbortController();
  const { signal } = controller;
  const request = new globalThis.Request("https://example.org", { signal });
  const detail = { value: 42 };
  const event = Object.preventExtensions(
    new globalThis.CustomEvent("abort", { detail, cancelable: true })
  );
  const seen: unknown[] = [];
  signal.addEventListener(
    "abort",
    (e) => {
      seen.push(e, (e as CustomEvent).detail, e.target, e.currentTarget);
      e.preventDefault();
    },
    { once: true }
  );
  signal.onabort = (e) => seen.push(e, e.currentTarget, e.defaultPrevented);
  expect(signal.dispatchEvent(event)).toBe(false);
  expect(seen).toEqual([event, detail, signal, signal, event, signal, true]);
  expect(seen[0]).toBe(event);
  expect(seen[4]).toBe(event);
  expect(event.target).toBe(signal);
  expect(event.currentTarget).toBeNull();
  expect(request.signal.aborted).toBe(false);
  controller.abort("done");
  expect(request.signal.reason).toBe("done");
  expect(seen).toHaveLength(10);
  window.close();
});

it("honors listener order, removal and nested dispatch with host signal events", () => {
  const window = new Window();
  const { signal } = new window.AbortController();
  const log: unknown[] = [];
  const outer = new globalThis.Event("progress");
  const inner = new globalThis.Event("progress");
  const removed = () => log.push("removed");
  signal.addEventListener("progress", removed);
  signal.addEventListener(
    "progress",
    {
      handleEvent(e) {
        log.push(e, e.currentTarget);
        signal.removeEventListener("progress", removed);
        try {
          signal.dispatchEvent(outer);
        } catch (error) {
          log.push((error as Error).name);
        }
        signal.dispatchEvent(inner);
        e.stopImmediatePropagation();
      }
    },
    { capture: true, once: true }
  );
  signal.addEventListener("progress", (e) => log.push(e, e.currentTarget));
  signal.dispatchEvent(outer);
  expect(log).toEqual([outer, signal, "InvalidStateError", inner, signal]);
  const empty = new globalThis.Event("empty");
  signal.dispatchEvent(empty);
  expect(empty.target).toBe(signal);
  window.close();
});

it("registers once listeners without touching Error hooks or reading options twice", () => {
  const window = new Window();
  const { signal } = new window.AbortController();
  const previous = Object.getOwnPropertyDescriptor(Error, "stackTraceLimit")!;
  const calls: string[] = [];
  try {
    Object.defineProperty(Error, "stackTraceLimit", { writable: false });
    signal.addEventListener(
      "abort",
      function abort() {
        calls.push("listener");
      },
      {
        get once() {
          calls.push("once");
          return true;
        }
      }
    );
    signal.addEventListener("abort", () => calls.push("second"), { once: true });
  } finally {
    Object.defineProperty(Error, "stackTraceLimit", previous);
  }
  signal.dispatchEvent(new window.Event("abort"));
  signal.dispatchEvent(new window.Event("abort"));
  expect(calls).toEqual(["once", "listener", "second"]);
  window.close();
});

it("defines on* handlers on the GlobalEventHandlers interfaces, not EventTarget (Chromium)", async () => {
  const window = new Window() as any;
  const { document } = window;
  const onNames = (object: object) =>
    Object.getOwnPropertyNames(object).filter((name) => name.startsWith("on"));
  expect(onNames(window.EventTarget.prototype)).toEqual([]);
  expect(onNames(window.Node.prototype)).toEqual([]);
  for (const prototype of [
    window.HTMLElement.prototype,
    window.SVGElement.prototype,
    window.MathMLElement.prototype,
    window.Document.prototype
  ]) {
    expect(onNames(prototype)).toContain("onclick");
  }
  expect(onNames(window.Element.prototype)).toEqual([
    "onbeforecopy",
    "onbeforecut",
    "onbeforepaste",
    "onfullscreenchange",
    "onfullscreenerror",
    "onsearch",
    "onwebkitfullscreenchange",
    "onwebkitfullscreenerror"
  ]);
  const div = document.createElement("div");
  const text = document.createTextNode("x");
  expect([
    "onclick" in text,
    "onclick" in document.createDocumentFragment(),
    "onclick" in new window.EventTarget(),
    "onhashchange" in div,
    "onfocusin" in div,
    "onvisibilitychange" in document,
    "onvisibilitychange" in div
  ]).toEqual([false, false, false, false, false, true, false]);

  // A plain property on a Text node or an EventTarget is no event handler.
  const calls: string[] = [];
  text.onclick = () => calls.push("text");
  text.dispatchEvent(new window.Event("click"));
  const target = new window.EventTarget();
  target.onclick = () => calls.push("target");
  target.dispatchEvent(new window.Event("click"));
  div.onclick = () => calls.push("div");
  div.dispatchEvent(new window.Event("click"));
  // A content attribute runs only where the interface has the handler: onmessage is body's,
  // frameset's and Window's, not a div's.
  document.body.innerHTML = `<div onmessage="window.messaged = 1" onclick="window.clicked = 1"></div>`;
  const withAttributes = document.body.firstChild;
  withAttributes.dispatchEvent(new window.Event("message"));
  withAttributes.dispatchEvent(new window.Event("click"));
  expect([window.messaged, window.clicked]).toEqual([undefined, 1]);
  const controller = new window.AbortController();
  controller.signal.onabort = () => calls.push("abort");
  controller.abort();
  expect(calls).toEqual(["div", "abort"]);

  // FileReader's handlers are accessors: one runs where it was set among the listeners.
  const reader = new window.FileReader();
  const order: string[] = [];
  reader.onprogress = () => order.push("onprogress");
  reader.addEventListener("progress", () => order.push("listener"));
  const loaded = new Promise((resolve) => reader.addEventListener("loadend", resolve));
  reader.readAsText(new window.Blob(["abc"]));
  await loaded;
  expect(order).toEqual(["onprogress", "listener"]);
  window.close();
});

it("runs an on* content attribute after a page replaces the prototype's accessor", () => {
  // zone.js wraps HTMLElement.prototype's on* accessors and jest.spyOn(proto, "onclick", "get")
  // replaces a getter before the first dispatch. Chromium 158 still runs the content attribute.
  const window = new Window() as any;
  const { document } = window;
  const prototype = window.HTMLElement.prototype;
  const original = Object.getOwnPropertyDescriptor(prototype, "onclick")!;
  Object.defineProperty(prototype, "onclick", {
    configurable: true,
    enumerable: true,
    get() {
      return original.get!.call(this);
    },
    set(value) {
      original.set!.call(this, value);
    }
  });
  const getter = vi.spyOn(prototype, "onkeydown", "get");
  try {
    document.body.innerHTML = `<button onclick="window.hit++" onkeydown="window.keyed++"></button>`;
    window.hit = 0;
    window.keyed = 0;
    const button = document.body.firstChild;
    button.click();
    button.dispatchEvent(new window.KeyboardEvent("keydown"));
    expect([window.hit, window.keyed]).toEqual([1, 1]);

    // Property handlers set through the replaced accessors run too.
    button.onclick = () => (window.hit += 10);
    button.onkeydown = () => (window.keyed += 10);
    button.click();
    button.dispatchEvent(new window.KeyboardEvent("keydown"));
    expect([window.hit, window.keyed, typeof button.onkeydown]).toEqual([11, 11, "function"]);
  } finally {
    getter.mockRestore();
    Object.defineProperty(prototype, "onclick", original);
    window.close();
  }
});

it("marks the events the runtime fires on its own as trusted (Chromium)", async () => {
  const window = new Window() as any;
  const { document } = window;
  const trusted: Record<string, boolean> = {};
  const record = (target: any, type: string, name: string) =>
    new Promise<void>((resolve) =>
      target.addEventListener(
        type,
        (event: NativeEvent) => {
          trusted[name] = event.isTrusted;
          resolve();
        },
        { once: true }
      )
    );
  const details = document.createElement("details");
  document.body.append(details);
  const form = document.createElement("form");
  document.body.append(form);
  const reader = new window.FileReader();
  const audio = document.createElement("audio");
  const fired = [
    record(details, "toggle", "details toggle"),
    record(form, "reset", "form reset"),
    record(window, "message", "postMessage"),
    record(document, "selectionchange", "selectionchange"),
    record(reader, "load", "FileReader load"),
    record(audio, "play", "media play")
  ];
  details.open = true;
  form.reset();
  window.postMessage("x", "*");
  window.getSelection().selectAllChildren(document.body);
  reader.readAsText(new window.Blob(["a"]));
  void audio.play().catch(() => {});
  await Promise.all(fired);
  expect(trusted).toEqual({
    "details toggle": true,
    "form reset": true,
    postMessage: true,
    selectionchange: true,
    "FileReader load": true,
    "media play": true
  });
  window.close();
});
