// Run by realm.test.ts in a forks worker with --expose-gc and --experimental-vm-modules:
// sets up realm mode's environment by hand, so the file's host side can watch a realm's
// global after teardown.
import { createRequire } from "node:module";
import { runInContext } from "node:vm";
import { expect, it } from "vitest";
import environment from "../../src/node/environment.ts";
import { disposeRealm } from "../../src/node/realm.ts";

it("releases only the disposed runtime's selectors, including after eviction", async () => {
  const core = createRequire(import.meta.url)("../../../native-core");
  const { compileSelector, releaseSelector } = core;
  const handles = [];
  core.compileSelector = (selector) => {
    const handle = compileSelector(selector);
    handles.push(handle);
    return handle;
  };
  try {
    const options = { "@native-dom/vitest/realmPool": true };
    const first = await setupVM(options);
    const context = first.getVmContext();
    runInContext(
      `for (let index = 0; index < 1030; index++) document.querySelector('.item' + index)`,
      context
    );
    const owned = handles.splice(0);
    expect(owned.length).toBeGreaterThan(1024);
    const second = await setupVM(options);
    const other = second.getVmContext();
    const query = `document.body.matches('body:not(.item1029)')`;
    expect(runInContext(query, other)).toBe(true);
    await first.teardown();
    expect(owned.filter(releaseSelector)).toEqual([]);
    expect(runInContext(`document.querySelector('.item1029')`, other)).toBeNull();
    disposeRealm(context);
    expect(runInContext(query, other)).toBe(true);
    await second.teardown();
    expect(handles.length).toBeGreaterThan(0);
    expect(handles.filter(releaseSelector)).toEqual([]);
  } finally {
    core.compileSelector = compileSelector;
  }
});

const retention =
  process.env.NATIVE_DOM_VITEST_RETENTION === "1"
    ? { file: import.meta.filename, root: import.meta.dirname }
    : undefined;
const setupVM = (options = {}) =>
  environment.setupVM({
    ...options,
    ...(retention ? { "@native-dom/vitest/retention": retention } : {})
  });

const tick = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
// Promises of the host's a realm's listener returns, which outlive the realm.
const hostPromises = [];
let rejectHost;

// Listeners return promises of the host's: one stays pending, one rejects after teardown.
// Its other returned promises reject: the window's handler cancels the first, the second reaches the host when `toHost`,
// and the last rejects only after teardown, where it goes to the host without reaching the
// window (realm.test.ts expects those as the run's unhandled errors). Returns what the window
// reported and a weak reference to the realm's global. A function of its own, so no variable
// of the caller's keeps the realm.
async function disposedRealm(toHost) {
  const vm = await setupVM({});
  const context = vm.getVmContext();
  const hostPromise = new Promise((_, reject) => {
    rejectHost = reject;
  });
  hostPromises.push(hostPromise, new Promise(() => {}));
  context.hostPromise = hostPromise;
  context.hostPromises = hostPromises;
  runInContext(
    `globalThis.reported = [];
     addEventListener("unhandledrejection", (event) => {
       reported.push(event.reason.message);
       if (event.reason.message === "canceled") event.preventDefault();
     });
     document.addEventListener("x", (event) =>
       event.detail === "late"
         ? new Promise((_, reject) => { globalThis.rejectLate = reject; })
         : Promise.reject(new Error(event.detail))
     );
     document.addEventListener("host", () => hostPromises.at(-1));
     document.dispatchEvent(new Event("host"));
     document.addEventListener("host late", () => hostPromise);
     document.dispatchEvent(new Event("host late"));
     for (const detail of ["canceled", "late"]) {
       document.dispatchEvent(new CustomEvent("x", { detail }));
     }
     if (${toHost}) document.dispatchEvent(new CustomEvent("x", { detail: "reaches host" }));`,
    context
  );
  // Node reports an unhandled rejection once the microtasks drain.
  await tick(20);
  const reportedList = runInContext("reported", context);
  const rejectLate = runInContext("rejectLate", context);
  const global = new WeakRef(runInContext("globalThis", context));
  await vm.teardown();
  rejectLate(new Error("after teardown"));
  rejectHost(new Error("host after teardown"));
  await tick(20);
  // The finished realm's listener doesn't run for the late one.
  return { reported: [...reportedList], global };
}

async function collected(ref) {
  for (let i = 0; i < 10 && ref.deref() !== undefined; i++) {
    await tick(10);
    globalThis.gc();
  }
  return ref.deref() === undefined;
}

it("reports returned promises at their window and collects the disposed realms", async () => {
  const first = await disposedRealm(true);
  const second = await disposedRealm(false);
  expect(first.reported).toEqual(["canceled", "reaches host"]);
  expect(second.reported).toEqual(["canceled"]);
  expect(await collected(first.global)).toBe(true);
  expect(await collected(second.global)).toBe(true);
});

// A realm whose code makes the host objects that used to keep it alive: a BroadcastChannel
// with a listener (msw opens one per file and never closes it) and a Request whose signal has
// a realm listener (undici's FinalizationRegistry then holds the signal until the request is
// collected, which the listener prevents). Returns a weak reference to its global.
async function realmWithHostHandles() {
  const vm = await setupVM({});
  const context = vm.getVmContext();
  runInContext(
    `const channel = new BroadcastChannel("native-dom-collect");
     channel.addEventListener("message", () => document);
     const controller = new AbortController();
     Object.preventExtensions(controller.signal);
     controller.signal.addEventListener("abort", () => document);
     globalThis.request = new Request("http://localhost/", { signal: controller.signal });
     request.signal.addEventListener("abort", () => document);`,
    context
  );
  const global = new WeakRef(runInContext("globalThis", context));
  await vm.teardown();
  return global;
}

it("collects a realm that opened a BroadcastChannel and listened to a Request's signal", async () => {
  expect(await collected(await realmWithHostHandles())).toBe(true);
});

async function realmWithTimeout(other) {
  const vm = await setupVM({ "@native-dom/vitest/realmPool": true });
  const context = vm.getVmContext();
  const opaque = runInContext("AbortSignal.timeout(60000)", context);
  const { proxy, revoke } = Proxy.revocable(() => {}, {});
  opaque.addEventListener("abort", proxy);
  revoke();
  const [signal, factory] = runInContext(
    `const { timeout } = window.AbortSignal;
     const signal = timeout(60000);
     document.addEventListener("click", () => document, { signal });
     signal.addEventListener("abort", () => document, { capture: true });
     signal.addEventListener("abort", { __proto__: null, handleEvent() { return document } });
     signal.onabort = () => document;
     [signal, timeout]`,
    context
  );
  expect(runInContext("signal instanceof AbortSignal", context)).toBe(true);
  expect(runInContext("signal.constructor === AbortSignal", context)).toBe(true);
  expect(factory.name).toBe("timeout");
  const global = new WeakRef(runInContext("globalThis", context));
  let calls = 0;
  signal.addEventListener("abort", () => calls++, { once: true });
  other.shared = signal;
  runInContext(
    `shared.addEventListener("abort", () => globalThis.notified = true, { once: true })`,
    other
  );
  try {
    await vm.teardown();
  } finally {
    opaque.removeEventListener("abort", proxy);
  }
  return { global, signal, factory, calls: () => calls };
}

it("collects a realm before its timeout expires without cancelling other listeners", async () => {
  const timeout = AbortSignal.timeout;
  const other = await environment.setupVM({});
  try {
    const context = other.getVmContext();
    const { global, signal, factory, calls } = await realmWithTimeout(context);
    expect(AbortSignal.timeout).toBe(timeout);
    expect(await collected(global)).toBe(true);
    expect(signal.aborted).toBe(false);
    expect(calls()).toBe(0);
    signal.dispatchEvent(new Event("abort"));
    expect(calls()).toBe(1);
    expect(context.notified).toBe(true);
    expect(factory(1)).toBeInstanceOf(AbortSignal);
  } finally {
    await other.teardown();
  }
});

async function compositeTimeout() {
  const vm = await setupVM({ "@native-dom/vitest/realmPool": true });
  const source = runInContext(
    `const signal = AbortSignal.timeout(250);
     document.addEventListener("click", () => document, { signal });
     signal`,
    vm.getVmContext()
  );
  const composite = AbortSignal.any([source]);
  await vm.teardown();
  return composite;
}

it("keeps a host composite alive when its only timeout source is in a finished realm", async () => {
  const composite = await compositeTimeout();
  await tick(0);
  globalThis.gc();
  await tick(0);
  globalThis.gc();
  await tick(300);
  expect(composite.aborted).toBe(true);
  expect(composite.reason.name).toBe("TimeoutError");
});

async function realmWithPorts(events, transfer, observe) {
  const vm = await setupVM({ "@native-dom/vitest/realmPool": true });
  const context = vm.getVmContext();
  context.events = events;
  context.transfer = transfer;
  context.observe = observe;
  await runInContext(
    `const channel = new MessageChannel();
     const { port1, port2 } = transfer
       ? structuredClone({ port1: channel.port1, port2: channel.port2 },
           { transfer: [channel.port1, channel.port2] })
       : channel;
     observe(port1);
     port1.on("close", () => events.push("late close"));
     port1.on("messageerror", () => events.push("late error"));
     port2.addEventListener("close", () => events.push("late capture"), { capture: true });
     port2.onmessage = () => events.push("late message");
     new Promise(resolve => {
       port1.onmessage = event => { events.push(event.data); resolve(); };
       port2.postMessage("received");
     })`,
    context
  );
  const global = new WeakRef(runInContext("globalThis", context));
  await vm.teardown();
  return global;
}

it.each([false, true])(
  "collects a realm with listening ports and preserves host close listeners (transfer: %s)",
  async (transfer) => {
    const events = [];
    let shared;
    const global = await realmWithPorts(events, transfer, (port) => {
      shared = port;
      port.once("close", () => events.push("host close"));
    });
    expect(await collected(global)).toBe(true);
    expect(shared.onmessage).toBeNull();
    expect(events).toEqual(["received", "host close"]);
  }
);

// A realm that leaves a listener in a host array, which keeps it alive.
const held = [];
async function finishedRealm(leak) {
  const vm = await setupVM({});
  const context = vm.getVmContext();
  context.held = held;
  runInContext(`if (${leak}) held.push(() => document); delete globalThis.held;`, context);
  await vm.teardown();
}

it("warns once about a finished realm that stays in memory", async () => {
  const warnings = [];
  const onWarning = (warning) => {
    if (warning.code === "NATIVE_DOM_REALM_LEAK") warnings.push(warning.message);
  };
  process.on("warning", onWarning);
  try {
    await finishedRealm(true);
    for (let i = 0; i < 4; i++) {
      // Major GCs the warning's observer sees before the next teardown checks.
      globalThis.gc();
      globalThis.gc();
      await tick(20);
      await finishedRealm(false);
    }
    await tick(20);
  } finally {
    process.off("warning", onWarning);
  }
  expect(warnings).toHaveLength(1);
  // The forks worker's state names the file this fixture runs in.
  expect(warnings[0]).toMatch(/^collect\.test\.js's realm is still in memory/);
  held.length = 0;
});
