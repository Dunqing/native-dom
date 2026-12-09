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
  modifierState
} from "./event.js";
import type { EventTarget } from "./event.js";
import type { StaticRange } from "../range.js";
import { ILLEGAL_CONSTRUCTOR_SYMBOL } from "../internal-symbols.js";
import { TouchList } from "../window/window-members.js";

/** A finite double from an init member (undefined is 0); a non-finite one reads 0. */
function idlDouble(value: unknown): number {
  const number = Number(value ?? 0);
  return Number.isFinite(number) ? number : 0;
}

export class UIEvent extends Event {
  #detail: number;
  #view: Window | null;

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
    this.#detail = Number(options.detail ?? 0) | 0;
    this.#view = view;
  }

  get detail(): number {
    return this.#detail;
  }

  get view(): Window | null {
    return this.#view;
  }

  /**
   * The legacy which, on UIEvent.prototype as in Chromium, which ignores an init's which:
   * a mouse event's button plus one, a keyboard event's keyCode, else 0.
   */
  /** InputDeviceCapabilities of the device that fired it: none for a synthetic event. */
  get sourceCapabilities(): null {
    return null;
  }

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
    this.#view = view;
    this.#detail = Number(detail) | 0;
  }
}

export class CompositionEvent extends UIEvent {
  #data: string;

  constructor(type: string, init?: CompositionEventInit | null) {
    super(type, init);
    const options = init ?? ({} as CompositionEventInit);
    this.#data = String(options.data ?? "");
  }

  get data(): string {
    return this.#data;
  }

  initCompositionEvent(
    type: string,
    bubbles = false,
    cancelable = false,
    view: Window | null = null,
    data = ""
  ): void {
    requireArgument(arguments.length, "initCompositionEvent", "CompositionEvent");
    if (this._dispatching) {
      return;
    }
    this.initUIEvent(type, bubbles, cancelable, view, 0);
    this.#data = String(data);
  }
}

export class MouseEvent extends UIEvent {
  #altKey: boolean;
  #button: number;
  #buttons: number;
  #clientX: number;
  #clientY: number;
  #ctrlKey: boolean;
  #metaKey: boolean;
  #movementX: number;
  #movementY: number;
  // A prototype accessor over an internal slot, as in Chromium: dispatch retargets the
  // slot, so a test helper that shadows relatedTarget with an own getter keeps working.
  #relatedTarget: EventTarget | null;
  #screenX: number;
  #screenY: number;
  #shiftKey: boolean;

  constructor(type: string, init?: MouseEventInit | null) {
    super(type, init);
    const options = init ?? ({} as MouseEventInit);
    this.#altKey = Boolean(options.altKey);
    this.#relatedTarget = options.relatedTarget ?? null;
    this.#button = (Number(options.button ?? 0) << 16) >> 16;
    this.#buttons = Number(options.buttons ?? 0) & 0xffff;
    this.#clientX = idlDouble(options.clientX);
    this.#clientY = idlDouble(options.clientY);
    this.#ctrlKey = Boolean(options.ctrlKey);
    this.#metaKey = Boolean(options.metaKey);
    // WebIDL longs, as in Chromium: 1.7 is 1, NaN is 0 (Pointer Lock 2.0 makes them doubles).
    this.#movementX = (options.movementX as number) | 0;
    this.#movementY = (options.movementY as number) | 0;
    this.#screenX = idlDouble(options.screenX);
    this.#screenY = idlDouble(options.screenY);
    this.#shiftKey = Boolean(options.shiftKey);
    recordExtraModifiers(this, options as Record<string, unknown>);
  }

  get altKey(): boolean {
    return this.#altKey;
  }

  get button(): number {
    return this.#button;
  }

  get buttons(): number {
    return this.#buttons;
  }

  get clientX(): number {
    return this._fractionalCoordinates() ? this.#clientX : Math.trunc(this.#clientX);
  }

  get clientY(): number {
    return this._fractionalCoordinates() ? this.#clientY : Math.trunc(this.#clientY);
  }

  get ctrlKey(): boolean {
    return this.#ctrlKey;
  }

  get metaKey(): boolean {
    return this.#metaKey;
  }

  get movementX(): number {
    return this.#movementX;
  }

  get movementY(): number {
    return this.#movementY;
  }

  get screenX(): number {
    return this._fractionalCoordinates() ? this.#screenX : Math.trunc(this.#screenX);
  }

  get screenY(): number {
    return this._fractionalCoordinates() ? this.#screenY : Math.trunc(this.#screenY);
  }

  get shiftKey(): boolean {
    return this.#shiftKey;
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

  /**
   * Chromium keeps a pointer event's coordinates fractional and gives a mouse event's
   * whole: its clientX of 1.5 reads 1.
   */
  _fractionalCoordinates(): boolean {
    return false;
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
    this.#screenX = Math.trunc(idlDouble(screenX));
    this.#screenY = Math.trunc(idlDouble(screenY));
    this.#clientX = Math.trunc(idlDouble(clientX));
    this.#clientY = Math.trunc(idlDouble(clientY));
    this.#ctrlKey = Boolean(ctrlKey);
    this.#altKey = Boolean(altKey);
    this.#shiftKey = Boolean(shiftKey);
    this.#metaKey = Boolean(metaKey);
    this.#button = (Number(button) << 16) >> 16;
    this.#relatedTarget = relatedTarget;
  }

  get x(): number {
    return this.clientX;
  }

  // Chromium's legacy members: the page position (no layer offsets without layout), and the
  // element left and entered for mouseover and mouseout.
  get layerX(): number {
    return this.pageX;
  }

  get layerY(): number {
    return this.pageY;
  }

  // Legacy IE members, as Chromium computes them: mouseout and mouseleave move from the
  // target to the related target, every other type the other way; each is null unless it is a
  // node, and a PointerEvent has neither (Chromium's PointerEvent overrides both to return
  // null). React's enter/leave plugin reads toElement when a pointerout has no relatedTarget,
  // so a non-null value there stops onPointerLeave.
  get fromElement(): EventTarget | null {
    if (isPointerEvent(this)) return null;
    return nodeOrNull(
      isLeavingType(this._internalType) ? this._internalTarget : this.#relatedTarget
    );
  }

  get toElement(): EventTarget | null {
    if (isPointerEvent(this)) return null;
    return nodeOrNull(
      isLeavingType(this._internalType) ? this.#relatedTarget : this._internalTarget
    );
  }

  get y(): number {
    return this.clientY;
  }

  get pageX(): number {
    return this.clientX + (mouseEventViewRoot(this)?.scrollLeft ?? 0);
  }

  get pageY(): number {
    return this.clientY + (mouseEventViewRoot(this)?.scrollTop ?? 0);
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

function isLeavingType(type: string): boolean {
  return type === "mouseout" || type === "mouseleave";
}

function nodeOrNull(target: EventTarget | null): EventTarget | null {
  return typeof (target as { nodeType?: unknown } | null)?.nodeType === "number" ? target : null;
}

// Set by PointerEvent's static block: a brand check a page can't fake with the prototype.
let isPointerEvent: (event: MouseEvent) => boolean;

interface GeometryElement {
  getBoundingClientRect(): { left: number; top: number };
  clientLeft: number;
  clientTop: number;
  ownerDocument?: { defaultView?: Window | null } | null;
}

function mouseEventTargetElement(event: MouseEvent): GeometryElement | null {
  const target = event._internalTarget as unknown as Partial<GeometryElement> | null;
  return target && typeof target.getBoundingClientRect === "function"
    ? (target as GeometryElement)
    : null;
}

/**
 * The root element of the event's view, or of its target's window, whose scroll offsets are
 * the viewport's scroll position. Not the view's scrollX and scrollY: they are
 * [Replaceable], and a page assigning them doesn't scroll (Chromium).
 */
function mouseEventViewRoot(event: MouseEvent): { scrollLeft: number; scrollTop: number } | null {
  const view = event.view ?? mouseEventTargetElement(event)?.ownerDocument?.defaultView;
  return view?.document?.documentElement ?? null;
}

export class DragEvent extends MouseEvent {
  #dataTransfer: DataTransfer | null;

  constructor(type: string, init?: DragEventInit | null) {
    super(type, init);
    const options = init ?? ({} as DragEventInit);
    this.#dataTransfer = options.dataTransfer ?? null;
  }

  get dataTransfer(): DataTransfer | null {
    return this.#dataTransfer;
  }
}

export class WheelEvent extends MouseEvent {
  // Constants, defined on the constructor and the prototype below as in WebIDL.
  declare static readonly DOM_DELTA_PIXEL: 0;
  declare static readonly DOM_DELTA_LINE: 1;
  declare static readonly DOM_DELTA_PAGE: 2;
  declare readonly DOM_DELTA_PIXEL: 0;
  declare readonly DOM_DELTA_LINE: 1;
  declare readonly DOM_DELTA_PAGE: 2;

  #deltaMode: number;
  #deltaX: number;
  #deltaY: number;
  #deltaZ: number;

  constructor(type: string, init?: WheelEventInit | null) {
    super(type, init);
    const options = init ?? ({} as WheelEventInit);
    this.#deltaX = Number(options.deltaX ?? 0);
    this.#deltaY = Number(options.deltaY ?? 0);
    this.#deltaZ = Number(options.deltaZ ?? 0);
    this.#deltaMode = Number(options.deltaMode ?? 0) >>> 0;
  }

  get deltaMode(): number {
    return this.#deltaMode;
  }

  get deltaX(): number {
    return this.#deltaX;
  }

  get deltaY(): number {
    return this.#deltaY;
  }

  get deltaZ(): number {
    return this.#deltaZ;
  }

  // The legacy mousewheel deltas, as Chromium derives them: the opposite of the deltas.
  get wheelDeltaX(): number {
    return Math.trunc(-this.deltaX) | 0;
  }

  get wheelDeltaY(): number {
    return Math.trunc(-this.deltaY) | 0;
  }

  get wheelDelta(): number {
    return this.wheelDeltaY || this.wheelDeltaX;
  }
}

export class PointerEvent extends MouseEvent {
  static {
    isPointerEvent = (event) => #pointerId in event;
  }

  #height: number;
  #isPrimary: boolean;
  #pointerId: number;
  #pointerType: string;
  #pressure: number;
  #tangentialPressure: number;
  #tiltX: number;
  #tiltY: number;
  #twist: number;
  #width: number;

  constructor(type: string, init?: PointerEventInit | null) {
    super(type, init);
    const options = init ?? ({} as PointerEventInit);
    this.#height = Number(options.height ?? 1);
    this.#isPrimary = Boolean(options.isPrimary);
    this.#pointerId = Number(options.pointerId ?? 0) | 0;
    this.#pointerType = String(options.pointerType ?? "");
    this.#pressure = Math.fround(Number(options.pressure ?? 0));
    this.#tangentialPressure = Math.fround(Number(options.tangentialPressure ?? 0));
    this.#tiltX = Number(options.tiltX ?? 0) | 0;
    this.#tiltY = Number(options.tiltY ?? 0) | 0;
    this.#twist = Number(options.twist ?? 0) | 0;
    this.#width = Number(options.width ?? 1);
  }

  get height(): number {
    return this.#height;
  }

  get isPrimary(): boolean {
    return this.#isPrimary;
  }

  get pointerId(): number {
    return this.#pointerId;
  }

  get pointerType(): string {
    return this.#pointerType;
  }

  get pressure(): number {
    return this.#pressure;
  }

  get tangentialPressure(): number {
    return this.#tangentialPressure;
  }

  get tiltX(): number {
    return this.#tiltX;
  }

  get tiltY(): number {
    return this.#tiltY;
  }

  get twist(): number {
    return this.#twist;
  }

  get width(): number {
    return this.#width;
  }

  /** A synthetic event has no coalesced or predicted events, as in Chromium. */
  // Chromium's defaults for a pen held upright: the angles of a pointer with no tilt.
  get altitudeAngle(): number {
    return Math.PI / 2;
  }

  get azimuthAngle(): number {
    return 0;
  }

  get persistentDeviceId(): number {
    return 0;
  }

  override _fractionalCoordinates(): boolean {
    return true;
  }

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
  #altKey: boolean;
  #charCode: number;
  #code: string;
  #ctrlKey: boolean;
  #isComposing: boolean;
  #key: string;
  #keyCode: number;
  #location: number;
  #metaKey: boolean;
  #repeat: boolean;
  #shiftKey: boolean;

  constructor(type: string, init?: KeyboardEventInit | null) {
    super(type, init);
    const options = init ?? ({} as KeyboardEventInit);
    this.#altKey = Boolean(options.altKey);
    this.#charCode = Number(options.charCode ?? 0) >>> 0;
    this.#code = String(options.code ?? "");
    this.#ctrlKey = Boolean(options.ctrlKey);
    this.#isComposing = Boolean(options.isComposing);
    this.#key = String(options.key ?? "");
    this.#keyCode = Number(options.keyCode ?? 0) >>> 0;
    this.#location = Number(options.location ?? 0) >>> 0;
    this.#metaKey = Boolean(options.metaKey);
    this.#repeat = Boolean(options.repeat);
    this.#shiftKey = Boolean(options.shiftKey);
    recordExtraModifiers(this, options as Record<string, unknown>);
  }

  get altKey(): boolean {
    return this.#altKey;
  }

  get charCode(): number {
    return this.#charCode;
  }

  get code(): string {
    return this.#code;
  }

  get ctrlKey(): boolean {
    return this.#ctrlKey;
  }

  get isComposing(): boolean {
    return this.#isComposing;
  }

  get key(): string {
    return this.#key;
  }

  get keyCode(): number {
    return this.#keyCode;
  }

  get location(): number {
    return this.#location;
  }

  get metaKey(): boolean {
    return this.#metaKey;
  }

  get repeat(): boolean {
    return this.#repeat;
  }

  get shiftKey(): boolean {
    return this.#shiftKey;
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
    this.#key = String(key);
    this.#location = Number(location) >>> 0;
    this.#ctrlKey = Boolean(ctrlKey);
    this.#altKey = Boolean(altKey);
    this.#shiftKey = Boolean(shiftKey);
    this.#metaKey = Boolean(metaKey);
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

for (const [name, value] of [
  ["DOM_DELTA_PIXEL", 0],
  ["DOM_DELTA_LINE", 1],
  ["DOM_DELTA_PAGE", 2]
] as const) {
  Object.defineProperty(WheelEvent, name, { enumerable: true, value });
  Object.defineProperty(WheelEvent.prototype, name, { enumerable: true, value });
}

export class InputEvent extends UIEvent {
  #data: string | null;
  #dataTransfer: unknown | null;
  #inputType: string;
  #isComposing: boolean;

  constructor(type: string, init?: InputEventInit | null) {
    super(type, init);
    const options = init ?? ({} as InputEventInit);
    this.#data = options.data == null ? null : String(options.data);
    this.#dataTransfer = options.dataTransfer ?? null;
    this.#inputType = String(options.inputType ?? "");
    this.#isComposing = Boolean(options.isComposing);
  }

  get data(): string | null {
    return this.#data;
  }

  get dataTransfer(): unknown | null {
    return this.#dataTransfer;
  }

  get inputType(): string {
    return this.#inputType;
  }

  get isComposing(): boolean {
    return this.#isComposing;
  }

  /** A synthetic event targets no ranges, as in Chromium. */
  getTargetRanges(): StaticRange[] {
    return [];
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
  #lengthComputable: boolean;
  #loaded: number;
  #total: number;

  constructor(type: string, init?: ProgressEventInit | null) {
    super(type, init);
    const options = init ?? ({} as ProgressEventInit);
    this.#lengthComputable = Boolean(options.lengthComputable);
    this.#loaded = Number(options.loaded ?? 0);
    this.#total = Number(options.total ?? 0);
  }

  get lengthComputable(): boolean {
    return this.#lengthComputable;
  }

  get loaded(): number {
    return this.#loaded;
  }

  get total(): number {
    return this.#total;
  }
}

export class SubmitEvent extends Event {
  #submitter: HTMLElement | null;

  constructor(type: string, init?: SubmitEventInit | null) {
    super(type, init);
    const options = init ?? ({} as SubmitEventInit);
    this.#submitter = options.submitter ?? null;
  }

  get submitter(): HTMLElement | null {
    return this.#submitter;
  }
}

export interface FormDataEventInit extends EventInit {
  formData: FormData;
}

/** The event a form fires while it constructs its entry list, with the FormData being built. */
export class FormDataEvent extends Event {
  #formData: FormData;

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
    this.#formData = formData;
  }

  get formData(): FormData {
    return this.#formData;
  }
}

export class ClipboardEvent extends Event {
  #clipboardData: DataTransfer | null;

  constructor(type: string, init?: ClipboardEventInit | null) {
    super(type, init);
    const options = init ?? ({} as ClipboardEventInit);
    this.#clipboardData = options.clipboardData ?? null;
  }

  get clipboardData(): DataTransfer | null {
    return this.#clipboardData;
  }
}

export class MutationEvent extends Event {
  static readonly MODIFICATION = 1;
  static readonly ADDITION = 2;
  static readonly REMOVAL = 3;

  readonly MODIFICATION = MutationEvent.MODIFICATION;
  readonly ADDITION = MutationEvent.ADDITION;
  readonly REMOVAL = MutationEvent.REMOVAL;

  #attrChange: number;
  #attrName: string;
  #newValue: string;
  #prevValue: string;
  #relatedNode: EventTarget | null;

  constructor(type: string, init?: MutationEventInit | null) {
    super(type, init);
    const options = init ?? ({} as MutationEventInit);
    this.#relatedNode = options.relatedNode ?? null;
    this.#prevValue = String(options.prevValue ?? "");
    this.#newValue = String(options.newValue ?? "");
    this.#attrName = String(options.attrName ?? "");
    this.#attrChange = Number(options.attrChange ?? 0) & 0xffff;
  }

  get attrChange(): number {
    return this.#attrChange;
  }

  get attrName(): string {
    return this.#attrName;
  }

  get newValue(): string {
    return this.#newValue;
  }

  get prevValue(): string {
    return this.#prevValue;
  }

  get relatedNode(): EventTarget | null {
    return this.#relatedNode;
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
    this.#relatedNode = relatedNode;
    this.#prevValue = String(prevValue);
    this.#newValue = String(newValue);
    this.#attrName = String(attrName);
    this.#attrChange = Number(attrChange);
  }
}

export class TextEvent extends UIEvent {
  #data: string;

  constructor(type: string, init?: TextEventInit | null) {
    super(type, init);
    const options = init ?? ({} as TextEventInit);
    this.#data = String(options.data ?? "");
  }

  get data(): string {
    return this.#data;
  }

  initTextEvent(
    type: string,
    bubbles = false,
    cancelable = false,
    view: Window | null = null,
    data = ""
  ): void {
    this.initUIEvent(type, bubbles, cancelable, view, 0);
    this.#data = String(data);
  }
}

export class TimeEvent extends Event {
  #detail: number;
  #view: Window | null;

  constructor(type: string, init?: TimeEventInit | null) {
    super(type, init);
    const options = init ?? ({} as TimeEventInit);
    this.#view = options.view ?? null;
    this.#detail = Number(options.detail ?? 0) | 0;
  }

  get detail(): number {
    return this.#detail;
  }

  get view(): Window | null {
    return this.#view;
  }

  initTimeEvent(type: string, view: Window | null = null, detail = 0): void {
    this.initEvent(type, false, false);
    this.#view = view;
    this.#detail = Number(detail);
  }
}

export class TrackEvent extends Event {
  #track: unknown | null;

  constructor(type: string, init?: TrackEventInit | null) {
    super(type, init);
    const options = init ?? ({} as TrackEventInit);
    this.#track = options.track ?? null;
  }

  get track(): unknown | null {
    return this.#track;
  }
}

export class WebGLContextEvent extends Event {
  #statusMessage: string;

  constructor(type: string, init?: WebGLContextEventInit | null) {
    super(type, init);
    const options = init ?? ({} as WebGLContextEventInit);
    this.#statusMessage = String(options.statusMessage ?? "");
  }

  get statusMessage(): string {
    return this.#statusMessage;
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
  #altKey: boolean;
  #changedTouches: TouchList<Touch>;
  #ctrlKey: boolean;
  #metaKey: boolean;
  #shiftKey: boolean;
  #targetTouches: TouchList<Touch>;
  #touches: TouchList<Touch>;

  constructor(type: string, init?: TouchEventInit | null) {
    super(type, init);
    const options = init ?? ({} as TouchEventInit);
    this.#altKey = Boolean(options.altKey);
    this.#changedTouches = new TouchList(ILLEGAL_CONSTRUCTOR_SYMBOL, options.changedTouches ?? []);
    this.#ctrlKey = Boolean(options.ctrlKey);
    this.#metaKey = Boolean(options.metaKey);
    this.#shiftKey = Boolean(options.shiftKey);
    this.#targetTouches = new TouchList(ILLEGAL_CONSTRUCTOR_SYMBOL, options.targetTouches ?? []);
    this.#touches = new TouchList(ILLEGAL_CONSTRUCTOR_SYMBOL, options.touches ?? []);
    recordExtraModifiers(this, options as Record<string, unknown>);
  }

  get altKey(): boolean {
    return this.#altKey;
  }

  get changedTouches(): TouchList<Touch> {
    return this.#changedTouches;
  }

  get ctrlKey(): boolean {
    return this.#ctrlKey;
  }

  get metaKey(): boolean {
    return this.#metaKey;
  }

  get shiftKey(): boolean {
    return this.#shiftKey;
  }

  get targetTouches(): TouchList<Touch> {
    return this.#targetTouches;
  }

  get touches(): TouchList<Touch> {
    return this.#touches;
  }

  getModifierState(keyArg: string): boolean {
    requireModifierKey(arguments.length, "TouchEvent");
    return modifierState(this, String(keyArg));
  }
}
