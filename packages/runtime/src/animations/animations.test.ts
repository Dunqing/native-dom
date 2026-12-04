import { expect, it, vi } from "vite-plus/test";
import {
  Event,
  HTMLElement,
  Window,
  type CSSAnimation,
  type CSSStyleSheet,
  type CSSTransition
} from "../index.js";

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

it("starts CSS animations and transitions without a style read", () => {
  // Expected events recorded from Chromium 158 (research t251, c03; t255, AN03).
  vi.useFakeTimers();
  try {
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
    vi.advanceTimersByTime(30);
    b.classList.add("on");
    vi.advanceTimersByTime(250);
    expect(log).toEqual([
      "animationstart:a:w",
      "transitionrun:b:opacity",
      "animationend:a:w",
      "transitionend:b:opacity"
    ]);

    // An inline transition set in the task that changes the property.
    log.length = 0;
    const c = add("c", "");
    vi.advanceTimersByTime(30);
    c.style.setProperty("transition", "opacity 50ms linear");
    c.style.opacity = "0";
    vi.advanceTimersByTime(250);
    expect(log).toEqual(["transitionrun:c:opacity", "transitionend:c:opacity"]);
  } finally {
    vi.useRealTimers();
  }
});

it("starts CSS transitions a CSSOM change causes without a style read", () => {
  // Expected events recorded from Chromium 158 (research t251, c03 cases I and J).
  vi.useFakeTimers();
  try {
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
    vi.advanceTimersByTime(30);
    (style as unknown as { sheet: CSSStyleSheet }).sheet.insertRule(".tr { opacity: 0.2 }", 1);
    vi.advanceTimersByTime(250);
    expect(log).toEqual(["opacity"]);

    const sheet = new window.CSSStyleSheet();
    sheet.replaceSync(".tr { opacity: 0.6 }");
    document.adoptedStyleSheets = [sheet];
    vi.advanceTimersByTime(250);
    expect(log).toEqual(["opacity", "opacity"]);
    expect(window.getComputedStyle(element).opacity).toBe("0.6");
  } finally {
    vi.useRealTimers();
  }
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

it("runs CSS animation frames while transitions run only when something observes them", () => {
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
    // The change's frame starts the transition at that frame's time.
    expect(vi.getTimerCount()).toBe(timers + 1);
    vi.advanceTimersByTime(16);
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
