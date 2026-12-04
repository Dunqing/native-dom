import { expect, it } from "vite-plus/test";
import { Window } from "../index.js";

// The user-input hook the browser-mode input layer calls before each of a pointer's events.
function setup() {
  const window = new Window();
  const { document } = window;
  document.body.innerHTML = "<div id=a></div><div id=b></div>";
  const process = (pointerId: number, release = false) => {
    const change = (window as unknown as Record<symbol, (input: object) => any>)[
      Symbol.for("nativeDom.userInput")
    ]({ type: "pointerCapture", pointerId, release });
    const name = (target: any) => (target === document ? "document" : (target?.id ?? null));
    return { lost: name(change.lost), got: name(change.got), target: name(change.target) };
  };
  return {
    window,
    document,
    process,
    a: document.getElementById("a")!,
    b: document.getElementById("b")!
  };
}

it("keeps one capture target per pointer id, pending until processed", () => {
  const { process, a, b } = setup();
  expect(process(1)).toEqual({ lost: null, got: null, target: null });
  a.setPointerCapture(1);
  // hasPointerCapture() reads the pending target, as in Chromium.
  expect(a.hasPointerCapture(1)).toBe(true);
  b.setPointerCapture(1);
  expect([a.hasPointerCapture(1), b.hasPointerCapture(1), b.hasPointerCapture(2)]).toEqual([
    false,
    true,
    false
  ]);
  expect(process(1)).toEqual({ lost: null, got: "b", target: "b" });
  expect(process(1)).toEqual({ lost: null, got: null, target: "b" });
  // Releasing from an element without capture changes nothing.
  a.releasePointerCapture(1);
  expect(b.hasPointerCapture(1)).toBe(true);
  a.setPointerCapture(1);
  expect(process(1)).toEqual({ lost: "b", got: "a", target: "a" });
  // The implicit release after pointerup.
  expect(process(1, true)).toEqual({ lost: "a", got: null, target: null });
  expect(a.hasPointerCapture(1)).toBe(false);
});

it("loses capture to the document when the target is removed", () => {
  const { process, a } = setup();
  a.setPointerCapture(1);
  expect(process(1)).toEqual({ lost: null, got: "a", target: "a" });
  a.remove();
  expect(process(1)).toEqual({ lost: "document", got: null, target: null });
  expect(process(1)).toEqual({ lost: null, got: null, target: null });
});

it("releases before it's processed without capture events", () => {
  const { process, a } = setup();
  a.setPointerCapture(1);
  a.releasePointerCapture(1);
  expect(a.hasPointerCapture(1)).toBe(false);
  expect(process(1)).toEqual({ lost: null, got: null, target: null });
});
