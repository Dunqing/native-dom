import { DOMException } from "../errors.js";
import { defineEventHandlerAttributes, Event, EventTarget } from "../events/event.js";
import type { EventListenerCallback, EventListenerOptions } from "../events/event.js";

// A minimal Web Animations API. Animations keep time on their document's
// timeline and settle their `ready` and `finished` promises and fire
// `finish` and `cancel` as browsers do. Keyframe effects apply in computed
// style: before each style or layout read, `webAnimationEffects` gives
// native-core each effect's progress, and Stylo interpolates the keyframes
// (native-core's `stylo/effects.rs`). Like animation frames, finishing uses
// the host's timers, so fake timers do not hold it back. The finish timer keeps the Node
// process alive only while script waits for the end (it read `finished` or listens for
// `finish`), as Chromium keeps such an animation alive: like CSS animation frames
// (rendering.ts), an animation nobody waits for keeps no process alive.

const hostSetTimeout = globalThis.setTimeout.bind(globalThis);
const hostClearTimeout = globalThis.clearTimeout.bind(globalThis);
type HostTimer = ReturnType<typeof hostSetTimeout> & { ref?(): void; unref?(): void };

type AnimationPlayState = "idle" | "running" | "paused" | "finished";
type FillMode = "none" | "forwards" | "backwards" | "both" | "auto";
type PlaybackDirection = "normal" | "reverse" | "alternate" | "alternate-reverse";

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

export interface KeyframeAnimationOptions extends EffectTiming {
  id?: string;
  composite?: string;
  pseudoElement?: string | null;
  timeline?: AnimationTimeline | null;
}

type Keyframe = Record<string, unknown> & {
  offset?: number | null;
  easing?: string;
  composite?: string;
};

interface AnimationTarget {
  readonly isConnected: boolean;
  readonly ownerDocument: unknown;
  getRootNode(): unknown;
  contains(other: unknown): boolean;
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

export class AnimationEffect {
  #timing: Required<Omit<EffectTiming, "duration">> & { duration: number | string };
  /** @internal The animation this effect belongs to, which re-times on changes. */
  _animation: Animation | null = null;

  constructor(timing: EffectTiming = {}) {
    if (new.target === AnimationEffect) {
      throw new TypeError("Illegal constructor");
    }
    this.#timing = normalizeTiming(timing);
  }

  getTiming(): EffectTiming {
    return { ...this.#timing };
  }

  getComputedTiming(): EffectTiming & {
    activeDuration: number;
    endTime: number;
    localTime: number | null;
    progress: number | null;
    currentIteration: number | null;
  } {
    const timing = this.#timing;
    const duration = typeof timing.duration === "number" ? timing.duration : 0;
    const activeDuration = duration * timing.iterations;
    const localTime = this._animation?.currentTime ?? null;
    let progress: number | null = null;
    let currentIteration: number | null = null;
    if (localTime !== null) {
      const activeTime = Math.min(Math.max(localTime - timing.delay, 0), activeDuration);
      if (localTime >= timing.delay || timing.fill === "backwards" || timing.fill === "both") {
        if (duration === 0) {
          progress = activeTime >= activeDuration ? 1 : 0;
          currentIteration = activeTime >= activeDuration ? timing.iterations - 1 : 0;
        } else {
          const iteration = activeTime / duration;
          currentIteration = Math.min(Math.floor(iteration), Math.max(timing.iterations - 1, 0));
          progress = iteration - currentIteration;
          if (progress === 0 && activeTime === activeDuration && activeDuration > 0) {
            progress = 1;
          }
        }
      }
    }
    return {
      ...timing,
      duration,
      activeDuration,
      endTime: Math.max(timing.delay + activeDuration + timing.endDelay, 0),
      localTime,
      progress,
      currentIteration
    };
  }

  updateTiming(timing: EffectTiming = {}): void {
    this.#timing = normalizeTiming({ ...this.#timing, ...timing });
    this._animation?._timingChanged();
  }

  /**
   * @internal Web Animations' timing model at the animation's current time: the
   * directed progress (before the effect's easing) and whether the before flag of the
   * easing is set, or null when the effect is not in effect.
   */
  _directedProgress(): [progress: number, before: boolean] | null {
    const localTime = this._animation?.currentTime ?? null;
    if (localTime === null) {
      return null;
    }
    const timing = this.#timing;
    const duration = typeof timing.duration === "number" ? timing.duration : 0;
    const { delay, iterations, iterationStart } = timing;
    const activeDuration = duration === 0 || iterations === 0 ? 0 : duration * iterations;
    const endTime = Math.max(delay + activeDuration + timing.endDelay, 0);
    const rate = this._animation?.playbackRate ?? 1;
    const beforeBoundary = Math.max(Math.min(delay, endTime), 0);
    const afterBoundary = Math.max(Math.min(delay + activeDuration, endTime), 0);
    // Keyframe effects fill as "none" for "auto".
    const fill = timing.fill;
    let phase: "before" | "active" | "after";
    let activeTime: number;
    if (localTime < beforeBoundary || (rate < 0 && localTime === beforeBoundary)) {
      phase = "before";
      if (fill !== "backwards" && fill !== "both") {
        return null;
      }
      activeTime = Math.max(localTime - delay, 0);
    } else if (localTime > afterBoundary || (rate >= 0 && localTime === afterBoundary)) {
      phase = "after";
      if (fill !== "forwards" && fill !== "both") {
        return null;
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
    let iteration =
      phase === "after" && iterations === Infinity
        ? Infinity
        : simple === 1
          ? Math.floor(overall) - 1
          : Math.floor(overall);
    if (!Number.isFinite(iteration)) {
      iteration = 0;
    }
    const direction = timing.direction;
    const forwards =
      direction === "normal" ||
      (direction === "alternate" && iteration % 2 === 0) ||
      (direction === "alternate-reverse" && iteration % 2 !== 0);
    return [
      forwards ? simple : 1 - simple,
      (phase === "before" && forwards) || (phase === "after" && !forwards)
    ];
  }

  /** @internal The end of the effect, in milliseconds of local time. */
  get _endTime(): number {
    return this.getComputedTiming().endTime;
  }

  get [Symbol.toStringTag](): string {
    return "AnimationEffect";
  }
}

export class KeyframeEffect extends AnimationEffect {
  #target: AnimationTarget | null;
  #pseudoElement: string | null = null;
  composite = "replace";
  #keyframes: Keyframe[];

  constructor(
    target: AnimationTarget | null | KeyframeEffect,
    keyframes?: Keyframe[] | Record<string, unknown> | null,
    options?: number | KeyframeAnimationOptions
  ) {
    if (target instanceof KeyframeEffect) {
      super(target.getTiming());
      this.#target = target.target;
      this.#pseudoElement = target.pseudoElement;
      this.#keyframes = target.getKeyframes();
      return;
    }
    super(typeof options === "number" ? { duration: options } : (options ?? {}));
    this.#target = target;
    this.#keyframes = normalizeKeyframes(keyframes);
    if (typeof options === "object" && options?.composite !== undefined) {
      this.composite = String(options.composite);
    }
    if (typeof options === "object" && options?.pseudoElement != null) {
      this.#pseudoElement = pseudoElementValue(options.pseudoElement);
    }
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

  #keyframesVersion = 0;
  /** @internal Identifies the effect to native-core. */
  readonly _nativeId = ++effectIds;

  getKeyframes(): Keyframe[] {
    const offsets = computedOffsets(this.#keyframes);
    return this.#keyframes.map((keyframe, index) => ({
      ...keyframe,
      offset: keyframe.offset ?? null,
      computedOffset: offsets[index],
      easing: keyframe.easing ?? "linear",
      composite: keyframe.composite ?? "auto"
    }));
  }

  setKeyframes(keyframes: Keyframe[] | Record<string, unknown> | null): void {
    this.#keyframes = normalizeKeyframes(keyframes);
    this.#keyframesVersion++;
  }

  /** @internal What native-core is given: changes when the keyframes, easing or composite do. */
  get _nativeSignature(): string {
    return `${this.#keyframesVersion}|${String(this.getTiming().easing)}|${this.composite}`;
  }

  /**
   * @internal The keyframes for native-core, sorted by computed offset, as
   * `[offset, easing, composite, declarations, ...]`.
   */
  _nativeKeyframes(): string[] {
    const offsets = computedOffsets(this.#keyframes);
    const order = this.#keyframes
      .map((keyframe, index) => ({ keyframe, offset: offsets[index], index }))
      .sort((a, b) => a.offset - b.offset || a.index - b.index);
    const result: string[] = [];
    for (const { keyframe, offset } of order) {
      let declarations = "";
      for (const [name, value] of Object.entries(keyframe)) {
        if (name === "offset" || name === "easing" || name === "composite" || value == null) {
          continue;
        }
        declarations += `${cssPropertyName(name)}: ${String(value)}; `;
      }
      result.push(
        String(offset),
        String(keyframe.easing ?? "linear"),
        String(keyframe.composite ?? "auto"),
        declarations
      );
    }
    return result;
  }

  get [Symbol.toStringTag](): string {
    return "KeyframeEffect";
  }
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
  return { promise, resolve, reject, settled: false };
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
   * pseudo-element, in composite order, as of `treeVersion` and `version`.
   */
  candidates: Animation[] | null;
  treeVersion: number;
  version: number;
}

const trackedAnimations = new WeakMap<object, TrackedAnimations>();
/** The tracked animations of each target, which keeps them alive while the target is. */
const animationsByTarget = new WeakMap<object, Set<Animation>>();
/** Advances when a tracked set, an animation's effect or an effect's target changes. */
let trackedVersion = 0;
let effectIds = 0;
let animationSequence = 0;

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
  #pendingTask: "play" | "pause" | null = null;
  #ready = deferred();
  #finished = deferred();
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
      effect._animation = this;
    }
    this.#settleReady();
  }

  get effect(): AnimationEffect | null {
    return this.#effect;
  }

  set effect(effect: AnimationEffect | null) {
    this._retarget(() => {
      if (this.#effect) {
        this.#effect._animation = null;
      }
      this.#effect = effect;
      if (effect) {
        effect._animation = this;
      }
    });
    this._timingChanged();
  }

  get timeline(): AnimationTimeline | null {
    return this.#timeline;
  }

  get startTime(): number | null {
    return this.#startTime;
  }

  set startTime(value: number | null) {
    this._scriptTimed();
    this.#startTime = value === null ? null : Number(value);
    this.#holdTime = this.#startTime === null ? this.currentTime : null;
    if (this.#pendingTask) {
      this.#pendingTask = null;
      this.#settleReady();
    }
    this._timingChanged();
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
    this.#setCurrentTime(Number(value));
    if (this.#pendingTask === "pause") {
      this.#holdTime = Number(value);
      this.#startTime = null;
      this.#pendingTask = null;
      this.#settleReady();
    }
    this._timingChanged();
  }

  get playbackRate(): number {
    return this.#playbackRate;
  }

  set playbackRate(rate: number) {
    this._scriptTimed();
    const currentTime = this.currentTime;
    this.#playbackRate = Number(rate);
    if (currentTime !== null) {
      this.#setCurrentTime(currentTime);
    }
    this._timingChanged();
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
    if (currentTime !== null && this.#isAtEnd(currentTime)) {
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
    const currentTime = this.currentTime;
    const end = this.#endTime();
    if (this.#playbackRate > 0 && (currentTime === null || currentTime < 0 || currentTime >= end)) {
      this.#holdTime = 0;
    } else if (
      this.#playbackRate < 0 &&
      (currentTime === null || currentTime <= 0 || currentTime > end)
    ) {
      if (end === Infinity) {
        throw new DOMException(
          "Cannot play reversed Animation with infinite target effect end.",
          "InvalidStateError"
        );
      }
      this.#holdTime = end;
    } else if (this.#playbackRate === 0 && currentTime === null) {
      this.#holdTime = 0;
    }
    if (this.#holdTime === null && this.#pendingTask !== "pause") {
      // Already running and not seeking: nothing to do.
      if (this.#pendingTask === "play" || this.#startTime !== null) {
        return;
      }
    }
    if (this.#holdTime !== null) {
      this.#startTime = null;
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
    const end = this.#endTime();
    if (this.#playbackRate === 0 || (this.#playbackRate > 0 && end === Infinity)) {
      throw new DOMException(
        "Cannot finish Animation with a playbackRate of 0 or infinite target effect end.",
        "InvalidStateError"
      );
    }
    const limit = this.#playbackRate > 0 ? end : 0;
    const timelineTime = this.#timeline?.currentTime ?? null;
    this.#holdTime = limit;
    this.#startTime = timelineTime === null ? null : timelineTime - limit / this.#playbackRate;
    if (this.#pendingTask) {
      this.#pendingTask = null;
      this.#settleReady();
    }
    this.#track();
    this.#clearFinishTimer();
    this.#reachEnd();
  }

  cancel(): void {
    if (this.playState !== "idle") {
      if (this.#pendingTask) {
        this.#pendingTask = null;
        this.#ready.reject(abortError());
        this.#ready = deferred();
        this.#settleReady();
      }
      if (!this.#finished.settled) {
        this.#finished.reject(abortError());
      }
      this.#finished = deferred();
      this.#queueEvent("cancel", null, this.#timeline?.currentTime ?? null);
    }
    this.#clearFinishTimer();
    this.#startTime = null;
    this.#holdTime = null;
    this.#untrack();
  }

  reverse(): void {
    this.#playbackRate = -this.#playbackRate;
    try {
      this.play();
    } catch (error) {
      this.#playbackRate = -this.#playbackRate;
      throw error;
    }
  }

  updatePlaybackRate(rate: number): void {
    this.playbackRate = rate;
  }

  persist(): void {
    this.#replaceState = "persisted";
    trackedVersion++;
  }

  commitStyles(): void {
    // Nothing is interpolated, so there is no animated value to commit.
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
    this._timingChanged();
  }

  /** @internal The target element of a keyframe effect, if any. */
  get _target(): AnimationTarget | null {
    return this.#effect instanceof KeyframeEffect ? this.#effect.target : null;
  }

  /**
   * @internal Updates the finished state after a timing change: settles
   * `finished` when the end is reached and otherwise schedules the check
   * for when it will be.
   */
  _timingChanged(): void {
    // A seek or timing change can make an animation relevant again after it was
    // dropped from its document's set for being idle or finished without fill.
    if (this.#trackedIn === null && isRelevant(this)) {
      this.#track();
    }
    this.#clearFinishTimer();
    if (this.#pendingTask) {
      return;
    }
    const currentTime = this.currentTime;
    if (currentTime === null) {
      return;
    }
    if (this.#isAtEnd(currentTime)) {
      if (this.#startTime !== null) {
        // Hold the time at the end, as browsers do once an animation finishes.
        this.#holdTime = this.#playbackRate > 0 ? this.#endTime() : 0;
      }
      this.#reachEnd();
      return;
    }
    if (this.#finished.settled) {
      this.#finished = deferred();
    }
    if (this.#startTime === null || this.#playbackRate === 0) {
      return;
    }
    const remaining =
      this.#playbackRate > 0
        ? (this.#endTime() - currentTime) / this.#playbackRate
        : currentTime / -this.#playbackRate;
    if (Number.isFinite(remaining)) {
      const timer: HostTimer = hostSetTimeout(
        () => {
          this.#finishTimer = null;
          this._timingChanged();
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

  #isAtEnd(currentTime: number): boolean {
    return this.#playbackRate > 0
      ? currentTime >= this.#endTime()
      : this.#playbackRate < 0
        ? currentTime <= 0
        : false;
  }

  #setCurrentTime(time: number): void {
    if (
      this.#holdTime !== null ||
      this.#startTime === null ||
      this.#timeline?.currentTime == null ||
      this.#playbackRate === 0
    ) {
      this.#holdTime = time;
    } else {
      this.#startTime = this.#timeline.currentTime - time / this.#playbackRate;
    }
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
    const timelineTime = this.#timeline?.currentTime ?? null;
    if (task === "play" && this.#holdTime !== null && timelineTime !== null) {
      this.#startTime =
        this.#playbackRate === 0
          ? timelineTime
          : timelineTime - this.#holdTime / this.#playbackRate;
      this.#holdTime = null;
    } else if (task === "pause") {
      this.#startTime = null;
    }
    this.#settleReady();
    this._timingChanged();
  }

  #settleReady(): void {
    if (!this.#ready.settled) {
      this.#ready.settled = true;
      this.#ready.resolve(this);
    }
  }

  #reachEnd(): void {
    if (!isRelevant(this)) {
      // Finished without fill: it no longer applies or lists until a play or a timing
      // change, which tracks it again.
      this.#untrack();
    }
    if (this.#finished.settled) {
      return;
    }
    const finished = this.#finished;
    finished.settled = true;
    const currentTime = this.currentTime;
    const timelineTime = this.#timeline?.currentTime ?? null;
    const stillFinished = () => this.#finished === finished && this.playState === "finished";
    // A CSS animation or transition a frame ends fires `finish` with that frame's
    // events, after its animationend or transitionend, as in Chromium.
    const inFrame = frameFinishes !== null && this._cssOwned;
    if (inFrame) {
      if (this.#waited) {
        frameSettlesWaited = true;
      }
      frameFinishes!.push(() => {
        if (stillFinished()) {
          this.dispatchEvent(new AnimationPlaybackEvent("finish", { currentTime, timelineTime }));
        }
      });
    }
    // Resolve in a microtask and fire `finish` as a task, as the finish
    // notification steps do; a later seek away from the end cancels both.
    queueMicrotask(() => {
      if (!stillFinished()) {
        return;
      }
      finished.resolve(this);
      if (!inFrame) {
        this.#queueEvent("finish", currentTime, timelineTime);
      }
    });
  }

  #queueEvent(
    type: "finish" | "cancel",
    currentTime: number | null,
    timelineTime: number | null
  ): void {
    hostSetTimeout(() => {
      this.dispatchEvent(new AnimationPlaybackEvent(type, { currentTime, timelineTime }));
    }, 0);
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
 * finished and filling forwards.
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

/** A keyframe effect in effect on an element, as native-core applies it. */
export interface WebAnimationEffect {
  effect: KeyframeEffect;
  target: AnimationTarget;
  /** native-core's code for the pseudo-element (nativeEffectPseudos), 0 for none. */
  pseudo: number;
  progress: number;
  before: boolean;
}

/**
 * The keyframe effects of `document`'s animations that are in effect on elements, in
 * composite order. Of effects on pseudo-elements, those on ::before, ::after and
 * ::marker apply.
 */
export function webAnimationEffects(document: { _treeVersion(): number }): WebAnimationEffect[] {
  const tracked = trackedAnimations.get(document);
  if (!tracked || tracked.set.size === 0) {
    return [];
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
      const effect = animation.effect;
      if (
        !(effect instanceof KeyframeEffect) ||
        (effect.pseudoElement !== null && !(effect.pseudoElement in nativeEffectPseudos)) ||
        animation.replaceState === "removed"
      ) {
        continue;
      }
      const target = effect.target;
      if (target && target.isConnected) {
        candidates.push(animation);
      }
    }
    tracked.candidates = candidates;
    tracked.treeVersion = treeVersion;
    tracked.version = trackedVersion;
  }
  const result: WebAnimationEffect[] = [];
  let untracked = false;
  for (const animation of candidates) {
    if (!isRelevant(animation)) {
      // Idle, or finished without fill: it applies again only after a play or a
      // timing change, which tracks it again.
      animation._untrack();
      untracked = true;
      continue;
    }
    const effect = animation.effect as KeyframeEffect;
    const progress = effect._directedProgress();
    if (progress) {
      result.push({
        effect,
        target: effect.target as AnimationTarget,
        pseudo: effect.pseudoElement === null ? 0 : nativeEffectPseudos[effect.pseudoElement],
        progress: progress[0],
        before: progress[1]
      });
    }
  }
  if (untracked) {
    tracked.candidates = null;
  }
  return result;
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

/** A keyframe's property name as CSS writes it: `marginTop` is `margin-top`. */
function cssPropertyName(name: string): string {
  if (name.startsWith("--")) {
    return name;
  }
  if (name === "cssFloat") {
    return "float";
  }
  if (name === "cssOffset") {
    return "offset";
  }
  const kebab = name.replace(/[A-Z]/g, (letter) => `-${letter.toLowerCase()}`);
  return kebab.startsWith("webkit-") ? `-${kebab}` : kebab;
}

/** Web Animations' computed keyframe offsets: missing ones spaced evenly. */
function computedOffsets(keyframes: Keyframe[]): number[] {
  const offsets = keyframes.map((keyframe) =>
    typeof keyframe.offset === "number" ? keyframe.offset : null
  );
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

function isRelevant(animation: Animation): boolean {
  const state = animation.playState;
  if (state === "idle") {
    return false;
  }
  if (state !== "finished") {
    return true;
  }
  const fill = animation.effect?.getTiming().fill;
  return fill === "forwards" || fill === "both";
}

/** Element.animate(): creates, plays, and returns an animation of `target`. */
export function animateElement(
  target: AnimationTarget,
  keyframes: Keyframe[] | Record<string, unknown> | null,
  options?: number | KeyframeAnimationOptions
): Animation {
  const effect = new KeyframeEffect(target, keyframes, options);
  const timeline =
    typeof options === "object" && options && "timeline" in options
      ? (options.timeline ?? null)
      : documentTimeline(documentOf(target) ?? target);
  const animation = new Animation(effect, timeline);
  if (typeof options === "object" && options?.id !== undefined) {
    animation.id = String(options.id);
  }
  animation.play();
  return animation;
}

function normalizeTiming(
  timing: EffectTiming
): Required<Omit<EffectTiming, "duration">> & { duration: number | string } {
  const duration = timing.duration ?? "auto";
  if (typeof duration === "number" && (Number.isNaN(duration) || duration < 0)) {
    throw new TypeError("Failed to execute 'animate': duration must be non-negative.");
  }
  if (typeof duration === "string" && duration !== "auto") {
    throw new TypeError(`Failed to execute 'animate': '${duration}' is not a valid duration.`);
  }
  const iterations = timing.iterations ?? 1;
  if (Number.isNaN(iterations) || iterations < 0) {
    throw new TypeError("Failed to execute 'animate': iterations must be non-negative.");
  }
  return {
    delay: Number(timing.delay ?? 0),
    endDelay: Number(timing.endDelay ?? 0),
    fill: timing.fill ?? "auto",
    iterationStart: Number(timing.iterationStart ?? 0),
    iterations,
    duration,
    direction: timing.direction ?? "normal",
    easing: timing.easing ?? "linear"
  };
}

function normalizeKeyframes(
  keyframes: Keyframe[] | Record<string, unknown> | null | undefined
): Keyframe[] {
  if (keyframes === null || keyframes === undefined) {
    return [];
  }
  if (typeof (keyframes as Iterable<unknown>)[Symbol.iterator] === "function") {
    return [...(keyframes as Iterable<Keyframe>)].map((keyframe) => ({ ...keyframe }));
  }
  if (typeof keyframes !== "object") {
    throw new TypeError("Failed to execute 'animate': keyframes must be an object or array.");
  }
  // A property-indexed keyframe object: { opacity: [0, 1], transform: "..." }.
  const entries = Object.entries(keyframes).filter(
    ([name]) => name !== "offset" && name !== "easing" && name !== "composite"
  );
  const count = Math.max(
    1,
    ...entries.map(([, value]) => (Array.isArray(value) ? value.length : 1))
  );
  return Array.from({ length: count }, (_, index) => {
    const keyframe: Keyframe = {};
    for (const [name, value] of entries) {
      const values = Array.isArray(value) ? value : [value];
      if (index < values.length) {
        keyframe[name] = values[index];
      }
    }
    return keyframe;
  });
}

// CSS animations and transitions. native-core runs them (Stylo), applies their values
// and finds their events; getAnimations() lists them as CSSAnimation and CSSTransition
// objects whose times follow native-core's at each listing and animation frame. Their
// finish() and cancel() reach native-core. Other script control (pause(), play(),
// reverse(), seeking) changes only the object's own timing: native-core keeps running
// the animation, so its values and events don't follow (stylo-servo-gaps.md, "Web
// Animations").

/** A CSS animation or transition as native-core lists it. Times are in milliseconds. */
export interface NativeCssAnimation {
  transition: boolean;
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
  /** Whether the document's styles can have CSS animations or transitions. */
  mayAnimate(document: object): boolean;
  /**
   * Restyles at the current time and lists the document's CSS animations and
   * transitions, or null when it has no styles.
   */
  list(document: object): NativeCssAnimation[] | null;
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
const targetIds = new WeakMap<object, number>();
let nextTargetId = 0;

function cssKey(item: NativeCssAnimation): string {
  let id = targetIds.get(item.target);
  if (id === undefined) {
    id = ++nextTargetId;
    targetIds.set(item.target, id);
  }
  // A transition's creation time tells it from an earlier one of the same property;
  // an element runs one animation of a name at a time.
  return item.transition
    ? `t|${id}|${item.pseudo ?? ""}|${item.name}|${item.created}`
    : `a|${id}|${item.pseudo ?? ""}|${item.name}`;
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
  const effect = new KeyframeEffect(item.target, null, cssTiming(item, easing));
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
    const item = pendingCssItem;
    if (!item) {
      throw new TypeError("Illegal constructor");
    }
    pendingCssItem = null;
    super(
      cssEffect(item, cssHost?.transitionEasing(item.target, item.pseudo, item.name) ?? "ease"),
      documentTimeline(documentOf(item.target) ?? item.target)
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
    super.cancel();
    this._canceled = true;
    if (active) {
      cssHost?.control(this, false);
    }
  }

  override _scriptTimed(): void {
    this._scripted = true;
  }

  override _timingChanged(): void {
    super._timingChanged();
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
  /** @internal Its position in the element's animation-name list, for composite order. */
  _index: number;

  constructor() {
    const item = pendingCssItem;
    if (!item) {
      throw new TypeError("Illegal constructor");
    }
    pendingCssItem = null;
    // animation-timing-function applies per keyframe: the effect's own easing is linear.
    super(cssEffect(item, "linear"), documentTimeline(documentOf(item.target) ?? item.target));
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
    super.cancel();
    this._canceled = true;
    if (active) {
      cssHost?.control(this, false);
    }
  }

  override _scriptTimed(): void {
    this._scripted = true;
  }

  override _timingChanged(): void {
    super._timingChanged();
    holdCssAnimation(this);
  }

  get [Symbol.toStringTag](): string {
    return "CSSAnimation";
  }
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
  return item.delay + item.duration * item.iterations;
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
function dropCssAnimation(animation: CssOwnedAnimation, now: number): void {
  if (animation.playState === "idle") {
    return;
  }
  syncingCss = true;
  try {
    endCssAnimation(animation, now);
  } finally {
    syncingCss = false;
  }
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
  // Canceled by a style change or the element's removal: the base class's cancel()
  // rejects `finished` and fires `cancel`, without asking native-core again.
  Animation.prototype.cancel.call(animation);
  animation._canceled = true;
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
  // Objects are made by getAnimations(): a frame has none to update until then.
  if (!host || (!live && (frame || !host.mayAnimate(document)))) {
    return [];
  }
  const items = host.list(document);
  if (items === null) {
    return [];
  }
  // native-core ran at the clock's time when listing, which can be past `now` (read
  // before): an animation it ended and dropped then must not look canceled.
  now = Math.max(now, host.now(document));
  if (!live) {
    if (items.length === 0) {
      return [];
    }
    live = new Map();
    cssAnimations.set(document, live);
  }
  const seen = new Set<string>();
  let pending = false;
  for (const item of items) {
    const key = cssKey(item);
    seen.add(key);
    let animation = live.get(key);
    const created = animation === undefined;
    if (!animation) {
      animation = createCssAnimation(item);
      live.set(key, animation);
    }
    updateCssAnimation(animation, item, created, frame, now);
    pending ||= animation.pending;
  }
  const result: CssOwnedAnimation[] = [];
  for (const [key, animation] of live) {
    if (!seen.has(key)) {
      dropCssAnimation(animation, now);
      const fill = animation.effect?.getTiming().fill;
      if (
        animation instanceof CSSAnimation &&
        animation.playState === "finished" &&
        (fill === "forwards" || fill === "both")
      ) {
        // A finished animation that fills forwards stays listed while its element
        // still names it, as in browsers; native-core drops it once it ends. Once the
        // name goes, the animation is canceled.
        const target = animation._native.target;
        if (
          target.isConnected &&
          host.animationIndex(target, animation._native.pseudo, animation.animationName) >= 0
        ) {
          result.push(animation);
          continue;
        }
        Animation.prototype.cancel.call(animation);
        animation._canceled = true;
      }
      live.delete(key);
      continue;
    }
    if (isRelevant(animation)) {
      result.push(animation);
    }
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
