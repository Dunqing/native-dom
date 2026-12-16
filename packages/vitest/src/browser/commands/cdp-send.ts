// The CDP methods cdp() runs (commands/cdp.ts), loaded on the first send.
import { setFlagsFromString } from "node:v8";
import { runInNewContext } from "node:vm";
import { moveToAsync, press, release, setModifiers } from "../input/pointer.js";
import { dispatchTouch, type TouchPointInput } from "../input/touch.js";
import { deepElementFromPoint, hasLayout } from "./actionability.js";
import { NeedsBrowserError, nextTask, providerLatency } from "./support.js";

const SUPPORTED = [
  "Input.dispatchMouseEvent",
  "Input.dispatchTouchEvent",
  "HeapProfiler.collectGarbage",
  "Emulation.setEmulatedMedia",
  "Emulation.setTouchEmulationEnabled"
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

async function dispatchMouseEvent(params: any): Promise<void> {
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
      await moveToAsync(target, point);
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

/** The runtime's device emulation (window-options.ts DeviceEmulation). */
interface DeviceEmulation {
  mediaType?: string;
  prefersColorScheme?: string;
  prefersReducedMotion?: string;
  forcedColors?: string;
  pointer?: "coarse" | "none";
  maxTouchPoints?: number;
}

/** The page's window, and its device emulation as the runtime holds it. */
function emulationOf(): { window: any; emulation: DeviceEmulation } {
  const window = (globalThis as any).document?._associatedWindow;
  const api = window?.[Symbol.for("nativeDom.happyDOM")];
  if (!api) {
    throw new NeedsBrowserError("cdp() Emulation methods outside a native-dom window");
  }
  return { window, emulation: { ...api.emulation } };
}

function emulate(window: any, emulation: DeviceEmulation): void {
  window[Symbol.for("nativeDom.emulateDevice")](emulation);
}

const isString = (v: unknown): v is string => typeof v === "string";

/** The features setEmulatedMedia applies: the emulation field, then the feature's values. */
const EMULATED_FEATURES: Record<
  string,
  ["prefersColorScheme" | "prefersReducedMotion" | "forcedColors", ...string[]]
> = {
  "prefers-color-scheme": ["prefersColorScheme", "light", "dark"],
  "prefers-reduced-motion": ["prefersReducedMotion", "no-preference", "reduce"],
  "forced-colors": ["forcedColors", "none", "active"]
};

/**
 * Emulation.setEmulatedMedia, as Chromium 158 applies it (probed in t767): each call
 * replaces the media type ("" or none for the window's own) and the features. A feature
 * value that names no value of the feature, or a name in another case, sets nothing, and
 * the last entry for a name wins. `forced-colors` keeps its value when `features` is
 * left out, the others reset. Of the features, the runtime follows
 * `prefers-color-scheme`, `prefers-reduced-motion` and `forced-colors`, and the media
 * types `print` and `screen`; other names and types are accepted and ignored.
 */
function setEmulatedMedia(params: any): void {
  const method = "Emulation.setEmulatedMedia";
  const { media, features } = params ?? {};
  const invalid =
    (media !== undefined && !isString(media)) ||
    (features !== undefined &&
      (!Array.isArray(features) ||
        !features.every((f) => isString(f?.name) && isString(f?.value))));
  if (invalid) {
    throw protocolError(method, "Invalid parameters");
  }
  const { window, emulation } = emulationOf();
  emulation.mediaType = media ?? "";
  emulation.prefersColorScheme = "";
  emulation.prefersReducedMotion = "";
  if (features !== undefined) {
    emulation.forcedColors = "";
    for (const { name, value } of features as { name: string; value: string }[]) {
      const values = EMULATED_FEATURES[name];
      if (values !== undefined && Object.hasOwn(EMULATED_FEATURES, name)) {
        emulation[values[0]] = values.includes(value, 1) ? value : "";
      }
    }
  }
  emulate(window, emulation);
}

/**
 * Emulation.setTouchEmulationEnabled, as Chromium 158's headless shell applies it (probed
 * in t767): enabled, a coarse pointer that can't hover and `navigator.maxTouchPoints`
 * (default 1); disabled, no pointer at all, the headless shell's own device, also when
 * touch was never enabled. `'ontouchstart' in window` stays as it was, as in Chromium,
 * which decides it when the page loads.
 */
function setTouchEmulationEnabled(params: any): void {
  const method = "Emulation.setTouchEmulationEnabled";
  const { enabled, maxTouchPoints } = params ?? {};
  if (
    typeof enabled !== "boolean" ||
    (maxTouchPoints !== undefined && !Number.isInteger(maxTouchPoints))
  ) {
    throw protocolError(method, "Invalid parameters");
  }
  if (maxTouchPoints !== undefined && (maxTouchPoints < 1 || maxTouchPoints > 16)) {
    throw protocolError(method, "Touch points must be between 1 and 16");
  }
  const { window, emulation } = emulationOf();
  emulation.pointer = enabled ? "coarse" : "none";
  emulation.maxTouchPoints = enabled ? (maxTouchPoints ?? 1) : 0;
  emulate(window, emulation);
}

export async function send(method: string, params?: unknown): Promise<unknown> {
  switch (method) {
    case "Input.dispatchMouseEvent":
      await dispatchMouseEvent(params);
      break;
    case "Input.dispatchTouchEvent":
      dispatchTouchEvent(params);
      break;
    case "HeapProfiler.collectGarbage":
      // Chromium frees removed nodes nothing reaches in one collection; the document holds
      // the wrappers of detached trees strongly until a sweep groups them under weak
      // references (docs/design/memory.md), so sweep first.
      (globalThis as any).document?._sweepDetachedWrappers?.();
      // In a task of its own, as over CDP: objects the test's current job read through a
      // WeakRef, including the sweep's, stay alive until the job ends.
      await nextTask();
      collectGarbage();
      break;
    case "Emulation.setEmulatedMedia":
      setEmulatedMedia(params);
      break;
    case "Emulation.setTouchEmulationEnabled":
      setTouchEmulationEnabled(params);
      break;
    default:
      throw new NeedsBrowserError(
        `cdp().send("${method}") (native-dom runs only ${SUPPORTED.join(", ")})`
      );
  }
  await providerLatency();
  return {};
}
