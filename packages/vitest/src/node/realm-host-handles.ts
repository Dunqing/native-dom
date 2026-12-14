// Host objects a realm's code makes that outlive the realm. Node's BroadcastChannel holds its
// MessagePort open until close(), and undici's Request registers a FinalizationRegistry cell
// whose held value keeps the request's signal (and every realm listener on it) alive until
// the request is collected, which those listeners prevent. Either one pins the whole realm.

type Ctor = abstract new (...args: never[]) => object;

export interface RealmHostHandles {
  /** Closes the realm's channels and drops realm listeners from its abort signals. */
  release(): { channels: number; listeners: number };
}

export function trackRealmHostHandles(global: Record<string, unknown>): RealmHostHandles {
  const channels = new Set<{ close(): void }>();
  const signals: WeakRef<AbortSignal>[] = [];
  const wrap = (name: string, made: (value: object) => void) => {
    const Host = global[name] as Ctor | undefined;
    if (typeof Host !== "function") return;
    // A proxy keeps Host.prototype, so instanceof still matches objects the host makes.
    const Tracked: Ctor = new Proxy(Host, {
      construct(target, args, newTarget): object {
        const value = Reflect.construct(
          target,
          args,
          newTarget === Tracked ? target : newTarget
        ) as object;
        made(value);
        return value;
      }
    });
    Object.defineProperty(global, name, { value: Tracked, writable: true, configurable: true });
  };
  wrap("BroadcastChannel", (value) => channels.add(value as { close(): void }));
  wrap("AbortController", (value) => signals.push(new WeakRef((value as AbortController).signal)));
  wrap("Request", (value) => signals.push(new WeakRef((value as Request).signal)));
  return {
    release() {
      let closed = 0;
      for (const channel of channels) {
        try {
          channel.close();
          closed++;
        } catch {}
      }
      channels.clear();
      const events = process.getBuiltinModule("node:events") as typeof import("node:events");
      let listeners = 0;
      for (const ref of signals) {
        const signal = ref.deref();
        if (!signal) continue;
        for (const listener of events.getEventListeners(signal, "abort")) {
          signal.removeEventListener("abort", listener as EventListener);
          listeners++;
        }
      }
      signals.length = 0;
      return { channels: closed, listeners };
    }
  };
}
