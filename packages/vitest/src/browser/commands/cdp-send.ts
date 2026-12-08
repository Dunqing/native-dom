// The CDP methods cdp() runs (commands/cdp.ts), loaded on the first send.
import { setFlagsFromString } from "node:v8";
import { runInNewContext } from "node:vm";
import { asTrustedInput, moveTo, press, release, setModifiers } from "../input/pointer.js";
import { dispatchTouch, type TouchPointInput } from "../input/touch.js";
import { deepElementFromPoint, hasLayout } from "./actionability.js";
import { NeedsBrowserError, providerLatency, realSetImmediate } from "./support.js";

const SUPPORTED = [
  "Input.dispatchMouseEvent",
  "Input.dispatchTouchEvent",
  "HeapProfiler.collectGarbage"
];

function protocolError(method: string, message: string): Error {
  return new Error(`Protocol error (${method}): ${message}`);
}

// CDP's Input.modifiers bit field: Alt=1, Ctrl=2, Meta=4, Shift=8.
function modifiersOf(bits: unknown) {
  const n = typeof bits === "number" ? bits : 0;
  return {
    altKey: (n & 1) !== 0,
    ctrlKey: (n & 2) !== 0,
    metaKey: (n & 4) !== 0,
    shiftKey: (n & 8) !== 0
  };
}

/** The element hit at a point, or null outside the viewport; throws without layout. */
function hitTest(method: string): (x: number, y: number) => Element | null {
  const doc = (globalThis as any).document;
  if (!hasLayout(doc)) {
    throw new NeedsBrowserError(`cdp().send("${method}") without layout (it hit-tests the point)`);
  }
  return (x, y) => deepElementFromPoint(doc, x, y);
}

const isNumber = (v: unknown): v is number => typeof v === "number" && Number.isFinite(v);

const mouseButtons: Record<string, number> = {
  left: 0,
  middle: 1,
  right: 2,
  back: 3,
  forward: 4
};

function dispatchMouseEvent(params: any) {
  const method = "Input.dispatchMouseEvent";
  if (!params || !isNumber(params.x) || !isNumber(params.y) || typeof params.type !== "string") {
    throw protocolError(method, "Invalid parameters");
  }
  const { type } = params;
  if (!["mousePressed", "mouseReleased", "mouseMoved", "mouseWheel"].includes(type)) {
    throw protocolError(method, `Unexpected event type '${type}'`);
  }
  const point = { x: params.x, y: params.y };
  const target = hitTest(method)(point.x, point.y);
  // Outside the viewport, Chromium delivers nothing.
  if (!target) return;
  if (type === "mouseWheel") {
    const ndWindow = (globalThis as any).document?._associatedWindow;
    const userWheel = ndWindow?.[Symbol.for("nativeDom.userWheel")];
    userWheel?.call(ndWindow, target, {
      clientX: point.x,
      clientY: point.y,
      deltaX: params.deltaX ?? 0,
      deltaY: params.deltaY ?? 0,
      ...modifiersOf(params.modifiers)
    });
    return;
  }
  setModifiers(modifiersOf(params.modifiers));
  try {
    if (type === "mouseMoved") {
      moveTo(target, point);
      return;
    }
    const button = mouseButtons[params.button as string];
    // button "none" (the default) presses nothing.
    if (button === undefined) return;
    const clickCount = isNumber(params.clickCount) ? params.clickCount : 0;
    if (type === "mousePressed") press(target, point, button, clickCount);
    else release(target, point, button, clickCount);
  } finally {
    setModifiers({});
  }
}

function dispatchTouchEvent(params: any) {
  const method = "Input.dispatchTouchEvent";
  const type = params?.type;
  if (!["touchStart", "touchMove", "touchEnd", "touchCancel"].includes(type)) {
    throw protocolError(method, `Unexpected event type '${type}'`);
  }
  const points: TouchPointInput[] = Array.isArray(params.touchPoints) ? params.touchPoints : [];
  if (points.some((p) => !p || !isNumber(p.x) || !isNumber(p.y))) {
    throw protocolError(method, "Invalid parameters");
  }
  if ((type === "touchStart" || type === "touchMove") && points.length === 0) {
    throw protocolError(method, "TouchStart and TouchMove must have at least one touch point.");
  }
  dispatchTouch(type, points, modifiersOf(params.modifiers), hitTest(method));
}

let collect: (() => void) | undefined;

// A full collection, as Chromium's HeapProfiler.collectGarbage. Node exposes gc() only with
// --expose-gc; without it, the flag is set long enough to take gc from a new context.
function collectGarbage() {
  if (!collect) {
    const exposed = (globalThis as any).gc;
    if (typeof exposed === "function") {
      collect = exposed;
    } else {
      setFlagsFromString("--expose-gc");
      try {
        collect = runInNewContext("gc") as () => void;
      } finally {
        setFlagsFromString("--no-expose-gc");
      }
    }
  }
  collect!();
}

export async function send(method: string, params?: unknown): Promise<unknown> {
  switch (method) {
    case "Input.dispatchMouseEvent":
      asTrustedInput(() => dispatchMouseEvent(params));
      break;
    case "Input.dispatchTouchEvent":
      asTrustedInput(() => dispatchTouchEvent(params));
      break;
    case "HeapProfiler.collectGarbage":
      // Chromium frees removed nodes nothing reaches in one collection; the document holds
      // the wrappers of detached trees strongly until a sweep groups them under weak
      // references (docs/design/node-lifetime.md), so sweep first.
      (globalThis as any).document?._sweepDetachedWrappers?.();
      // In a task of its own, as over CDP: objects the test's current job read through a
      // WeakRef, including the sweep's, stay alive until the job ends.
      await new Promise<void>((done) => realSetImmediate(done));
      collectGarbage();
      break;
    default:
      throw new NeedsBrowserError(
        `cdp().send("${method}") (native-dom runs only ${SUPPORTED.join(", ")})`
      );
  }
  await providerLatency();
  return {};
}
