import type { DataTransfer, Storage } from "../platform/platform.js";
import type { EventTarget } from "./event.js";
import type { Touch } from "./ui-events.js";
import type { Blob } from "../platform/file.js";
import type { HTMLElement, Window } from "../index.js";

export interface AddEventListenerOptions {
  capture?: boolean;
  once?: boolean;
  passive?: boolean;
  signal?: AbortSignal;
}

export interface AnimationEventInit extends EventInit {
  animationName?: string;
  elapsedTime?: number;
  pseudoElement?: string;
}

export interface CloseEventInit extends EventInit {
  code?: number;
  reason?: string;
  wasClean?: boolean;
}

export interface BlobEventInit extends EventInit {
  data: Blob;
  timecode?: number;
}

export interface BeforeUnloadEventInit extends EventInit {
  returnValue?: string;
}

export interface CompositionEventInit extends UIEventInit {
  data?: string;
}

export interface CustomEventInit<T = unknown> extends EventInit {
  detail?: T;
}

export interface EventInit {
  bubbles?: boolean;
  cancelable?: boolean;
  composed?: boolean;
}

export interface ErrorEventInit extends EventInit {
  colno?: number;
  error?: unknown;
  filename?: string;
  lineno?: number;
  message?: string;
}

export interface HashChangeEventInit extends EventInit {
  newURL?: string;
  oldURL?: string;
}

export interface PageTransitionEventInit extends EventInit {
  persisted?: boolean;
}

export interface PopStateEventInit extends EventInit {
  state?: unknown;
}

export interface StorageEventInit extends EventInit {
  key?: string | null;
  newValue?: string | null;
  oldValue?: string | null;
  storageArea?: Storage | null;
  url?: string;
}

export interface MessageEventInit<T = unknown> extends EventInit {
  data?: T;
  lastEventId?: string;
  origin?: string;
  ports?: readonly unknown[];
  source?: Window | null;
}

export interface UIEventInit extends EventInit {
  detail?: number;
  view?: Window | null;
}

export interface EventModifierInit extends UIEventInit {
  altKey?: boolean;
  ctrlKey?: boolean;
  metaKey?: boolean;
  shiftKey?: boolean;
  modifierAltGraph?: boolean;
  modifierCapsLock?: boolean;
  modifierFn?: boolean;
  modifierFnLock?: boolean;
  modifierNumLock?: boolean;
  modifierScrollLock?: boolean;
  modifierSymbol?: boolean;
  modifierSymbolLock?: boolean;
}

export interface MouseEventInit extends EventModifierInit {
  button?: number;
  buttons?: number;
  clientX?: number;
  clientY?: number;
  movementX?: number;
  movementY?: number;
  relatedTarget?: EventTarget | null;
  screenX?: number;
  screenY?: number;
}

export interface DragEventInit extends MouseEventInit {
  dataTransfer?: DataTransfer | null;
}

export interface PointerEventInit extends MouseEventInit {
  height?: number;
  isPrimary?: boolean;
  pointerId?: number;
  pointerType?: string;
  pressure?: number;
  tangentialPressure?: number;
  tiltX?: number;
  tiltY?: number;
  twist?: number;
  width?: number;
}

export interface WheelEventInit extends MouseEventInit {
  deltaMode?: number;
  deltaX?: number;
  deltaY?: number;
  deltaZ?: number;
}

export interface KeyboardEventInit extends EventModifierInit {
  charCode?: number;
  code?: string;
  isComposing?: boolean;
  key?: string;
  keyCode?: number;
  location?: number;
  repeat?: boolean;
  which?: number;
}

export interface InputEventInit extends UIEventInit {
  data?: string | null;
  dataTransfer?: unknown | null;
  inputType?: string;
  isComposing?: boolean;
}

export interface BeforeInputEventInit extends InputEventInit {}

export interface FocusEventInit extends UIEventInit {
  relatedTarget?: EventTarget | null;
}

export interface ProgressEventInit extends EventInit {
  lengthComputable?: boolean;
  loaded?: number;
  total?: number;
}

export interface SubmitEventInit extends EventInit {
  submitter?: HTMLElement | null;
}

export interface ClipboardEventInit extends EventInit {
  clipboardData?: DataTransfer | null;
}

export interface TouchInit {
  clientX?: number;
  clientY?: number;
  force?: number;
  identifier: number;
  pageX?: number;
  pageY?: number;
  radiusX?: number;
  radiusY?: number;
  rotationAngle?: number;
  screenX?: number;
  screenY?: number;
  target: EventTarget;
}

export interface TouchEventInit extends EventModifierInit {
  changedTouches?: readonly Touch[];
  targetTouches?: readonly Touch[];
  touches?: readonly Touch[];
}

export interface TransitionEventInit extends EventInit {
  elapsedTime?: number;
  propertyName?: string;
  pseudoElement?: string;
}

export interface MutationEventInit extends EventInit {
  attrChange?: number;
  attrName?: string;
  newValue?: string;
  prevValue?: string;
  relatedNode?: EventTarget | null;
}

export interface TextEventInit extends UIEventInit {
  data?: string;
}

export interface TimeEventInit extends EventInit {
  detail?: number;
  view?: Window | null;
}

export interface TrackEventInit extends EventInit {
  track?: unknown | null;
}

export interface WebGLContextEventInit extends EventInit {
  statusMessage?: string;
}
