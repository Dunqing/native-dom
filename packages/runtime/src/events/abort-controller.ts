import {
  calledFromNode,
  Event,
  EventTarget,
  eventTargetDispatchEvent,
  releaseForeignEventTarget,
  trustedEvent
} from "./event.js";

// Keep Node's signal and its internal slots for fetch, AbortSignal.any and Node APIs.
// Only signals created by the window's controllers get the DOM listener methods.
// In particular, never change the host's shared AbortSignal prototype.
const hostSignal = globalThis.AbortSignal.prototype;
const dom = EventTarget.prototype;

class ControllerSignal extends globalThis.AbortSignal {
  override dispatchEvent(event: globalThis.Event | Event): boolean {
    if (event instanceof Event) {
      return eventTargetDispatchEvent.call(this as unknown as EventTarget, event);
    }
    return super.dispatchEvent(event);
  }

  override addEventListener(
    type: string,
    listener: EventListenerOrEventListenerObject,
    options?: boolean | AddEventListenerOptions
  ): void {
    // Node's addAbortListener (including undici's Request followers) subscribes
    // to cancellation itself. A script dispatching "abort" must not cancel it.
    if (type === "abort" && calledFromNode(ControllerSignal.prototype.addEventListener)) {
      super.addEventListener(type, listener, options);
      return;
    }
    Reflect.apply(dom.addEventListener, this, [type, listener, options]);
  }

  override removeEventListener(
    type: string,
    listener: EventListenerOrEventListenerObject,
    options?: boolean | EventListenerOptions
  ): void {
    Reflect.apply(dom.removeEventListener, this, [type, listener, options]);
    if (type === "abort") super.removeEventListener(type, listener, options);
  }
}

Object.defineProperties(ControllerSignal.prototype, {
  _invoke: { value: dom._invoke },
  onabort: Object.getOwnPropertyDescriptor(dom, "onabort")!,
  constructor: { value: globalThis.AbortSignal, configurable: true, writable: true }
});

// Undici can keep the source signal in a finalization cell after the VM is gone.
// The listener table and prototype both belong to the VM.
export function releaseControllerSignal(signal: AbortSignal): void {
  if (signal instanceof ControllerSignal) {
    releaseForeignEventTarget(signal);
    Object.setPrototypeOf(signal, hostSignal);
  }
}

export class AbortController extends globalThis.AbortController {
  override get signal(): ControllerSignal {
    const signal = super.signal;
    if (Object.getPrototypeOf(signal) === hostSignal) {
      Object.setPrototypeOf(signal, ControllerSignal.prototype);
    }
    return signal as ControllerSignal;
  }

  override abort(reason?: unknown): void {
    const signal = super.signal;
    if (signal.aborted) return;
    super.abort(reason);
    if (signal instanceof ControllerSignal) {
      eventTargetDispatchEvent.call(
        signal as unknown as EventTarget,
        trustedEvent(new Event("abort"))
      );
    }
  }
}
