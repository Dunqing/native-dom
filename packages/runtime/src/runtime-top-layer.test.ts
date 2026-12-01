// <dialog> and popovers. Each expectation was checked against Chromium 158.0.8127.36
// (local Playwright; user input with Playwright's real mouse and keyboard).
import { describe, expect, it } from "vite-plus/test";
import { Window } from "./index.js";

type El = HTMLElement & Record<string, any>;

const tick = (ms = 0) => new Promise((resolve) => setTimeout(resolve, ms));

function setup(html: string) {
  const window = new Window();
  const { document } = window;
  document.body.innerHTML = html;
  const get = (id: string) => document.getElementById(id) as unknown as El;
  const active = () => {
    const element = document.activeElement as unknown as El | null;
    return element?.id || element?.tagName;
  };
  // The user's input as the browser-mode shim reports it: a keydown is reported, then
  // dispatched (untrusted); presses report their pointerdown and pointerup targets.
  const userInput = (input: object) =>
    (window as unknown as Record<symbol, (input: object) => void>)[
      Symbol.for("nativeDom.userInput")
    ](input);
  const press = (
    key: string,
    target: El = (document.activeElement ?? document.body) as unknown as El
  ) => {
    const listener = () => userInput({ type: "keydown", key });
    window.addEventListener("keydown", listener, true);
    const event = new window.KeyboardEvent("keydown", {
      key,
      bubbles: true,
      cancelable: true
    });
    target.dispatchEvent(event as unknown as Event);
    window.removeEventListener("keydown", listener, true);
  };
  const click = (target: El) => {
    userInput({ type: "pointerdown", target });
    userInput({ type: "press", focus: null });
    userInput({ type: "pointerup", target });
  };
  const log: string[] = [];
  const watch = (id: string) => {
    const element = get(id);
    for (const type of ["beforetoggle", "toggle", "cancel", "close"]) {
      element.addEventListener(type, (event: any) =>
        log.push(`${id}:${type}${event.newState ? `:${event.newState}` : ""}`)
      );
    }
  };
  return { window, document, get, active, press, click, log, watch };
}

describe("dialog", () => {
  it("focuses as Chromium's dialog focusing steps do and restores focus on close", () => {
    const cases: Array<[string, string]> = [
      ["<p>x</p><button id=b1>1</button><input id=i>", "b1"],
      ["<button id=b1>1</button><input id=i autofocus>", "i"],
      ["<p>x</p>", "d"],
      ["<button tabindex=-1 id=a>a</button><button id=b>b</button>", "a"],
      ["<button disabled id=a>a</button><a href=# id=b>b</a>", "b"],
      ["<div><span tabindex=0 id=a>a</span></div>", "a"]
    ];
    for (const [content, expected] of cases) {
      const { get, active } = setup(`<button id=out>o</button><dialog id=d>${content}</dialog>`);
      get("out").focus();
      get("d").showModal();
      expect(active()).toBe(expected);
      get("d").close();
      expect(active()).toBe("out");
    }
    // Chromium ignores the dialog's own autofocus attribute here.
    const { get, active } = setup("<dialog id=d autofocus><button id=b1>1</button></dialog>");
    get("d").showModal();
    expect(active()).toBe("b1");
    // show() runs the same steps; a shadow tree's focusable element takes focus.
    const shadow = setup("<dialog id=d><div id=h></div></dialog>");
    const root = shadow.get("h").attachShadow({ mode: "open" });
    root.innerHTML = "<button id=s>s</button>";
    shadow.get("d").show();
    expect(shadow.active()).toBe("h");
    expect((root as any).activeElement.id).toBe("s");
  });

  it("makes the rest of the document inert while modal", () => {
    const { get, active } = setup(
      "<button id=out>o</button><dialog id=d><button id=b1>1</button></dialog><div id=p popover=manual><button id=pb>p</button></div>"
    );
    get("d").showModal();
    get("out").focus();
    expect(active()).toBe("b1");
    // Popovers shown above a modal dialog are inert too.
    get("p").showPopover();
    get("pb").focus();
    expect(active()).toBe("b1");
    // click() still runs on inert elements.
    let clicks = 0;
    get("out").addEventListener("click", () => clicks++);
    get("out").click();
    expect(clicks).toBe(1);
    get("d").close();
    get("out").focus();
    expect(active()).toBe("out");
  });

  it("fires beforetoggle, toggle and close as Chromium does", async () => {
    const { get, log, watch } = setup("<dialog id=d></dialog>");
    watch("d");
    const d = get("d");
    d.showModal();
    log.push("sync");
    await tick();
    d.close("x");
    queueMicrotask(() => log.push("micro"));
    await tick(5);
    expect(log).toEqual([
      "d:beforetoggle:open",
      "sync",
      "d:toggle:open",
      "d:beforetoggle:closed",
      "micro",
      "d:close",
      "d:toggle:closed"
    ]);
    expect(d.returnValue).toBe("x");
    // Each close() queues a close event; the open attribute doesn't fire toggle events.
    log.length = 0;
    d.show();
    d.close();
    d.show();
    d.close();
    await tick(5);
    expect(log.filter((entry) => entry === "d:close")).toHaveLength(2);
    log.length = 0;
    d.open = true;
    d.open = false;
    await tick(5);
    expect(log).toEqual([]);
    // A cancelled beforetoggle keeps the dialog closed.
    d.addEventListener("beforetoggle", (event: Event) => event.preventDefault());
    d.showModal();
    expect([d.open, d.matches(":modal")]).toEqual([false, false]);
  });

  it("keeps or sets returnValue as Chromium does", () => {
    const { get } = setup("<dialog id=d></dialog>");
    const d = get("d");
    const values: string[] = [];
    d.returnValue = "a";
    d.showModal();
    values.push(d.returnValue);
    d.close();
    values.push(d.returnValue);
    d.returnValue = "b";
    d.show();
    d.close(undefined);
    values.push(d.returnValue);
    d.show();
    d.close("z");
    values.push(d.returnValue);
    d.close("closed");
    values.push(d.returnValue);
    expect(values).toEqual(["a", "a", "b", "z", "z"]);
  });

  it("requestClose() fires a cancelable cancel event, then closes", async () => {
    const { get, log, watch } = setup("<dialog id=d></dialog>");
    watch("d");
    const d = get("d");
    d.requestClose();
    expect(log).toEqual([]);
    d.showModal();
    d.requestClose("v");
    expect([d.open, d.returnValue]).toEqual([false, "v"]);
    await tick(5);
    expect(log).toContain("d:close");
    // Script's requestClose() can always be cancelled.
    d.showModal();
    d.addEventListener("cancel", (event: Event) => event.preventDefault());
    d.requestClose("w");
    d.requestClose("w");
    expect([d.open, d.returnValue]).toEqual([true, "v"]);
  });

  it("reflects closedBy", () => {
    const { get } = setup(
      "<dialog id=d></dialog><dialog id=e closedby=any></dialog><dialog id=f closedby=bogus></dialog>"
    );
    const values = [get("d").closedBy, get("e").closedBy, get("f").closedBy];
    get("d").showModal();
    values.push(get("d").closedBy);
    expect(values).toEqual(["none", "any", "none", "closerequest"]);
    expect(Object.getOwnPropertyNames(Object.getPrototypeOf(get("d")))).toEqual(
      expect.arrayContaining(["closedBy", "requestClose"])
    );
  });

  it("throws for conflicting popover and modal states", () => {
    const { get } = setup("<dialog id=d popover></dialog><dialog id=e popover></dialog>");
    get("d").showPopover();
    expect(() => get("d").showModal()).toThrow(
      "Failed to execute 'showModal' on 'HTMLDialogElement': The dialog is already open as a Popover, and therefore cannot be opened as a modal dialog."
    );
    get("e").showModal();
    expect(() => get("e").showPopover()).toThrow(
      "Failed to execute 'showPopover' on 'HTMLElement': The dialog is already open as a dialog, and therefore cannot be opened as a popover."
    );
  });

  it("leaves the top layer when removed, without events", async () => {
    const { get, log, watch, document } = setup("<dialog id=d></dialog>");
    watch("d");
    const d = get("d");
    d.showModal();
    d.remove();
    await tick(5);
    expect(log).toEqual(["d:beforetoggle:open", "d:toggle:open"]);
    expect([d.open, d.matches(":modal")]).toEqual([true, false]);
    document.body.append(d as any);
    expect(d.matches(":modal")).toBe(false);
  });
});

describe("dialog close requests", () => {
  it("closes the topmost modal dialog on the user's Escape", async () => {
    const { get, press, log, watch } = setup("<dialog id=d><button id=b>x</button></dialog>");
    watch("d");
    get("d").showModal();
    await tick(5);
    press("Escape");
    await tick(5);
    expect(log).toEqual([
      "d:beforetoggle:open",
      "d:toggle:open",
      "d:cancel",
      "d:beforetoggle:closed",
      "d:close",
      "d:toggle:closed"
    ]);
    expect(get("d").open).toBe(false);
  });

  it("lets cancel stop one Escape until the user's next activation", () => {
    const { get, press, click } = setup("<dialog id=d><button id=b>x</button></dialog>");
    const d = get("d");
    const cancels: boolean[] = [];
    d.addEventListener("cancel", (event: Event) => {
      cancels.push(event.cancelable);
      event.preventDefault();
    });
    d.showModal();
    press("Escape");
    expect(d.open).toBe(true);
    press("Escape");
    expect(d.open).toBe(false);
    d.showModal();
    press("Escape");
    click(get("b"));
    press("Escape");
    expect(d.open).toBe(true);
    press("a");
    press("Escape");
    expect(d.open).toBe(true);
    // requestClose() counts as the cancel the user's next Escape can't stop.
    d.close();
    d.showModal();
    d.requestClose();
    press("Escape");
    expect(d.open).toBe(false);
    expect(cancels).toEqual([true, false, true, true, true, true, false]);
  });

  it("ignores dispatched, cancelled and closedby=none Escapes and non-modal dialogs", () => {
    const { window, get, press } = setup("<dialog id=d><button id=b>x</button></dialog>");
    const d = get("d");
    d.showModal();
    get("b").dispatchEvent(
      new window.KeyboardEvent("keydown", { key: "Escape", bubbles: true }) as unknown as Event
    );
    expect(d.open).toBe(true);
    const cancel = (event: Event) => event.preventDefault();
    window.document.addEventListener("keydown", cancel);
    press("Escape");
    expect(d.open).toBe(true);
    window.document.removeEventListener("keydown", cancel);
    d.closedBy = "none";
    press("Escape");
    expect(d.open).toBe(true);
    d.close();
    d.removeAttribute("closedby");
    d.show();
    press("Escape");
    expect(d.open).toBe(true);
  });

  it("light dismisses a dialog with closedby=any", () => {
    const { get, click } = setup(
      "<button id=out>o</button><dialog id=d><button id=b>x</button></dialog>"
    );
    const d = get("d");
    d.showModal();
    click(get("out"));
    expect(d.open).toBe(true);
    click(get("b"));
    d.closedBy = "any";
    click(get("b"));
    expect(d.open).toBe(true);
    click(get("out"));
    expect(d.open).toBe(false);
  });
});

describe("popover", () => {
  it("reflects the popover attribute and exposes the popover API", () => {
    const { window, get } = setup(
      "<div id=a popover=hint></div><div id=b popover=bogus></div><div id=c popover></div><div id=d></div>"
    );
    expect([get("a").popover, get("b").popover, get("c").popover, get("d").popover]).toEqual([
      "hint",
      "manual",
      "auto",
      null
    ]);
    expect(Object.getOwnPropertyNames(window.HTMLElement.prototype)).toEqual(
      expect.arrayContaining(["popover", "showPopover", "hidePopover", "togglePopover"])
    );
    const event = new window.ToggleEvent("toggle", { oldState: "a", newState: "b" });
    expect([event.oldState, event.newState, event.source, event.bubbles]).toEqual([
      "a",
      "b",
      null,
      false
    ]);
    expect(Object.getOwnPropertyNames(window.ToggleEvent.prototype)).toEqual(
      expect.arrayContaining(["oldState", "newState", "source"])
    );
  });

  it("shows and hides with events and :popover-open", async () => {
    const { window, get, log, watch } = setup("<div id=p popover>x</div>");
    watch("p");
    const p = get("p");
    const style = () => window.getComputedStyle(p as any);
    expect(style().display).toBe("none");
    p.showPopover();
    expect([p.matches(":popover-open"), style().display, style().position]).toEqual([
      true,
      "block",
      "fixed"
    ]);
    p.showPopover();
    p.hidePopover();
    p.hidePopover();
    expect(p.matches(":popover-open")).toBe(false);
    await tick(5);
    // The toggle events coalesce into one, which fires even when the state is unchanged.
    expect(log).toEqual(["p:beforetoggle:open", "p:beforetoggle:closed", "p:toggle:closed"]);
    expect([p.togglePopover(), p.togglePopover(), p.togglePopover(true)]).toEqual([
      true,
      false,
      true
    ]);
    expect([
      p.togglePopover(true),
      p.togglePopover({ force: false }),
      p.togglePopover(false)
    ]).toEqual([true, false, false]);
    p.addEventListener("beforetoggle", (event: Event) => event.preventDefault());
    p.showPopover();
    expect(p.matches(":popover-open")).toBe(false);
  });

  it("throws as Chromium does", () => {
    const { document, get } = setup("<div id=p>x</div>");
    for (const method of ["showPopover", "hidePopover", "togglePopover"]) {
      expect(() => get("p")[method]()).toThrow(
        expect.objectContaining({ name: "NotSupportedError" })
      );
    }
    const detached = document.createElement("div") as unknown as El;
    detached.popover = "auto";
    expect(() => detached.showPopover()).toThrow(
      "Failed to execute 'showPopover' on 'HTMLElement': Invalid on disconnected popover elements."
    );
    detached.hidePopover();
    expect(() => detached.togglePopover()).toThrow(
      expect.objectContaining({ name: "InvalidStateError" })
    );
  });

  it("keeps the auto stack: nesting, hint and manual popovers", () => {
    const { get } = setup(
      "<div id=a popover>a<div id=n popover>n</div><button id=btn>b</button></div>" +
        "<div id=b popover>b</div><div id=m popover=manual>m</div>" +
        "<div id=h popover=hint>h<div id=h2 popover=hint></div></div><div id=h3 popover=hint></div>"
    );
    const open = (...ids: string[]) => ids.map((id) => get(id).matches(":popover-open"));
    get("a").showPopover();
    get("n").showPopover();
    expect(open("a", "n")).toEqual([true, true]);
    get("m").showPopover();
    get("b").showPopover({ source: get("btn") });
    expect(open("a", "n", "b", "m")).toEqual([true, false, true, true]);
    get("b").showPopover();
    get("a").showPopover();
    expect(open("a", "b", "m")).toEqual([true, true, true]);
    // A hint popover leaves auto popovers open; one nested in another hint closes them
    // (Chromium 158); another hint closes hint popovers it isn't nested in.
    get("h").showPopover();
    expect(open("a", "b", "m", "h")).toEqual([true, true, true, true]);
    get("h2").showPopover();
    expect(open("a", "b", "m", "h", "h2")).toEqual([false, false, true, true, true]);
    get("h3").showPopover();
    expect(open("h", "h2", "h3")).toEqual([false, false, true]);
    get("b").showPopover();
    expect(open("h3", "b", "m")).toEqual([false, true, true]);
  });

  it("hides nested popovers first and when its attribute changes or it is removed", async () => {
    const { get, log, watch } = setup("<div id=a popover>a<div id=b popover>b</div></div>");
    watch("a");
    watch("b");
    get("a").showPopover();
    get("b").showPopover();
    get("a").hidePopover();
    expect(log).toEqual([
      "a:beforetoggle:open",
      "b:beforetoggle:open",
      "b:beforetoggle:closed",
      "a:beforetoggle:closed"
    ]);
    await tick(5);
    log.length = 0;
    get("a").showPopover();
    get("a").popover = "manual";
    expect(get("a").matches(":popover-open")).toBe(false);
    await tick(5);
    expect(log).toEqual(["a:beforetoggle:open", "a:beforetoggle:closed", "a:toggle:closed"]);
    log.length = 0;
    const a = get("a");
    a.showPopover();
    a.remove();
    expect(a.matches(":popover-open")).toBe(false);
    await tick(5);
    expect(log).toEqual(["a:beforetoggle:open", "a:toggle:open"]);
  });

  it("focuses an autofocus control and restores focus on hide", () => {
    const { get, active } = setup(
      "<button id=out>o</button><div id=p popover><button id=i>i</button></div>" +
        "<div id=q popover><button id=j autofocus>j</button></div>" +
        "<div id=r popover autofocus tabindex=-1>r</div>"
    );
    get("out").focus();
    get("p").showPopover();
    expect(active()).toBe("out");
    get("p").hidePopover();
    get("q").showPopover();
    expect(active()).toBe("j");
    get("q").hidePopover();
    expect(active()).toBe("out");
    get("r").showPopover();
    expect(active()).toBe("r");
    get("r").hidePopover();
    expect(active()).toBe("out");
  });

  it("toggles from popovertarget buttons", () => {
    const { get, active } = setup(
      "<button id=btn popovertarget=p>x</button><div id=p popover><button id=i>i</button></div>" +
        "<button id=show popovertarget=p popovertargetaction=show>s</button>" +
        "<button id=hide popovertarget=p popovertargetaction=hide>h</button>" +
        "<input type=button id=input popovertarget=p>" +
        "<form><button id=submit popovertarget=p>x</button></form>" +
        "<button id=set>s</button>"
    );
    const p = get("p");
    const sources: unknown[] = [];
    p.addEventListener("beforetoggle", (event: any) => sources.push(event.source?.id ?? null));
    expect(get("btn").popoverTargetElement).toBe(p);
    get("btn").focus();
    get("btn").click();
    expect(p.matches(":popover-open")).toBe(true);
    get("i").focus();
    get("btn").click();
    expect(p.matches(":popover-open")).toBe(false);
    expect(active()).toBe("btn");
    get("show").click();
    get("show").click();
    expect(p.matches(":popover-open")).toBe(true);
    get("hide").click();
    get("hide").click();
    expect(p.matches(":popover-open")).toBe(false);
    get("input").click();
    expect(p.matches(":popover-open")).toBe(true);
    get("input").click();
    let submitted = 0;
    get("submit").form.addEventListener("submit", (event: Event) => {
      submitted++;
      event.preventDefault();
    });
    get("submit").click();
    expect([p.matches(":popover-open"), submitted]).toEqual([false, 1]);
    expect(sources).toEqual(["btn", "btn", "show", "hide", "input", "input"]);
    get("set").popoverTargetElement = p;
    expect(get("set").getAttribute("popovertarget")).toBe("");
    get("set").popoverTargetElement = null;
    expect(get("set").hasAttribute("popovertarget")).toBe(false);
  });

  it("hides auto popovers on the user's Escape and light dismiss", () => {
    const { window, get, press, click, active } = setup(
      "<button id=out>o</button><button id=tg popovertarget=p>t</button>" +
        "<div id=p popover><button id=inner>i</button></div><div id=m popover=manual>m</div>" +
        "<dialog id=d><button id=db>x</button></dialog>"
    );
    const p = get("p");
    p.showPopover();
    get("m").showPopover();
    press("Escape");
    expect([p.matches(":popover-open"), get("m").matches(":popover-open")]).toEqual([false, true]);
    // Dispatched Escapes don't count; the user's cancelled keydown doesn't either.
    p.showPopover();
    get("out").dispatchEvent(
      new window.KeyboardEvent("keydown", { key: "Escape", bubbles: true }) as unknown as Event
    );
    expect(p.matches(":popover-open")).toBe(true);
    // Focus goes back to the invoker.
    get("tg").focus();
    p.hidePopover();
    get("tg").click();
    get("inner").focus();
    press("Escape");
    expect(active()).toBe("tg");
    // A press inside keeps it; outside, it hides at pointerup; the invoker toggles it.
    p.showPopover();
    click(get("inner"));
    expect(p.matches(":popover-open")).toBe(true);
    click(get("out"));
    expect(p.matches(":popover-open")).toBe(false);
    click(get("tg"));
    get("tg").click();
    expect(p.matches(":popover-open")).toBe(true);
    click(get("tg"));
    get("tg").click();
    expect(p.matches(":popover-open")).toBe(false);
    // A popover in a modal dialog closes on Escape before the dialog.
    get("d").showModal();
    get("d").append(p);
    p.showPopover();
    press("Escape");
    expect([p.matches(":popover-open"), get("d").open]).toEqual([false, true]);
  });
});

describe("invoker commands", () => {
  it("reflects command and commandForElement", () => {
    const { window, get } = setup(
      "<button id=b commandfor=d command=Show-Modal>x</button><dialog id=d></dialog>" +
        "<button id=c command=--Foo>c</button><button id=e command=bogus>e</button><button id=f>f</button>"
    );
    expect([
      get("b").command,
      get("b").commandForElement === get("d"),
      get("c").command,
      get("e").command
    ]).toEqual(["show-modal", true, "--Foo", ""]);
    get("f").commandForElement = get("d");
    expect(get("f").getAttribute("commandfor")).toBe("");
    expect(Object.getOwnPropertyNames(window.CommandEvent.prototype)).toEqual(
      expect.arrayContaining(["source", "command"])
    );
  });

  it("runs dialog, popover and custom commands as Chromium does", () => {
    const { get } = setup(
      "<button id=s commandfor=d command=show-modal>s</button><button id=c commandfor=d command=close value=v>c</button>" +
        "<button id=r commandfor=d command=request-close value=w>r</button><dialog id=d><p>x</p></dialog>" +
        "<button id=t commandfor=p command=toggle-popover popovertarget=q>t</button><button id=h commandfor=p command=hide-popover>h</button>" +
        "<div id=p popover></div><div id=q popover></div>" +
        "<button id=g commandfor=x command=--go>g</button><button id=m commandfor=x command=show-modal>m</button><div id=x></div>" +
        "<button id=z commandfor=d command=bogus>z</button>"
    );
    const log: string[] = [];
    for (const id of ["d", "p", "x"]) {
      get(id).addEventListener("command", (event: any) =>
        log.push(`${id}:${event.command}:${event.source.id}:${event.cancelable}:${event.bubbles}`)
      );
    }
    get("d").addEventListener("cancel", () => log.push("cancel"));
    get("s").click();
    expect(get("d").matches(":modal")).toBe(true);
    get("c").click();
    expect([get("d").open, get("d").returnValue]).toEqual([false, "v"]);
    get("s").click();
    get("r").click();
    expect([get("d").open, get("d").returnValue]).toEqual([false, "w"]);
    get("t").click();
    expect([get("p").matches(":popover-open"), get("q").matches(":popover-open")]).toEqual([
      true,
      false
    ]);
    get("h").click();
    expect(get("p").matches(":popover-open")).toBe(false);
    get("g").click();
    get("m").click();
    get("z").click();
    expect(log).toEqual([
      "d:show-modal:s:true:false",
      "d:close:c:true:false",
      "d:show-modal:s:true:false",
      "d:request-close:r:true:false",
      "cancel",
      "p:toggle-popover:t:true:false",
      "p:hide-popover:h:true:false",
      "x:--go:g:true:false"
    ]);
    get("d").addEventListener("command", (event: Event) => event.preventDefault());
    get("s").click();
    expect(get("d").open).toBe(false);
  });
});

describe("dialog focus", () => {
  it("lets script focus an open dialog and keeps it focused, as Chromium does", async () => {
    const { window, get, active } = setup("<dialog id=d>x</dialog><dialog id=e open>y</dialog>");
    get("d").focus();
    expect(active()).toBe("BODY");
    get("e").focus();
    expect(active()).toBe("e");
    get("d").showModal();
    expect(active()).toBe("d");
    await new Promise((resolve) =>
      window.requestAnimationFrame(() => window.requestAnimationFrame(resolve))
    );
    expect(active()).toBe("d");
  });
});
