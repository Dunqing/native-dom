// Mouse input details, checked against Chromium 158: userEvent cases against
// @vitest/browser-playwright, cdp() cases against Playwright's page.mouse on the same markup.
import { expect, test } from "vitest";
import { cdp, userEvent } from "vitest/browser";

const id = (target: EventTarget | null) =>
  target === document ? "document" : (target as Element | null)?.id || (target as any)?.localName;

/** Press and release events anywhere in the document, as `type@target`. */
function recordPresses() {
  const log: string[] = [];
  for (const type of ["pointerdown", "mousedown", "pointerup", "mouseup", "click"]) {
    document.addEventListener(type, (event) => log.push(`${type}@${id(event.target)}`), {
      capture: true,
      signal: AbortSignal.timeout(5000)
    });
  }
  return log;
}

test("clicking iframe contents blurs the parent and dispatches the click only in the child", async () => {
  document.body.innerHTML = "<div></div>";
  const shadow = document.querySelector("div")!.attachShadow({ mode: "open" });
  const frame = document.createElement("iframe");
  shadow.append(frame);
  const child = frame.contentWindow!;
  window.parent.focus();
  expect(document.hasFocus()).toBe(false);
  const events: string[] = [];
  const controller = new AbortController();
  try {
    for (const [name, target] of [
      ["parent", window],
      ["frame", frame],
      ["child", child]
    ] as const) {
      for (const type of [
        "pointerdown",
        "mousedown",
        "blur",
        "focus",
        "pointerup",
        "mouseup",
        "click"
      ]) {
        target.addEventListener(type, () => events.push(`${name} ${type}`), {
          signal: controller.signal
        });
      }
    }
    await userEvent.click(frame);
    expect(shadow.activeElement).toBe(frame);
    const button = document.createElement("button");
    document.body.append(button);
    button.focus();
    button.remove();
    expect(events).toEqual([
      "parent focus",
      "child pointerdown",
      "child mousedown",
      "parent blur",
      "child focus",
      "child pointerup",
      "child mouseup",
      "child click",
      "child blur",
      "parent focus"
    ]);
  } finally {
    controller.abort();
    frame.remove();
  }
});

test("a press or release whose target was removed hit-tests again", async () => {
  // The pressed element removed by its mousedown handler: the release goes to what's
  // there now, and there's no click.
  document.body.innerHTML = `<div id=wrap><button id=b>B</button></div>`;
  let log = recordPresses();
  document
    .getElementById("b")!
    .addEventListener("mousedown", (e) => (e.currentTarget as Element).remove());
  await userEvent.click(document.getElementById("b")!);
  expect(log).toEqual(["pointerdown@b", "mousedown@b", "pointerup@body", "mouseup@body"]);

  // Replaced in place: the release goes to the replacement, still no click.
  document.body.innerHTML = `<div id=wrap><button id=b style="width:80px;height:30px">B</button></div>`;
  log = recordPresses();
  document.getElementById("b")!.addEventListener("mousedown", (e) => {
    const n = document.createElement("button");
    n.id = "n";
    n.style.cssText = "width:80px;height:30px";
    (e.currentTarget as Element).replaceWith(n);
  });
  await userEvent.click(document.getElementById("b")!);
  expect(log).toEqual(["pointerdown@b", "mousedown@b", "pointerup@n", "mouseup@n"]);

  // An overlay removed by its pointerdown handler: mousedown goes to its parent, the
  // release to the button under it.
  document.body.innerHTML = `<button id=under style="width:80px;height:30px">U</button><div id=ov style="position:fixed;inset:0"></div>`;
  log = recordPresses();
  document
    .getElementById("ov")!
    .addEventListener("pointerdown", (e) => (e.currentTarget as Element).remove());
  await userEvent.click(document.getElementById("ov")!, { position: { x: 20, y: 10 } });
  expect(log).toEqual(["pointerdown@ov", "mousedown@body", "pointerup@under", "mouseup@under"]);
  expect(document.activeElement).toBe(document.body);

  // A menu that closes on pointerup: mouseup goes to the removed button's parent.
  document.body.innerHTML = `<div id=wrap><button id=b style="width:80px;height:30px">B</button></div>`;
  log = recordPresses();
  document
    .getElementById("b")!
    .addEventListener("pointerup", (e) => (e.currentTarget as Element).remove());
  await userEvent.click(document.getElementById("b")!);
  expect(log).toEqual(["pointerdown@b", "mousedown@b", "pointerup@b", "mouseup@wrap"]);
});

test("pointer and mouse events carry Chromium's fields", async () => {
  document.body.innerHTML = `<style>body{margin:0}</style><button id=b style="width:101px;height:41px">B</button>`;
  const b = document.getElementById("b")!;
  const log: string[] = [];
  const types = [
    "pointermove",
    "mousemove",
    "pointerdown",
    "mousedown",
    "pointerup",
    "mouseup",
    "click"
  ];
  for (const type of types) {
    b.addEventListener(type, (e: any) =>
      log.push(
        [
          type,
          e.clientX,
          e.clientY,
          `b${e.button}`,
          `bs${e.buttons}`,
          `d${e.detail}`,
          `p${e.pressure}`,
          e.constructor.name
        ].join(" ")
      )
    );
  }
  await userEvent.click(b);
  expect(log).toEqual([
    "pointermove 50.5 20.5 b-1 bs0 d0 p0 PointerEvent",
    "mousemove 50 20 b0 bs0 d0 pundefined MouseEvent",
    "pointerdown 50.5 20.5 b0 bs1 d0 p0.5 PointerEvent",
    "mousedown 50 20 b0 bs1 d1 pundefined MouseEvent",
    "pointerup 50.5 20.5 b0 bs0 d0 p0 PointerEvent",
    "mouseup 50 20 b0 bs0 d1 pundefined MouseEvent",
    "click 50 20 b0 bs0 d1 p0 PointerEvent"
  ]);

  // A right press opens the context menu with a PointerEvent of detail 0.
  log.length = 0;
  b.addEventListener("contextmenu", (e: any) =>
    log.push(`contextmenu ${e.constructor.name} ${e.clientX} d${e.detail} bs${e.buttons}`)
  );
  b.addEventListener("auxclick", (e: any) =>
    log.push(`auxclick ${e.constructor.name} d${e.detail}`)
  );
  await userEvent.click(b, { button: "right" } as any);
  expect(log.filter((entry) => /^(contextmenu|auxclick)/.test(entry))).toEqual([
    "contextmenu PointerEvent 50 d0 bs2",
    "auxclick PointerEvent d1"
  ]);
});

test("a cancelled pointerdown holds back the mouse events until the release", async () => {
  document.body.innerHTML = `<input id=i><button id=b>B</button>`;
  const b = document.getElementById("b")!;
  const log: string[] = [];
  b.addEventListener("pointerdown", (e) => e.preventDefault());
  for (const type of ["pointerdown", "mousedown", "pointerup", "mouseup", "click", "focus"]) {
    b.addEventListener(type, () => log.push(`b:${type}`));
  }
  document.getElementById("i")!.focus();
  await userEvent.click(b);
  expect(log).toEqual(["b:pointerdown", "b:pointerup", "b:click"]);
  expect(document.activeElement!.id).toBe("i");
});

test("a press on a button, link or select keeps the page's selection", async () => {
  for (const [html, kept] of [
    [`<button id=t>B</button>`, true],
    [`<a id=t href="#x">link</a>`, true],
    [`<button><span id=t>in</span></button>`, true],
    [`<select id=t><option>a</option></select>`, true],
    [`<label id=t>label</label>`, false]
  ] as const) {
    document.body.innerHTML = `<p id=p>hello world</p>${html}`;
    getSelection()!.selectAllChildren(document.getElementById("p")!);
    let seen = "";
    document
      .getElementById("t")!
      .addEventListener("click", () => (seen = getSelection()!.toString()));
    await userEvent.click(document.getElementById("t")!);
    expect([html, seen]).toEqual([html, kept ? "hello world" : ""]);
  }
  // A text input takes the selection: the page's collapses before it.
  document.body.innerHTML = `<p id=p>hello world</p><input id=t value=abc>`;
  getSelection()!.selectAllChildren(document.getElementById("p")!);
  await userEvent.click(document.getElementById("t")!);
  expect([getSelection()!.toString(), getSelection()!.anchorNode]).toEqual(["", document.body]);
});

test("hovering after the hovered element is removed counts from its parent", async () => {
  document.body.innerHTML = `<div id=box style="width:200px"><button id=a>A</button><button id=b2>B</button></div>`;
  const log: string[] = [];
  for (const el of [document.getElementById("box")!, document.getElementById("b2")!]) {
    for (const type of [
      "pointerover",
      "pointerenter",
      "pointerout",
      "pointerleave",
      "mouseover",
      "mouseenter",
      "mouseout",
      "mouseleave"
    ]) {
      el.addEventListener(type, (e: any) => {
        if (type.endsWith("enter") || type.endsWith("leave") || e.target === el)
          log.push(`${el.id}:${type}(${id(e.relatedTarget) ?? null})`);
      });
    }
  }
  await userEvent.hover(document.getElementById("a")!);
  log.length = 0;
  document.getElementById("a")!.remove();
  await userEvent.hover(document.getElementById("b2")!);
  // Chromium with page.mouse.move (Playwright's hover in Chromium repeats the pointer events).
  expect(log).toEqual([
    "b2:pointerover(box)",
    "b2:pointerenter(box)",
    "b2:mouseover(box)",
    "b2:mouseenter(box)"
  ]);
});

test("a click on a delegatesFocus host's content focuses inside it", async () => {
  document.body.innerHTML = `<div id=host></div><input id=other>`;
  const host = document.getElementById("host")!;
  const root = host.attachShadow({ mode: "open", delegatesFocus: true });
  root.innerHTML = `<div id=pad style="padding:20px;width:200px">pad<input id=inner style="display:block"></div>`;
  document.getElementById("other")!.focus();
  await userEvent.click(host, { position: { x: 5, y: 5 } });
  expect([document.activeElement!.id, root.activeElement?.id]).toEqual(["host", "inner"]);
});

// Pointer capture with cdp() mouse input; the same page and listeners as the Chromium probe.
const captureTypes =
  "gotpointercapture lostpointercapture pointerover pointerenter pointerout pointerleave pointermove pointerdown pointerup mouseover mouseenter mouseout mouseleave mousemove mousedown mouseup click".split(
    " "
  );

async function captureScenario(scenario: string) {
  document.body.innerHTML = `<style>body{margin:0}</style><div id=wrap><div id=h style="width:20px;height:20px"></div><div id=o style="width:200px;height:100px"></div></div>`;
  const log: string[] = [];
  const h = document.getElementById("h")!;
  const o = document.getElementById("o")!;
  const signal = AbortSignal.timeout(5000);
  for (const el of [h, o, document.getElementById("wrap")!]) {
    for (const type of captureTypes) {
      el.addEventListener(
        type,
        (e: any) => {
          if (e.target !== el && !type.endsWith("enter") && !type.endsWith("leave")) return;
          let entry = `${type}@${el.id}`;
          if (type.startsWith("pointer")) entry += ` b${e.button}`;
          if (e.pressure !== undefined) entry += ` p${e.pressure}`;
          if (type.endsWith("capture"))
            entry += ` ${e.clientX},${e.clientY} bs${e.buttons} id${e.pointerId} ${e.isTrusted}`;
          log.push(entry);
        },
        { signal }
      );
    }
  }
  document.addEventListener(
    "lostpointercapture",
    (e) => {
      if (e.target === document) log.push("lostpointercapture@document");
    },
    { signal }
  );
  h.addEventListener(
    "pointerdown",
    (e) => {
      if (["basic", "release-in-move", "remove", "has"].includes(scenario))
        h.setPointerCapture(e.pointerId);
      if (scenario === "other") o.setPointerCapture(e.pointerId);
      if (scenario === "has") {
        log.push(`has-h ${h.hasPointerCapture(e.pointerId)}`);
        o.setPointerCapture(e.pointerId);
        log.push(
          `has-h ${h.hasPointerCapture(e.pointerId)} has-o ${o.hasPointerCapture(e.pointerId)}`
        );
      }
    },
    { signal }
  );
  h.addEventListener(
    "pointermove",
    (e) => {
      if (scenario === "release-in-move" && e.buttons) {
        h.releasePointerCapture(e.pointerId);
        log.push("released");
      }
      if (scenario === "remove" && e.buttons && h.isConnected) {
        h.remove();
        log.push("removed");
      }
    },
    { signal }
  );
  const mouse = (type: string, x: number, y: number) =>
    (cdp() as any).send("Input.dispatchMouseEvent", { type, x, y, button: "left", clickCount: 1 });
  await (cdp() as any).send("Input.dispatchMouseEvent", { type: "mouseMoved", x: 10, y: 10 });
  log.length = 0;
  await mouse("mousePressed", 10, 10);
  await (cdp() as any).send("Input.dispatchMouseEvent", {
    type: "mouseMoved",
    x: 100,
    y: 60,
    buttons: 1
  });
  await (cdp() as any).send("Input.dispatchMouseEvent", {
    type: "mouseMoved",
    x: 110,
    y: 70,
    buttons: 1
  });
  await mouse("mouseReleased", 110, 70);
  return log;
}

test("pointer capture sends the pointer's events to its target, as Chromium", async () => {
  expect(await captureScenario("basic")).toEqual([
    "pointerdown@h b0 p0.5",
    "mousedown@h",
    "gotpointercapture@h p0.5 100,60 bs1 id1 true",
    "pointermove@h b-1 p0.5",
    "mousemove@h",
    "pointermove@h b-1 p0.5",
    "mousemove@h",
    "pointerup@h b0 p0",
    "mouseup@h",
    "lostpointercapture@h p0 110,70 bs0 id1 true",
    "click@h p0",
    "pointerout@h b0 p0",
    "pointerleave@h b0 p0",
    "pointerover@o b0 p0",
    "pointerenter@o b0 p0",
    "mouseout@h",
    "mouseleave@h",
    "mouseover@o",
    "mouseenter@o"
  ]);
  // Capture to another element moves the hover there first.
  expect(await captureScenario("other")).toEqual([
    "pointerdown@h b0 p0.5",
    "mousedown@h",
    "pointerout@h b-1 p0.5",
    "pointerleave@h b-1 p0.5",
    "pointerover@o b-1 p0.5",
    "pointerenter@o b-1 p0.5",
    "gotpointercapture@o p0.5 100,60 bs1 id1 true",
    "mouseout@h",
    "mouseleave@h",
    "mouseover@o",
    "mouseenter@o",
    "pointermove@o b-1 p0.5",
    "mousemove@o",
    "pointermove@o b-1 p0.5",
    "mousemove@o",
    "pointerup@o b0 p0",
    "mouseup@o",
    "lostpointercapture@o p0 110,70 bs0 id1 true",
    "click@o p0"
  ]);
  // One target per pointer: capturing to o takes it from h.
  expect((await captureScenario("has")).slice(0, 3)).toEqual([
    "pointerdown@h b0 p0.5",
    "has-h true",
    "has-h false has-o true"
  ]);
  // Released during a move: lostpointercapture before the next move's boundary events.
  expect(await captureScenario("release-in-move")).toEqual([
    "pointerdown@h b0 p0.5",
    "mousedown@h",
    "gotpointercapture@h p0.5 100,60 bs1 id1 true",
    "pointermove@h b-1 p0.5",
    "released",
    "mousemove@h",
    "lostpointercapture@h p0.5 110,70 bs1 id1 true",
    "pointerout@h b-1 p0.5",
    "pointerleave@h b-1 p0.5",
    "pointerover@o b-1 p0.5",
    "pointerenter@o b-1 p0.5",
    "mouseout@h",
    "mouseleave@h",
    "mouseover@o",
    "mouseenter@o",
    "pointermove@o b-1 p0.5",
    "mousemove@o",
    "pointerup@o b0 p0",
    "mouseup@o",
    "click@wrap p0"
  ]);
  // The capture target removed: its mousemove goes to the parent, lostpointercapture to
  // the document, and there's no click.
  expect(await captureScenario("remove")).toEqual([
    "pointerdown@h b0 p0.5",
    "mousedown@h",
    "gotpointercapture@h p0.5 100,60 bs1 id1 true",
    "pointermove@h b-1 p0.5",
    "removed",
    "mousemove@wrap",
    "lostpointercapture@document",
    "pointerover@o b-1 p0.5",
    "pointerenter@o b-1 p0.5",
    "mouseover@o",
    "mouseenter@o",
    "pointermove@o b-1 p0.5",
    "mousemove@o",
    "pointerup@o b0 p0",
    "mouseup@o"
  ]);
});

test("aria-readonly blocks fill only on roles that read it", async () => {
  document.body.innerHTML = `<div id=ce contenteditable aria-readonly="true">a</div><div id=tb role=textbox contenteditable aria-readonly="true">a</div>`;
  await userEvent.fill(document.getElementById("ce")!, "x");
  expect(document.getElementById("ce")!.textContent).toBe("x");
  await expect(
    userEvent.fill(document.getElementById("tb")!, "x", { timeout: 300 } as any)
  ).rejects.toThrow(/element is not editable/);
});

test("a click's modifiers are exactly the ones it lists, around the keys held", async () => {
  document.body.innerHTML = `<button id=b>B</button>`;
  const log: string[] = [];
  const signal = AbortSignal.timeout(5000);
  for (const type of ["keydown", "keyup", "click"]) {
    document.addEventListener(
      type,
      (e: any) =>
        log.push(
          `${e.type}:${e.key ?? ""}${e.shiftKey ? "+shift" : ""}${e.ctrlKey ? "+ctrl" : ""}${e.metaKey ? "+meta" : ""}`
        ),
      { capture: true, signal }
    );
  }
  const b = document.getElementById("b")!;
  await userEvent.keyboard("{Shift>}");
  await userEvent.click(b, { modifiers: ["Control"] } as any);
  await userEvent.click(b, { modifiers: ["Shift"] } as any);
  await userEvent.click(b);
  await userEvent.keyboard("{/Shift}");
  // Playwright's page.keyboard.down("Shift") and page.click() in Chromium.
  expect(log).toEqual([
    "keydown:Shift+shift",
    "keydown:Control+shift+ctrl",
    "keyup:Shift+ctrl",
    "click:+ctrl",
    "keyup:Control",
    "keydown:Shift+shift",
    "click:+shift",
    "click:+shift",
    "keyup:Shift"
  ]);
  // ControlOrMeta is Meta on macOS, Control elsewhere.
  log.length = 0;
  await userEvent.click(b, { modifiers: ["ControlOrMeta"] } as any);
  const mac = navigator.platform.startsWith("Mac");
  expect(log.filter((entry) => entry.startsWith("click"))).toEqual([
    mac ? "click:+meta" : "click:+ctrl"
  ]);
});

// Chromium 158, Playwright's hover from #a to #b: each listener returns to an empty stack,
// so the microtask it queues runs before the next boundary event (bits-ui's tooltip closes
// on pointerleave in a microtask and reopens on the next trigger's pointerover).
test("a hover runs microtasks between its boundary and move events", async () => {
  document.body.innerHTML = "<button id=a>aaaa</button> <button id=b>bbbb</button>";
  const log: string[] = [];
  for (const el of ["a", "b"].map((name) => document.getElementById(name)!)) {
    for (const type of ["pointerout", "pointerleave", "pointerover", "pointerenter"]) {
      el.addEventListener(type, () => {
        log.push(`${el.id}:${type}`);
        queueMicrotask(() => log.push(`micro ${el.id}:${type}`));
      });
    }
    for (const type of ["mouseout", "mouseleave", "mouseover", "mouseenter"]) {
      el.addEventListener(type, () => {
        log.push(`${el.id}:${type}`);
        queueMicrotask(() => log.push(`micro ${el.id}:${type}`));
      });
    }
  }
  await userEvent.hover(document.getElementById("a")!);
  log.length = 0;
  await userEvent.hover(document.getElementById("b")!);
  const pairs = (events: string[]) => events.flatMap((e) => [e, `micro ${e}`]);
  expect(log).toEqual(
    pairs([
      "a:pointerout",
      "a:pointerleave",
      "b:pointerover",
      "b:pointerenter",
      "a:mouseout",
      "a:mouseleave",
      "b:mouseover",
      "b:mouseenter"
    ])
  );
});
