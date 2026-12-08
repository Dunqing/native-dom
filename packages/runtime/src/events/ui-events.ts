import { FormData } from "../platform/form-data.js";
import type { DataTransfer } from "../platform/platform.js";
import type { HTMLElement, Window } from "../index.js";
import type {
  BeforeInputEventInit,
  ClipboardEventInit,
  CompositionEventInit,
  DragEventInit,
  EventInit,
  FocusEventInit,
  InputEventInit,
  KeyboardEventInit,
  MouseEventInit,
  MutationEventInit,
  PointerEventInit,
  ProgressEventInit,
  SubmitEventInit,
  TextEventInit,
  TimeEventInit,
  TouchEventInit,
  TouchInit,
  TrackEventInit,
  UIEventInit,
  WebGLContextEventInit,
  WheelEventInit
} from "./event-init.js";
import {
  Event,
  requireArgument,
  recordExtraModifiers,
  requireModifierKey,
  modifierState,
  defineReadonlyValue
} from "./event.js";
import type { Mutable, EventTarget } from "./event.js";
import { ILLEGAL_CONSTRUCTOR_SYMBOL } from "../internal-symbols.js";
import { TouchList } from "../window/window-members.js";

export class UIEvent extends Event {
  readonly detail: number;
  readonly view: Window | null;

  constructor(type: string, init?: UIEventInit | null) {
    super(type, init);
    const options = init ?? ({} as UIEventInit);
    const view = options.view ?? null;
    if (
      view !== null &&
      (typeof view !== "object" || (view as { window?: unknown }).window !== view)
    ) {
      throw new TypeError(
        `Failed to construct '${new.target.name}': Failed to read the 'view' property from 'UIEventInit': The provided value is not of type 'Window'.`
      );
    }
    this.detail = options.detail ?? 0;
    this.view = view;
  }

  /**
   * The legacy which, on UIEvent.prototype as in Chromium, which ignores an init's which:
   * a mouse event's button plus one, a keyboard event's keyCode, else 0.
   */
  get which(): number {
    if (this instanceof MouseEvent) {
      return Math.max(0, this.button + 1);
    }
    return this instanceof KeyboardEvent ? this.keyCode : 0;
  }

  initUIEvent(
    type: string,
    bubbles = false,
    cancelable = false,
    view: Window | null = null,
    detail = 0
  ): void {
    requireArgument(arguments.length, "initUIEvent", "UIEvent");
    if (this._dispatching) {
      return;
    }
    this.initEvent(type, bubbles, cancelable);
    const self = this as Mutable<UIEvent>;
    self.view = view;
    self.detail = Number(detail) | 0;
  }
}

export class CompositionEvent extends UIEvent {
  readonly data: string;

  constructor(type: string, init?: CompositionEventInit | null) {
    super(type, init);
    const options = init ?? ({} as CompositionEventInit);
    this.data = options.data ?? "";
  }
}

export class MouseEvent extends UIEvent {
  readonly altKey: boolean;
  readonly button: number;
  readonly buttons: number;
  readonly clientX: number;
  readonly clientY: number;
  readonly ctrlKey: boolean;
  readonly metaKey: boolean;
  readonly movementX: number;
  readonly movementY: number;
  // A prototype accessor over an internal slot, as in Chromium: dispatch retargets the
  // slot, so a test helper that shadows relatedTarget with an own getter keeps working.
  #relatedTarget: EventTarget | null;
  readonly screenX: number;
  readonly screenY: number;
  readonly shiftKey: boolean;

  constructor(type: string, init?: MouseEventInit | null) {
    super(type, init);
    const options = init ?? ({} as MouseEventInit);
    this.altKey = options.altKey ?? false;
    this.#relatedTarget = options.relatedTarget ?? null;
    this.button = options.button ?? 0;
    this.buttons = options.buttons ?? 0;
    this.clientX = options.clientX ?? 0;
    this.clientY = options.clientY ?? 0;
    this.ctrlKey = options.ctrlKey ?? false;
    this.metaKey = options.metaKey ?? false;
    // WebIDL longs, as in Chromium: 1.7 is 1, NaN is 0 (Pointer Lock 2.0 makes them doubles).
    this.movementX = (options.movementX as number) | 0;
    this.movementY = (options.movementY as number) | 0;
    this.screenX = options.screenX ?? 0;
    this.screenY = options.screenY ?? 0;
    this.shiftKey = options.shiftKey ?? false;
    recordExtraModifiers(this, options as Record<string, unknown>);
  }

  get relatedTarget(): EventTarget | null {
    return this.#relatedTarget;
  }

  override _relatedTargetForDispatch(): EventTarget | null {
    return this.#relatedTarget;
  }

  override _setRelatedTargetForDispatch(relatedTarget: EventTarget | null): void {
    this.#relatedTarget = relatedTarget;
  }

  getModifierState(keyArg: string): boolean {
    requireModifierKey(arguments.length, "MouseEvent");
    return modifierState(this, String(keyArg));
  }

  initMouseEvent(
    type: string,
    bubbles = false,
    cancelable = false,
    view: Window | null = null,
    detail = 0,
    screenX = 0,
    screenY = 0,
    clientX = 0,
    clientY = 0,
    ctrlKey = false,
    altKey = false,
    shiftKey = false,
    metaKey = false,
    button = 0,
    relatedTarget: EventTarget | null = null
  ): void {
    requireArgument(arguments.length, "initMouseEvent", "MouseEvent");
    if (this._dispatching) {
      return;
    }
    this.initUIEvent(type, bubbles, cancelable, view, detail);
    const self = this as Mutable<MouseEvent>;
    self.screenX = Number(screenX) | 0;
    self.screenY = Number(screenY) | 0;
    self.clientX = Number(clientX) | 0;
    self.clientY = Number(clientY) | 0;
    self.ctrlKey = Boolean(ctrlKey);
    self.altKey = Boolean(altKey);
    self.shiftKey = Boolean(shiftKey);
    self.metaKey = Boolean(metaKey);
    self.button = (Number(button) << 16) >> 16;
    this.#relatedTarget = relatedTarget;
  }

  get x(): number {
    return this.clientX;
  }

  get y(): number {
    return this.clientY;
  }

  get pageX(): number {
    return this.clientX + (mouseEventView(this)?.scrollX ?? 0);
  }

  get pageY(): number {
    return this.clientY + (mouseEventView(this)?.scrollY ?? 0);
  }

  /** The offset from the target's padding edge, as Chromium computes it. */
  get offsetX(): number {
    const target = mouseEventTargetElement(this);
    if (!target) {
      return this.clientX;
    }
    return this.clientX - target.getBoundingClientRect().left - target.clientLeft;
  }

  get offsetY(): number {
    const target = mouseEventTargetElement(this);
    if (!target) {
      return this.clientY;
    }
    return this.clientY - target.getBoundingClientRect().top - target.clientTop;
  }
}

interface GeometryElement {
  getBoundingClientRect(): { left: number; top: number };
  clientLeft: number;
  clientTop: number;
  ownerDocument?: { defaultView?: { scrollX: number; scrollY: number } | null } | null;
}

function mouseEventTargetElement(event: MouseEvent): GeometryElement | null {
  const target = event._internalTarget as unknown as Partial<GeometryElement> | null;
  return target && typeof target.getBoundingClientRect === "function"
    ? (target as GeometryElement)
    : null;
}

function mouseEventView(event: MouseEvent): { scrollX: number; scrollY: number } | null {
  const view = (event as unknown as { view?: { scrollX?: unknown } | null }).view;
  if (view && typeof view.scrollX === "number") {
    return view as { scrollX: number; scrollY: number };
  }
  return mouseEventTargetElement(event)?.ownerDocument?.defaultView ?? null;
}

export class DragEvent extends MouseEvent {
  readonly dataTransfer: DataTransfer | null;

  constructor(type: string, init?: DragEventInit | null) {
    super(type, init);
    const options = init ?? ({} as DragEventInit);
    this.dataTransfer = options.dataTransfer ?? null;
  }
}

export class WheelEvent extends MouseEvent {
  static readonly DOM_DELTA_PIXEL = 0;
  static readonly DOM_DELTA_LINE = 1;
  static readonly DOM_DELTA_PAGE = 2;

  readonly DOM_DELTA_PIXEL = WheelEvent.DOM_DELTA_PIXEL;
  readonly DOM_DELTA_LINE = WheelEvent.DOM_DELTA_LINE;
  readonly DOM_DELTA_PAGE = WheelEvent.DOM_DELTA_PAGE;

  readonly deltaMode: number;
  readonly deltaX: number;
  readonly deltaY: number;
  readonly deltaZ: number;

  constructor(type: string, init?: WheelEventInit | null) {
    super(type, init);
    const options = init ?? ({} as WheelEventInit);
    this.deltaX = options.deltaX ?? 0;
    this.deltaY = options.deltaY ?? 0;
    this.deltaZ = options.deltaZ ?? 0;
    this.deltaMode = options.deltaMode ?? WheelEvent.DOM_DELTA_PIXEL;
  }
}

export class PointerEvent extends MouseEvent {
  readonly height: number;
  readonly isPrimary: boolean;
  readonly pointerId: number;
  readonly pointerType: string;
  readonly pressure: number;
  readonly tangentialPressure: number;
  readonly tiltX: number;
  readonly tiltY: number;
  readonly twist: number;
  readonly width: number;

  constructor(type: string, init?: PointerEventInit | null) {
    super(type, init);
    const options = init ?? ({} as PointerEventInit);
    this.height = options.height ?? 1;
    this.isPrimary = options.isPrimary ?? false;
    this.pointerId = options.pointerId ?? 0;
    this.pointerType = options.pointerType ?? "";
    this.pressure = options.pressure ?? 0;
    this.tangentialPressure = options.tangentialPressure ?? 0;
    this.tiltX = options.tiltX ?? 0;
    this.tiltY = options.tiltY ?? 0;
    this.twist = options.twist ?? 0;
    this.width = options.width ?? 1;
  }

  /** A synthetic event has no coalesced or predicted events, as in Chromium. */
  getCoalescedEvents(): PointerEvent[] {
    return [];
  }

  getPredictedEvents(): PointerEvent[] {
    return [];
  }
}

export class KeyboardEvent extends UIEvent {
  declare static readonly DOM_KEY_LOCATION_STANDARD: 0;
  declare static readonly DOM_KEY_LOCATION_LEFT: 1;
  declare static readonly DOM_KEY_LOCATION_RIGHT: 2;
  declare static readonly DOM_KEY_LOCATION_NUMPAD: 3;
  readonly altKey: boolean;
  readonly charCode: number;
  readonly code: string;
  readonly ctrlKey: boolean;
  readonly isComposing: boolean;
  readonly key: string;
  readonly keyCode: number;
  readonly location: number;
  readonly metaKey: boolean;
  readonly repeat: boolean;
  readonly shiftKey: boolean;

  constructor(type: string, init?: KeyboardEventInit | null) {
    super(type, init);
    const options = init ?? ({} as KeyboardEventInit);
    this.altKey = options.altKey ?? false;
    this.charCode = options.charCode ?? 0;
    this.code = options.code ?? "";
    this.ctrlKey = options.ctrlKey ?? false;
    this.isComposing = options.isComposing ?? false;
    this.key = options.key ?? "";
    this.keyCode = options.keyCode ?? 0;
    this.location = options.location ?? 0;
    this.metaKey = options.metaKey ?? false;
    this.repeat = options.repeat ?? false;
    this.shiftKey = options.shiftKey ?? false;
    recordExtraModifiers(this, options as Record<string, unknown>);
  }

  initKeyboardEvent(
    type: string,
    bubbles = false,
    cancelable = false,
    view: Window | null = null,
    key = "",
    location = 0,
    ctrlKey = false,
    altKey = false,
    shiftKey = false,
    metaKey = false
  ): void {
    requireArgument(arguments.length, "initKeyboardEvent", "KeyboardEvent");
    if (this._dispatching) {
      return;
    }
    this.initUIEvent(type, bubbles, cancelable, view, 0);
    const self = this as Mutable<KeyboardEvent>;
    self.key = String(key);
    self.location = Number(location) >>> 0;
    self.ctrlKey = Boolean(ctrlKey);
    self.altKey = Boolean(altKey);
    self.shiftKey = Boolean(shiftKey);
    self.metaKey = Boolean(metaKey);
  }

  getModifierState(keyArg: string): boolean {
    requireModifierKey(arguments.length, "KeyboardEvent");
    return modifierState(this, String(keyArg));
  }
}

// The location constants, on the constructor and the prototype as in WebIDL.
for (const [name, value] of [
  ["DOM_KEY_LOCATION_STANDARD", 0],
  ["DOM_KEY_LOCATION_LEFT", 1],
  ["DOM_KEY_LOCATION_RIGHT", 2],
  ["DOM_KEY_LOCATION_NUMPAD", 3]
] as const) {
  Object.defineProperty(KeyboardEvent, name, { enumerable: true, value });
  Object.defineProperty(KeyboardEvent.prototype, name, { enumerable: true, value });
}

export class InputEvent extends UIEvent {
  readonly data: string | null;
  readonly dataTransfer: unknown | null;
  readonly inputType: string;
  readonly isComposing: boolean;

  constructor(type: string, init?: InputEventInit | null) {
    super(type, init);
    const options = init ?? ({} as InputEventInit);
    this.data = options.data ?? null;
    this.dataTransfer = options.dataTransfer ?? null;
    this.inputType = options.inputType ?? "";
    this.isComposing = options.isComposing ?? false;
  }
}

export class BeforeInputEvent extends InputEvent {
  constructor(type: string, init?: BeforeInputEventInit | null) {
    super(type, init);
  }
}

export class FocusEvent extends UIEvent {
  // A prototype accessor over an internal slot, as on MouseEvent.
  #relatedTarget: EventTarget | null;

  constructor(type: string, init?: FocusEventInit | null) {
    super(type, init);
    const options = init ?? ({} as FocusEventInit);
    this.#relatedTarget = options.relatedTarget ?? null;
  }

  get relatedTarget(): EventTarget | null {
    return this.#relatedTarget;
  }

  override _relatedTargetForDispatch(): EventTarget | null {
    return this.#relatedTarget;
  }

  override _setRelatedTargetForDispatch(relatedTarget: EventTarget | null): void {
    this.#relatedTarget = relatedTarget;
  }
}

export class ProgressEvent extends Event {
  readonly lengthComputable: boolean;
  readonly loaded: number;
  readonly total: number;

  constructor(type: string, init?: ProgressEventInit | null) {
    super(type, init);
    const options = init ?? ({} as ProgressEventInit);
    this.lengthComputable = options.lengthComputable ?? false;
    this.loaded = options.loaded ?? 0;
    this.total = options.total ?? 0;
  }
}

export class SubmitEvent extends Event {
  readonly submitter: HTMLElement | null;

  constructor(type: string, init?: SubmitEventInit | null) {
    super(type, init);
    const options = init ?? ({} as SubmitEventInit);
    this.submitter = options.submitter ?? null;
  }
}

export interface FormDataEventInit extends EventInit {
  formData: FormData;
}

/** The event a form fires while it constructs its entry list, with the FormData being built. */
export class FormDataEvent extends Event {
  readonly formData: FormData;

  constructor(type: string, init: FormDataEventInit) {
    if (arguments.length < 2) {
      throw new TypeError(
        `Failed to construct 'FormDataEvent': 2 arguments required, but only ${arguments.length} present.`
      );
    }
    const formData = init?.formData;
    if (formData === undefined || formData === null) {
      throw new TypeError(
        "Failed to construct 'FormDataEvent': Failed to read the 'formData' property from 'FormDataEventInit': Required member is undefined."
      );
    }
    if (!(formData instanceof FormData)) {
      throw new TypeError(
        "Failed to construct 'FormDataEvent': Failed to read the 'formData' property from 'FormDataEventInit': Failed to convert value to 'FormData'."
      );
    }
    super(type, init);
    this.formData = formData;
  }
}

export class ClipboardEvent extends Event {
  readonly clipboardData: DataTransfer | null;

  constructor(type: string, init?: ClipboardEventInit | null) {
    super(type, init);
    const options = init ?? ({} as ClipboardEventInit);
    this.clipboardData = options.clipboardData ?? null;
  }
}

export class MutationEvent extends Event {
  static readonly MODIFICATION = 1;
  static readonly ADDITION = 2;
  static readonly REMOVAL = 3;

  readonly MODIFICATION = MutationEvent.MODIFICATION;
  readonly ADDITION = MutationEvent.ADDITION;
  readonly REMOVAL = MutationEvent.REMOVAL;

  readonly attrChange: number;
  readonly attrName: string;
  readonly newValue: string;
  readonly prevValue: string;
  readonly relatedNode: EventTarget | null;

  constructor(type: string, init?: MutationEventInit | null) {
    super(type, init);
    const options = init ?? ({} as MutationEventInit);
    this.relatedNode = options.relatedNode ?? null;
    this.prevValue = options.prevValue ?? "";
    this.newValue = options.newValue ?? "";
    this.attrName = options.attrName ?? "";
    this.attrChange = options.attrChange ?? 0;
  }

  initMutationEvent(
    type: string,
    bubbles = false,
    cancelable = false,
    relatedNode: EventTarget | null = null,
    prevValue = "",
    newValue = "",
    attrName = "",
    attrChange = 0
  ): void {
    this.initEvent(type, bubbles, cancelable);
    defineReadonlyValue(this, "relatedNode", relatedNode);
    defineReadonlyValue(this, "prevValue", String(prevValue));
    defineReadonlyValue(this, "newValue", String(newValue));
    defineReadonlyValue(this, "attrName", String(attrName));
    defineReadonlyValue(this, "attrChange", Number(attrChange));
  }
}

export class TextEvent extends UIEvent {
  readonly data: string;

  constructor(type: string, init?: TextEventInit | null) {
    super(type, init);
    const options = init ?? ({} as TextEventInit);
    this.data = options.data ?? "";
  }

  initTextEvent(
    type: string,
    bubbles = false,
    cancelable = false,
    view: Window | null = null,
    data = ""
  ): void {
    this.initEvent(type, bubbles, cancelable);
    defineReadonlyValue(this, "view", view);
    defineReadonlyValue(this, "data", String(data));
  }
}

export class TimeEvent extends Event {
  readonly detail: number;
  readonly view: Window | null;

  constructor(type: string, init?: TimeEventInit | null) {
    super(type, init);
    const options = init ?? ({} as TimeEventInit);
    this.view = options.view ?? null;
    this.detail = options.detail ?? 0;
  }

  initTimeEvent(type: string, view: Window | null = null, detail = 0): void {
    this.initEvent(type, false, false);
    defineReadonlyValue(this, "view", view);
    defineReadonlyValue(this, "detail", Number(detail));
  }
}

export class TrackEvent extends Event {
  readonly track: unknown | null;

  constructor(type: string, init?: TrackEventInit | null) {
    super(type, init);
    const options = init ?? ({} as TrackEventInit);
    this.track = options.track ?? null;
  }
}

export class WebGLContextEvent extends Event {
  readonly statusMessage: string;

  constructor(type: string, init?: WebGLContextEventInit | null) {
    super(type, init);
    const options = init ?? ({} as WebGLContextEventInit);
    this.statusMessage = options.statusMessage ?? "";
  }
}

export class Touch {
  readonly clientX: number;
  readonly clientY: number;
  readonly force: number;
  readonly identifier: number;
  readonly pageX: number;
  readonly pageY: number;
  readonly radiusX: number;
  readonly radiusY: number;
  readonly rotationAngle: number;
  readonly screenX: number;
  readonly screenY: number;
  readonly target: EventTarget;

  constructor(init: TouchInit) {
    this.clientX = init.clientX ?? 0;
    this.clientY = init.clientY ?? 0;
    this.force = init.force ?? 0;
    this.identifier = init.identifier;
    this.pageX = init.pageX ?? 0;
    this.pageY = init.pageY ?? 0;
    this.radiusX = init.radiusX ?? 0;
    this.radiusY = init.radiusY ?? 0;
    this.rotationAngle = init.rotationAngle ?? 0;
    this.screenX = init.screenX ?? 0;
    this.screenY = init.screenY ?? 0;
    this.target = init.target;
  }
}

export class TouchEvent extends UIEvent {
  readonly altKey: boolean;
  readonly changedTouches: TouchList<Touch>;
  readonly ctrlKey: boolean;
  readonly metaKey: boolean;
  readonly shiftKey: boolean;
  readonly targetTouches: TouchList<Touch>;
  readonly touches: TouchList<Touch>;

  constructor(type: string, init?: TouchEventInit | null) {
    super(type, init);
    const options = init ?? ({} as TouchEventInit);
    this.altKey = options.altKey ?? false;
    this.changedTouches = new TouchList(ILLEGAL_CONSTRUCTOR_SYMBOL, options.changedTouches ?? []);
    this.ctrlKey = options.ctrlKey ?? false;
    this.metaKey = options.metaKey ?? false;
    this.shiftKey = options.shiftKey ?? false;
    this.targetTouches = new TouchList(ILLEGAL_CONSTRUCTOR_SYMBOL, options.targetTouches ?? []);
    this.touches = new TouchList(ILLEGAL_CONSTRUCTOR_SYMBOL, options.touches ?? []);
    recordExtraModifiers(this, options as Record<string, unknown>);
  }

  getModifierState(keyArg: string): boolean {
    requireModifierKey(arguments.length, "TouchEvent");
    return modifierState(this, String(keyArg));
  }
}
