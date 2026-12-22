import { DOMException } from "../errors.js";
import { defineEventHandlerAttributes, Event, EventTarget, trustedEvent } from "../events/event.js";
import type { EventListenerCallback, EventListenerOptions } from "../events/event.js";
import { hostClearTimeout, hostSetTimeout } from "../window/host-timers.js";

// A Web Animations API. Animations keep time on their document's timeline and follow
// the spec's timing model (play, pause, seek, playback rate updates, the finished state)
// as Chromium 158 runs it. Keyframe effects apply in computed style: before each style or
// layout read, `forEachWebAnimationEffect` gives native-core each effect's progress, and
// Stylo interpolates the keyframes (native-core's `stylo/effects.rs`). Keyframes are
// processed as the spec's "process a keyframes argument" (both forms, per-property
// spacing, TypeErrors), with values parsed and serialized by Stylo (`ScriptAnimationHost`).
// Like animation frames, finishing uses the host's timers, so fake timers do not hold it
// back. The finish timer keeps the Node process alive only while script waits for the
// end (it read `finished` or listens for `finish`), as Chromium keeps such an animation
// alive: like CSS animation frames (rendering.ts), an animation nobody waits for keeps no
// process alive.

type HostTimer = ReturnType<typeof hostSetTimeout> & { ref?(): void; unref?(): void };

type AnimationPlayState = "idle" | "running" | "paused" | "finished";
type FillMode = "none" | "forwards" | "backwards" | "both" | "auto";
type PlaybackDirection = "normal" | "reverse" | "alternate" | "alternate-reverse";
type CompositeOperation = "replace" | "add" | "accumulate";
type CompositeOperationOrAuto = CompositeOperation | "auto";

export interface EffectTiming {
  delay?: number;
  endDelay?: number;
  fill?: FillMode;
  iterationStart?: number;
  iterations?: number;
  duration?: number | string;
  direction?: PlaybackDirection;
  easing?: string;
}

type Keyframe = Record<string, unknown>;

interface AnimationTarget {
  readonly isConnected: boolean;
  readonly ownerDocument: unknown;
  getRootNode(): unknown;
  contains(other: unknown): boolean;
}

/**
 * What the rendering side gives script animations (rendering.ts): Stylo parses keyframe
 * values and easings, and commits an animation's values to the inline style.
 */
export interface ScriptAnimationHost {
  /**
   * `value` as CSS serializes it for `property`, with the longhands it sets, or null
   * when the value is invalid for it (or `property` is no property).
   */
  property(property: string, value: string): { value: string; longhands: string[] } | null;
  /** The easing function `text` as CSS serializes it, or null when it is invalid. */
  easing(text: string): string | null;
  /**
   * Animation.commitStyles(): writes the values of `animation`'s effect, composited over
   * the animations below it, to `target`'s inline style. Throws InvalidStateError when
   * `target` is not rendered.
   */
  commitStyles(animation: Animation, effect: KeyframeEffect, target: AnimationTarget): void;
}

let scriptHost: ScriptAnimationHost | null = null;

/** @internal Called once by rendering.ts. */
export function setScriptAnimationHost(host: ScriptAnimationHost): void {
  scriptHost = host;
}

export class AnimationTimeline {
  readonly #now: () => number;

  constructor(now?: () => number) {
    if (typeof now !== "function") {
      throw new TypeError("Illegal constructor");
    }
    this.#now = now;
  }

  get currentTime(): number | null {
    return this.#now();
  }

  get [Symbol.toStringTag](): string {
    return "AnimationTimeline";
  }
}

const performanceNow = (): number => globalThis.performance.now();

// The clock of the document timeline being constructed (documentTimeline).
let timelineClock: (() => number) | null = null;

/** A document's timeline: its time is milliseconds since the time origin. */
export class DocumentTimeline extends AnimationTimeline {
  readonly #originTime: number;

  constructor(options: { originTime?: number } = {}) {
    const clock = timelineClock ?? performanceNow;
    timelineClock = null;
    super(() => clock() - Number(options.originTime ?? 0));
    this.#originTime = Number(options.originTime ?? 0);
  }

  get [Symbol.toStringTag](): string {
    return "DocumentTimeline";
  }

  /** @internal */
  get _originTime(): number {
    return this.#originTime;
  }
}

// Timing ---------------------------------------------------------------------------

/** An effect's timing with every member, validated. */
interface Timing {
  delay: number;
  direction: PlaybackDirection;
  duration: number | "auto";
  easing: string;
  endDelay: number;
  fill: FillMode;
  iterationStart: number;
  iterations: number;
}

const defaultTiming: Timing = {
  delay: 0,
  direction: "normal",
  duration: "auto",
  easing: "linear",
  endDelay: 0,
  fill: "auto",
  iterationStart: 0,
  iterations: 1
};

const fillModes: ReadonlySet<string> = new Set(["none", "forwards", "backwards", "both", "auto"]);
const playbackDirections: ReadonlySet<string> = new Set([
  "normal",
  "reverse",
  "alternate",
  "alternate-reverse"
]);
const compositeOperations: ReadonlySet<string> = new Set(["replace", "add", "accumulate"]);
const compositeOperationsOrAuto: ReadonlySet<string> = new Set([...compositeOperations, "auto"]);

function enumValue<T extends string>(
  value: unknown,
  allowed: ReadonlySet<string>,
  type: string
): T {
  const text = String(value);
  if (!allowed.has(text)) {
    throw new TypeError(`The provided value '${text}' is not a valid enum value of type ${type}.`);
  }
  return text as T;
}

function finiteNumber(value: unknown, member: string): number {
  const number = Number(value);
  if (!Number.isFinite(number)) {
    throw nonFinite(`Failed to read the '${member}' property`);
  }
  return number;
}

/** `value` as a finite double, or the TypeError a setter or method (`context`) throws. */
function finiteArgument(value: unknown, context: string): number {
  const number = Number(value);
  if (!Number.isFinite(number)) {
    throw nonFinite(context);
  }
  return number;
}

function nonFinite(context: string): TypeError {
  return new TypeError(`${context}: The provided double value is non-finite.`);
}

// While CSS animation objects are built from native-core's state: its easings are valid.
let trustedTiming = false;

/** An easing as CSS serializes it; throws TypeError for an invalid one. */
function easingValue(value: unknown): string {
  const text = String(value);
  if (trustedTiming || scriptHost === null) {
    return text;
  }
  const parsed = scriptHost.easing(text);
  if (parsed === null) {
    throw new TypeError(`'${text}' is not a valid value for easing`);
  }
  return parsed;
}

function durationValue(value: unknown): number | "auto" {
  if (typeof value === "number") {
    if (Number.isNaN(value) || value < 0) {
      throw new TypeError("Failed to read the 'duration' property: duration must be non-negative.");
    }
    return value;
  }
  if (value === "auto") {
    return "auto";
  }
  // (unrestricted double or DOMString): anything but a number is a string, of which
  // only "auto" is valid.
  throw new TypeError(
    `Failed to read the 'duration' property: '${String(value)}' is not a valid duration.`
  );
}

/** `base` updated with the members `input` gives (EffectTiming, OptionalEffectTiming). */
function timingWith(base: Timing, input: unknown): Timing {
  const timing = { ...base };
  if (input === undefined || input === null) {
    return timing;
  }
  if (typeof input !== "object" && typeof input !== "function") {
    throw new TypeError("The provided value is not of type 'EffectTiming'.");
  }
  const members = input as Record<string, unknown>;
  // In dictionary member order, as WebIDL converts them.
  if (members.delay !== undefined) {
    timing.delay = finiteNumber(members.delay, "delay");
  }
  if (members.direction !== undefined) {
    timing.direction = enumValue(members.direction, playbackDirections, "PlaybackDirection");
  }
  if (members.duration !== undefined) {
    timing.duration = durationValue(members.duration);
  }
  if (members.easing !== undefined) {
    timing.easing = easingValue(members.easing);
  }
  if (members.endDelay !== undefined) {
    timing.endDelay = finiteNumber(members.endDelay, "endDelay");
  }
  if (members.fill !== undefined) {
    timing.fill = enumValue(members.fill, fillModes, "FillMode");
  }
  if (members.iterationStart !== undefined) {
    const iterationStart = finiteNumber(members.iterationStart, "iterationStart");
    if (iterationStart < 0) {
      throw new TypeError(
        "Failed to read the 'iterationStart' property: iterationStart must be non-negative."
      );
    }
    timing.iterationStart = iterationStart;
  }
  if (members.iterations !== undefined) {
    const iterations = Number(members.iterations);
    if (Number.isNaN(iterations) || iterations < 0) {
      throw new TypeError(
        "Failed to read the 'iterations' property: iterations must be non-negative."
      );
    }
    timing.iterations = iterations;
  }
  return timing;
}

/**
 * The options argument of KeyframeEffect() and animate(): `(unrestricted double or
 * options)`, where a number is the duration.
 */
function optionsObject(options: unknown): Record<string, unknown> | null {
  if (options === undefined || options === null) {
    return null;
  }
  if (typeof options === "object" || typeof options === "function") {
    return options as Record<string, unknown>;
  }
  return { duration: Number(options) };
}

/** The timing model at an animation's current time (Web Animations, "Core animation model"). */
interface TimingState {
  localTime: number | null;
  activeDuration: number;
  endTime: number;
  /** Null when the effect is not in effect, as the next three. */
  currentIteration: number | null;
  directedProgress: number | null;
  /** The before flag of the easing: the before phase going forwards, or after going back. */
  before: boolean;
}

// Reused by every `_timingState()` call: style reads compute it for every effect.
const timingScratch: TimingState = {
  localTime: null,
  activeDuration: 0,
  endTime: 0,
  currentIteration: null,
  directedProgress: null,
  before: false
};

// Easing functions --------------------------------------------------------------------

type EasingFunction = (input: number, before: boolean) => number;

const linearEasing: EasingFunction = (input) => input;
const easingFunctions = new Map<string, EasingFunction>();

/** The easing function a serialized easing (as Stylo serializes it) names. */
function easingFunction(text: string): EasingFunction {
  let easing = easingFunctions.get(text);
  if (easing === undefined) {
    easing = parseEasingFunction(text.trim().toLowerCase()) ?? linearEasing;
    if (easingFunctions.size < 256) {
      easingFunctions.set(text, easing);
    }
  }
  return easing;
}

function parseEasingFunction(text: string): EasingFunction | null {
  switch (text) {
    case "linear":
      return linearEasing;
    case "ease":
      return cubicBezier(0.25, 0.1, 0.25, 1);
    case "ease-in":
      return cubicBezier(0.42, 0, 1, 1);
    case "ease-out":
      return cubicBezier(0, 0, 0.58, 1);
    case "ease-in-out":
      return cubicBezier(0.42, 0, 0.58, 1);
    case "step-start":
      return steps(1, "jump-start");
    case "step-end":
      return steps(1, "jump-end");
  }
  const call = /^([a-z-]+)\((.*)\)$/.exec(text);
  if (!call) {
    return null;
  }
  const args = call[2].split(",").map((arg) => arg.trim());
  if (call[1] === "cubic-bezier" && args.length === 4) {
    const [x1, y1, x2, y2] = args.map(Number);
    return [x1, y1, x2, y2].every(Number.isFinite) ? cubicBezier(x1, y1, x2, y2) : null;
  }
  if (call[1] === "steps" && (args.length === 1 || args.length === 2)) {
    const count = Number(args[0]);
    return Number.isInteger(count) && count > 0 ? steps(count, args[1] ?? "end") : null;
  }
  if (call[1] === "linear") {
    return linearStops(args);
  }
  return null;
}

/** A cubic Bezier easing from (0, 0) to (1, 1), extrapolated along its end tangents. */
function cubicBezier(x1: number, y1: number, x2: number, y2: number): EasingFunction {
  const sample = (a: number, b: number, t: number): number =>
    ((1 - 3 * b + 3 * a) * t + (3 * b - 6 * a)) * t * t + 3 * a * t;
  const slope = (a: number, b: number, t: number): number =>
    3 * (1 - 3 * b + 3 * a) * t * t + 2 * (3 * b - 6 * a) * t + 3 * a;
  const startGradient = x1 > 0 ? y1 / x1 : !y1 && x2 > 0 ? y2 / x2 : 0;
  const endGradient = x2 < 1 ? (y2 - 1) / (x2 - 1) : y2 === 1 && x1 < 1 ? (y1 - 1) / (x1 - 1) : 0;
  return (input) => {
    if (input <= 0) {
      return input === 0 ? 0 : startGradient * input;
    }
    if (input >= 1) {
      return input === 1 ? 1 : 1 + endGradient * (input - 1);
    }
    let t = input;
    for (let step = 0; step < 8; step++) {
      const error = sample(x1, x2, t) - input;
      if (Math.abs(error) < 1e-7) {
        return sample(y1, y2, t);
      }
      const derivative = slope(x1, x2, t);
      if (Math.abs(derivative) < 1e-6) {
        break;
      }
      t -= error / derivative;
    }
    let low = 0;
    let high = 1;
    t = input;
    for (let step = 0; step < 64 && high - low > 1e-9; step++) {
      const x = sample(x1, x2, t);
      if (Math.abs(x - input) < 1e-7) {
        break;
      }
      if (x < input) {
        low = t;
      } else {
        high = t;
      }
      t = (low + high) / 2;
    }
    return sample(y1, y2, t);
  };
}

/** steps(count, position), with the before flag as CSS Easing defines it. */
function steps(count: number, position: string): EasingFunction {
  const start = position === "start" || position === "jump-start" || position === "jump-both";
  const jumps = position === "jump-none" ? count - 1 : position === "jump-both" ? count + 1 : count;
  return (input, before) => {
    let step = Math.floor(input * count);
    if (start) {
      step++;
    }
    if (before && (input * count) % 1 === 0) {
      step--;
    }
    if (input >= 0 && step < 0) {
      step = 0;
    }
    if (input <= 1 && step > jumps) {
      step = jumps;
    }
    return jumps > 0 ? step / jumps : 0;
  };
}

/** linear(<number> <percentage>{0,2}, ...). */
function linearStops(args: string[]): EasingFunction | null {
  const points: { output: number; input: number | null }[] = [];
  for (const arg of args) {
    const parts = arg.split(/\s+/);
    const output = Number(parts[0]);
    if (!Number.isFinite(output)) {
      return null;
    }
    const inputs = parts.slice(1).map((part) => Number(part.replace(/%$/, "")) / 100);
    if (inputs.length === 0) {
      points.push({ output, input: null });
    }
    for (const input of inputs) {
      points.push({ output, input });
    }
  }
  if (points.length < 2) {
    return null;
  }
  points[0].input ??= 0;
  points[points.length - 1].input ??= 1;
  let largest = points[0].input;
  for (const point of points) {
    if (point.input !== null) {
      point.input = Math.max(point.input, largest);
      largest = point.input;
    }
  }
  for (let index = 1; index < points.length; index++) {
    if (points[index].input !== null) {
      continue;
    }
    let next = index;
    while (points[next].input === null) {
      next++;
    }
    const from = points[index - 1].input as number;
    const to = points[next].input as number;
    for (let between = index; between < next; between++) {
      points[between].input = from + ((to - from) * (between - index + 1)) / (next - index + 1);
    }
  }
  const stops = points as { output: number; input: number }[];
  return (input) => {
    let index = 1;
    while (index < stops.length - 1 && input >= stops[index].input) {
      index++;
    }
    const a = stops[index - 1];
    const b = stops[index];
    if (b.input === a.input) {
      return b.output;
    }
    return a.output + ((b.output - a.output) * (input - a.input)) / (b.input - a.input);
  };
}

// Effects ---------------------------------------------------------------------------

export class AnimationEffect {
  #timing: Timing;
  /** @internal The animation this effect belongs to, which re-times on changes. */
  _animation: Animation | null = null;
  /** @internal Changes with what native-core is given: keyframes, easing, composite. */
  _nativeVersion = 0;

  constructor(timing: unknown = undefined) {
    if (new.target === AnimationEffect) {
      throw new TypeError("Illegal constructor");
    }
    this.#timing = timingWith(defaultTiming, timing);
  }

  getTiming(): EffectTiming {
    const timing = this.#timing;
    return {
      delay: timing.delay,
      direction: timing.direction,
      duration: timing.duration,
      easing: timing.easing,
      endDelay: timing.endDelay,
      fill: timing.fill,
      iterationStart: timing.iterationStart,
      iterations: timing.iterations
    };
  }

  getComputedTiming(): EffectTiming & {
    activeDuration: number;
    endTime: number;
    localTime: number | null;
    progress: number | null;
    currentIteration: number | null;
  } {
    const timing = this.#timing;
    const state = this._timingState();
    return {
      delay: timing.delay,
      direction: timing.direction,
      duration: timing.duration === "auto" ? 0 : timing.duration,
      easing: timing.easing,
      endDelay: timing.endDelay,
      // Keyframe effects fill as "none" for "auto".
      fill: timing.fill === "auto" ? "none" : timing.fill,
      iterationStart: timing.iterationStart,
      iterations: timing.iterations,
      activeDuration: state.activeDuration,
      currentIteration: state.currentIteration,
      endTime: state.endTime,
      localTime: state.localTime,
      // The transformed progress: the directed progress through the effect's easing.
      progress:
        state.directedProgress === null
          ? null
          : easingFunction(timing.easing)(state.directedProgress, state.before)
    };
  }

  updateTiming(timing: unknown = {}): void {
    const updated = timingWith(this.#timing, timing);
    if (updated.easing !== this.#timing.easing) {
      this._nativeVersion++;
    }
    this.#timing = updated;
    this._animation?._timingChanged();
  }

  /** @internal The fill mode, for whether a finished animation still applies. */
  get _fill(): FillMode {
    return this.#timing.fill;
  }

  /** @internal The effect's easing as CSS serializes it. */
  get _easing(): string {
    return this.#timing.easing;
  }

  /**
   * @internal Web Animations' timing model at the animation's current time. Returns a
   * shared object, valid until the next call.
   */
  _timingState(): TimingState {
    const state = timingScratch;
    const timing = this.#timing;
    const duration = timing.duration === "auto" ? 0 : timing.duration;
    const { delay, iterations, iterationStart } = timing;
    const activeDuration = duration === 0 || iterations === 0 ? 0 : duration * iterations;
    const endTime = Math.max(delay + activeDuration + timing.endDelay, 0);
    const animation = this._animation;
    const localTime = animation === null ? null : animation.currentTime;
    state.localTime = localTime;
    state.activeDuration = activeDuration;
    state.endTime = endTime;
    state.currentIteration = null;
    state.directedProgress = null;
    state.before = false;
    if (localTime === null) {
      return state;
    }
    const backwards = (animation as Animation).playbackRate < 0;
    const beforeBoundary = Math.max(Math.min(delay, endTime), 0);
    const afterBoundary = Math.max(Math.min(delay + activeDuration, endTime), 0);
    const fill = timing.fill;
    let phase: "before" | "active" | "after";
    let activeTime: number;
    if (localTime < beforeBoundary || (backwards && localTime === beforeBoundary)) {
      phase = "before";
      if (fill !== "backwards" && fill !== "both") {
        return state;
      }
      activeTime = Math.max(localTime - delay, 0);
    } else if (localTime > afterBoundary || (!backwards && localTime === afterBoundary)) {
      phase = "after";
      if (fill !== "forwards" && fill !== "both") {
        return state;
      }
      activeTime = Math.max(Math.min(localTime - delay, activeDuration), 0);
    } else {
      phase = "active";
      activeTime = localTime - delay;
    }
    const overall =
      (duration === 0 ? (phase === "before" ? 0 : iterations) : activeTime / duration) +
      iterationStart;
    let simple = Number.isFinite(overall) ? overall % 1 : iterationStart % 1;
    if (simple === 0 && phase !== "before" && activeTime === activeDuration && iterations !== 0) {
      simple = 1;
    }
    const iteration =
      phase === "after" && iterations === Infinity
        ? Infinity
        : simple === 1
          ? Math.floor(overall) - 1
          : Math.floor(overall);
    let forwards: boolean;
    const direction = timing.direction;
    if (direction === "normal" || direction === "reverse") {
      forwards = direction === "normal";
    } else {
      const count = direction === "alternate-reverse" ? iteration + 1 : iteration;
      forwards = count === Infinity || count % 2 === 0;
    }
    state.currentIteration = iteration;
    state.directedProgress = forwards ? simple : 1 - simple;
    state.before = (phase === "before" && forwards) || (phase === "after" && !forwards);
    return state;
  }

  /** @internal The end of the effect, in milliseconds of local time. */
  get _endTime(): number {
    const timing = this.#timing;
    const duration = timing.duration === "auto" ? 0 : timing.duration;
    const activeDuration =
      duration === 0 || timing.iterations === 0 ? 0 : duration * timing.iterations;
    return Math.max(timing.delay + activeDuration + timing.endDelay, 0);
  }

  get [Symbol.toStringTag](): string {
    return "AnimationEffect";
  }
}

/** A property value of a keyframe. */
interface KeyframeValue {
  /** Its name as a keyframe object member: `marginTop`, `cssFloat`, `--x`. */
  name: string;
  /** The CSS property: `margin-top`, `float`, `--x`. */
  property: string;
  /** The value as CSS serializes it, which getKeyframes() lists. */
  value: string;
  /**
   * The value as given, which native-core parses: serializing can round it (a color's
   * alpha to two decimals).
   */
  text: string;
  /** The longhands it sets: itself for a longhand. */
  longhands: readonly string[];
}

/** A keyframe after "process a keyframes argument". */
interface ProcessedKeyframe {
  offset: number | null;
  /**
   * The offset the property-indexed form spaced it at: its values' positions in their
   * lists. Null for the list form.
   */
  spacing: number | null;
  easing: string;
  composite: CompositeOperationOrAuto;
  /** In code point order of their names, as getKeyframes() lists them. */
  values: KeyframeValue[];
}

export class KeyframeEffect extends AnimationEffect {
  #target: AnimationTarget | null;
  #pseudoElement: string | null = null;
  #composite: CompositeOperation = "replace";
  #keyframes: ProcessedKeyframe[];
  #longhands: ReadonlySet<string> | null = null;
  /** @internal Identifies the effect to native-core. */
  readonly _nativeId = ++effectIds;

  constructor(
    target: AnimationTarget | null | KeyframeEffect,
    keyframes?: unknown,
    options?: unknown
  ) {
    if (target instanceof KeyframeEffect) {
      // KeyframeEffect(source): a copy.
      super(target.getTiming());
      this.#target = target.target;
      this.#pseudoElement = target.pseudoElement;
      this.#composite = target.composite as CompositeOperation;
      this.#keyframes = target._processedKeyframes;
      return;
    }
    if (arguments.length < 2) {
      throw new TypeError(
        `Failed to construct 'KeyframeEffect': 2 arguments required, but only ${arguments.length} present.`
      );
    }
    if (target !== null && (target as { nodeType?: unknown }).nodeType !== 1) {
      throw new TypeError(
        "Failed to construct 'KeyframeEffect': parameter 1 is not of type 'Element'."
      );
    }
    const members = optionsObject(options);
    super(members);
    this.#target = target;
    if (members?.composite !== undefined) {
      this.#composite = enumValue(members.composite, compositeOperations, "CompositeOperation");
    }
    if (members?.pseudoElement != null) {
      this.#pseudoElement = pseudoElementValue(members.pseudoElement);
    }
    this.#keyframes = processKeyframes(keyframes);
  }

  get target(): AnimationTarget | null {
    return this.#target;
  }

  set target(target: AnimationTarget | null) {
    const animation = this._animation;
    if (animation) {
      animation._retarget(() => {
        this.#target = target;
      });
    } else {
      this.#target = target;
    }
  }

  get pseudoElement(): string | null {
    return this.#pseudoElement;
  }

  set pseudoElement(pseudoElement: string | null) {
    this.#pseudoElement = pseudoElementValue(pseudoElement);
    trackedVersion++;
  }

  get composite(): CompositeOperation {
    return this.#composite;
  }

  set composite(composite: CompositeOperation) {
    // An enum attribute ignores values outside the enum.
    const value = String(composite);
    if (compositeOperations.has(value) && value !== this.#composite) {
      this.#composite = value as CompositeOperation;
      this._nativeVersion++;
      trackedVersion++;
    }
  }

  getKeyframes(): Keyframe[] {
    const offsets = computedOffsets(this.#keyframes);
    return this.#keyframes.map((keyframe, index) => {
      const result: Keyframe = {
        offset: keyframe.offset,
        easing: keyframe.easing,
        composite: keyframe.composite
      };
      for (const { name, value } of keyframe.values) {
        result[name] = value;
      }
      result.computedOffset = offsets[index];
      return result;
    });
  }

  setKeyframes(keyframes: unknown): void {
    this.#keyframes = processKeyframes(keyframes);
    this.#longhands = null;
    this._nativeVersion++;
    trackedVersion++;
  }

  /** @internal The processed keyframes (not to be changed: copies share them). */
  get _processedKeyframes(): ProcessedKeyframe[] {
    return this.#keyframes;
  }

  /** @internal The longhands the keyframes animate. */
  _longhands(): ReadonlySet<string> {
    if (this.#longhands === null) {
      const longhands = new Set<string>();
      for (const keyframe of this.#keyframes) {
        for (const value of keyframe.values) {
          for (const longhand of value.longhands) {
            longhands.add(longhand);
          }
        }
      }
      this.#longhands = longhands;
    }
    return this.#longhands;
  }

  /**
   * @internal The keyframes for native-core, sorted by computed offset, as
   * `[offset, easing, composite, declarations, ...]`. Within a keyframe a longhand wins
   * over a shorthand setting it, and a shorthand with fewer longhands over one with more
   * (then the one whose name sorts first), as the spec resolves them: the winner is
   * declared last.
   */
  _nativeKeyframes(): string[] {
    const offsets = computedOffsets(this.#keyframes);
    const order = this.#keyframes
      .map((keyframe, index) => ({ keyframe, offset: offsets[index], index }))
      .sort((a, b) => a.offset - b.offset || a.index - b.index);
    const result: string[] = [];
    for (const { keyframe, offset } of order) {
      const values = keyframe.values.slice().sort((a, b) => {
        const aCount = isLonghand(a) ? 0 : a.longhands.length;
        const bCount = isLonghand(b) ? 0 : b.longhands.length;
        return bCount - aCount || (a.name < b.name ? 1 : a.name > b.name ? -1 : 0);
      });
      let declarations = "";
      for (const { property, text } of values) {
        declarations += `${property}: ${text}; `;
      }
      result.push(String(offset), keyframe.easing, keyframe.composite, declarations);
    }
    return result;
  }

  get [Symbol.toStringTag](): string {
    return "KeyframeEffect";
  }
}

function isLonghand(value: KeyframeValue): boolean {
  return value.longhands.length === 1 && value.longhands[0] === value.property;
}

// Keyframes -------------------------------------------------------------------------

/**
 * The CSS property a keyframe member names (the spec's "IDL attribute name to animation
 * property name"), or null for a member that names none.
 */
function animationPropertyName(name: string): string | null {
  if (name.startsWith("--")) {
    return name;
  }
  if (name === "cssFloat") {
    return "float";
  }
  if (name === "cssOffset") {
    return "offset";
  }
  if (name === "offset" || name === "easing" || name === "composite" || name === "float") {
    return null;
  }
  // CSSOM attribute names: `margin-top`, `MarginTop` and the like name nothing.
  if (!/^[a-z][a-zA-Z0-9]*$/.test(name)) {
    return null;
  }
  return name.replace(/[A-Z]/g, (letter) => `-${letter.toLowerCase()}`);
}

/** A keyframe member's value, or null when it is invalid for its property (dropped). */
function keyframeValue(name: string, property: string, value: unknown): KeyframeValue | null {
  const text = String(value);
  if (scriptHost === null) {
    return { name, property, value: text, text, longhands: [property] };
  }
  const parsed = scriptHost.property(property, text);
  return parsed === null
    ? null
    : { name, property, value: parsed.value, text, longhands: parsed.longhands };
}

function keyframeOffset(value: unknown): number | null {
  if (value === undefined || value === null) {
    return null;
  }
  return finiteNumber(value, "offset");
}

function compositeValue(value: unknown): CompositeOperationOrAuto {
  return enumValue(value, compositeOperationsOrAuto, "CompositeOperationOrAuto");
}

/** The members of a keyframe object that name properties, in code point order. */
function propertyMembers(input: object): [name: string, property: string][] {
  const members: [string, string][] = [];
  for (const name of Object.keys(input)) {
    const property = animationPropertyName(name);
    if (property !== null) {
      members.push([name, property]);
    }
  }
  return members.sort((a, b) => (a[0] < b[0] ? -1 : a[0] > b[0] ? 1 : 0));
}

function isIterable(value: unknown): value is Iterable<unknown> {
  const iterator = (value as { [Symbol.iterator]?: unknown })[Symbol.iterator];
  if (iterator === undefined || iterator === null) {
    return false;
  }
  if (typeof iterator !== "function") {
    throw new TypeError("The provided value cannot be converted to a sequence.");
  }
  return true;
}

/** Web Animations' "process a keyframes argument": throws TypeError for invalid input. */
function processKeyframes(input: unknown): ProcessedKeyframe[] {
  if (input === null || input === undefined) {
    return [];
  }
  if (typeof input !== "object" && typeof input !== "function") {
    throw new TypeError("Failed to execute 'animate': The provided value is not of type 'object'.");
  }
  const keyframes = isIterable(input) ? listKeyframes(input) : propertyIndexedKeyframes(input);
  let previous = -Infinity;
  for (const { offset } of keyframes) {
    if (offset === null) {
      continue;
    }
    if (offset < 0 || offset > 1) {
      throw new TypeError("Offsets must be null or in the range [0,1].");
    }
    if (offset < previous) {
      throw new TypeError("Offsets must be monotonically non-decreasing.");
    }
    previous = offset;
  }
  return keyframes;
}

function listKeyframes(input: Iterable<unknown>): ProcessedKeyframe[] {
  const keyframes: ProcessedKeyframe[] = [];
  for (const item of input) {
    if (item === null || item === undefined) {
      keyframes.push({
        offset: null,
        spacing: null,
        easing: "linear",
        composite: "auto",
        values: []
      });
      continue;
    }
    if (typeof item !== "object" && typeof item !== "function") {
      throw new TypeError("Keyframes must be objects.");
    }
    const keyframe = item as Keyframe;
    const offset = keyframeOffset(keyframe.offset);
    const easing = keyframe.easing === undefined ? "linear" : easingValue(keyframe.easing);
    const composite =
      keyframe.composite === undefined ? "auto" : compositeValue(keyframe.composite);
    const values: KeyframeValue[] = [];
    for (const [name, property] of propertyMembers(keyframe)) {
      const raw = keyframe[name];
      if (raw === undefined) {
        continue;
      }
      const value = keyframeValue(name, property, raw);
      if (value !== null) {
        values.push(value);
      }
    }
    keyframes.push({ offset, spacing: null, easing, composite, values });
  }
  return keyframes;
}

/** A list value of the property-indexed form, which may be a single value. */
function listOf(value: unknown): unknown[] {
  if (typeof value === "object" && value !== null && isIterable(value)) {
    return [...value];
  }
  return [value];
}

function propertyIndexedKeyframes(input: object): ProcessedKeyframe[] {
  const object = input as Keyframe;
  // Each property's values are spaced evenly on their own, then keyframes at the same
  // offset merge.
  const byOffset = new Map<number, KeyframeValue[]>();
  for (const [name, property] of propertyMembers(object)) {
    const raw = object[name];
    if (raw === undefined) {
      continue;
    }
    const values = listOf(raw);
    values.forEach((item, index) => {
      const offset = values.length === 1 ? 1 : index / (values.length - 1);
      let merged = byOffset.get(offset);
      if (merged === undefined) {
        merged = [];
        byOffset.set(offset, merged);
      }
      const value = keyframeValue(name, property, item);
      if (value !== null) {
        merged.push(value);
      }
    });
  }
  const keyframes: ProcessedKeyframe[] = [...byOffset.keys()]
    .sort((a, b) => a - b)
    .map((spacing) => ({
      offset: null,
      spacing,
      easing: "linear",
      composite: "auto" as CompositeOperationOrAuto,
      values: (byOffset.get(spacing) as KeyframeValue[]).sort((a, b) =>
        a.name < b.name ? -1 : a.name > b.name ? 1 : 0
      )
    }));
  const offsets = object.offset === undefined ? [] : listOf(object.offset).map(keyframeOffset);
  const easings = object.easing === undefined ? [] : listOf(object.easing).map(easingValue);
  const composites =
    object.composite === undefined ? [] : listOf(object.composite).map(compositeValue);
  keyframes.forEach((keyframe, index) => {
    if (index < offsets.length) {
      keyframe.offset = offsets[index];
    }
    // Easings and composite operations repeat when there are fewer than keyframes.
    if (easings.length > 0) {
      keyframe.easing = easings[index % easings.length];
    }
    if (composites.length > 0) {
      keyframe.composite = composites[index % composites.length];
    }
  });
  return keyframes;
}

/**
 * Web Animations' computed keyframe offsets: missing ones spaced evenly between the
 * known ones, or, for the property-indexed form with no offsets given, where its values'
 * spacing put them.
 */
function computedOffsets(keyframes: ProcessedKeyframe[]): number[] {
  if (keyframes.length > 0 && keyframes.every((k) => k.offset === null && k.spacing !== null)) {
    return keyframes.map((keyframe) => keyframe.spacing as number);
  }
  const offsets = keyframes.map((keyframe) => keyframe.offset);
  const last = offsets.length - 1;
  if (last === 0 && offsets[0] === null) {
    offsets[0] = 1;
  } else if (last > 0) {
    offsets[0] ??= 0;
    offsets[last] ??= 1;
  }
  let known = 0;
  for (let index = 1; index <= last; index++) {
    const offset = offsets[index];
    if (offset === null) {
      continue;
    }
    const from = offsets[known] as number;
    for (let between = known + 1; between < index; between++) {
      offsets[between] = from + ((offset - from) * (between - known)) / (index - known);
    }
    known = index;
  }
  return offsets as number[];
}

// The pseudo-elements Chromium 158 accepts as a KeyframeEffect's pseudoElement; the
// first four also take the legacy one-colon form.
const legacyPseudoElements = new Set(["before", "after", "first-letter", "first-line"]);
const effectPseudoElements = new Set([
  ...legacyPseudoElements,
  "marker",
  "selection",
  "placeholder",
  "backdrop",
  "file-selector-button",
  "target-text",
  "spelling-error",
  "grammar-error",
  "picker-icon",
  "checkmark"
]);

/** A pseudoElement value as Chromium keeps it (`::before`); throws for an invalid one. */
function pseudoElementValue(value: unknown): string | null {
  if (value === null) {
    return null;
  }
  const text = String(value).toLowerCase();
  const name = text.startsWith("::")
    ? text.slice(2)
    : text.startsWith(":") && legacyPseudoElements.has(text.slice(1))
      ? text.slice(1)
      : null;
  if (name === null || !effectPseudoElements.has(name)) {
    throw new DOMException(
      `Failed to set the 'pseudoElement' property on 'KeyframeEffect': A valid pseudo-selector must be provided.`,
      "SyntaxError"
    );
  }
  return `::${name}`;
}

/** The pseudo-elements native-core applies script effects to, by its code for them. */
const nativeEffectPseudos: Record<string, number> = { "::before": 1, "::after": 2, "::marker": 3 };

export class AnimationPlaybackEvent extends Event {
  readonly currentTime: number | null;
  readonly timelineTime: number | null;

  constructor(
    type: string,
    init: { currentTime?: number | null; timelineTime?: number | null } & EventInit = {}
  ) {
    super(type, init);
    this.currentTime = init.currentTime ?? null;
    this.timelineTime = init.timelineTime ?? null;
  }

  get [Symbol.toStringTag](): string {
    return "AnimationPlaybackEvent";
  }
}

type EventInit = { bubbles?: boolean; cancelable?: boolean; composed?: boolean };
type AnimationEventHandler = ((this: Animation, event: AnimationPlaybackEvent) => unknown) | null;

interface Deferred {
  promise: Promise<Animation>;
  resolve: (animation: Animation) => void;
  reject: (reason: unknown) => void;
  settled: boolean;
}

function deferred(): Deferred {
  let resolve!: (animation: Animation) => void;
  let reject!: (reason: unknown) => void;
  const promise = new Promise<Animation>((onResolve, onReject) => {
    resolve = onResolve;
    reject = onReject;
  });
  // An unobserved rejection on cancel() is not an error.
  promise.catch(() => {});
  const result: Deferred = {
    promise,
    resolve: (animation) => {
      result.settled = true;
      resolve(animation);
    },
    reject: (reason) => {
      result.settled = true;
      reject(reason);
    },
    settled: false
  };
  return result;
}

/**
 * Animations that are running, paused, or finished and filling, by document, and the
 * keyframe effects among them that can apply to the document's elements.
 */
interface TrackedAnimations {
  /**
   * In creation order while `ordered`. Held weakly: an animation's target holds it
   * (`animationsByTarget`), so the animations of an element that is gone go with it, as
   * nothing can list or apply them any more.
   */
  set: Set<WeakRef<Animation>>;
  ordered: boolean;
  /** The highest `_sequence` added since the set was last ordered. */
  last: number;
  /**
   * The animations whose keyframe effects target a connected element and no
   * pseudo-element, in composite order, as of `treeVersion` and `version`. Held weakly
   * like `set`: the list outlives the tree it was made for until the next style read,
   * and a removed element must not wait for that read to be collected.
   */
  candidates: WeakRef<Animation>[] | null;
  treeVersion: number;
  version: number;
}

const trackedAnimations = new WeakMap<object, TrackedAnimations>();
/** The tracked animations of each target, which keeps them alive while the target is. */
const animationsByTarget = new WeakMap<object, Set<Animation>>();
/**
 * Advances when anything script animations give native-core can change: a tracked set,
 * an animation's timing or state, an effect's keyframes, target or composite operation.
 */
let trackedVersion = 0;
let effectIds = 0;
let animationSequence = 0;

/** @internal Whether `document` has script animations that may apply. */
export function hasWebAnimations(document: object): boolean {
  return (trackedAnimations.get(document)?.set.size ?? 0) > 0;
}

/** @internal What `forEachWebAnimationEffect` lists changes only with this or the time. */
export function webAnimationsVersion(): number {
  return trackedVersion;
}

export class Animation extends EventTarget {
  id = "";
  // Event handler attributes (below): a handler takes its listener slot when first set.
  declare onfinish: AnimationEventHandler;
  declare oncancel: AnimationEventHandler;
  declare onremove: AnimationEventHandler;
  #effect: AnimationEffect | null;
  #timeline: AnimationTimeline | null;
  #startTime: number | null = null;
  #holdTime: number | null = null;
  #playbackRate = 1;
  /** A rate updatePlaybackRate() or reverse() set, applied as the pending task completes. */
  #pendingPlaybackRate: number | null = null;
  #previousCurrentTime: number | null = null;
  #pendingTask: "play" | "pause" | null = null;
  #ready = deferred();
  #finished = deferred();
  /** A microtask will run the finish notification steps. */
  #finishQueued = false;
  #finishTimer: HostTimer | null = null;
  /** Whether script waits for the end: it read `finished` or listened for `finish`. */
  #waited = false;
  #replaceState: "active" | "removed" | "persisted" = "active";
  /** The document whose tracked set holds this animation, if any, and the target holding it. */
  #trackedIn: object | null = null;
  #trackedTarget: object | null = null;
  #trackedRef: WeakRef<Animation> | null = null;
  /** @internal Creation order, which is the composite order of script animations. */
  readonly _sequence = ++animationSequence;

  constructor(effect: AnimationEffect | null = null, timeline?: AnimationTimeline | null) {
    super();
    this.#effect = effect;
    this.#timeline = timeline === undefined ? defaultTimeline(effect) : timeline;
    if (effect) {
      effect._animation?._detachEffect(effect);
      effect._animation = this;
    }
    this.#settleReady();
  }

  get effect(): AnimationEffect | null {
    return this.#effect;
  }

  set effect(effect: AnimationEffect | null) {
    if (effect === this.#effect) {
      return;
    }
    this._retarget(() => {
      if (this.#effect) {
        this.#effect._animation = null;
      }
      // An effect belongs to one animation: the one it leaves loses it.
      if (effect) {
        effect._animation?._detachEffect(effect);
      }
      this.#effect = effect;
      if (effect) {
        effect._animation = this;
      }
    });
    this._timingChanged();
  }

  /** @internal Another animation takes `effect` from this one. */
  _detachEffect(effect: AnimationEffect): void {
    if (this.#effect === effect) {
      this.effect = null;
    }
  }

  get timeline(): AnimationTimeline | null {
    return this.#timeline;
  }

  get startTime(): number | null {
    return this.#startTime;
  }

  set startTime(value: number | null) {
    this._scriptTimed();
    const startTime =
      value === null
        ? null
        : finiteArgument(value, "Failed to set the 'startTime' property on 'Animation'");
    const timelineTime = this.#timeline?.currentTime ?? null;
    if (timelineTime === null && startTime !== null) {
      this.#holdTime = null;
    }
    const previous = this.currentTime;
    this.#applyPendingPlaybackRate();
    this.#startTime = startTime;
    if (startTime !== null) {
      if (this.#playbackRate !== 0) {
        this.#holdTime = null;
      }
    } else {
      this.#holdTime = previous;
    }
    if (this.#pendingTask) {
      this.#pendingTask = null;
      this.#settleReady();
    }
    this._timingChanged(true);
  }

  get currentTime(): number | null {
    if (this.#holdTime !== null) {
      return this.#holdTime;
    }
    const timelineTime = this.#timeline?.currentTime ?? null;
    if (timelineTime === null || this.#startTime === null) {
      return null;
    }
    return (timelineTime - this.#startTime) * this.#playbackRate;
  }

  set currentTime(value: number | null) {
    this._scriptTimed();
    if (value === null) {
      if (this.currentTime !== null) {
        throw new TypeError("Failed to set the 'currentTime' property on 'Animation'.");
      }
      return;
    }
    const time = finiteArgument(value, "Failed to set the 'currentTime' property on 'Animation'");
    this.#seek(time);
    this._timingChanged(true);
  }

  /** "Set the current time" before updating the finished state. */
  #seek(time: number): void {
    this.#silentlySetCurrentTime(time);
    if (this.#pendingTask === "pause") {
      this.#holdTime = time;
      this.#applyPendingPlaybackRate();
      this.#startTime = null;
      this.#pendingTask = null;
      this.#settleReady();
    }
  }

  #silentlySetCurrentTime(time: number): void {
    const timelineTime = this.#timeline?.currentTime ?? null;
    if (
      this.#holdTime !== null ||
      this.#startTime === null ||
      timelineTime === null ||
      this.#playbackRate === 0
    ) {
      this.#holdTime = time;
    } else {
      this.#startTime = timelineTime - time / this.#playbackRate;
    }
    if (timelineTime === null) {
      this.#startTime = null;
    }
    this.#previousCurrentTime = null;
  }

  get playbackRate(): number {
    return this.#playbackRate;
  }

  set playbackRate(rate: number) {
    this._scriptTimed();
    const playbackRate = finiteArgument(
      rate,
      "Failed to set the 'playbackRate' property on 'Animation'"
    );
    this.#pendingPlaybackRate = null;
    const previous = this.currentTime;
    this.#playbackRate = playbackRate;
    if (previous !== null) {
      this.#seek(previous);
      this._timingChanged(true);
    } else {
      this._timingChanged();
    }
  }

  /** The playback rate once a pending update applies. */
  get #effectivePlaybackRate(): number {
    return this.#pendingPlaybackRate ?? this.#playbackRate;
  }

  #applyPendingPlaybackRate(): void {
    if (this.#pendingPlaybackRate !== null) {
      this.#playbackRate = this.#pendingPlaybackRate;
      this.#pendingPlaybackRate = null;
    }
  }

  get pending(): boolean {
    return this.#pendingTask !== null;
  }

  get replaceState(): "active" | "removed" | "persisted" {
    return this.#replaceState;
  }

  get playState(): AnimationPlayState {
    const currentTime = this.currentTime;
    if (currentTime === null && this.#startTime === null && this.#pendingTask === null) {
      return "idle";
    }
    if (
      this.#pendingTask === "pause" ||
      (this.#startTime === null && this.#pendingTask !== "play")
    ) {
      return "paused";
    }
    if (currentTime !== null && this.#isAtEnd(currentTime, this.#effectivePlaybackRate)) {
      return "finished";
    }
    return "running";
  }

  get ready(): Promise<Animation> {
    return this.#ready.promise;
  }

  get finished(): Promise<Animation> {
    this.#wait();
    return this.#finished.promise;
  }

  addEventListener(
    type: string,
    listener: EventListenerCallback | null,
    options?: EventListenerOptions
  ): void {
    if (type === "finish") {
      this.#wait();
    }
    super.addEventListener(type, listener, options);
  }

  #wait(): void {
    if (!this.#waited) {
      this.#waited = true;
      this.#finishTimer?.ref?.();
    }
  }

  play(): void {
    this._scriptTimed();
    this.#play(true);
  }

  /** "Play an animation", with auto-rewind or not. */
  #play(autoRewind: boolean): void {
    const abortedPause = this.#pendingTask === "pause";
    const rate = this.#effectivePlaybackRate;
    const currentTime = this.currentTime;
    const end = this.#endTime();
    let seekTime: number | null = null;
    if (autoRewind && rate > 0 && (currentTime === null || currentTime < 0 || currentTime >= end)) {
      seekTime = 0;
    } else if (
      autoRewind &&
      rate < 0 &&
      (currentTime === null || currentTime <= 0 || currentTime > end)
    ) {
      if (end === Infinity) {
        throw new DOMException(
          "Cannot play reversed Animation with infinite target effect end.",
          "InvalidStateError"
        );
      }
      seekTime = end;
    } else if (rate === 0 && currentTime === null) {
      seekTime = 0;
    }
    if (seekTime !== null) {
      this.#holdTime = seekTime;
    }
    if (this.#holdTime !== null) {
      this.#startTime = null;
    }
    const hadPendingTask = this.#pendingTask !== null;
    // Already running, not seeking and no rate to apply: nothing to do.
    if (
      !hadPendingTask &&
      this.#holdTime === null &&
      seekTime === null &&
      !abortedPause &&
      this.#pendingPlaybackRate === null
    ) {
      return;
    }
    this.#beginPending("play");
    this.#track();
    this._timingChanged();
  }

  pause(): void {
    this._scriptTimed();
    if (this.#pendingTask === "pause" || (this.playState === "paused" && !this.#pendingTask)) {
      return;
    }
    let currentTime = this.currentTime;
    if (currentTime === null) {
      if (this.#playbackRate >= 0) {
        currentTime = 0;
      } else {
        const end = this.#endTime();
        if (end === Infinity) {
          throw new DOMException(
            "Cannot pause reversed Animation with infinite target effect end.",
            "InvalidStateError"
          );
        }
        currentTime = end;
      }
    }
    this.#holdTime = currentTime;
    this.#beginPending("pause");
    this.#track();
    this._timingChanged();
  }

  finish(): void {
    const rate = this.#effectivePlaybackRate;
    const end = this.#endTime();
    if (rate === 0 || (rate > 0 && end === Infinity)) {
      throw new DOMException(
        "Cannot finish Animation with a playbackRate of 0 or infinite target effect end.",
        "InvalidStateError"
      );
    }
    this.#applyPendingPlaybackRate();
    const limit = this.#playbackRate > 0 ? end : 0;
    this.#silentlySetCurrentTime(limit);
    const timelineTime = this.#timeline?.currentTime ?? null;
    if (this.#startTime === null && timelineTime !== null) {
      this.#startTime = timelineTime - limit / this.#playbackRate;
    }
    if (this.#pendingTask !== null && this.#startTime !== null) {
      if (this.#pendingTask === "pause") {
        this.#holdTime = null;
      }
      this.#pendingTask = null;
      this.#settleReady();
    }
    this.#track();
    // Synchronously: `finished` resolves now, as finish() returns.
    this.#updateFinishedState(true, true);
  }

  cancel(): void {
    if (this.playState !== "idle") {
      if (this.#pendingTask) {
        this.#pendingTask = null;
        this.#applyPendingPlaybackRate();
        this.#ready.reject(abortError());
        this.#ready = deferred();
        this.#settleReady();
      }
      if (!this.#finished.settled) {
        this.#finished.reject(abortError());
      }
      this.#finished = deferred();
      this.#finishQueued = false;
      this.#queueEvent("cancel", null, this.#timeline?.currentTime ?? null);
    }
    this.#clearFinishTimer();
    this.#startTime = null;
    this.#holdTime = null;
    this.#untrack();
  }

  reverse(): void {
    this._scriptTimed();
    if (this.#timeline === null || this.#timeline.currentTime === null) {
      throw new DOMException(
        "Cannot reverse an animation with no active timeline.",
        "InvalidStateError"
      );
    }
    const original = this.#pendingPlaybackRate;
    this.#pendingPlaybackRate = -this.#effectivePlaybackRate;
    try {
      this.#play(true);
    } catch (error) {
      this.#pendingPlaybackRate = original;
      throw error;
    }
  }

  updatePlaybackRate(rate: number): void {
    this._scriptTimed();
    const playbackRate = finiteArgument(
      rate,
      "Failed to execute 'updatePlaybackRate' on 'Animation'"
    );
    const previous = this.playState;
    this.#pendingPlaybackRate = playbackRate;
    // A pending play or pause applies it as it completes.
    if (this.#pendingTask !== null) {
      return;
    }
    if (previous === "idle" || previous === "paused") {
      this.#applyPendingPlaybackRate();
      this._timingChanged();
    } else if (previous === "finished") {
      const timelineTime = this.#timeline?.currentTime ?? null;
      const unconstrained =
        timelineTime !== null && this.#startTime !== null
          ? (timelineTime - this.#startTime) * this.#playbackRate
          : null;
      if (playbackRate === 0) {
        this.#startTime = timelineTime;
      } else if (unconstrained !== null && timelineTime !== null) {
        this.#startTime = timelineTime - unconstrained / playbackRate;
      }
      this.#applyPendingPlaybackRate();
      this._timingChanged();
    } else {
      this.#play(false);
    }
  }

  persist(): void {
    const removed = this.#replaceState === "removed";
    this.#replaceState = "persisted";
    trackedVersion++;
    if (removed && isRelevant(this)) {
      this.#track();
    }
  }

  commitStyles(): void {
    const effect = this.#effect;
    if (!(effect instanceof KeyframeEffect) || effect.target === null) {
      return;
    }
    if (effect.pseudoElement !== null) {
      throw new DOMException(
        "Animation target is a pseudo-element: its styles can't be committed.",
        "NoModificationAllowedError"
      );
    }
    scriptHost?.commitStyles(this, effect, effect.target);
  }

  get [Symbol.toStringTag](): string {
    return "Animation";
  }

  /**
   * @internal Whether this is a CSS animation or transition, which native-core runs:
   * it stays out of the document's set of script animations.
   */
  get _cssOwned(): boolean {
    return false;
  }

  /**
   * @internal Script changes the timing: CSS animations and transitions then keep
   * script's timing (CSSAnimation and CSSTransition).
   */
  _scriptTimed(): void {}

  /**
   * @internal Sets the times of a CSS animation or transition from the ones native-core
   * runs it at: `pending` holds a play pending at `holdTime` until the next frame.
   */
  _cssSetTimes(startTime: number | null, holdTime: number | null, pending: boolean): void {
    this.#startTime = startTime;
    this.#holdTime = holdTime;
    if (pending) {
      if (this.#ready.settled) {
        this.#ready = deferred();
      }
      this.#pendingTask = "play";
    } else if (this.#pendingTask) {
      this.#pendingTask = null;
      this.#settleReady();
    }
    // As a seek: native-core's times are what the animation is at.
    this._timingChanged(true);
  }

  /** @internal The target element of a keyframe effect, if any. */
  get _target(): AnimationTarget | null {
    return this.#effect instanceof KeyframeEffect ? this.#effect.target : null;
  }

  /**
   * @internal Updates the finished state after a timing change (`didSeek` when the
   * current time was set): settles `finished` when the end is reached and otherwise
   * schedules the check for when it will be.
   */
  _timingChanged(didSeek = false): void {
    this.#updateFinishedState(didSeek, false);
  }

  /** Web Animations' "update an animation's finished state", and the finish timer. */
  #updateFinishedState(didSeek: boolean, synchronouslyNotify: boolean): void {
    // A seek or timing change can make an animation relevant again after it was
    // dropped from its document's set for being idle or finished without fill.
    if (this.#trackedIn === null && isRelevant(this)) {
      this.#track();
    }
    if (!this._cssOwned) {
      trackedVersion++;
    }
    this.#clearFinishTimer();
    const pending = this.#pendingTask !== null;
    const timelineTime = this.#timeline?.currentTime ?? null;
    const rate = this.#playbackRate;
    const end = this.#endTime();
    const unconstrained = didSeek
      ? this.currentTime
      : timelineTime === null || this.#startTime === null
        ? null
        : (timelineTime - this.#startTime) * rate;
    if (unconstrained !== null && this.#startTime !== null && !pending) {
      if (rate > 0 && unconstrained >= end) {
        this.#holdTime = didSeek ? unconstrained : Math.max(this.#previousCurrentTime ?? end, end);
      } else if (rate < 0 && unconstrained <= 0) {
        this.#holdTime = didSeek ? unconstrained : Math.min(this.#previousCurrentTime ?? 0, 0);
      } else if (rate !== 0 && timelineTime !== null) {
        if (didSeek && this.#holdTime !== null) {
          this.#startTime = timelineTime - this.#holdTime / rate;
        }
        this.#holdTime = null;
      }
    }
    const currentTime = this.currentTime;
    this.#previousCurrentTime = currentTime;
    if (this.playState === "finished") {
      if (!isRelevant(this)) {
        // Finished without fill: it no longer applies or lists until a play or a timing
        // change, which tracks it again.
        this.#untrack();
      } else if (!this._cssOwned && this.#trackedIn !== null) {
        queueReplacementCheck(this.#trackedIn);
      }
      if (!this.#finished.settled) {
        this.#notifyFinished(synchronouslyNotify);
      }
      return;
    }
    if (this.#finished.settled) {
      this.#finished = deferred();
    }
    if (pending || this.#startTime === null || rate === 0 || currentTime === null) {
      return;
    }
    const remaining = rate > 0 ? (end - currentTime) / rate : currentTime / -rate;
    if (Number.isFinite(remaining)) {
      const timer: HostTimer = hostSetTimeout(
        () => {
          this.#finishTimer = null;
          this._timingChanged();
          // The frame's "remove replaced animations" step, before the finished promise's
          // reactions run.
          runReplacementChecks();
        },
        Math.max(0, Math.ceil(remaining))
      );
      if (!this.#waited && this.onfinish === null) {
        timer.unref?.();
      }
      this.#finishTimer = timer;
    }
  }

  #endTime(): number {
    return this.#effect?._endTime ?? 0;
  }

  #isAtEnd(currentTime: number, rate: number): boolean {
    return rate > 0 ? currentTime >= this.#endTime() : rate < 0 ? currentTime <= 0 : false;
  }

  #beginPending(task: "play" | "pause"): void {
    if (this.#ready.settled) {
      this.#ready = deferred();
    }
    this.#pendingTask = task;
    // A pending play or pause completes on the next task, as browsers
    // complete it at the next frame.
    hostSetTimeout(() => {
      if (this.#pendingTask === task) {
        this._completePending();
      }
    }, 0);
  }

  /** @internal Completes a pending play or pause, as the next frame does. */
  _completePending(): void {
    const task = this.#pendingTask;
    if (task === null) {
      return;
    }
    this.#pendingTask = null;
    const readyTime = this.#timeline?.currentTime ?? null;
    if (task === "play") {
      if (readyTime !== null) {
        if (this.#holdTime !== null) {
          this.#applyPendingPlaybackRate();
          this.#startTime =
            this.#playbackRate === 0 ? readyTime : readyTime - this.#holdTime / this.#playbackRate;
        } else if (this.#startTime !== null && this.#pendingPlaybackRate !== null) {
          const timeToMatch = (readyTime - this.#startTime) * this.#playbackRate;
          this.#applyPendingPlaybackRate();
          if (this.#playbackRate === 0) {
            this.#holdTime = timeToMatch;
            this.#startTime = readyTime;
          } else {
            this.#startTime = readyTime - timeToMatch / this.#playbackRate;
          }
        }
        if (this.#playbackRate !== 0) {
          this.#holdTime = null;
        }
      }
    } else {
      if (this.#startTime !== null && this.#holdTime === null && readyTime !== null) {
        this.#holdTime = (readyTime - this.#startTime) * this.#playbackRate;
      }
      this.#applyPendingPlaybackRate();
      this.#startTime = null;
    }
    this.#settleReady();
    this._timingChanged();
  }

  #settleReady(): void {
    if (!this.#ready.settled) {
      this.#ready.resolve(this);
    }
  }

  /**
   * Resolves `finished` and queues `finish`: at once when `synchronously`, else in a
   * microtask (the finish notification steps), which a seek away from the end before
   * it runs cancels.
   */
  #notifyFinished(synchronously: boolean): void {
    // A CSS animation or transition a frame ends resolves `finished` as the frame syncs
    // it, before the frame's checkpoint (cssFrameSettledFinished), and fires `finish`
    // with that frame's events, after its animationend or transitionend, as in Chromium.
    const inFrame = frameFinishes !== null && this._cssOwned;
    if (synchronously || inFrame) {
      // Runs any queued notification now.
      this.#finishQueued = false;
      this.#finishNotificationSteps(inFrame);
    } else if (!this.#finishQueued) {
      this.#finishQueued = true;
      queueMicrotask(() => {
        if (this.#finishQueued) {
          this.#finishQueued = false;
          this.#finishNotificationSteps(false);
        }
      });
    }
  }

  /** The finish notification steps: they do nothing once the animation left the end. */
  #finishNotificationSteps(inFrame: boolean): void {
    const finished = this.#finished;
    if (finished.settled || this.playState !== "finished") {
      return;
    }
    finished.resolve(this);
    const currentTime = this.currentTime;
    const timelineTime = this.#timeline?.currentTime ?? null;
    if (!inFrame) {
      this.#queueEvent("finish", currentTime, timelineTime);
      return;
    }
    if (this.#waited) {
      frameSettlesWaited = true;
    }
    frameFinishes!.push(() => {
      if (this.#finished === finished && this.playState === "finished") {
        this.dispatchEvent(
          trustedEvent(new AnimationPlaybackEvent("finish", { currentTime, timelineTime }))
        );
      }
    });
  }

  #queueEvent(
    type: "finish" | "cancel" | "remove",
    currentTime: number | null,
    timelineTime: number | null
  ): void {
    hostSetTimeout(() => {
      this.dispatchEvent(
        trustedEvent(new AnimationPlaybackEvent(type, { currentTime, timelineTime }))
      );
    }, 0);
  }

  /**
   * @internal The "remove replaced animations" step removes this animation: its effect
   * no longer applies, getAnimations() no longer lists it, and `remove` fires.
   */
  _remove(): void {
    this.#replaceState = "removed";
    this.#untrack();
    trackedVersion++;
    this.#queueEvent("remove", this.currentTime, this.#timeline?.currentTime ?? null);
  }

  #clearFinishTimer(): void {
    if (this.#finishTimer !== null) {
      hostClearTimeout(this.#finishTimer);
      this.#finishTimer = null;
    }
  }

  #track(): void {
    if (this._cssOwned) {
      return;
    }
    const target = this._target;
    const document = documentOf(target);
    if (this.#trackedIn === document) {
      if (document !== null && this.#trackedTarget !== target) {
        // The same document's set, held by the new target.
        releaseAnimation(this.#trackedTarget as object, this);
        holdAnimation(target as object, this);
        this.#trackedTarget = target;
      }
      return;
    }
    this.#untrack();
    if (!document) {
      return;
    }
    let tracked = trackedAnimations.get(document);
    if (!tracked) {
      tracked = {
        set: new Set(),
        ordered: true,
        last: 0,
        candidates: null,
        treeVersion: -1,
        version: -1
      };
      trackedAnimations.set(document, tracked);
    }
    if (this._sequence < tracked.last) {
      tracked.ordered = false;
    } else {
      tracked.last = this._sequence;
    }
    this.#trackedRef ??= new WeakRef(this);
    tracked.set.add(this.#trackedRef);
    holdAnimation(target as object, this);
    this.#trackedIn = document;
    this.#trackedTarget = target;
    trackedVersion++;
  }

  /** @internal The weak reference the tracked set holds, once tracked. */
  get _trackedRef(): WeakRef<Animation> | null {
    return this.#trackedRef;
  }

  /** @internal Stops this animation's finish timer as its window closes. */
  _stopTimers(): void {
    this.#clearFinishTimer();
  }

  /** @internal Removes this animation from its document's set. */
  _untrack(): void {
    this.#untrack();
  }

  #untrack(): void {
    const document = this.#trackedIn;
    if (document) {
      trackedAnimations.get(document)?.set.delete(this.#trackedRef as WeakRef<Animation>);
      releaseAnimation(this.#trackedTarget as object, this);
      this.#trackedIn = null;
      this.#trackedTarget = null;
      trackedVersion++;
    }
  }

  /**
   * @internal Changes the effect or its target with `change`, moving the animation to
   * the new target's document if it was tracked.
   */
  _retarget(change: () => void): void {
    const tracked = this.#trackedIn !== null;
    change();
    trackedVersion++;
    if (tracked) {
      this.#track();
    }
  }
}

defineEventHandlerAttributes(Animation.prototype, ["finish", "cancel", "remove"]);

// While a frame syncs CSS animation objects: the `finish` events of the ones it ends,
// which the frame fires after the CSS events (dispatchCssFinishEvents).
let frameFinishes: (() => void)[] | null = null;
// Whether the frame settled the `finished` promise of one that script waits for.
let frameSettlesWaited = false;

/**
 * Whether the frame syncing CSS animation objects settled a `finished` promise script
 * reads: Chromium 158 then resolves it, and runs its reactions, before the frame's events.
 */
export function cssFrameSettledFinished(): boolean {
  const settled = frameSettlesWaited;
  frameSettlesWaited = false;
  return settled;
}

/** Fires the `finish` events of the CSS animations and transitions the frame ended. */
export function dispatchCssFinishEvents(): void {
  const pending = frameFinishes;
  frameFinishes = null;
  for (const dispatch of pending ?? []) {
    dispatch();
  }
}

// Documents whose replaced animations are to be removed (runReplacementChecks), and
// whether a task will run the check.
const replacementChecks = new Set<object>();
let replacementTaskQueued = false;

/**
 * An animation of `document` finished and keeps filling: it may replace others. The
 * check runs as the frame's "remove replaced animations" step: right away when a finish
 * timer ended it, else in a task, as the next frame would.
 */
function queueReplacementCheck(document: object): void {
  replacementChecks.add(document);
  if (!replacementTaskQueued) {
    replacementTaskQueued = true;
    const timer = hostSetTimeout(runReplacementChecks, 0) as HostTimer;
    timer.unref?.();
  }
}

/** Runs the "remove replaced animations" step for the documents waiting for it. */
function runReplacementChecks(): void {
  replacementTaskQueued = false;
  if (replacementChecks.size === 0) {
    return;
  }
  const documents = [...replacementChecks];
  replacementChecks.clear();
  for (const document of documents) {
    removeReplacedAnimations(document);
  }
}

/**
 * Whether `animation` is replaceable: a finished script animation in effect on a
 * target, on a document timeline, not removed.
 */
function isReplaceable(animation: Animation): boolean {
  const effect = animation.effect;
  return (
    !animation._cssOwned &&
    animation.replaceState !== "removed" &&
    animation.playState === "finished" &&
    animation.timeline instanceof DocumentTimeline &&
    effect instanceof KeyframeEffect &&
    effect.target !== null &&
    effect._timingState().directedProgress !== null
  );
}

/**
 * Web Animations' "remove replaced animations": an active, replaceable animation each of
 * whose properties a later replaceable animation of the same target also animates is
 * removed (its effect no longer applies) and fires `remove`.
 */
function removeReplacedAnimations(document: object): void {
  const tracked = trackedAnimations.get(document);
  if (!tracked) {
    return;
  }
  const live = liveAnimations(tracked);
  // Per target and pseudo-element, the longhands later replaceable animations animate.
  const covered = new Map<object, Map<string | null, Set<string>>>();
  for (let index = live.length - 1; index >= 0; index--) {
    const animation = live[index];
    if (!isReplaceable(animation)) {
      continue;
    }
    const effect = animation.effect as KeyframeEffect;
    const target = effect.target as object;
    let byPseudo = covered.get(target);
    if (byPseudo === undefined) {
      byPseudo = new Map();
      covered.set(target, byPseudo);
    }
    const longhands = effect._longhands();
    const later = byPseudo.get(effect.pseudoElement);
    if (later === undefined) {
      byPseudo.set(effect.pseudoElement, new Set(longhands));
      continue;
    }
    let replaced = animation.replaceState === "active";
    for (const longhand of longhands) {
      if (!later.has(longhand)) {
        replaced = false;
        later.add(longhand);
      }
    }
    if (replaced) {
      animation._remove();
    }
  }
}

function holdAnimation(target: object, animation: Animation): void {
  let held = animationsByTarget.get(target);
  if (held === undefined) {
    held = new Set();
    animationsByTarget.set(target, held);
  }
  held.add(animation);
}

function releaseAnimation(target: object, animation: Animation): void {
  const held = animationsByTarget.get(target);
  if (held?.delete(animation) && held.size === 0) {
    animationsByTarget.delete(target);
  }
}

/**
 * Stops the finish timers of `document`'s script animations as its window closes, so a
 * pending timer doesn't keep the closed window alive until it fires.
 */
export function releaseDocumentAnimations(document: object): void {
  const tracked = trackedAnimations.get(document);
  if (!tracked) {
    return;
  }
  for (const animation of liveAnimations(tracked)) {
    animation._stopTimers();
  }
}

function abortError(): DOMException {
  return new DOMException("The user aborted a request.", "AbortError");
}

function documentOf(target: AnimationTarget | null): object | null {
  const document = target?.ownerDocument;
  return document && typeof document === "object" ? document : null;
}

const documentTimelines = new WeakMap<object, DocumentTimeline>();

/** The default timeline of the document `target` is in. */
function targetTimeline(target: AnimationTarget): DocumentTimeline {
  return documentTimeline(documentOf(target) ?? target);
}

/** The timeline of `document`, created on first use. */
export function documentTimeline(document: object): DocumentTimeline {
  let timeline = documentTimelines.get(document);
  if (!timeline) {
    // The clock native-core runs CSS animations on (rendering.ts documentTime), which
    // CSSAnimation and CSSTransition times must agree with.
    const host = cssHost;
    if (host) {
      timelineClock = () => host.now(document);
    }
    timeline = new DocumentTimeline();
    documentTimelines.set(document, timeline);
  }
  return timeline;
}

function defaultTimeline(effect: AnimationEffect | null): AnimationTimeline | null {
  const document = effect instanceof KeyframeEffect ? documentOf(effect.target) : null;
  return document
    ? documentTimeline(document)
    : (globalThis as { document?: object }).document
      ? documentTimeline((globalThis as { document: object }).document)
      : null;
}

/**
 * The relevant animations of `document` whose target satisfies `include`,
 * in creation order: animations that are running, paused, pending, or
 * finished and filling forwards, and not removed.
 */
export function animationsOf(
  document: object,
  include: (target: AnimationTarget, pseudoElement: string | null) => boolean
): Animation[] {
  const result: Animation[] = [];
  // CSS animations and transitions come first in composite order. Listing them
  // restyles at the current time, as browsers update style for getAnimations().
  const now = documentTimeline(document).currentTime ?? 0;
  for (const animation of syncCssAnimations(document, false, now)) {
    const effect = animation.effect as KeyframeEffect;
    if (effect.target && include(effect.target, effect.pseudoElement)) {
      if (animation instanceof CSSAnimation) {
        animation._exposed = true;
      }
      result.push(animation);
    }
  }
  const tracked = trackedAnimations.get(document);
  if (!tracked) {
    return result;
  }
  for (const animation of liveAnimations(tracked)) {
    const target = animation._target;
    if (!target || !target.isConnected) {
      continue;
    }
    if (!isRelevant(animation)) {
      animation._untrack();
      continue;
    }
    if (include(target, (animation.effect as KeyframeEffect).pseudoElement)) {
      result.push(animation);
    }
  }
  return result;
}

/**
 * Calls `visit` for each keyframe effect of `document`'s animations in effect on an
 * element, in composite order, with native-core's code for its pseudo-element
 * (nativeEffectPseudos, 0 for none), its directed progress and its before flag. Of
 * effects on pseudo-elements, those on ::before, ::after and ::marker apply.
 */
export function forEachWebAnimationEffect(
  document: { _treeVersion(): number },
  visit: (
    effect: KeyframeEffect,
    target: AnimationTarget,
    pseudo: number,
    progress: number,
    before: boolean
  ) => void
): void {
  const tracked = trackedAnimations.get(document);
  if (!tracked || tracked.set.size === 0) {
    return;
  }
  const treeVersion = document._treeVersion();
  // Style reads call this every time, and animations of removed elements stay in the
  // set while they can still apply if reinserted, so the connected keyframe effects are
  // listed once per tree change instead of on every read.
  let candidates = tracked.candidates;
  if (
    candidates === null ||
    tracked.treeVersion !== treeVersion ||
    tracked.version !== trackedVersion
  ) {
    candidates = [];
    for (const animation of liveAnimations(tracked)) {
      if (isCandidate(animation)) {
        candidates.push(animation._trackedRef as WeakRef<Animation>);
      }
    }
    tracked.candidates = candidates;
    tracked.treeVersion = treeVersion;
    tracked.version = trackedVersion;
  }
  let untracked = false;
  for (const reference of candidates) {
    const animation = reference.deref();
    if (animation === undefined) {
      // Collected with its removed target; the tree changed since, so the list is
      // made again on the next read.
      continue;
    }
    if (!isRelevant(animation)) {
      // Idle, or finished without fill: it applies again only after a play or a
      // timing change, which tracks it again.
      animation._untrack();
      untracked = true;
      continue;
    }
    visitEffect(animation, visit);
  }
  if (untracked) {
    tracked.candidates = null;
  }
}

/**
 * The effects commitStyles() commits over: those of `forEachWebAnimationEffect` up to
 * `animation` in composite order, and `animation`'s own even when it was removed.
 */
export function forEachWebAnimationEffectUpTo(
  document: { _treeVersion(): number },
  animation: Animation,
  visit: Parameters<typeof forEachWebAnimationEffect>[1]
): void {
  const tracked = trackedAnimations.get(document);
  let visited = false;
  for (const other of tracked ? liveAnimations(tracked) : []) {
    if (other._sequence > animation._sequence) {
      break;
    }
    if (other === animation) {
      visited = true;
    }
    if (isCandidate(other) && isRelevant(other)) {
      visitEffect(other, visit);
    }
  }
  if (!visited && animation.effect instanceof KeyframeEffect) {
    visitEffect(animation, visit);
  }
}

function isCandidate(animation: Animation): boolean {
  const effect = animation.effect;
  return (
    effect instanceof KeyframeEffect &&
    (effect.pseudoElement === null || effect.pseudoElement in nativeEffectPseudos) &&
    animation.replaceState !== "removed" &&
    effect.target !== null &&
    effect.target.isConnected
  );
}

function visitEffect(
  animation: Animation,
  visit: Parameters<typeof forEachWebAnimationEffect>[1]
): void {
  const effect = animation.effect as KeyframeEffect;
  const target = effect.target;
  if (target === null || !target.isConnected) {
    return;
  }
  const state = effect._timingState();
  if (state.directedProgress !== null) {
    visit(
      effect,
      target,
      effect.pseudoElement === null ? 0 : (nativeEffectPseudos[effect.pseudoElement] ?? 0),
      state.directedProgress,
      state.before
    );
  }
}

/**
 * The tracked animations still alive in creation order, which is the composite order of
 * script animations. References to collected animations are dropped.
 */
function liveAnimations(tracked: TrackedAnimations): Animation[] {
  const live: Animation[] = [];
  for (const reference of tracked.set) {
    const animation = reference.deref();
    if (animation === undefined) {
      tracked.set.delete(reference);
    } else {
      live.push(animation);
    }
  }
  if (!tracked.ordered) {
    live.sort((a, b) => a._sequence - b._sequence);
    tracked.set = new Set(live.map((animation) => animation._trackedRef as WeakRef<Animation>));
    tracked.ordered = true;
    tracked.last = live.length > 0 ? live[live.length - 1]._sequence : 0;
  }
  return live;
}

function isRelevant(animation: Animation): boolean {
  if (animation.replaceState === "removed") {
    return false;
  }
  const state = animation.playState;
  if (state === "idle") {
    return false;
  }
  if (state !== "finished") {
    return true;
  }
  const fill = (animation.effect as AnimationEffect | null)?._fill;
  return fill === "forwards" || fill === "both";
}

/** Element.animate(): creates, plays, and returns an animation of `target`. */
export function animateElement(
  target: AnimationTarget,
  keyframes: unknown,
  options?: unknown
): Animation {
  const effect = new KeyframeEffect(target, keyframes, options);
  const members = optionsObject(options);
  const timeline =
    members !== null && "timeline" in members
      ? ((members.timeline as AnimationTimeline | null | undefined) ?? null)
      : targetTimeline(target);
  const animation = new Animation(effect, timeline);
  if (members?.id !== undefined) {
    animation.id = String(members.id);
  }
  animation.play();
  return animation;
}

// CSS animations and transitions. native-core runs them (Stylo), applies their values
// and finds their events; getAnimations() lists them as CSSAnimation and CSSTransition
// objects whose times follow native-core's at each listing and animation frame. Their
// finish() and cancel() reach native-core, and so does the timing script gives them
// (holdCssAnimation; stylo-servo-gaps.md, "Web Animations").

/** A CSS animation or transition as native-core lists it. Times are in milliseconds. */
export interface NativeCssAnimation {
  transition: boolean;
  /** A transition's id, or an animation's run: zero until its start is delivered. */
  transitionId: number;
  target: AnimationTarget;
  /** The pseudo-element, as `::before`, or null for the element itself. */
  pseudo: string | null;
  /** The animation's name or the transition's property. */
  name: string;
  /** Its start time on the document timeline, before the delay. */
  created: number;
  delay: number;
  duration: number;
  iterations: number;
  direction: PlaybackDirection;
  fill: FillMode;
  state: "running" | "paused" | "finished";
  /** The local time a paused animation holds. */
  pausedTime: number;
}

/** What the rendering side gives the CSS animation objects (rendering.ts). */
export interface CssAnimationHost {
  /** The document timeline's time, which native-core runs CSS animations at. */
  now(document: object): number;
  /** Last real frame, or undefined on a clock that advances without rendering. */
  presented(document: object): number | undefined;
  /** Whether the document's styles can have CSS animations or transitions. */
  mayAnimate(document: object): boolean;
  /**
   * Restyles at the current time and lists the document's CSS animations and
   * transitions, or null when it has no styles. Ended animations that don't fill
   * forwards are listed only for the elements in `endedTargets`.
   */
  list(
    document: object,
    endedTargets: ReadonlySet<AnimationTarget> | null
  ): NativeCssAnimation[] | null;
  /**
   * Of `runs`, CSS animations' runs (`transitionId`) as listed, the ones that are gone
   * as of the last listing.
   */
  goneRuns(document: object, runs: number[]): number[];
  /** The transition's easing: its transition-timing-function. */
  transitionEasing(target: AnimationTarget, pseudo: string | null, property: string): string;
  /** The animation's position in the animation-name list, -1 when it isn't in it. */
  animationIndex(target: AnimationTarget, pseudo: string | null, name: string): number;
  /** Finishes or cancels the animation in native-core. */
  control(animation: CSSAnimation | CSSTransition, finish: boolean): void;
  /**
   * Holds the animation in native-core at local time `local` at timeline time `at`,
   * moving at `rate` from there.
   */
  hold(animation: CSSAnimation | CSSTransition, local: number, at: number, rate: number): void;
  /** Asks for an animation frame, which settles pending plays. */
  requestFrame(document: object): void;
}

let cssHost: CssAnimationHost | null = null;

/** @internal Called once by rendering.ts. */
export function setCssAnimationHost(host: CssAnimationHost): void {
  cssHost = host;
}

type CssOwnedAnimation = CSSAnimation | CSSTransition;

/** Per document, the CSS animation objects by key (`cssKey`). */
const cssAnimations = new WeakMap<object, Map<string, CssOwnedAnimation>>();
/**
 * Per document, by key, the objects of ended CSS animations that don't fill: script may
 * hold them, and they go idle when native-core stops listing their animation.
 */
const endedCssAnimations = new WeakMap<object, Map<string, CSSAnimation>>();

function endedCssAnimation(document: object, key: string, animation: CSSAnimation): void {
  let ended = endedCssAnimations.get(document);
  if (!ended) {
    ended = new Map();
    endedCssAnimations.set(document, ended);
  }
  ended.set(key, animation);
}
const targetIds = new WeakMap<object, number>();
let nextTargetId = 0;

function cssKey(item: NativeCssAnimation): string {
  // A replacement can start at exactly the previous transition's rebased time.
  if (item.transition) return `t|${item.transitionId}`;
  let id = targetIds.get(item.target);
  if (id === undefined) {
    id = ++nextTargetId;
    targetIds.set(item.target, id);
  }
  return `a|${id}|${item.pseudo ?? ""}|${item.name}`;
}

function cssTiming(item: NativeCssAnimation, easing: string): EffectTiming {
  return {
    delay: item.delay,
    duration: item.duration,
    iterations: item.iterations,
    direction: item.direction,
    fill: item.fill,
    easing
  };
}

/** Shared by CSSAnimation and CSSTransition. */
function cssEffect(item: NativeCssAnimation, easing: string): KeyframeEffect {
  // native-core's easings are valid CSS already.
  trustedTiming = true;
  let effect: KeyframeEffect;
  try {
    effect = new KeyframeEffect(item.target, null, cssTiming(item, easing));
  } finally {
    trustedTiming = false;
  }
  if (item.pseudo) {
    effect.pseudoElement = item.pseudo;
  }
  return effect;
}

export class CSSTransition extends Animation {
  readonly #property: string;
  /** @internal */
  _native: NativeCssAnimation;
  /** @internal Set once script paused, played, or reversed it. */
  _scripted = false;
  /** @internal Canceled: native-core's state no longer applies to it. */
  _canceled = false;

  constructor() {
    const item = takePendingCssItem();
    super(
      cssEffect(item, cssHost?.transitionEasing(item.target, item.pseudo, item.name) ?? "ease"),
      targetTimeline(item.target)
    );
    this.#property = item.name;
    this._native = item;
  }

  get transitionProperty(): string {
    return this.#property;
  }

  override get _cssOwned(): boolean {
    return true;
  }

  override finish(): void {
    super.finish();
    cssHost?.control(this, true);
  }

  override cancel(): void {
    const active = this.playState !== "idle";
    cancelCssAnimation(this);
    if (active) {
      cssHost?.control(this, false);
    }
  }

  override _scriptTimed(): void {
    this._scripted = true;
  }

  override _timingChanged(didSeek = false): void {
    super._timingChanged(didSeek);
    holdCssAnimation(this);
  }

  get [Symbol.toStringTag](): string {
    return "CSSTransition";
  }
}

export class CSSAnimation extends Animation {
  readonly #name: string;
  /** @internal */
  _native: NativeCssAnimation;
  /** @internal */
  _scripted = false;
  /** @internal */
  _canceled = false;
  /**
   * @internal Returned by getAnimations(), so script may hold it. Listings make objects
   * for the whole document, and only these are kept once their animation ends.
   */
  _exposed = false;
  /** @internal Its position in the element's animation-name list, for composite order. */
  _index: number;

  constructor() {
    const item = takePendingCssItem();
    // animation-timing-function applies per keyframe: the effect's own easing is linear.
    super(cssEffect(item, "linear"), targetTimeline(item.target));
    this.#name = item.name;
    this._native = item;
    this._index = cssHost?.animationIndex(item.target, item.pseudo, item.name) ?? 0;
  }

  get animationName(): string {
    return this.#name;
  }

  override get _cssOwned(): boolean {
    return true;
  }

  override finish(): void {
    super.finish();
    cssHost?.control(this, true);
  }

  override cancel(): void {
    const active = this.playState !== "idle";
    cancelCssAnimation(this);
    if (active) {
      cssHost?.control(this, false);
    }
  }

  override _scriptTimed(): void {
    this._scripted = true;
  }

  override _timingChanged(didSeek = false): void {
    super._timingChanged(didSeek);
    holdCssAnimation(this);
  }

  get [Symbol.toStringTag](): string {
    return "CSSAnimation";
  }
}

/** The item a CSSTransition or CSSAnimation is being built for; script can't construct one. */
function takePendingCssItem(): NativeCssAnimation {
  const item = pendingCssItem;
  if (!item) {
    throw new TypeError("Illegal constructor");
  }
  pendingCssItem = null;
  return item;
}

/**
 * Cancels a CSS animation object through the base class, which rejects `finished` and
 * fires `cancel` without asking native-core again, and marks it canceled.
 */
function cancelCssAnimation(animation: CSSTransition | CSSAnimation): void {
  Animation.prototype.cancel.call(animation);
  animation._canceled = true;
}

// Set while native-core's state is copied to the objects, which isn't script's timing.
let syncingCss = false;

/**
 * Gives native-core the timing script set on a CSS animation or transition, so the
 * computed style follows its pause, seeks, playback rate and direction. A play pending
 * holds still until it settles.
 */
function holdCssAnimation(animation: CssOwnedAnimation): void {
  if (!animation._scripted || animation._canceled || syncingCss || !cssHost) {
    return;
  }
  const local = animation.currentTime;
  const at = animation.timeline?.currentTime;
  if (local === null || at === null || at === undefined) {
    return;
  }
  const moving = !animation.pending && animation.startTime !== null;
  cssHost.hold(animation, local, at, moving ? animation.playbackRate : 0);
}

// The item a CSSAnimation or CSSTransition is being constructed for: script can't
// construct them, as in browsers.
let pendingCssItem: NativeCssAnimation | null = null;

function createCssAnimation(item: NativeCssAnimation): CssOwnedAnimation {
  pendingCssItem = item;
  try {
    return item.transition ? new CSSTransition() : new CSSAnimation();
  } finally {
    pendingCssItem = null;
  }
}

/** The end of a CSS animation's active interval, in local time. */
function cssEnd(item: NativeCssAnimation): number {
  // The effect's end time: a negative delay past the active interval ends it at 0.
  return Math.max(0, item.delay + item.duration * item.iterations);
}

/** Brings a CSS animation object to native-core's state for it. */
function updateCssAnimation(
  animation: CssOwnedAnimation,
  item: NativeCssAnimation,
  created: boolean,
  frame: boolean,
  now: number
): void {
  if (animation._canceled) {
    return;
  }
  syncingCss = true;
  try {
    copyCssState(animation, item, created, frame, now);
  } finally {
    syncingCss = false;
  }
}

function copyCssState(
  animation: CssOwnedAnimation,
  item: NativeCssAnimation,
  created: boolean,
  frame: boolean,
  now: number
): void {
  const previous = animation._native;
  animation._native = item;
  if (
    previous.delay !== item.delay ||
    previous.duration !== item.duration ||
    previous.iterations !== item.iterations ||
    previous.direction !== item.direction ||
    previous.fill !== item.fill
  ) {
    const effect = animation.effect as KeyframeEffect;
    effect.updateTiming(cssTiming(item, String(effect.getTiming().easing)));
  }
  if (animation._scripted && item.state !== "finished") {
    // Script's play or pause completes with the frame, as in browsers (its own timer
    // runs on the host's clock, which fake timers don't move).
    if (frame && animation.pending) {
      syncingCss = false;
      try {
        animation._completePending();
      } finally {
        syncingCss = true;
      }
    }
    return;
  }
  if (item.state === "finished") {
    // Held at the end, whatever the clocks say: native-core has ended it.
    if (animation.currentTime !== cssEnd(item) || animation.playState !== "finished") {
      animation._cssSetTimes(item.created, cssEnd(item), false);
    }
  } else if (item.state === "paused") {
    if (animation.playState !== "paused" || animation.currentTime !== item.pausedTime) {
      animation._cssSetTimes(null, item.pausedTime, false);
    }
  } else if (item.transition && frame && item.created === now && animation.pending) {
    // Chromium 158 still reports a pending play during the frame that first
    // presents the transition. The following frame settles its ready promise.
    return;
  } else if (created && !frame) {
    // As in browsers, a new animation's play is pending until the next frame. One that
    // ran before it was first listed holds the time it ran to, which the frame then
    // takes from its start.
    animation._cssSetTimes(null, Math.max(0, now - item.created), true);
  } else if (
    (animation.pending && frame) ||
    (!animation.pending &&
      (animation.startTime !== item.created || animation.playState === "paused"))
  ) {
    animation._cssSetTimes(item.created, null, false);
  }
}

/** Ends a CSS animation object whose animation native-core no longer runs. */
function dropCssAnimation(document: object, animation: CssOwnedAnimation, now: number): void {
  if (animation.playState === "idle") {
    return;
  }
  syncingCss = true;
  try {
    // A long task can outlast a transition before its first frame. If the
    // transition disappeared before presentation, it was canceled.
    if (animation._native.transition && animation.pending && !animation._scripted) {
      const presented = cssHost?.presented(document);
      if (presented !== undefined && animation._native.created > presented) {
        cancelCssAnimation(animation);
        return;
      }
    }
    endCssAnimation(animation, now);
  } finally {
    syncingCss = false;
  }
}

function fillsForwards(fill: FillMode): boolean {
  return fill === "forwards" || fill === "both";
}

/**
 * Whether native-core started the object's animation over since its last listing:
 * `display: none` or `animation-name` dropped it, and the run listed now is another
 * (`transitionId` holds an animation's run, zero until its start is delivered).
 */
function restartedCssAnimation(animation: CssOwnedAnimation, item: NativeCssAnimation): boolean {
  const run = animation._native.transitionId;
  return (
    animation instanceof CSSAnimation &&
    !animation._canceled &&
    run !== 0 &&
    item.transitionId !== run
  );
}

function endCssAnimation(animation: CssOwnedAnimation, now: number): void {
  const item = animation._native;
  // Script's timing, not the clock, says where a script-controlled one is.
  const ended = animation._scripted
    ? (animation.currentTime ?? 0) >= cssEnd(item) - 0.5
    : now >= item.created + cssEnd(item) - 0.5;
  if (animation.playState === "finished" || ended) {
    // Held at the end, which also settles `finished` now rather than when the
    // object's own finish timer (on the host's clock) would.
    animation._cssSetTimes(item.created, cssEnd(item), false);
    return;
  }
  // Canceled by a style change or the element's removal.
  cancelCssAnimation(animation);
}

/**
 * Syncs the document's CSS animation objects with native-core and returns the ones
 * relevant, in composite order: transitions, then animations, each in the tree order
 * of their elements. `frame` says an animation frame is running, which settles plays
 * pending since the last one. `now` is the timeline time native-core ran at.
 */
export function syncCssAnimations(
  document: object,
  frame: boolean,
  now: number
): CssOwnedAnimation[] {
  const host = cssHost;
  if (frame) {
    frameFinishes ??= [];
    frameSettlesWaited = false;
  }
  let live = cssAnimations.get(document);
  const ended = endedCssAnimations.get(document);
  // Objects are made by getAnimations(): a frame has none to update until then, apart
  // from the ended ones script may hold.
  if (!host || (!live && !ended && (frame || !host.mayAnimate(document)))) {
    return [];
  }
  const creating = live !== undefined || !frame;

  // Ended animations that don't fill are listed only for the elements of live
  // CSSAnimation objects script got, so that one that ended since the last listing is
  // seen. The objects already held ended are checked by their runs (`goneRuns`).
  // Listing them for the whole document, keeping every object a listing made, or
  // listing the held ones took element.getAnimations() with 1,000 of them from 20 us
  // to 1.8-2.4 ms (release bindings, t920, t950, t951).
  let held: Set<AnimationTarget> | null = null;
  if (live) {
    for (const animation of live.values()) {
      if (animation instanceof CSSAnimation && animation._exposed) {
        (held ??= new Set()).add(animation._native.target);
      }
    }
  }
  const items = host.list(document, held);
  if (items === null) {
    return [];
  }
  // native-core ran at the clock's time when listing, which can be past `now` (read
  // before): an animation it ended and dropped then must not look canceled.
  now = Math.max(now, host.now(document));
  if (!live) {
    if (items.length === 0 && !ended) {
      return [];
    }
    live = new Map();
    cssAnimations.set(document, live);
  }
  const keys = items.map(cssKey);
  const seen = new Set(keys);
  // What native-core dropped first: transitions that ended then settle before the
  // animations it lists as ended, as in Chromium's composite order.
  for (const [key, animation] of live) {
    if (seen.has(key)) {
      continue;
    }
    if (animation instanceof CSSAnimation) {
      // native-core lists the animations of an element with objects script got, ended
      // or not, until `animation-name`, `display: none` on the element, an ancestor or
      // its pseudo-element, or the element's removal drops them. Chromium cancels the
      // object then, whether or not it fills, and also one that ended since the last
      // listing. Script can't observe the others.
      if (animation.playState !== "idle") {
        cancelCssAnimation(animation);
      }
    } else {
      dropCssAnimation(document, animation, now);
    }
    live.delete(key);
  }
  if (ended && ended.size > 0) {
    const runs: number[] = [];
    for (const [key, animation] of ended) {
      if (animation._native.transitionId === 0) {
        // No run to check it by: left finished, as before objects were held.
        ended.delete(key);
      } else {
        runs.push(animation._native.transitionId);
      }
    }
    const gone = runs.length > 0 ? host.goneRuns(document, runs) : [];
    if (gone.length > 0) {
      const goneRuns = new Set(gone);
      for (const [key, animation] of ended) {
        if (goneRuns.has(animation._native.transitionId)) {
          cancelCssAnimation(animation);
          ended.delete(key);
        }
      }
    }
  }
  let pending = false;
  for (const [index, item] of items.entries()) {
    const key = keys[index];
    let animation = live.get(key);
    if (!animation && ended?.has(key)) {
      animation = ended.get(key)!;
      ended.delete(key);
      live.set(key, animation);
    }
    if (animation && restartedCssAnimation(animation, item)) {
      // display: none, or a name removed and given back, ended the animation and
      // native-core started it over: Chromium gives the new run a new object, and the
      // old one stays idle.
      cancelCssAnimation(animation);
      live.delete(key);
      animation = undefined;
    }
    const created = animation === undefined;
    if (!animation) {
      if (
        !creating ||
        (item.state === "finished" && !item.transition && !fillsForwards(item.fill))
      ) {
        // Ended and not in effect: only an object script already holds is kept.
        continue;
      }
      animation = createCssAnimation(item);
      live.set(key, animation);
    }
    updateCssAnimation(animation, item, created, frame, now);
    pending ||= animation.pending;
  }
  const result: CssOwnedAnimation[] = [];
  for (const [key, animation] of live) {
    if (isRelevant(animation)) {
      result.push(animation);
    } else if (
      animation instanceof CSSAnimation &&
      animation.playState === "finished" &&
      !fillsForwards(animation._native.fill)
    ) {
      // Ended and not listed by getAnimations(): one script got waits apart from the
      // live objects, so that frames don't make objects before getAnimations() does.
      // Script can't reach the others.
      live.delete(key);
      if (animation._exposed) {
        endedCssAnimation(document, key, animation);
      }
    }
  }
  if (ended?.size === 0) {
    endedCssAnimations.delete(document);
  }
  if (pending) {
    host.requestFrame(document);
  }
  if (live.size === 0) {
    cssAnimations.delete(document);
  }
  return result.sort(compareCssAnimations);
}

const pseudoOrder = ["", "::marker", "::before", "::after"];

function compareCssAnimations(a: CssOwnedAnimation, b: CssOwnedAnimation): number {
  const aTransition = a instanceof CSSTransition;
  if (aTransition !== b instanceof CSSTransition) {
    return aTransition ? -1 : 1;
  }
  const x = a._native;
  const y = b._native;
  if (x.target !== y.target) {
    const position = (
      x.target as unknown as { compareDocumentPosition(other: unknown): number }
    ).compareDocumentPosition(y.target);
    // Node.DOCUMENT_POSITION_FOLLOWING and PRECEDING.
    return position & 4 ? -1 : position & 2 ? 1 : 0;
  }
  if (x.pseudo !== y.pseudo) {
    return pseudoOrder.indexOf(x.pseudo ?? "") - pseudoOrder.indexOf(y.pseudo ?? "");
  }
  if (aTransition) {
    return x.created - y.created || (x.name < y.name ? -1 : x.name > y.name ? 1 : 0);
  }
  return (a as CSSAnimation)._index - (b as CSSAnimation)._index;
}
