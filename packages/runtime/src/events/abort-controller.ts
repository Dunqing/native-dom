import { createRequire } from "node:module";
import { DOMException } from "../errors.js";
import { typeTableGet } from "../type-table.js";
import {
  Event,
  EventTarget,
  eventHandlerDescriptor,
  eventListenersFor,
  eventTargetDispatchEvent,
  noteReturnedPromise,
  reportException,
  releaseBackedEventTarget,
  trustedEvent,
  windowEventTargets
} from "./event.js";

const host = globalThis.AbortSignal.prototype;
const dom = EventTarget.prototype;
const HostEvent = globalThis.Event;
const HostController = globalThis.AbortController;

function fireAbort(this: AbortSignal): void {
  eventTargetDispatchEvent.call(this as unknown as EventTarget, trustedEvent(new Event("abort")));
}

// Node's protected subscriptions (events.addAbortListener, timers and
// EventTarget's signal option) carry the same private option through a
// forwarding wrapper. Obtain its identity from Node, never from a page.
let protectedListener: symbol | undefined;
let nodeUtil: typeof import("node:util") | undefined;

function isCancellationListener(
  listener: EventListenerOrEventListenerObject,
  options: boolean | AddEventListenerOptions | undefined
): boolean {
  if (typeof listener !== "function" || !options || typeof options !== "object") return false;
  if (!nodeUtil) {
    const require = createRequire(import.meta.url);
    nodeUtil = require("node:util") as typeof import("node:util");
    const events = require("node:events") as typeof import("node:events");
    const sample = new HostController().signal;
    sample.addEventListener = (...[, , init]: Parameters<AbortSignal["addEventListener"]>) => {
      protectedListener = Object.getOwnPropertySymbols(init).find(
        (key) => key.description === "kResistStopPropagation"
      );
    };
    events.addAbortListener(sample, () => {});
  }
  if (nodeUtil.types.isProxy(options)) return false;
  if (
    protectedListener &&
    Object.getOwnPropertyDescriptor(options, protectedListener)?.value === true
  ) {
    return true;
  }
  if (Object.getOwnPropertyDescriptor(options, "once")?.value !== true) return false;
  // Some Node APIs use ordinary once listeners. For a forwarded call only
  // look deeper for Undici 6/7's request follower. A wrapper can register
  // its own observer from the very same stack. Don't invoke script getters
  // or change the realm's Error hooks while registering a listener.
  const legacyAbort =
    !nodeUtil.types.isProxy(listener) &&
    Object.getOwnPropertyDescriptor(listener, "name")?.value === "abort";
  const frames = nodeUtil.getCallSites(legacyAbort ? 200 : 3, { sourceMap: false });
  return (
    frames[2]?.scriptName.startsWith("node:") === true ||
    (legacyAbort &&
      frames.some(
        (frame) =>
          frame.functionName === "addAbortListener" &&
          frame.scriptName.startsWith("node:internal/deps/undici/")
      ))
  );
}

function addEventListener(
  this: AbortSignal,
  type: string,
  listener: EventListenerOrEventListenerObject,
  options?: boolean | AddEventListenerOptions
): void {
  if (type === "abort" && isCancellationListener(listener, options)) {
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

// Node's EventTarget uses this entry point for dispatchEvent. Its separate
// type argument lets us deliver the original host event on this signal
// without ever entering the native "abort" list. Only Node can set the
// event's target, currentTarget and passive flag on a non-extensible event.
const hybridDispatch = Symbol.for("nodejs.internal.kHybridDispatch");
const dispatchNative = (
  host as unknown as {
    [hybridDispatch](value: globalThis.Event, type: string, event: globalThis.Event): void;
  }
)[hybridDispatch];
const relayType = "native-dom:signal-event";

function dispatchHostEvent(signal: AbortSignal, event: globalThis.Event): boolean {
  if (event.currentTarget !== null) {
    throw new DOMException("The event is already being dispatched.", "InvalidStateError");
  }
  const target = signal as unknown as EventTarget;
  const type = event.type;
  let delivered = false;
  // Node clears currentTarget between callbacks. Dispatch to one temporary
  // listener at a time, removing it before a nested dispatch can reach it.
  for (const capture of [true, false]) {
    const listeners = typeTableGet(eventListenersFor(target), type);
    if (!listeners) continue;
    for (const record of listeners.slice()) {
      if (record.removed || record.capture !== capture) continue;
      let invoked = false;
      const relay = () => {
        invoked = true;
        if (record.once) dom.removeEventListener.call(target, type, record.callback, capture);
        try {
          if (record.handler !== null) {
            if (signal.onabort?.call(signal, event) === false) event.preventDefault();
          } else {
            const callback = record.callback as unknown as EventListenerOrEventListenerObject;
            const result =
              typeof callback === "function"
                ? callback.call(signal, event)
                : callback.handleEvent(event);
            noteReturnedPromise(target, result);
          }
        } catch (error) {
          reportException(target, error);
        }
      };
      host.addEventListener.call(signal, relayType, relay, { once: true, passive: record.passive });
      try {
        dispatchNative.call(signal, event, relayType, event);
      } finally {
        if (!invoked) host.removeEventListener.call(signal, relayType, relay);
      }
      // Node skipped the callback after stopImmediatePropagation().
      if (!invoked) return !event.defaultPrevented;
      delivered = true;
    }
    if (event.cancelBubble) break;
  }
  if (!delivered) dispatchNative.call(signal, event, relayType, event);
  return !event.defaultPrevented;
}

function dispatchEvent(this: AbortSignal, event: globalThis.Event | Event): boolean {
  if (event instanceof HostEvent) {
    if (event.isTrusted && this.aborted && event.type === "abort") {
      return host.dispatchEvent.call(this, event);
    }
    return dispatchHostEvent(this, event);
  }
  return eventTargetDispatchEvent.call(this as unknown as EventTarget, event);
}

const descriptors: PropertyDescriptorMap = {
  _invoke: { configurable: true, value: dom._invoke },
  addEventListener: { configurable: true, writable: true, value: addEventListener },
  removeEventListener: { configurable: true, writable: true, value: removeEventListener },
  dispatchEvent: { configurable: true, writable: true, value: dispatchEvent },
  onabort: eventHandlerDescriptor("abort")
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
