import {
  Event,
  EventTarget,
  calledFromNode,
  eventTargetDispatchEvent,
  releaseBackedEventTarget,
  trustedEvent,
  windowEventTargets
} from "./event.js";

const host = globalThis.AbortSignal.prototype;
const dom = EventTarget.prototype;
const HostEvent = globalThis.Event;

function fireAbort(this: AbortSignal): void {
  eventTargetDispatchEvent.call(this as unknown as EventTarget, trustedEvent(new Event("abort")));
}

function addEventListener(
  this: AbortSignal,
  type: string,
  listener: EventListenerOrEventListenerObject,
  options?: boolean | AddEventListenerOptions
): void {
  // Node's addAbortListener (including undici's Request followers) subscribes
  // to cancellation itself. Script dispatch must never invoke those steps.
  if (
    type === "abort" &&
    calledFromNode(addEventListener, "node:", this.addEventListener !== addEventListener)
  ) {
    host.addEventListener.call(this, type, listener, options);
    return;
  }
  Reflect.apply(dom.addEventListener, this, [type, listener, options]);
}

function removeEventListener(
  this: AbortSignal,
  type: string,
  listener: EventListenerOrEventListenerObject,
  options?: boolean | EventListenerOptions
): void {
  Reflect.apply(dom.removeEventListener, this, [type, listener, options]);
  if (type === "abort") host.removeEventListener.call(this, type, listener, options);
}

function dispatchEvent(this: AbortSignal, event: globalThis.Event | Event): boolean {
  const target = this as unknown as EventTarget;
  if (event instanceof HostEvent) {
    if (event.isTrusted && this.aborted && event.type === "abort") {
      return host.dispatchEvent.call(this, event);
    }
    // A Node event has no DOM dispatch slots. Dispatch a window event with
    // the same flags and propagate cancellation back to the caller.
    const synthetic = new Event(event.type, event);
    if (event.defaultPrevented) synthetic.preventDefault();
    if (!eventTargetDispatchEvent.call(target, synthetic)) event.preventDefault();
    return !event.defaultPrevented;
  }
  return eventTargetDispatchEvent.call(target, event);
}

const descriptors: PropertyDescriptorMap = {
  _invoke: { configurable: true, value: dom._invoke },
  addEventListener: { configurable: true, writable: true, value: addEventListener },
  removeEventListener: { configurable: true, writable: true, value: removeEventListener },
  dispatchEvent: { configurable: true, writable: true, value: dispatchEvent },
  onabort: Object.getOwnPropertyDescriptor(dom, "onabort")!
};

// Undici can keep the source signal in a finalization cell after VM teardown.
// Configurable methods can be removed even after preventExtensions().
export function releaseControllerSignal(signal: AbortSignal): void {
  const target = signal as unknown as EventTarget;
  if (windowEventTargets.has(target)) {
    releaseBackedEventTarget(target);
    for (const name in descriptors) Reflect.deleteProperty(signal, name);
  }
}

interface ControllerSignal extends AbortSignal {
  dispatchEvent(event: globalThis.Event | Event): boolean;
}

export class AbortController extends globalThis.AbortController {
  override get signal(): ControllerSignal {
    const signal = super.signal;
    const target = signal as unknown as EventTarget;
    if (!windowEventTargets.has(target)) {
      Object.defineProperties(signal, descriptors);
      windowEventTargets.set(target, new EventTarget());
    }
    return signal;
  }

  override abort(reason?: unknown): void {
    const signal = super.signal;
    if (signal.aborted) return;
    // Node marks the dependents aborted, fires the source event, then fires
    // dependent events. Join the source dispatch after its cancellation steps.
    if (windowEventTargets.has(signal as unknown as EventTarget)) {
      host.addEventListener.call(signal, "abort", fireAbort, { once: true });
    }
    super.abort(reason);
  }
}
