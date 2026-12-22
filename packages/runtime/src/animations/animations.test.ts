import { setFlagsFromString } from "node:v8";
import { runInNewContext } from "node:vm";
import { expect, it, vi } from "vite-plus/test";
import {
  Event,
  HTMLElement,
  type HTMLDialogElement,
  Window,
  type CSSAnimation,
  type CSSStyleSheet,
  type CSSTransition
} from "../index.js";

it("starts a dialog's entry transition without delaying autofocus", () => {
  vi.useFakeTimers();
  const window = new Window();
  try {
    const { document } = window;
    document.head.innerHTML = `<style>
      dialog { display: none; visibility: hidden; --closed: translateX(-80px);
        transition: transform 1s linear, visibility 1s linear }
      dialog[open] { display: flex; visibility: visible;
        @starting-style { visibility: visible; transform: var(--closed) }
      }
    </style>`;
    document.body.innerHTML = "<dialog><input autofocus></dialog>";
    const dialog = document.querySelector("dialog") as HTMLDialogElement;
    const style = window.getComputedStyle(dialog);
    expect(style.visibility).toBe("hidden");
    dialog.showModal();
    expect(document.activeElement).toBe(dialog.querySelector("input"));
    const animations = dialog.getAnimations();
    expect(animations).toHaveLength(1);
    const transition = animations[0] as CSSTransition;
    expect(transition.transitionProperty).toBe("transform");
    expect(style.transform).toBe("matrix(1, 0, 0, 1, -80, 0)");
    transition.currentTime = 500;
    expect(style.transform).toBe("matrix(1, 0, 0, 1, -40, 0)");
    expect(dialog.getAnimations()[0]).toBe(transition);
    transition.finish();
    expect(style.transform).toBe("none");
    expect(dialog.getAnimations()).toEqual([]);
    dialog.close();
    expect(style.display).toBe("none");
    dialog.showModal();
    expect(dialog.getAnimations()).toHaveLength(1);
    expect(dialog.getAnimations()[0]).not.toBe(transition);
  } finally {
    window.close();
    vi.useRealTimers();
  }
});

it("runs CSS transitions and animations on the timeline", () => {
  // Expected values recorded from Chromium.
  vi.useFakeTimers();
  try {
    const window = new Window({ width: 800, height: 600 });
    const { document } = window;
    document.head.innerHTML =
      "<style>#a { transition: width 200ms linear, transform 200ms linear } " +
      "@keyframes grow { to { height: 100px } } .anim { animation: grow 100ms linear 2 }</style>";
    document.body.innerHTML = '<div id="a" style="width: 100px; height: 0px"></div>';
    const element = document.getElementById("a") as HTMLElement;
    const events: string[] = [];
    for (const type of [
      "transitionrun",
      "transitionstart",
      "transitionend",
      "animationstart",
      "animationiteration",
      "animationend"
    ]) {
      element.addEventListener(type, (event) => {
        const { propertyName, animationName, elapsedTime } = event as Event & {
          propertyName?: string;
          animationName?: string;
          elapsedTime: number;
        };
        events.push(`${type} ${propertyName ?? animationName} ${elapsedTime}`);
      });
    }
    const style = window.getComputedStyle(element);
    expect(style.width).toBe("100px");

    element.style.width = "200px";
    element.style.transform = "translateY(-50px)";
    element.className = "anim";
    // In the task that changed it, the style starts the transition from its old value.
    expect(style.width).toBe("100px");
    expect(style.transform).toBe("matrix(1, 0, 0, 1, 0, 0)");

    vi.advanceTimersByTime(50);
    expect(style.width).toBe("125px");
    expect(style.transform).toBe("matrix(1, 0, 0, 1, 0, -12.5)");
    expect(style.height).toBe("50px");
    // Chromium orders the events of different properties by its own rules; compare
    // each frame's events as a set.
    expect([...events].sort()).toEqual([
      "animationstart grow 0",
      "transitionrun transform 0",
      "transitionrun width 0",
      "transitionstart transform 0",
      "transitionstart width 0"
    ]);

    vi.advanceTimersByTime(250);
    expect(style.width).toBe("200px");
    expect(style.transform).toBe("matrix(1, 0, 0, 1, 0, -50)");
    expect(style.height).toBe("0px");
    expect(events.slice(5).sort()).toEqual([
      "animationend grow 0.2",
      "animationiteration grow 0.1",
      "transitionend transform 0.2",
      "transitionend width 0.2"
    ]);
  } finally {
    vi.useRealTimers();
  }
});

it("lists CSS transitions and animations as CSSTransition and CSSAnimation", async () => {
  // Expected values recorded from Chromium 158.
  vi.useFakeTimers();
  try {
    const window = new Window({ width: 800, height: 600 });
    const { document } = window;
    document.head.innerHTML =
      "<style>.t { opacity: 0; transition: opacity 100ms ease-in 50ms } .t.on { opacity: 1 } " +
      "@keyframes fade { to { opacity: 1 } } " +
      ".a { animation: fade 100ms ease-out 2 alternate both, fade2 1s infinite paused } " +
      ".p::before { content: 'x'; opacity: 0; transition: opacity 100ms } " +
      ".p.on::before { opacity: 1 }</style>";
    document.body.innerHTML =
      '<div id="t" class="t"></div><div id="a"></div><div id="p" class="p"></div>';
    const element = document.getElementById("t") as HTMLElement;
    const style = window.getComputedStyle(element);
    expect(style.opacity).toBe("0");
    const events: string[] = [];
    for (const type of ["transitionrun", "transitionstart", "transitionend", "transitioncancel"]) {
      element.addEventListener(type, (event) =>
        events.push(`${type} ${(event as Event & { elapsedTime: number }).elapsedTime}`)
      );
    }

    // getAnimations() sees the style change without a style read; the play is
    // pending until the next frame.
    element.classList.add("on");
    const [transition] = element.getAnimations() as unknown as CSSTransition[];
    expect(transition).toBeInstanceOf(window.CSSTransition);
    expect(transition).toBeInstanceOf(window.Animation);
    expect(Object.prototype.toString.call(transition)).toBe("[object CSSTransition]");
    expect(transition.transitionProperty).toBe("opacity");
    expect([transition.playState, transition.pending, transition.startTime]).toEqual([
      "running",
      true,
      null
    ]);
    expect(transition.effect?.getTiming()).toMatchObject({
      delay: 50,
      duration: 100,
      iterations: 1,
      fill: "backwards",
      easing: "ease-in"
    });
    expect(element.getAnimations()[0]).toBe(transition);
    expect(document.getAnimations()).toEqual([transition]);

    const order: string[] = [];
    void transition.finished.then(() => order.push("finished"));
    element.addEventListener("transitionend", () => order.push("transitionend"));
    vi.advanceTimersByTime(20);
    expect(transition.pending).toBe(false);
    expect(transition.startTime).not.toBe(null);
    await vi.advanceTimersByTimeAsync(200);
    expect(style.opacity).toBe("1");
    // As in Chromium 158, `finished` resolves before the frame fires the event.
    expect(order).toEqual(["finished", "transitionend"]);
    expect([transition.playState, transition.currentTime]).toEqual(["finished", 150]);
    // A finished transition fills backwards only, so it is no longer listed.
    expect(element.getAnimations()).toEqual([]);

    // finish() applies the end value now and fires transitionend with the next frame.
    events.length = 0;
    element.classList.remove("on");
    const [back] = element.getAnimations();
    vi.advanceTimersByTime(70);
    back.finish();
    expect(style.opacity).toBe("0");
    expect(back.playState).toBe("finished");
    vi.advanceTimersByTime(20);
    expect(events).toEqual(["transitionrun 0", "transitionstart 0", "transitionend 0.1"]);

    // cancel() also applies the end value, without starting another transition, and
    // rejects `finished`; a style change cancels as well.
    events.length = 0;
    element.classList.add("on");
    const [canceled] = element.getAnimations();
    const settled = canceled.finished.then(
      () => "resolved",
      (error: Error) => error.name
    );
    vi.advanceTimersByTime(70);
    canceled.cancel();
    expect([canceled.playState, style.opacity]).toEqual(["idle", "1"]);
    expect(element.getAnimations()).toEqual([]);
    expect(await settled).toBe("AbortError");
    vi.advanceTimersByTime(20);
    expect(events.map((event) => event.split(" ")[0])).toEqual([
      "transitionrun",
      "transitionstart",
      "transitioncancel"
    ]);

    element.classList.remove("on");
    const [restyled] = element.getAnimations();
    const restyledSettled = restyled.finished.catch((error: Error) => error.name);
    element.style.setProperty("transition", "none");
    expect(element.getAnimations()).toEqual([]);
    expect(restyled.playState).toBe("idle");
    expect(await restyledSettled).toBe("AbortError");

    // CSS animations: the effect's easing is linear (the timing function applies
    // per keyframe), and animation-play-state pauses them.
    const animated = document.getElementById("a") as HTMLElement;
    animated.className = "a";
    const animations = animated.getAnimations() as unknown as CSSAnimation[];
    expect(animations.map((animation) => animation.animationName)).toEqual(["fade"]);
    expect(animations[0]).toBeInstanceOf(window.CSSAnimation);
    expect(animations[0].effect?.getTiming()).toMatchObject({
      duration: 100,
      iterations: 2,
      direction: "alternate",
      fill: "both",
      easing: "linear"
    });
    animated.style.animation = "fade 1s infinite paused";
    const [paused] = animated.getAnimations();
    expect(paused.playState).toBe("paused");
    expect(paused.effect?.getTiming().iterations).toBe(Infinity);
    expect(() => paused.finish()).toThrow();

    // A pseudo-element's transitions are its element's only with `subtree`.
    const host = document.getElementById("p") as HTMLElement;
    expect(window.getComputedStyle(host, "::before").opacity).toBe("0");
    host.classList.add("on");
    expect(host.getAnimations()).toEqual([]);
    const [pseudo] = host.getAnimations({ subtree: true });
    expect((pseudo.effect as unknown as { pseudoElement: string }).pseudoElement).toBe("::before");
    // Transitions come before animations in composite order.
    expect(document.getAnimations().map((animation) => animation.constructor.name)).toEqual([
      "CSSTransition",
      "CSSAnimation"
    ]);
  } finally {
    vi.useRealTimers();
  }
});

it("keeps CSS transitions running across fake timers a test installs and removes", async () => {
  const window = new Window({ width: 800, height: 600 });
  const { document } = window;
  document.head.innerHTML =
    "<style>.t { opacity: 0; transition: opacity 30ms linear } .t.on { opacity: 1 }</style>";
  document.body.innerHTML = '<div id="a" class="t"></div><div id="b" class="t"></div>';
  const [a, b] = ["a", "b"].map((id) => document.getElementById(id) as HTMLElement);
  expect([window.getComputedStyle(a).opacity, window.getComputedStyle(b).opacity]).toEqual([
    "0",
    "0"
  ]);
  // A frame scheduled on fake timers that are removed before it runs.
  vi.useFakeTimers();
  a.classList.add("on");
  const [first] = a.getAnimations();
  vi.useRealTimers();
  // Fake timers installed again restart the clock near 0: the timeline keeps going.
  vi.useFakeTimers({ shouldAdvanceTime: true });
  try {
    b.classList.add("on");
    const [second] = b.getAnimations();
    const ends: string[] = [];
    b.addEventListener("transitionend", () => ends.push("b"));
    await Promise.all([first.finished, second.finished]);
    await vi.waitFor(() => expect(ends).toEqual(["b"]));
    expect(window.getComputedStyle(b).opacity).toBe("1");
  } finally {
    vi.useRealTimers();
  }
});

it("runs prefixed animation listeners for trusted events without unprefixed ones", () => {
  // As in Chromium (WPT dom/events/webkit-*-event.html).
  vi.useFakeTimers();
  try {
    const window = new Window({ width: 800, height: 600 });
    const { document } = window;
    document.head.innerHTML =
      "<style>@keyframes grow { to { height: 100px } } .anim { animation: grow 100ms linear }</style>";
    document.body.innerHTML =
      '<div id="parent"><div id="child" style="height: 0px"></div></div>' +
      '<div id="b" style="height: 0px"></div>';
    const parent = document.getElementById("parent") as HTMLElement;
    const child = document.getElementById("child") as HTMLElement;
    const other = document.getElementById("b") as HTMLElement;
    const events: string[] = [];
    const handlers = (element: HTMLElement) =>
      element as unknown as Record<string, ((event: Event) => void) | null>;
    handlers(parent).onanimationstart = (event) =>
      events.push(`parent ${event.type} ${event.isTrusted}`);
    handlers(child).onwebkitanimationstart = (event) => events.push(`child ${event.type}`);
    other.addEventListener("webkitAnimationStart", (event) => events.push(`b ${event.type}`));
    other.addEventListener("animationstart", () => events.push("b animationstart"), {
      capture: true
    });
    handlers(other).onwebkitanimationstart = () => events.push("b handler");
    const childStyle = window.getComputedStyle(child);
    const otherStyle = window.getComputedStyle(other);
    expect([childStyle.height, otherStyle.height]).toEqual(["0px", "0px"]);
    child.className = "anim";
    other.className = "anim";
    // A style read starts them, so fake timers run their frames.
    expect([childStyle.height, otherStyle.height]).toEqual(["0px", "0px"]);
    vi.advanceTimersByTime(50);
    // b has an unprefixed listener, so its prefixed listener and handler don't run.
    expect(events.sort()).toEqual([
      "b animationstart",
      "child webkitAnimationStart",
      "parent animationstart true"
    ]);

    // Untrusted events run the listeners of their own type only.
    events.length = 0;
    child.dispatchEvent(new window.AnimationEvent("animationstart", { bubbles: true }));
    child.dispatchEvent(new window.AnimationEvent("webkitAnimationStart"));
    expect(events).toEqual(["parent animationstart false", "child webkitAnimationStart"]);
    expect(handlers(child).onwebkitanimationstart).not.toBe(handlers(child).onanimationstart);
  } finally {
    vi.useRealTimers();
  }
});

it("keeps fake timers finite under an infinite CSS animation", () => {
  vi.useFakeTimers();
  try {
    const window = new Window();
    const { document } = window;
    document.head.innerHTML =
      "<style>@keyframes spin { to { opacity: 0 } } .spin { animation: spin 100ms linear infinite }</style>";
    document.body.innerHTML = '<div class="spin"></div>';
    const style = window.getComputedStyle(document.querySelector(".spin")!);
    expect(style.opacity).toBe("1");
    // No frame keeps rescheduling itself for an animation that never ends.
    expect(() => vi.runAllTimers()).not.toThrow();
    vi.advanceTimersByTime(125);
    // Its value still follows the timeline when read.
    expect(Number(style.opacity)).toBeCloseTo(0.75, 2);
  } finally {
    vi.useRealTimers();
  }
});

it("keeps frames for a style change that starts nothing off fake timers, as Chromium 158", async () => {
  // Chromium's rendering frames never run on a test's fake clock (Element Web's
  // useLatestResult tests count and advance timers after a render).
  const realSetTimeout = globalThis.setTimeout;
  vi.useFakeTimers();
  try {
    const window = new Window();
    const { document } = window;
    document.head.innerHTML =
      "<style>#a { width: 100px; transition: width 100ms linear } #a.on { width: 200px }</style>";
    document.body.innerHTML = '<div id="a"></div>';
    const element = document.getElementById("a") as HTMLElement;
    const events: string[] = [];
    for (const type of ["transitionrun", "transitionend"]) {
      element.addEventListener(type, () => events.push(type));
    }
    expect(window.getComputedStyle(element).width).toBe("100px");
    document.body.append(document.createElement("div"));
    expect(vi.getTimerCount()).toBe(0);
    let fired = false;
    setTimeout(() => (fired = true), 100);
    vi.advanceTimersToNextTimer();
    expect(fired).toBe(true);

    // A transition a change starts without a style read starts at a real frame, and the
    // next real frame fires its events; its frames then run on the fake timers.
    element.className = "on";
    expect(vi.getTimerCount()).toBe(0);
    await new Promise((resolve) => realSetTimeout(resolve, 40));
    expect(events).toEqual(["transitionrun"]);
    vi.advanceTimersByTime(150);
    expect(events).toEqual(["transitionrun", "transitionend"]);
    window.close();
  } finally {
    vi.useRealTimers();
  }
});

it("advances a transition a style read started with fake timers", () => {
  vi.useFakeTimers();
  try {
    const window = new Window();
    const { document } = window;
    document.head.innerHTML = "<style>#a { width: 100px; transition: width 100ms linear }</style>";
    document.body.innerHTML = '<div id="a"></div>';
    const element = document.getElementById("a") as HTMLElement;
    const events: string[] = [];
    element.addEventListener("transitionend", () => events.push("transitionend"));
    const style = window.getComputedStyle(element);
    expect(style.width).toBe("100px");
    element.style.width = "200px";
    expect(style.width).toBe("100px");
    // The read started the transition: its frame is on the fake timers.
    expect(vi.getTimerCount()).toBe(1);
    vi.advanceTimersByTime(50);
    expect(style.width).toBe("150px");
    // A change while it runs keeps its frames on the fake timers.
    document.body.append(document.createElement("div"));
    vi.advanceTimersByTime(100);
    expect(events).toEqual(["transitionend"]);
    expect(style.width).toBe("200px");
    window.close();
  } finally {
    vi.useRealTimers();
  }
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
  // The handler keeps the slot it took when set, before the listener, as in Chromium 158.
  expect(events).toEqual(["onfinish 20", "finish"]);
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

it("starts CSS animations and transitions without a style read", async () => {
  // Expected events recorded from Chromium 158 (research t251, c03; t255, AN03). Frames
  // for a style change that starts nothing yet run on real timers, as Chromium's do.
  const window = new Window({ width: 800, height: 600 });
  const { document } = window;
  const log: string[] = [];
  for (const type of ["animationstart", "animationend", "transitionrun", "transitionend"]) {
    document.addEventListener(type, (event) => {
      const { propertyName, animationName } = event as Event & {
        propertyName?: string;
        animationName?: string;
      };
      log.push(`${type}:${(event.target as HTMLElement).id}:${animationName ?? propertyName}`);
    });
  }
  const style = document.createElement("style");
  style.textContent =
    "@keyframes w { to { width: 100px } } .anim { animation: w 60ms linear } " +
    ".tr { transition: opacity 60ms linear } .tr.on { opacity: 0.5 }";
  document.head.append(style);
  const add = (id: string, className: string) => {
    const element = document.createElement("div");
    element.id = id;
    element.className = className;
    document.body.append(element);
    return element;
  };
  // Script-built sheet and element, never read.
  add("a", "anim");
  // A transition by class, in a later task.
  const b = add("b", "tr");
  await sleep(30);
  b.classList.add("on");
  await sleep(250);
  expect(log).toEqual([
    "animationstart:a:w",
    "transitionrun:b:opacity",
    "animationend:a:w",
    "transitionend:b:opacity"
  ]);

  // An inline transition set in the task that changes the property.
  log.length = 0;
  const c = add("c", "");
  await sleep(30);
  c.style.setProperty("transition", "opacity 50ms linear");
  c.style.opacity = "0";
  await sleep(250);
  expect(log).toEqual(["transitionrun:c:opacity", "transitionend:c:opacity"]);
  window.close();
});

it("starts an inline transition in a document nothing styled yet", async () => {
  // The first inline write that mentions a transition styles the document, so the change
  // after it has a style to transition from, as in Chromium.
  const window = new Window({ width: 800, height: 600 });
  const { document } = window;
  const element = document.createElement("div");
  document.body.append(element);
  const log: string[] = [];
  element.addEventListener("transitionend", (event) =>
    log.push(`${(event as Event & { propertyName: string }).propertyName}`)
  );
  await sleep(30);
  element.style.setProperty("transition", "opacity 50ms linear");
  element.style.opacity = "0";
  await sleep(250);
  expect(log).toEqual(["opacity"]);
  window.close();
});

it("starts CSS transitions a CSSOM change causes without a style read", async () => {
  // Expected events recorded from Chromium 158 (research t251, c03 cases I and J), on real
  // timers, as frames for a change that starts nothing yet run there.
  const window = new Window({ width: 800, height: 600 });
  const { document } = window;
  const style = document.createElement("style");
  style.textContent = ".tr { transition: opacity 60ms linear }";
  document.head.append(style);
  const element = document.createElement("div");
  element.className = "tr";
  document.body.append(element);
  const log: string[] = [];
  element.addEventListener("transitionend", (event) =>
    log.push(`${(event as Event & { propertyName: string }).propertyName}`)
  );
  expect(window.getComputedStyle(element).opacity).toBe("1");
  await sleep(30);
  (style as unknown as { sheet: CSSStyleSheet }).sheet.insertRule(".tr { opacity: 0.2 }", 1);
  await sleep(250);
  expect(log).toEqual(["opacity"]);

  const sheet = new window.CSSStyleSheet();
  sheet.replaceSync(".tr { opacity: 0.6 }");
  document.adoptedStyleSheets = [sheet];
  await sleep(250);
  expect(log).toEqual(["opacity", "opacity"]);
  expect(window.getComputedStyle(element).opacity).toBe("0.6");
  window.close();
});

it("reads the end value of a transition or animation read only when it started", () => {
  // Expected values recorded from Chromium 158 (research t251, c08).
  vi.useFakeTimers();
  try {
    const window = new Window({ width: 800, height: 600 });
    const { document } = window;
    document.head.innerHTML =
      "<style>div { width: 40px } #a { transition: opacity 100ms linear } #a.on { opacity: 0 } " +
      "@keyframes w { from { width: 0px } to { width: 100px } } " +
      "#b.on { animation: w 100ms linear } #c.on { animation: w 100ms linear forwards }</style>";
    document.body.innerHTML = '<div id="a"></div><div id="b"></div><div id="c"></div>';
    const [a, b, c] = ["a", "b", "c"].map((id) => document.getElementById(id) as HTMLElement);
    // Frames are observed, as in an app that waits for transitionend.
    a.addEventListener("transitionend", () => {});
    const style = window.getComputedStyle(a);
    expect(style.opacity).toBe("1");
    a.classList.add("on");
    b.classList.add("on");
    c.classList.add("on");
    expect([
      style.opacity,
      window.getComputedStyle(b).width,
      window.getComputedStyle(c).width
    ]).toEqual(["1", "0px", "0px"]);
    vi.advanceTimersByTime(300);
    expect([
      style.opacity,
      window.getComputedStyle(b).width,
      window.getComputedStyle(c).width
    ]).toEqual(["0", "40px", "100px"]);
  } finally {
    vi.useRealTimers();
  }
});

it("runs CSS animation frames while transitions run only when something observes them", async () => {
  const realSetTimeout = globalThis.setTimeout;
  vi.useFakeTimers();
  try {
    const window = new Window({ width: 800, height: 600 });
    const { document } = window;
    document.head.innerHTML =
      "<style>#a { transition: opacity 100ms linear } #a.on { opacity: 0 }</style>";
    document.body.innerHTML = '<div id="a"></div>';
    const element = document.getElementById("a") as HTMLElement;
    const style = window.getComputedStyle(element);
    expect(style.opacity).toBe("1");
    const timers = vi.getTimerCount();
    element.classList.add("on");
    // The change's frame, on real timers as it starts nothing yet, starts the transition
    // at that frame's time.
    expect(vi.getTimerCount()).toBe(timers);
    await new Promise((resolve) => realSetTimeout(resolve, 40));
    // No listener, handler or getAnimations(): no more frames, and reads follow the timeline.
    expect(vi.getTimerCount()).toBe(timers);
    vi.advanceTimersByTime(50);
    expect(style.opacity).toBe("0.5");

    // An event handler observes frames: they run until the transition ends.
    const ends: number[] = [];
    (element as unknown as { ontransitionend: (event: Event) => void }).ontransitionend = (event) =>
      ends.push((event as Event & { elapsedTime: number }).elapsedTime);
    expect(vi.getTimerCount()).toBe(timers + 1);
    vi.advanceTimersByTime(100);
    expect(ends).toEqual([0.1]);
    expect(style.opacity).toBe("0");
    expect(vi.getTimerCount()).toBe(timers);
  } finally {
    vi.useRealTimers();
  }
});

it("gives CSS animations and transitions the timing script sets", () => {
  vi.useFakeTimers();
  try {
    const window = new Window({ width: 800, height: 600 });
    const { document } = window;
    const log: string[] = [];
    for (const type of ["animationstart", "animationend", "transitionend", "transitioncancel"]) {
      document.addEventListener(type, (event) =>
        log.push(`${type} ${(event as Event & { elapsedTime: number }).elapsedTime}`)
      );
    }
    document.head.innerHTML =
      "<style>@keyframes grow { from { width: 0px } to { width: 100px } } " +
      "#a { animation: grow 100ms linear 2 } " +
      "#b { height: 0px; transition: height 100ms linear } #b.on { height: 100px }</style>";
    document.body.innerHTML = '<div id="a"></div><div id="b"></div>';
    const a = document.getElementById("a")!;
    const style = window.getComputedStyle(a);
    const [animation] = a.getAnimations() as CSSAnimation[];
    vi.advanceTimersByTime(20);
    expect(style.width).toBe("20px");

    // pause() holds the computed style while time passes; seeks move it.
    animation.pause();
    vi.advanceTimersByTime(40);
    expect(animation.currentTime).toBe(20);
    expect(style.width).toBe("20px");
    animation.currentTime = 30;
    expect(style.width).toBe("30px");
    // Into the second iteration.
    animation.currentTime = 160;
    expect(style.width).toBe("60px");

    // A playback rate: the play completes with the next frame, then the style follows
    // the object's time.
    animation.playbackRate = 2;
    animation.currentTime = 50;
    animation.play();
    expect(animation.pending).toBe(true);
    vi.advanceTimersByTime(20);
    expect(animation.pending).toBe(false);
    expect(animation.currentTime).toBeGreaterThan(50);
    expect(style.width).toBe(`${animation.currentTime}px`);
    expect(log).toEqual(["animationstart 0"]);
    // It ends at its scripted end, with animationend.
    vi.advanceTimersByTime(100);
    expect(animation.playState).toBe("finished");
    expect(style.width).toBe("auto");
    expect(log).toEqual(["animationstart 0", "animationend 0.2"]);

    // A transition reversed from where it was paused.
    log.length = 0;
    const b = document.getElementById("b")!;
    const height = window.getComputedStyle(b);
    b.className = "on";
    expect(height.height).toBe("0px");
    vi.advanceTimersByTime(20);
    const [transition] = b.getAnimations() as CSSTransition[];
    // Listed after it started: pending until the next frame at the time it ran to.
    expect(transition.pending).toBe(true);
    expect(transition.currentTime).toBe(20);
    transition.pause();
    vi.advanceTimersByTime(50);
    expect(height.height).toBe("20px");
    transition.reverse();
    vi.advanceTimersByTime(17);
    expect(transition.playbackRate).toBe(-1);
    expect(height.height).toBe(`${transition.currentTime}px`);
    expect(transition.currentTime).toBeLessThan(20);
    transition.playbackRate = 1;
    transition.currentTime = 80;
    expect(height.height).toBe("80px");
    vi.advanceTimersByTime(40);
    expect(transition.playState).toBe("finished");
    expect(height.height).toBe("100px");
    expect(log).toEqual(["transitionend 0.1"]);
  } finally {
    vi.useRealTimers();
  }
});

it("orders CSS animation events, finish events and finished as Chromium 158", async () => {
  vi.useFakeTimers();
  const log: string[] = [];
  try {
    const window = new Window({ width: 800, height: 600 });
    const { document } = window;
    document.head.innerHTML =
      "<style>@keyframes g { to { width: 100px } } #a, #c { width: 0; animation: g 100ms linear } " +
      "#b { height: 0; transition: height 100ms linear } #b.on { height: 100px }</style>";
    document.body.innerHTML = "<div id=a></div><div id=b></div><div id=c></div>";
    const [a, b, c] = ["a", "b", "c"].map((id) => document.getElementById(id)!);
    for (const type of ["animationend", "transitionend"]) {
      document.addEventListener(type, (event) =>
        log.push(`${type} ${(event.target as unknown as { id: string }).id}`)
      );
    }
    window.getComputedStyle(b).height;
    b.className = "on";
    window.getComputedStyle(b).height;
    const animations = [a, b, c].map((element) => element.getAnimations()[0]);
    for (const [index, animation] of animations.entries()) {
      const name = ["a", "b", "c"][index];
      void animation.finished
        .then(() => log.push(`finished ${name}`))
        .then(() => log.push(`after finished ${name}`));
      animation.onfinish = () => log.push(`onfinish ${name}`);
      animation.addEventListener("finish", () => log.push(`finish ${name}`));
    }
    // Scripted: c ends first.
    animations[2].playbackRate = 2;
    await vi.advanceTimersByTimeAsync(400);
  } finally {
    vi.useRealTimers();
  }
  // As in Chromium 158: `finished` resolves, and its reactions run, before the frame's
  // events (after a microtask checkpoint); at one time transitions come before
  // animations, and the `finish` events follow the CSS events, the handler in the slot it
  // took when set.
  expect(log).toEqual([
    "finished c",
    "after finished c",
    "animationend c",
    "onfinish c",
    "finish c",
    "finished b",
    "finished a",
    "after finished b",
    "after finished a",
    "transitionend b",
    "animationend a",
    "onfinish b",
    "finish b",
    "onfinish a",
    "finish a"
  ]);
});

it("applies script effects on pseudo-elements", () => {
  // Expected values recorded from Chromium 158.
  const window = new Window();
  const { document } = window;
  document.head.innerHTML =
    "<style>#a::before { content: 'x'; width: 10px; display: block } li::marker { color: red }</style>";
  document.body.innerHTML = "<div id=a></div><ul><li>x</li></ul><div id=n></div>";
  const a = document.getElementById("a")!;
  const effectOn = (pseudoElement: string) => {
    try {
      return new window.KeyframeEffect(a, null, { pseudoElement }).pseudoElement;
    } catch (error) {
      return (error as Error).name;
    }
  };
  expect(
    [":before", "::BEFORE", ":first-letter", "::marker", "::foo", "before", "::", "::part(x)"].map(
      effectOn
    )
  ).toEqual([
    "::before",
    "::before",
    "::first-letter",
    "::marker",
    "SyntaxError",
    "SyntaxError",
    "SyntaxError",
    "SyntaxError"
  ]);

  const before = window.getComputedStyle(a, "::before");
  const grow = a.animate(
    { width: ["0px", "100px"], opacity: [0, 1] },
    { duration: 100, pseudoElement: "::before" }
  );
  grow.pause();
  grow.currentTime = 50;
  expect(before.width).toBe("50px");
  expect(before.opacity).toBe("0.5");
  grow.currentTime = 80;
  expect(before.width).toBe("80px");
  // getAnimations() lists it from the element's subtree only.
  expect(a.getAnimations()).toEqual([]);
  expect(a.getAnimations({ subtree: true })).toEqual([grow]);

  const li = document.querySelector("li")!;
  const color = li.animate(
    { color: ["rgb(0, 0, 0)", "rgb(0, 0, 200)"] },
    { duration: 100, pseudoElement: "::marker" }
  );
  color.pause();
  color.currentTime = 50;
  expect(window.getComputedStyle(li, "::marker").color).toBe("rgb(0, 0, 100)");

  // A pseudo-element without a box has nothing to animate.
  const n = document.getElementById("n")!;
  const none = n.animate({ width: ["0px", "100px"] }, { duration: 100, pseudoElement: "::after" });
  none.pause();
  none.currentTime = 50;
  expect(window.getComputedStyle(n, "::after").width).toBe("auto");

  // Retargeted to the element, the pseudo-element gets its own style back.
  (grow.effect as InstanceType<typeof window.KeyframeEffect>).pseudoElement = null;
  expect(before.width).toBe("10px");
  color.cancel();
  expect(window.getComputedStyle(li, "::marker").color).toBe("rgb(255, 0, 0)");
});

it("keeps the timeline's time through a frame's callbacks, as Chromium 158", async () => {
  const window = new Window({ width: 800, height: 600 });
  const { document } = window;
  document.head.innerHTML =
    "<style>@keyframes g { to { opacity: 0 } } .on { animation: g 1ms }</style>";
  document.body.innerHTML = "<div id=a></div><div id=b></div>";
  const [a, b] = ["a", "b"].map((id) => document.getElementById(id)!);
  const busy = (ms: number) => {
    const start = performance.now();
    while (performance.now() - start < ms) {
      // A slow callback: the clock moves on.
    }
  };
  const seen: unknown[][] = [];
  await new Promise<void>((resolve) => {
    window.requestAnimationFrame((time) => {
      a.className = b.className = "on";
      const [animation] = a.getAnimations();
      seen.push([time, document.timeline.currentTime, animation.pending, animation.currentTime]);
      busy(5);
    });
    window.requestAnimationFrame((time) => {
      const [animation] = b.getAnimations();
      seen.push([time, document.timeline.currentTime, animation?.pending, animation?.currentTime]);
      resolve();
    });
  });
  // Both callbacks see the frame's time, and both animations start pending at 0, though
  // the first callback ran for 5 ms: in Chromium the timeline moves between frames only.
  const [first, second] = seen;
  expect(first[1]).toBe(first[0]);
  expect(second.slice(0, 2)).toEqual([first[0], first[0]]);
  expect([first.slice(2), second.slice(2)]).toEqual([
    [true, 0],
    [true, 0]
  ]);
  window.close();
});

it("starts a CSS animation pending at 0 whatever the timeline's time", () => {
  // 1001 ms is 1.001 s, which reads back as 1000.9999999999999 ms: the creation time
  // native-core reports is the timeline's own, or the animation would hold at 1e-13.
  const window = new Window();
  const { document } = window;
  Object.defineProperty(window, "performance", { value: { now: () => 1001 } });
  document.head.innerHTML =
    "<style>@keyframes g { to { opacity: 0 } } .on { animation: g 1s }</style>";
  document.body.innerHTML = "<div class=on></div>";
  const [animation] = document.body.firstElementChild!.getAnimations();
  expect([document.timeline.currentTime, animation.pending, animation.currentTime]).toEqual([
    1001,
    true,
    0
  ]);
  window.close();
});

it("restarts a finished CSS animation when its element is shown again, as Chromium 159", () => {
  vi.useFakeTimers();
  try {
    const window = new Window();
    const { document } = window;
    document.head.innerHTML =
      "<style>@keyframes g { from { opacity: 0 } } div { animation: g 100ms } .hide { display: none }</style>";
    document.body.innerHTML = "<div></div>";
    const element = document.body.firstElementChild as HTMLElement;
    expect(element.getAnimations()).toHaveLength(1);
    vi.advanceTimersByTime(300);
    expect(element.getAnimations()).toEqual([]);
    // display: none drops the ended animation, so showing the element starts it again.
    element.className = "hide";
    expect(element.getAnimations()).toEqual([]);
    element.className = "";
    expect(element.getAnimations().map((animation) => animation.playState)).toEqual(["running"]);
    expect(window.getComputedStyle(element).opacity).toBe("0");
    window.close();
  } finally {
    vi.useRealTimers();
  }
});

it("cancels an ended CSSAnimation that display: none drops and gives the restart a new one, as Chromium 159", () => {
  vi.useFakeTimers();
  try {
    const window = new Window();
    const { document } = window;
    document.head.innerHTML =
      "<style>@keyframes g { from { opacity: 0 } } .f { animation: g 50ms forwards } " +
      ".n { animation: g 50ms } .b::before { content: 'x'; animation: g 50ms forwards } " +
      ".e { animation: g 50ms -100ms forwards } .hide { display: none } " +
      ".contents { display: contents } .off { animation-name: none }</style>";
    const run = (className: string, hide: (element: HTMLElement) => () => void) => {
      document.body.innerHTML = `<section><div class="${className}"></div></section>`;
      const element = document.querySelector("div") as HTMLElement;
      const list = () => element.getAnimations({ subtree: true });
      const [old] = list();
      vi.advanceTimersByTime(100);
      const ended = [old.playState, list().length];
      const show = hide(element);
      const count = list().length;
      const hidden = [old.playState, count];
      show();
      const [next] = list();
      return [...ended, ...hidden, next === old, next?.playState];
    };
    const self = (element: HTMLElement) => {
      element.classList.add("hide");
      return () => element.classList.remove("hide");
    };
    const ancestor = (element: HTMLElement) => {
      element.parentElement!.className = "hide";
      return () => (element.parentElement!.className = "");
    };
    // Hidden, the ended animation's object goes idle whether or not it fills, and the
    // restart gets a new object.
    expect(run("f", self)).toEqual(["finished", 1, "idle", 0, false, "running"]);
    expect(run("n", ancestor)).toEqual(["finished", 0, "idle", 0, false, "running"]);
    // A ::before of a hidden host restarts too.
    expect(run("b", self)).toEqual(["finished", 1, "idle", 0, false, "running"]);
    // Hidden and shown again before the next listing.
    const flushed = (element: HTMLElement) => {
      element.classList.add("hide");
      window.getComputedStyle(element).opacity;
      element.classList.remove("hide");
      return () => {};
    };
    expect(run("n", flushed)).toEqual(["finished", 0, "idle", 1, false, "running"]);
    // A restart that has ended by its listing (a negative delay past its end) too.
    expect(run("e", flushed)).toEqual(["finished", 1, "idle", 1, false, "finished"]);
    // The name removed and given back.
    const renamed = (element: HTMLElement) => {
      element.classList.add("off");
      return () => element.classList.remove("off");
    };
    expect(run("f", renamed)).toEqual(["finished", 1, "idle", 0, false, "running"]);
    // display: contents keeps it.
    const contents = (element: HTMLElement) => {
      element.classList.add("contents");
      return () => element.classList.remove("contents");
    };
    expect(run("f", contents)).toEqual(["finished", 1, "finished", 1, true, "finished"]);
    window.close();
  } finally {
    vi.useRealTimers();
  }
});

it("tracks a held ended CSSAnimation across restarts and frames, as Chromium 159", async () => {
  const realSetTimeout = globalThis.setTimeout;
  vi.useFakeTimers();
  try {
    const window = new Window();
    const { document } = window;
    document.head.innerHTML =
      "<style>@keyframes g { from { opacity: 0 } } .f { animation: g 50ms forwards } " +
      ".n { animation: g 50ms } .hide { display: none }</style>";
    document.body.innerHTML = '<div class="f"></div><div class="n"></div>';
    const [filling, plain] = Array.from(document.querySelectorAll("div")) as HTMLElement[];
    const [a, b] = [filling, plain].map((element) => element.getAnimations()[0]);
    vi.advanceTimersByTime(100);
    expect([a.playState, b.playState, plain.getAnimations()]).toEqual(["finished", "finished", []]);
    // Hidden and shown again, and the new runs end too before the next listing.
    for (const element of [filling, plain]) {
      element.classList.add("hide");
      window.getComputedStyle(element).opacity;
      element.classList.remove("hide");
    }
    window.getComputedStyle(plain).opacity;
    vi.advanceTimersByTime(100);
    const [next] = filling.getAnimations();
    expect([a.playState, b.playState, next === a, next.playState]).toEqual([
      "idle",
      "idle",
      false,
      "finished"
    ]);
    // Style changes that keep the run keep the object: a new duration, or no fill.
    document.body.innerHTML = '<div class="f"></div>';
    const only = document.querySelector("div") as HTMLElement;
    const [kept] = only.getAnimations();
    vi.advanceTimersByTime(100);
    only.style.animationDuration = "20ms";
    only.style.setProperty("animation-fill-mode", "none");
    expect([kept.playState, only.getAnimations()]).toEqual(["finished", []]);
    only.style.removeProperty("animation-fill-mode");
    expect(only.getAnimations()).toEqual([kept]);
    // Animation frames follow a held object too, when it is the only one.
    document.body.innerHTML = '<div class="n" id="d"></div>';
    const d = document.getElementById("d") as HTMLElement;
    const [e] = d.getAnimations();
    vi.advanceTimersByTime(100);
    expect([e.playState, document.getAnimations()]).toEqual(["finished", []]);
    // With nothing running, the style change's frame is on real timers.
    d.classList.add("hide");
    window.requestAnimationFrame(() => {});
    await new Promise((resolve) => realSetTimeout(resolve, 40));
    expect(e.playState).toBe("idle");
    window.close();
  } finally {
    vi.useRealTimers();
  }
});

it("cancels a CSSAnimation that ended and was dropped with no listing between, as Chromium 159", async () => {
  const window = new Window();
  const { document } = window;
  document.head.innerHTML =
    "<style>@keyframes g { from { opacity: 0 } } .f { animation: g 30ms forwards } " +
    ".n { animation: g 30ms } .hide { display: none }</style>";
  document.body.innerHTML = '<div class="f"></div><div class="n"></div>';
  const elements = Array.from(document.querySelectorAll("div")) as HTMLElement[];
  const objects = elements.map((element) => element.getAnimations()[0]);
  // Started by a frame, then busy, so that no frame lists them before they end.
  await new Promise((resolve) => setTimeout(resolve, 10));
  const start = performance.now();
  while (performance.now() - start < 60) {
    // Waiting.
  }
  for (const element of elements) {
    element.classList.add("hide");
  }
  window.getComputedStyle(elements[0]).opacity;
  expect(document.getAnimations()).toEqual([]);
  expect(objects.map((animation) => animation.playState)).toEqual(["idle", "idle"]);
  window.close();
});

it("keeps a stale CSSAnimation's pause off the run that replaced it, as Chromium 159", () => {
  const window = new Window();
  const { document } = window;
  document.head.innerHTML =
    "<style>@keyframes g { from { opacity: 0 } } .i { animation: g 1s infinite } " +
    ".hide { display: none }</style>";
  document.body.innerHTML = '<div class="i"></div>';
  const element = document.querySelector("div") as HTMLElement;
  const [old] = element.getAnimations();
  element.classList.add("hide");
  window.getComputedStyle(element).opacity;
  element.classList.remove("hide");
  window.getComputedStyle(element).opacity;
  // Chromium canceled the old object at the hide: pausing it leaves the new run alone.
  old.pause();
  const [next] = element.getAnimations();
  expect([next === old, next.playState]).toEqual([false, "running"]);
  window.close();
});

it("keeps a CSS transition's object while it runs, whatever the timeline's time", async () => {
  // The runtime tells a transition from an earlier one of the same property by its
  // creation time. 1001 ms is 1.001 s, which reads back as 1000.9999999999999 ms: the
  // creation time stays the timeline's own after many newer timeline times, or the
  // transition would be canceled for a new object.
  const window = new Window();
  const { document } = window;
  let now = 1001;
  Object.defineProperty(window, "performance", { value: { now: () => now } });
  document.head.innerHTML =
    "<style>#a { transition: opacity 10s linear } #a.on { opacity: 0 }</style>";
  document.body.innerHTML = "<div id=a></div>";
  const a = document.getElementById("a")!;
  window.getComputedStyle(a).opacity;
  a.className = "on";
  const [transition] = a.getAnimations();
  for (let task = 0; task < 40; task++) {
    // The timeline moves between tasks.
    now += 16;
    await new Promise((resolve) => setTimeout(resolve, 0));
    const listed = a.getAnimations();
    expect([listed.length, listed[0] === transition]).toEqual([1, true]);
  }
  expect(transition.playState).toBe("running");
  window.close();
});

it("reports CSS animation times in the timeline's milliseconds", async () => {
  // Computed in seconds, a delayed transition's creation, `(1 ms + 0.1 s) - 0.1 s`, an
  // animation's after its iterations, and a paused animation's time read a rounding
  // step off: 1.0000000000000009 and 14.999999999999998.
  const window = new Window();
  const { document } = window;
  let now = 1;
  Object.defineProperty(window, "performance", { value: { now: () => now } });
  document.head.innerHTML =
    "<style>@keyframes g { to { opacity: 0.5 } } #t { transition: opacity 1s linear 0.1s } " +
    "#t.on { opacity: 0 } .run { animation: g 100ms linear infinite } " +
    ".run.paused { animation-play-state: paused }</style>";
  document.body.innerHTML = "<div id=t></div><div id=r class=run></div><div id=p class=run></div>";
  const [t, r, p] = ["t", "r", "p"].map((id) => document.getElementById(id)!);
  window.getComputedStyle(t).opacity;
  t.className = "on";
  const [transition] = t.getAnimations();
  const [running] = r.getAnimations();
  const [paused] = p.getAnimations();
  // A frame starts them; the next task's reads see the new times.
  const frame = async () => {
    await new Promise((resolve) => window.requestAnimationFrame(resolve));
    await new Promise((resolve) => setTimeout(resolve, 0));
  };
  await frame();
  now = 16;
  p.classList.add("paused");
  p.getAnimations();
  expect(paused.currentTime).toBe(15);
  now = 351;
  r.getAnimations();
  await frame();
  expect([transition.startTime, running.startTime, running.currentTime]).toEqual([1, 1, 350]);
  window.close();
});

// Web Animations (expected values recorded from Chromium 158).

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

it("processes keyframes and timing as Chromium 158", () => {
  const window = new Window();
  const { document } = window;
  document.body.innerHTML = "<div style='width: 40px; opacity: 1; margin: 0'></div>";
  const div = document.querySelector("div")!;
  const at = (keyframes: unknown, time: number, properties: string[]) => {
    const animation = div.animate(keyframes as Keyframe[], 1000);
    animation.pause();
    animation.currentTime = time;
    const style = window.getComputedStyle(div);
    const values = properties.map((property) => style.getPropertyValue(property));
    animation.cancel();
    return values;
  };
  const keyframes = (input: unknown, options: unknown = 100) => {
    const animation = div.animate(input as Keyframe[], options as number);
    animation.cancel();
    return (animation.effect as unknown as KeyframeEffect).getKeyframes();
  };
  // The property-indexed form spaces each property's values on their own.
  expect(at({ width: ["0px", "100px"], opacity: [0, 0.5, 1] }, 250, ["width", "opacity"])).toEqual([
    "25px",
    "0.25"
  ]);
  expect(at({ width: ["0px", "100px", "200px"], offset: [0, 0.2] }, 600, ["width"])).toEqual([
    "150px"
  ]);
  expect(
    at({ width: ["0px", "100px", "200px"], easing: ["steps(1, jump-end)", "linear"] }, 250, [
      "width"
    ])
  ).toEqual(["0px"]);
  expect(at({ width: ["0px", "100px"], easing: "steps(2, jump-start)" }, 250, ["width"])).toEqual([
    "50px"
  ]);
  expect(at({ width: ["10px", "20px"], composite: "add" }, 500, ["width"])).toEqual(["55px"]);
  // A longhand wins over its shorthand in one keyframe, whatever the member order.
  expect(
    at(
      [
        { margin: "0px", marginTop: "100px" },
        { marginTop: "0px", margin: "10px" }
      ],
      500,
      ["margin-top", "margin-left"]
    )
  ).toEqual(["50px", "5px"]);
  // getKeyframes(): serialized values, offset/easing/composite lists (easings repeat),
  // CSSOM names only.
  expect(
    keyframes({ opacity: [0, 0.5, 1], offset: [0, 0.8], easing: ["ease-in", "ease-out"] })
  ).toEqual([
    { offset: 0, easing: "ease-in", composite: "auto", opacity: "0", computedOffset: 0 },
    { offset: 0.8, easing: "ease-out", composite: "auto", opacity: "0.5", computedOffset: 0.8 },
    { offset: null, easing: "ease-in", composite: "auto", opacity: "1", computedOffset: 1 }
  ]);
  expect(
    keyframes([
      {
        marginTop: "1PX",
        cssFloat: "left",
        "--x": "a",
        backgroundColor: "RED",
        composite: "add",
        easing: "EASE"
      },
      { margin: "2px", "margin-top": "1px", MarginLeft: "2px", bogusProp: 1, opacity: "x" }
    ])
  ).toEqual([
    {
      offset: null,
      easing: "ease",
      composite: "add",
      "--x": "a",
      backgroundColor: "red",
      cssFloat: "left",
      marginTop: "1px",
      computedOffset: 0
    },
    { offset: null, easing: "linear", composite: "auto", margin: "2px", computedOffset: 1 }
  ]);
  expect(keyframes([null, { opacity: 1 }])).toEqual([
    { offset: null, easing: "linear", composite: "auto", computedOffset: 0 },
    { offset: null, easing: "linear", composite: "auto", opacity: "1", computedOffset: 1 }
  ]);
  expect(keyframes({ offset: [0, 1] })).toEqual([]);
  // Invalid keyframes and timing throw TypeError.
  const throws = (input: unknown, options: unknown = 100) => {
    try {
      div.animate(input as Keyframe[], options as number).cancel();
      return "ok";
    } catch (error) {
      return (error as Error).name;
    }
  };
  expect(
    [
      [
        { opacity: 0, offset: 0.8 },
        { opacity: 1, offset: 0.2 }
      ],
      [{ opacity: 0, offset: 2 }],
      [{ opacity: 0, easing: "bogus" }],
      { opacity: [0, 1], easing: "bogus" },
      [{ opacity: 0, composite: "bogus" }],
      5,
      "x",
      [{ opacity: 0 }, 5]
    ].map((input) => throws(input))
  ).toEqual(Array(8).fill("TypeError"));
  expect(
    [
      { easing: "bogus" },
      { easing: "ease, linear" },
      { direction: "bogus" },
      { fill: "bogus" },
      { iterationStart: -1 },
      { composite: "bogus" },
      { duration: null },
      { duration: "1s" },
      -5,
      "100",
      { iterations: "2" }
    ].map((options) => throws([{ opacity: 0 }], options))
  ).toEqual([...Array(9).fill("TypeError"), "ok", "ok"]);
  expect(keyframes([{ opacity: 0 }], "100").length).toBe(1);
  // KeyframeEffect: the copy keeps the composite operation; an invalid one is ignored.
  const effect = new window.KeyframeEffect(div, { opacity: [0, 1] }, { composite: "add" });
  expect(new window.KeyframeEffect(effect).composite).toBe("add");
  effect.composite = "bogus" as CompositeOperation;
  expect(effect.composite).toBe("add");
  expect(() => new (window.KeyframeEffect as unknown as new () => unknown)()).toThrow(TypeError);
  expect(() => new window.KeyframeEffect({} as Element, [])).toThrow(TypeError);
  window.close();
});

it("computes timing with iterationStart, direction and fill as Chromium 158", () => {
  const window = new Window();
  const { document } = window;
  document.body.innerHTML = "<div></div>";
  const div = document.querySelector("div")!;
  const animation = div.animate([{ width: "0px" }, { width: "100px" }], {
    duration: 1000,
    delay: 500,
    endDelay: 100,
    iterations: 2,
    direction: "alternate",
    fill: "both",
    iterationStart: 0.25
  });
  animation.pause();
  const sampled = [0, 750, 1500, 2500, 5000].map((time) => {
    animation.currentTime = time;
    const timing = animation.effect!.getComputedTiming();
    return [window.getComputedStyle(div).width, timing.progress, timing.currentIteration];
  });
  expect(sampled).toEqual([
    ["25px", 0.25, 0],
    ["50px", 0.5, 0],
    ["75px", 0.75, 1],
    ["25px", 0.25, 2],
    ["25px", 0.25, 2]
  ]);
  expect(Object.keys(animation.effect!.getTiming())).toEqual([
    "delay",
    "direction",
    "duration",
    "easing",
    "endDelay",
    "fill",
    "iterationStart",
    "iterations"
  ]);
  // Not in effect: no progress or iteration; "auto" fill computes as "none".
  const empty = div.animate(null);
  expect(empty.effect!.getComputedTiming()).toMatchObject({
    fill: "none",
    duration: 0,
    localTime: 0,
    progress: null,
    currentIteration: null
  });
  // The progress is eased.
  const eased = div.animate({ opacity: [0, 1] }, { duration: 100, easing: "steps(4)" });
  eased.pause();
  eased.currentTime = 60;
  expect(eased.effect!.getComputedTiming().progress).toBe(0.5);
  window.close();
});

it("seeks, replays and finishes animations as Chromium 158", async () => {
  const window = new Window();
  const { document } = window;
  document.body.innerHTML = "<div></div>";
  const div = document.querySelector("div")!;
  // Seeking a finished animation back runs it again, and `finished` settles anew.
  const seeked = div.animate({ opacity: [0, 1] }, 40);
  await seeked.finished;
  seeked.currentTime = 0;
  expect(seeked.playState).toBe("running");
  const start = performance.now();
  await seeked.finished;
  expect(performance.now() - start).toBeGreaterThan(30);
  // play() after finish() replays it on a new promise.
  const replayed = div.animate({ opacity: [0, 1] }, 40);
  replayed.finish();
  const first = replayed.finished;
  await first;
  replayed.play();
  expect(replayed.finished).not.toBe(first);
  expect(replayed.playState).toBe("running");
  await replayed.finished;
  expect(replayed.playState).toBe("finished");
  // finish() resolves `finished` at once; the events are trusted.
  const log: string[] = [];
  const finishing = div.animate({ opacity: [0, 1] }, 1000);
  finishing.onfinish = (event) => log.push(`finish ${event.isTrusted}`);
  finishing.oncancel = (event) => log.push(`cancel ${event.isTrusted}`);
  void finishing.finished.then(() => log.push("finished"));
  finishing.finish();
  await Promise.resolve();
  log.push("microtask");
  await sleep(0);
  finishing.play();
  finishing.cancel();
  await sleep(0);
  expect(log).toEqual(["finished", "microtask", "finish true", "cancel true"]);
  window.close();
});

it("applies playback rate updates as the pending task completes, as Chromium 158", async () => {
  const window = new Window();
  const { document } = window;
  document.body.innerHTML = "<div></div>";
  const div = document.querySelector("div")!;
  const animation = div.animate({ width: ["0px", "100px"] }, 1000);
  await animation.ready;
  animation.currentTime = 200;
  animation.reverse();
  expect([animation.playbackRate, animation.playState, animation.pending]).toEqual([
    1,
    "running",
    true
  ]);
  await animation.ready;
  expect(animation.playbackRate).toBe(-1);
  const reversedAt = animation.currentTime!;
  expect(reversedAt).toBeGreaterThan(100);
  await sleep(20);
  expect(animation.currentTime).toBeLessThan(reversedAt);
  animation.updatePlaybackRate(2);
  expect([animation.playbackRate, animation.pending]).toEqual([-1, true]);
  await animation.ready;
  expect(animation.playbackRate).toBe(2);
  // Paused: the rate applies at once.
  animation.pause();
  await animation.ready;
  animation.updatePlaybackRate(3);
  expect([animation.playbackRate, animation.pending]).toEqual([3, false]);
  animation.cancel();
  window.close();
});

it("removes replaced animations and commits styles as Chromium 158", async () => {
  const window = new Window();
  const { document } = window;
  document.head.innerHTML = "<style>#a { opacity: 1; width: 100px }</style>";
  document.body.innerHTML = "<div id=a></div>";
  const div = document.getElementById("a")!;
  const removed: string[] = [];
  const replaced = [0, 1, 2, 3, 4].map((index) => {
    const animation = div.animate(
      { opacity: [0, (index + 1) / 10] },
      { duration: 10, fill: "forwards", id: `r${index}` }
    );
    animation.onremove = (event) => removed.push(`${animation.id} ${event.isTrusted}`);
    return animation;
  });
  div.animate({ width: ["0px", "5px"] }, { duration: 10, fill: "forwards", id: "w" });
  await Promise.all(replaced.map((animation) => animation.finished));
  // Removed before the finished promises' reactions, as the frame's step does.
  expect(replaced.map((animation) => animation.replaceState)).toEqual([
    "removed",
    "removed",
    "removed",
    "removed",
    "active"
  ]);
  await sleep(10);
  expect(div.getAnimations().map((animation) => animation.id)).toEqual(["r4", "w"]);
  expect(removed.sort()).toEqual(["r0 true", "r1 true", "r2 true", "r3 true"]);
  expect(window.getComputedStyle(div).opacity).toBe("0.5");
  replaced[0].persist();
  expect(replaced[0].replaceState).toBe("persisted");
  expect(div.getAnimations().map((animation) => animation.id)).toEqual(["r0", "r4", "w"]);

  // commitStyles(): the values over the animations below it, in the inline style.
  for (const animation of div.getAnimations()) {
    animation.cancel();
  }
  const filling = div.animate([{ opacity: 0 }, { opacity: 0.5, width: "200px" }], {
    duration: 10,
    fill: "forwards"
  });
  await filling.finished;
  filling.commitStyles();
  filling.cancel();
  expect(div.getAttribute("style")).toBe("width: 200px; opacity: 0.5;");
  expect(window.getComputedStyle(div).width).toBe("200px");
  const paused = div.animate(
    { opacity: [0, 1], transform: ["translateX(0px)", "translateX(100px)"] },
    1000
  );
  paused.pause();
  paused.currentTime = 500;
  paused.commitStyles();
  paused.cancel();
  expect(div.style.transform).toBe("translateX(50px)");
  expect(div.style.opacity).toBe("0.5");
  // A removed animation still commits its values (Motion commits, then cancels).
  const below = div.animate({ width: ["0px", "30px"] }, { duration: 10, fill: "forwards" });
  const above = div.animate({ width: ["0px", "60px"] }, { duration: 10, fill: "forwards" });
  await above.finished;
  await sleep(0);
  expect(below.replaceState).toBe("removed");
  below.commitStyles();
  expect(div.style.width).toBe("30px");
  above.cancel();
  // A target that isn't rendered, or a pseudo-element, can't commit.
  const detached = document.createElement("div").animate({ opacity: [0, 1] }, 100);
  expect(() => detached.commitStyles()).toThrow(
    expect.objectContaining({ name: "InvalidStateError" })
  );
  // Nor one without a box in the flat tree, as Chromium 158 checks for a layout object: in
  // the shadow tree of a display: none host, slotted under a display: none element of a
  // closed shadow tree, a host's unslotted child, display: contents, or under
  // content-visibility: hidden. visibility: hidden still has a box.
  document.body.insertAdjacentHTML(
    "beforeend",
    `<div id=h1 style="display: none"></div><div id=h2><span>s</span></div>` +
      `<div id=h3><span>u</span></div><div id=c style="display: contents"></div>` +
      `<div style="content-visibility: hidden"><span id=cv></span></div>` +
      `<div id=v style="visibility: hidden"></div><div id=f1><i></i></div><div id=f2></div>`
  );
  const byId = (id: string) => document.getElementById(id)!;
  const hidden = byId("h1").attachShadow({ mode: "open" });
  hidden.innerHTML = "<div></div>";
  byId("h2").attachShadow({ mode: "closed" }).innerHTML =
    '<div style="display: none"><slot></slot></div>';
  const shown = byId("h3").attachShadow({ mode: "open" });
  shown.innerHTML = "<b></b>";
  // A slot's fallback content has a box only while nothing is assigned to the slot.
  const fallbacks = ["f1", "f2"].map((id) => {
    const root = byId(id).attachShadow({ mode: "open" });
    root.innerHTML = "<slot><span></span></slot>";
    return root.querySelector("span")!;
  });
  const targets = [
    hidden.firstElementChild!,
    byId("h2").firstElementChild!,
    byId("h3").firstElementChild!,
    byId("c"),
    byId("cv"),
    fallbacks[0]!,
    shown.firstElementChild!,
    byId("v"),
    fallbacks[1]!
  ];
  const commit = (element: (typeof targets)[number]) => {
    const animation = element.animate({ opacity: [0.5, 0.5] }, { duration: 100, fill: "both" });
    try {
      animation.commitStyles();
      return element.getAttribute("style");
    } catch (error) {
      return (error as DOMException).name;
    } finally {
      animation.cancel();
    }
  };
  expect(targets.map(commit)).toEqual([
    "InvalidStateError",
    "InvalidStateError",
    "InvalidStateError",
    "InvalidStateError",
    "InvalidStateError",
    "InvalidStateError",
    "opacity: 0.5;",
    "visibility: hidden; opacity: 0.5;",
    "opacity: 0.5;"
  ]);
  const pseudo = div.animate({ opacity: [0, 1] }, { duration: 100, pseudoElement: "::before" });
  expect(() => pseudo.commitStyles()).toThrow(
    expect.objectContaining({ name: "NoModificationAllowedError" })
  );
  window.close();
});

it("styles inserted elements in frames, so later changes transition, as Chromium 158", async () => {
  const window = new Window();
  const { document } = window;
  document.head.innerHTML =
    "<style>button { transition: color 100ms linear; color: rgb(0, 0, 0) } " +
    "button.f { color: rgb(255, 0, 0) }</style>";
  const frame = () => new Promise((resolve) => window.requestAnimationFrame(resolve));
  const task = () => new Promise((resolve) => window.setTimeout(resolve, 0));
  const log: string[] = [];
  // Changed in the task that inserted it: no style to transition from.
  const same = document.createElement("button");
  same.addEventListener("transitionrun", () => log.push("same"));
  document.body.append(same);
  same.classList.add("f");
  // Changed after a frame styled it, with no style read in between.
  const later = document.createElement("button");
  later.addEventListener("transitionrun", () => log.push("later"));
  document.body.append(later);
  await frame();
  await task();
  later.classList.add("f");
  await frame();
  await frame();
  expect(log).toEqual(["later"]);
  expect(same.getAnimations()).toHaveLength(0);
  expect(later.getAnimations()).toHaveLength(1);
  window.close();
});

it("fires the events of a frame's restyle in the next frame, as Chromium 158", async () => {
  const window = new Window();
  const { document } = window;
  document.head.innerHTML =
    "<style>button { transition: color 100ms linear; color: rgb(0, 0, 0) } " +
    "button.f { color: rgb(255, 0, 0) } " +
    "@keyframes k { from { opacity: 0 } to { opacity: 1 } } div.a { animation: k 100ms }</style>";
  document.body.innerHTML = "<button></button><div></div>";
  const button = document.querySelector("button")!;
  const div = document.querySelector("div")!;
  window.getComputedStyle(button).color;
  window.getComputedStyle(div).opacity;
  const log: string[] = [];
  for (const type of ["transitionrun", "transitionstart", "transitioncancel"]) {
    button.addEventListener(type, () => log.push(type));
  }
  for (const type of ["animationstart", "animationcancel"]) {
    div.addEventListener(type, () => log.push(type));
  }
  let frames = 0;
  const frame = (during?: () => void) =>
    new Promise((resolve) =>
      window.requestAnimationFrame(() => {
        during?.();
        resolve(log.push(`frame${++frames}`));
      })
    );
  const task = () => new Promise((resolve) => window.setTimeout(resolve, 0));
  await frame();
  // A change from a task starts them in the frame's restyle, after its callbacks: their
  // events come in the next frame, before its callbacks.
  await task();
  button.classList.add("f");
  div.classList.add("a");
  await frame();
  await frame();
  // So do the cancels.
  await task();
  button.style.setProperty("transition", "none");
  await frame();
  await frame();
  await task();
  div.classList.remove("a");
  await frame();
  await frame();
  expect(log).toEqual([
    "frame1",
    "frame2",
    "transitionrun",
    "transitionstart",
    "animationstart",
    "frame3",
    "frame4",
    "transitioncancel",
    "frame5",
    "frame6",
    "animationcancel",
    "frame7"
  ]);
  // A change that a style read applies fires before the next frame's callbacks; one made
  // in a frame's callback, in the next frame.
  log.length = 0;
  button.style.removeProperty("transition");
  button.classList.remove("f");
  window.getComputedStyle(button).color;
  await frame(() => button.classList.add("f"));
  await frame();
  expect(log).toEqual([
    "transitionrun",
    "transitionstart",
    "frame8",
    "transitioncancel",
    "transitionrun",
    "transitionstart",
    "frame9"
  ]);
  window.close();
});

it("styles frames and commitStyles() with the current :focus, as Chromium 158", async () => {
  const window = new Window();
  const { document } = window;
  document.head.innerHTML =
    "<style>button { transition: color 100ms linear; color: rgb(0, 0, 0) } " +
    "button:focus { color: rgb(255, 0, 0); opacity: 0.25 }</style>";
  document.body.innerHTML = "<button></button>";
  const button = document.querySelector("button")!;
  window.getComputedStyle(button).color;
  const log: string[] = [];
  button.addEventListener("transitionrun", () => log.push("transitionrun"));
  await new Promise((resolve) => window.requestAnimationFrame(resolve));
  // focus() from a task: the next frame starts the transition before its callbacks.
  await new Promise((resolve) => window.setTimeout(resolve, 0));
  button.focus({ preventScroll: true });
  await new Promise((resolve) => window.requestAnimationFrame(() => resolve(log.push("frame"))));
  expect(log).toEqual(["transitionrun", "frame"]);
  // An effect that isn't in effect commits the base value, which :focus sets.
  button.blur();
  button.focus({ preventScroll: true });
  const delayed = button.animate({ opacity: [1, 1] }, { duration: 100, delay: 1000 });
  delayed.commitStyles();
  expect(button.getAttribute("style")).toBe("opacity: 0.25;");
  window.close();
});

it("updates styles after blur() and focus handlers, as Chromium 158", async () => {
  const window = new Window();
  const { document } = window;
  document.head.innerHTML =
    "<style>button { transition: color 100ms linear, opacity 100ms linear; " +
    "color: rgb(0, 0, 0) } button:focus { color: rgb(255, 0, 0) } " +
    "button.x { opacity: 0.5 }</style>";
  document.body.innerHTML = "<button></button>";
  const button = document.querySelector("button")!;
  window.getComputedStyle(button).color;
  const log: string[] = [];
  button.addEventListener("transitionrun", (event) =>
    log.push(`run:${(event as Event & { propertyName: string }).propertyName}`)
  );
  const frame = () =>
    new Promise((resolve) => window.requestAnimationFrame(() => resolve(log.push("frame"))));
  const task = () => new Promise((resolve) => window.setTimeout(resolve, 0));
  // A change a focus handler makes starts in the focusing task too.
  button.addEventListener("focus", () => button.classList.add("x"), { once: true });
  await frame();
  await task();
  button.focus({ preventScroll: true });
  await frame();
  // (The order of one element's transitions differs from Chromium's color, opacity.)
  expect([log[0], ...log.slice(1, 3).sort(), log[3]]).toEqual([
    "frame",
    "run:color",
    "run:opacity",
    "frame"
  ]);
  await new Promise((resolve) => window.setTimeout(resolve, 150));
  log.length = 0;
  button.blur();
  await frame();
  expect(log).toEqual(["run:color", "frame"]);
  window.close();
});

it("starts no CSS transitions for script animations' values, as Chromium 158", async () => {
  const window = new Window();
  const { document } = window;
  document.head.innerHTML =
    "<style>div { width: 40px; height: 10px; opacity: 1 } #a { transition: width 10s linear, opacity 300ms linear }</style>";
  document.body.innerHTML = "<div id=a></div>";
  const div = document.getElementById("a")!;
  const events: string[] = [];
  for (const type of ["transitionrun", "transitionstart", "transitionend", "transitioncancel"]) {
    document.addEventListener(type, (event) => {
      events.push(`${type} ${(event as Event & { propertyName: string }).propertyName}`);
    });
  }
  const style = window.getComputedStyle(div);
  expect(style.width).toBe("40px");
  const animation = div.animate([{ width: "0px" }, { width: "100px" }], 1000);
  animation.pause();
  animation.currentTime = 500;
  expect(style.width).toBe("50px");
  animation.currentTime = 800;
  expect(style.width).toBe("80px");
  animation.cancel();
  expect(style.width).toBe("40px");
  // Running, with frames.
  const fade = div.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 60, fill: "both" });
  await fade.finished;
  await sleep(50);
  expect(style.opacity).toBe("1");
  expect(events).toEqual([]);
  window.close();
});

it("collects a removed element whose finished fill-forwards animation was listed", async () => {
  // base-ui-solid's ScrollArea test (Chromium 158 collects the target): another animation
  // stays paused, a style read lists both, and no style read follows the removal.
  setFlagsFromString("--expose-gc");
  const gc = runInNewContext("gc") as () => void;
  setFlagsFromString("--no-expose-gc");
  const window = new Window();
  const { document } = window;
  function animateAndRemove(): WeakRef<HTMLElement> {
    const target = document.createElement("div");
    const pausedTarget = document.createElement("div");
    document.body.append(target, pausedTarget);
    for (const element of [target, pausedTarget]) {
      element.animate({ opacity: [0, 1] }, { duration: 1000, fill: "forwards" }).pause();
    }
    expect(window.getComputedStyle(target).opacity).toBe("0");
    target.getAnimations()[0].finish();
    expect(window.getComputedStyle(target).opacity).toBe("1");
    target.remove();
    return new WeakRef(target);
  }
  const reference = animateAndRemove();
  for (let round = 0; round < 6; round++) {
    document._sweepDetachedWrappers();
    gc();
    await new Promise((resolve) => setTimeout(resolve, 1));
  }
  expect(reference.deref()).toBeUndefined();
  expect(document.body.firstElementChild?.getAnimations()[0].playState).toBe("paused");
  window.close();
});

it("starts a parsed inline style's transition at the read that sees the change", () => {
  // No style sheet mentions transitions, so reads before the change skip the clock.
  vi.useFakeTimers();
  try {
    const window = new Window({ width: 800, height: 600 });
    const { document } = window;
    document.head.innerHTML = "<style>.wide { width: 200px !important }</style>";
    document.body.innerHTML =
      '<div id="a" style="transition: width 200ms linear; width: 100px; height: 10px"></div>';
    const element = document.getElementById("a") as HTMLElement;
    expect(window.getComputedStyle(element).width).toBe("100px");
    vi.advanceTimersByTime(500);
    expect(window.getComputedStyle(element).width).toBe("100px");
    element.classList.add("wide");
    expect(window.getComputedStyle(element).width).toBe("100px");
    vi.advanceTimersByTime(100);
    expect(window.getComputedStyle(element).width).toBe("150px");
  } finally {
    vi.useRealTimers();
  }
});

it("advances a parsed inline style's animation between reads without a change", () => {
  // The sheet text names neither animations nor transitions, and the parser sets the
  // inline style, so only the engine knows the element animates.
  vi.useFakeTimers();
  try {
    const window = new Window({ width: 800, height: 600 });
    const { document } = window;
    document.head.innerHTML =
      "<style>@keyframes grow { from { width: 0px } to { width: 100px } }</style>";
    document.body.innerHTML = '<div id="a" style="animation: grow 1s linear; height: 10px"></div>';
    const element = document.getElementById("a") as HTMLElement;
    expect(window.getComputedStyle(element).width).toBe("0px");
    vi.advanceTimersByTime(500);
    expect(window.getComputedStyle(element).width).toBe("50px");
    vi.advanceTimersByTime(250);
    expect(window.getComputedStyle(element).width).toBe("75px");
  } finally {
    vi.useRealTimers();
  }
});

it("holds the timeline for a whole task, its microtasks included, on the real clock", async () => {
  // Vue's TransitionGroup reads the layout in a later microtask of the task that started a
  // move transition; Chromium's frame time hasn't moved, so the item is still at its start.
  const window = new Window(
    '<style>#a { transition: transform 50ms linear }</style><div id=a style="transform: translateX(100px)"></div>'
  );
  const el = window.document.getElementById("a") as HTMLElement;
  expect(window.getComputedStyle(el).transform).toBe("matrix(1, 0, 0, 1, 100, 0)");
  await new Promise<void>((resolve) => setTimeout(resolve, 0));
  el.style.transform = "none";
  expect(window.getComputedStyle(el).transform).toBe("matrix(1, 0, 0, 1, 100, 0)");
  await Promise.resolve();
  const until = performance.now() + 5;
  while (performance.now() < until) {
    // A task that runs long.
  }
  expect(window.getComputedStyle(el).transform).toBe("matrix(1, 0, 0, 1, 100, 0)");
  // A short timeout can still see the first sample in Chromium. Wait for a
  // rendering opportunity and the following frame to see movement.
  await new Promise((resolve) =>
    window.requestAnimationFrame(() => window.requestAnimationFrame(resolve))
  );
  expect(window.getComputedStyle(el).transform).not.toBe("matrix(1, 0, 0, 1, 100, 0)");
  window.close();
});

it("starts a transition at its first rendering opportunity after a long task, as Chromium 158", async () => {
  const window = new Window(
    "<style>div { opacity: 1; transition: opacity 100ms linear } .exit { opacity: 0 }</style><div></div><div></div>"
  );
  const [listed, unlisted] = window.document.querySelectorAll("div");
  let now = 1000;
  const clock = vi.spyOn(window.performance, "now").mockImplementation(() => now);
  const frame = () => new Promise<number>((resolve) => window.requestAnimationFrame(resolve));
  try {
    const events: string[] = [];
    for (const name of ["transitionrun", "transitionstart", "transitionend"]) {
      listed.addEventListener(name, () => events.push(name));
    }
    expect(window.getComputedStyle(listed).opacity).toBe("1");
    listed.className = unlisted.className = "exit";
    const [animation] = listed.getAnimations();
    const finished = animation.finished;
    // The task that flushed style occupies the main thread for longer than the
    // transition. No frame could have presented the new style yet.
    now += 150;
    // A layout flush in the next task can precede the frame's animation step.
    await new Promise<void>((resolve) => setImmediate(resolve));
    unlisted.setAttribute("data-measure", "");
    unlisted.getBoundingClientRect();
    expect(window.getComputedStyle(unlisted).opacity).toBe("1");
    await frame();
    expect(events).toEqual(["transitionrun", "transitionstart"]);
    expect(listed.getAnimations()[0]).toBe(animation);
    expect(animation.finished).toBe(finished);
    expect(animation.currentTime).toBe(0);
    expect(animation.pending).toBe(true);
    expect(window.getComputedStyle(unlisted).opacity).toBe("1");
    now += 50;
    await frame();
    expect(window.getComputedStyle(listed).opacity).toBe("0.5");
    now += 60;
    await frame();
    expect(events).toEqual(["transitionrun", "transitionstart", "transitionend"]);
    expect(listed.getAnimations()).toEqual([]);
    expect(await finished).toBe(animation);
  } finally {
    clock.mockRestore();
    window.close();
  }
});

it("keeps the previous frame's transitions moving while a new transition waits for a frame", async () => {
  const window = new Window(
    "<style>div { opacity: 1; transition: opacity 1s linear } .exit { opacity: 0 }</style><div></div><div></div><div></div>"
  );
  const [running, pending, held] = window.document.querySelectorAll("div");
  let now = 1000;
  const clock = vi.spyOn(window.performance, "now").mockImplementation(() => now);
  const frame = () => new Promise<number>((resolve) => window.requestAnimationFrame(resolve));
  try {
    expect(window.getComputedStyle(running).opacity).toBe("1");
    running.className = "exit";
    const [first] = running.getAnimations();
    await frame();
    await new Promise<void>((resolve) => setImmediate(resolve));
    now += 150;
    pending.className = held.className = "exit";
    const [second] = pending.getAnimations();
    const [third] = held.getAnimations();
    third.pause();
    third.currentTime = 250;
    now += 200;
    await frame();
    expect(first.currentTime).toBeCloseTo(350);
    expect(second.currentTime).toBe(0);
    expect(third.currentTime).toBe(250);
    expect(window.getComputedStyle(held).opacity).toBe("0.75");
  } finally {
    clock.mockRestore();
    window.close();
  }
});

it.each([false, true])(
  "cancels a listed transition replaced before presentation, held = %s",
  async (held) => {
    const window = new Window(
      "<style>div { opacity: 1; transition: opacity 1s linear } .first { opacity: 0 } .second { opacity: .5 }</style><div></div>"
    );
    const el = window.document.querySelector("div")!;
    let now = 1000;
    const clock = vi.spyOn(window.performance, "now").mockImplementation(() => now);
    try {
      expect(window.getComputedStyle(el).opacity).toBe("1");
      el.className = "first";
      const [first] = el.getAnimations();
      if (held) {
        first.pause();
        first.currentTime = 0;
      }
      const finished = first.finished.catch((error: Error) => error.name);
      await new Promise<void>((resolve) => setImmediate(resolve));
      now += 1200;
      el.className = "second";
      const [second] = el.getAnimations();
      expect(second).not.toBe(first);
      expect(first.playState).toBe("idle");
      expect(await finished).toBe("AbortError");
      expect(second.currentTime).toBe(0);
      now += 30;
      await new Promise((resolve) => window.requestAnimationFrame(resolve));
      expect(el.getAnimations()[0]).toBe(second);
      expect(window.getComputedStyle(el).opacity).toBe("1");
      now += 500;
      await new Promise((resolve) => window.requestAnimationFrame(resolve));
      expect(window.getComputedStyle(el).opacity).toBe("0.75");
    } finally {
      clock.mockRestore();
      window.close();
    }
  }
);

it("lists a transition started after finish() as a new object", async () => {
  const window = new Window(
    "<style>div { opacity: 1; transition: opacity 1s linear } .first { opacity: 0 } .second { opacity: .5 }</style><div></div>"
  );
  const el = window.document.querySelector("div")!;
  try {
    expect(window.getComputedStyle(el).opacity).toBe("1");
    el.className = "first";
    const [first] = el.getAnimations();
    first.finish();
    el.className = "second";
    const listed = el.getAnimations();
    expect(listed).toHaveLength(1);
    const [second] = listed;
    expect(second).not.toBe(first);
    expect(first.playState).toBe("finished");
    await first.finished;
    expect(second.playState).toBe("running");
    const again = el.getAnimations();
    expect(again).toHaveLength(1);
    expect(again[0]).toBe(second);
  } finally {
    window.close();
  }
});

it("preserves sibling transition identity when one property is held at zero", async () => {
  const window = new Window(
    "<style>div { opacity: 1; width: 100px; transition: opacity 1s linear, width 1s linear } .exit { opacity: 0; width: 0 }</style><div></div>"
  );
  const el = window.document.querySelector("div")!;
  let now = 1000;
  const clock = vi.spyOn(window.performance, "now").mockImplementation(() => now);
  const frame = () => new Promise((resolve) => window.requestAnimationFrame(resolve));
  try {
    expect(window.getComputedStyle(el).opacity).toBe("1");
    el.className = "exit";
    const [opacity, width] = el.getAnimations();
    opacity.pause();
    opacity.currentTime = 0;
    now += 100;
    await frame();
    expect(el.getAnimations()[0]).toBe(opacity);
    expect(el.getAnimations()[1]).toBe(width);
    expect(width.currentTime).toBe(0);
    now += 100;
    await frame();
    expect(opacity.currentTime).toBe(0);
    // The timeline keeps the real clock's fractional time when that is ahead of the mock,
    // so a running animation's time can be off by a rounding error.
    expect(width.currentTime).toBeCloseTo(100);
    expect(window.getComputedStyle(el).width).toBe("90px");
  } finally {
    clock.mockRestore();
    window.close();
  }
});
