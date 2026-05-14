import type { DataTransfer } from "./platform.js";
import type { EventTarget, Touch } from "./events.js";
import type { HTMLElement, Window } from "./index.js";

export interface AddEventListenerOptions {
  capture?: boolean;
  once?: boolean;
  passive?: boolean;
}

export interface CustomEventInit<T = unknown> extends EventInit {
  detail?: T;
}

export interface EventInit {
  bubbles?: boolean;
  cancelable?: boolean;
  composed?: boolean;
}

export interface PopStateEventInit extends EventInit {
  state?: unknown;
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
}

export interface MouseEventInit extends EventModifierInit {
  button?: number;
  buttons?: number;
  clientX?: number;
  clientY?: number;
  screenX?: number;
  screenY?: number;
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

export interface KeyboardEventInit extends EventModifierInit {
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
