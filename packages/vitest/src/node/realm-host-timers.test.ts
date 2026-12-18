import timers from "node:timers";
import { promisify } from "node:util";
import { constants, createContext, runInContext } from "node:vm";
import { describe, expect, it } from "vite-plus/test";
import { trackRealmTimers } from "./realm-host-timers.js";
import { restoreSharedObjects } from "./realm-shared-objects.js";

function realm() {
  return createContext(constants.DONT_CONTEXTIFY) as typeof globalThis;
}

const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

describe("realm host timers", () => {
  it("clears a finished realm's pending timers and leaves other timers alone", async () => {
    const first = realm() as typeof globalThis & { fired?: string };
    const releaseFirst = trackRealmTimers(first);
    const second = realm() as typeof globalThis & { fired?: string };
    const releaseSecond = trackRealmTimers(second);
    const firstCallback = runInContext("() => { globalThis.fired = 'first' }", first) as () => void;
    const secondCallback = runInContext(
      "() => { globalThis.fired = 'second' }",
      second
    ) as () => void;
    let hostFired = false;
    timers.setTimeout(firstCallback, 20);
    timers.setInterval(firstCallback, 5);
    timers.setImmediate(firstCallback);
    timers.setTimeout(secondCallback, 5);
    timers.setTimeout(() => {
      hostFired = true;
    }, 15);

    expect(releaseFirst()).toBe(3);
    // A timer the finished realm's leftover code queues after teardown doesn't run either.
    timers.setTimeout(firstCallback, 1);
    await wait(40);
    expect(first.fired).toBeUndefined();
    expect(second.fired).toBe("second");
    expect(hostFired).toBe(true);
    releaseSecond();
  });

  it("passes callback arguments through and keeps util.promisify's custom timer", async () => {
    const context = realm() as typeof globalThis & { received?: string };
    const release = trackRealmTimers(context);
    const callback = runInContext("(value) => { globalThis.received = value }", context) as (
      value: string
    ) => void;
    timers.setTimeout(callback, 1, "argument");
    await wait(20);
    expect(context.received).toBe("argument");
    release();

    const waitPromise = promisify(
      timers.setTimeout as unknown as (
        ms: number,
        callback: (error: unknown, value?: unknown) => void
      ) => unknown
    );
    await expect(waitPromise(1)).resolves.toBeUndefined();
  });

  it("passes a proxy callback through without invoking its traps", () => {
    const { proxy, revoke } = Proxy.revocable(() => {}, {});
    revoke();
    const handle = timers.setTimeout(proxy as unknown as () => void, 60_000);
    timers.clearTimeout(handle);
  });

  it("puts node:timers exports back when a file replaces one", async () => {
    const context = realm() as typeof globalThis & { fired?: boolean };
    const release = trackRealmTimers(context);
    const wrapped = timers.setTimeout;
    const replacement = (() => {
      throw new Error("patched");
    }) as unknown as typeof timers.setTimeout;
    Object.defineProperty(timers, "setTimeout", {
      value: replacement,
      writable: true,
      configurable: true,
      enumerable: true
    });
    expect(timers.setTimeout).toBe(replacement);
    expect(restoreSharedObjects()).toBeGreaterThan(0);
    expect(timers.setTimeout).toBe(wrapped);
    const callback = runInContext("() => { globalThis.fired = true }", context) as () => void;
    timers.setTimeout(callback, 60_000);
    expect(release()).toBe(1);
    await wait(5);
    expect(context.fired).toBeUndefined();
  });
});
