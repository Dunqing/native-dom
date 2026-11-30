import { DOMException } from "./errors.js";
import { Event, EventTarget } from "./events.js";

// A minimal Web Animations API. Animations keep time on their document's
// timeline and settle their `ready` and `finished` promises and fire
// `finish` and `cancel` as browsers do. Keyframe effects apply in computed
// style: before each style or layout read, `webAnimationEffects` gives
// native-core each effect's progress, and Stylo interpolates the keyframes
// (native-core's `stylo/effects.rs`). Like animation frames, finishing uses
// the host's timers, so fake timers do not hold it back.

const hostSetTimeout = globalThis.setTimeout.bind(globalThis);
const hostClearTimeout = globalThis.clearTimeout.bind(globalThis);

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

/** A document's timeline: its time is milliseconds since the time origin. */
export class DocumentTimeline extends AnimationTimeline {
  readonly #originTime: number;

  constructor(options: { originTime?: number } = {}) {
    super(() => performanceNow() - Number(options.originTime ?? 0));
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
      this.#keyframes = target.getKeyframes();
      return;
    }
    super(typeof options === "number" ? { duration: options } : (options ?? {}));
    this.#target = target;
    this.#keyframes = normalizeKeyframes(keyframes);
    if (typeof options === "object" && options?.composite !== undefined) {
      this.composite = String(options.composite);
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
    this.#pseudoElement = pseudoElement;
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
  /** In creation order while `ordered`. */
  set: Set<Animation>;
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
/** Advances when a tracked set, an animation's effect or an effect's target changes. */
let trackedVersion = 0;
let effectIds = 0;
let animationSequence = 0;

export class Animation extends EventTarget {
  id = "";
  onfinish: AnimationEventHandler = null;
  oncancel: AnimationEventHandler = null;
  onremove: AnimationEventHandler = null;
  #effect: AnimationEffect | null;
  #timeline: AnimationTimeline | null;
  #startTime: number | null = null;
  #holdTime: number | null = null;
  #playbackRate = 1;
  #pendingTask: "play" | "pause" | null = null;
  #ready = deferred();
  #finished = deferred();
  #finishTimer: ReturnType<typeof hostSetTimeout> | null = null;
  #replaceState: "active" | "removed" | "persisted" = "active";
  /** The document whose tracked set holds this animation, if any. */
  #trackedIn: object | null = null;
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
    return this.#finished.promise;
  }

  play(): void {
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
      this.#finishTimer = hostSetTimeout(
        () => {
          this.#finishTimer = null;
          this._timingChanged();
        },
        Math.max(0, Math.ceil(remaining))
      );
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
      if (this.#pendingTask !== task) {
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
    }, 0);
  }

  #settleReady(): void {
    if (!this.#ready.settled) {
      this.#ready.settled = true;
      this.#ready.resolve(this);
    }
  }

  #reachEnd(): void {
    if (this.#finished.settled) {
      return;
    }
    const finished = this.#finished;
    finished.settled = true;
    const currentTime = this.currentTime;
    const timelineTime = this.#timeline?.currentTime ?? null;
    // Resolve in a microtask and fire `finish` as a task, as the finish
    // notification steps do; a later seek away from the end cancels both.
    queueMicrotask(() => {
      if (this.#finished !== finished || this.playState !== "finished") {
        return;
      }
      finished.resolve(this);
      this.#queueEvent("finish", currentTime, timelineTime);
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
    const document = documentOf(this._target);
    if (this.#trackedIn === document) {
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
    tracked.set.add(this);
    this.#trackedIn = document;
    trackedVersion++;
  }

  /** @internal Removes this animation from its document's set. */
  _untrack(): void {
    this.#untrack();
  }

  #untrack(): void {
    const document = this.#trackedIn;
    if (document) {
      trackedAnimations.get(document)?.set.delete(this);
      this.#trackedIn = null;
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
  include: (target: AnimationTarget) => boolean
): Animation[] {
  const tracked = trackedAnimations.get(document);
  if (!tracked) {
    return [];
  }
  const result: Animation[] = [];
  for (const animation of orderedSet(tracked)) {
    const target = animation._target;
    if (!target || !target.isConnected) {
      continue;
    }
    if (!isRelevant(animation)) {
      animation._untrack();
      continue;
    }
    if (include(target)) {
      result.push(animation);
    }
  }
  return result;
}

/** A keyframe effect in effect on an element, as native-core applies it. */
export interface WebAnimationEffect {
  effect: KeyframeEffect;
  target: AnimationTarget;
  progress: number;
  before: boolean;
}

/**
 * The keyframe effects of `document`'s animations that are in effect on elements, in
 * composite order. Effects that target pseudo-elements are not applied.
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
    for (const animation of orderedSet(tracked)) {
      const effect = animation.effect;
      if (
        !(effect instanceof KeyframeEffect) ||
        effect.pseudoElement !== null ||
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

/** The tracked set in creation order, which is the composite order of script animations. */
function orderedSet(tracked: TrackedAnimations): Set<Animation> {
  if (!tracked.ordered) {
    const sorted = [...tracked.set].sort((a, b) => a._sequence - b._sequence);
    tracked.set = new Set(sorted);
    tracked.ordered = true;
    tracked.last = sorted.length > 0 ? sorted[sorted.length - 1]._sequence : 0;
  }
  return tracked.set;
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
