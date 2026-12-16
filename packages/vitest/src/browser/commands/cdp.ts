// The session `cdp()` from `vitest/browser` returns: Chrome DevTools Protocol methods a
// test sends to the page, run in process. Input.dispatchMouseEvent and
// Input.dispatchTouchEvent go through the provider's pointer and touch input
// (input/pointer.ts, input/touch.ts) at the element hit at the point, with the events
// trusted, as Chromium dispatches the input CDP injects; HeapProfiler.collectGarbage runs
// a full garbage collection; Emulation.setEmulatedMedia and
// Emulation.setTouchEmulationEnabled set the window's device emulation. The tester has
// no offset or scaling, so CDP points are the page's client coordinates. Other methods
// throw NeedsBrowserError,
// and no CDP events are emitted.
// The methods are in cdp-send.ts, which the first send loads, so workers that never call
// cdp() don't fetch the touch input.

type Listener = (payload: unknown) => void;

let methods: typeof import("./cdp-send.js") | undefined;

async function send(method: string, params?: unknown): Promise<unknown> {
  methods ??= await import("./cdp-send.js");
  return methods.send(method, params);
}

/**
 * The CDP session: `send(method, params)`, and `on`, `once` and `off` for events, which
 * native-dom never emits.
 */
/** What `cdp()` returns: Vitest's CDPSession shape. */
export interface CdpSession {
  send(method: string, params?: unknown): Promise<unknown>;
  on(event: string, listener: Listener): CdpSession;
  once(event: string, listener: Listener): CdpSession;
  off(event: string, listener: Listener): CdpSession;
  emit(event: string, payload: unknown): void;
}

export function createCdpSession(): CdpSession {
  const listeners = new Map<string, Listener[]>();
  const session: CdpSession = {
    send(method: string, params?: unknown): Promise<unknown> {
      return Promise.resolve().then(() => send(method, params));
    },
    on(event: string, listener: Listener) {
      listeners.set(event, [...(listeners.get(event) ?? []), listener]);
      return session;
    },
    once(event: string, listener: Listener) {
      const once: Listener = (payload) => {
        session.off(event, once);
        listener(payload);
      };
      return session.on(event, once);
    },
    off(event: string, listener: Listener) {
      listeners.set(
        event,
        (listeners.get(event) ?? []).filter((l) => l !== listener)
      );
      return session;
    },
    emit(event: string, payload: unknown) {
      for (const listener of listeners.get(event) ?? []) listener(payload);
    }
  };
  return session;
}

/** The session `cdp()` returns, one per worker. */
export const cdpSession: CdpSession = createCdpSession();
