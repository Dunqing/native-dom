import { runInContext } from "node:vm";
import { describe, expect, it } from "vite-plus/test";
import NativeDomEnvironment from "./index.js";

type EnvironmentConfig = ConstructorParameters<typeof NativeDomEnvironment>[0];

function createEnvironment(testEnvironmentOptions: object = {}): NativeDomEnvironment {
  const config = {
    globalConfig: {},
    projectConfig: {
      testEnvironmentOptions,
      fakeTimers: {},
      globals: {},
      injectGlobals: true
    }
  } as unknown as EnvironmentConfig;
  return new NativeDomEnvironment(config, {
    console,
    docblockPragmas: {},
    testPath: "test.js"
  } as unknown as ConstructorParameters<typeof NativeDomEnvironment>[1]);
}

function run<T>(environment: NativeDomEnvironment, code: string): T {
  return runInContext(code, environment.getVmContext()!) as T;
}

describe("@native-dom/jest-environment", () => {
  it("makes the Jest global the window", async () => {
    const environment = createEnvironment();
    await environment.setup();
    expect(
      run(
        environment,
        `[window === globalThis, self === window, top === window, parent === window,
          document.defaultView === window, typeof window.addEventListener,
          document.createElement("div") instanceof HTMLElement]`
      )
    ).toEqual([true, true, true, true, true, "function", true]);
    await environment.teardown();
  });

  it.each([
    [{}, ["number", "undefined"]],
    [{ nativeDom: { timers: "node" } }, ["object", "function"]]
  ])("returns the timer handles nativeDom.timers names (%j)", async (options, expected) => {
    const environment = createEnvironment(options);
    await environment.setup();
    try {
      expect(
        run(
          environment,
          `const timer = setTimeout(() => {}, 0);
           clearTimeout(timer);
           [typeof timer, typeof timer.unref]`
        )
      ).toEqual(expected);
    } finally {
      await environment.teardown();
    }
  });

  it("refuses nativeDom.layout on a binding without layout", async () => {
    const plain = createEnvironment();
    await plain.setup();
    const layoutBinding = run<boolean>(plain, `typeof document._native.layoutBox === "function"`);
    await plain.teardown();
    const environment = createEnvironment({ nativeDom: { layout: true } });
    if (layoutBinding) {
      await environment.setup();
      expect(run(environment, `document.body.offsetWidth`)).toBe(1024 - 16);
      await environment.teardown();
    } else {
      await expect(environment.setup()).rejects.toThrow(
        /^@native-dom\/jest-environment: testEnvironmentOptions\.nativeDom\.layout needs a @native-dom\/native-core binding built with the `layout` feature.*--features layout/
      );
    }
  });

  it("dispatches events added on the global to the window", async () => {
    const environment = createEnvironment();
    await environment.setup();
    expect(
      run(
        environment,
        `let count = 0;
         addEventListener("resize", () => count++);
         window.onresize = () => count++;
         window.dispatchEvent(new Event("resize"));
         count`
      )
    ).toBe(2);
    await environment.teardown();
  });

  it("fakes window.setTimeout with Jest's fake timers", async () => {
    const environment = createEnvironment();
    await environment.setup();
    environment.fakeTimersModern!.useFakeTimers();
    run(environment, `globalThis.fired = false; window.setTimeout(() => { fired = true; }, 1000);`);
    environment.fakeTimersModern!.advanceTimersByTime(1000);
    expect(run(environment, `fired`)).toBe(true);
    environment.fakeTimersModern!.useRealTimers();
    await environment.teardown();
  });

  it("fakes requestAnimationFrame with Jest's fake timers", async () => {
    const environment = createEnvironment();
    await environment.setup();
    environment.fakeTimersModern!.useFakeTimers();
    run(environment, `globalThis.frames_ = 0; requestAnimationFrame(() => { frames_++; });`);
    environment.fakeTimersModern!.advanceTimersToNextFrame();
    expect(run(environment, `frames_`)).toBe(1);
    environment.fakeTimersModern!.useRealTimers();
    await environment.teardown();
  });

  it("lets window-level mocks reach the globals", async () => {
    const environment = createEnvironment();
    await environment.setup();
    expect(
      run(
        environment,
        `Object.defineProperty(window, "matchMedia", { configurable: true, value: () => "mocked" });
         const spied = [];
         const original = window.getComputedStyle;
         window.getComputedStyle = (element) => { spied.push(element); return original(element); };
         getComputedStyle(document.body);
         [matchMedia("(min-width: 1px)"), spied.length]`
      )
    ).toEqual(["mocked", 1]);
    await environment.teardown();
  });

  it("keeps window state live and lets read-only members be replaced", async () => {
    const environment = createEnvironment();
    await environment.setup();
    expect(
      run(
        environment,
        `window.innerWidth = 500;
         window.scrollY = 12;
         [innerWidth, matchMedia("(max-width: 600px)").matches, scrollY]`
      )
    ).toEqual([500, true, 12]);
    await environment.teardown();
  });

  it("keeps window and document defined for tasks that run after teardown", async () => {
    const environment = createEnvironment();
    await environment.setup();
    const context = environment.getVmContext()!;
    const result = new Promise<unknown>((resolve, reject) => {
      context.resolve = resolve;
      context.reject = reject;
    });
    runInContext(
      `setImmediate(() => {
         try {
           resolve([typeof window, window.document.createElement("p").tagName]);
         } catch (error) {
           reject(error);
         }
       });`,
      context
    );
    await environment.teardown();
    await expect(result).resolves.toEqual(["object", "P"]);
  });

  it("undoes a file's patches to the shared interface objects at teardown", async () => {
    const patch = `
      const patched = Symbol("patched");
      const { focus } = HTMLElement.prototype;
      Object.defineProperty(HTMLElement.prototype, patched, { configurable: true, get: () => focus });
      HTMLElement.prototype.focus = function () { return focus.call(this); };
      HTMLElement.prototype.scrollIntoView = () => {};
      HTMLElement.extra = 1;
      Element.prototype.fileGetter = undefined;
      Object.defineProperty(Element.prototype, "fileGetter", { configurable: true, get: () => 1 });
    `;
    const first = createEnvironment();
    await first.setup();
    const before = run<unknown[]>(
      first,
      `[HTMLElement.prototype.focus, HTMLElement.prototype.scrollIntoView,
        Object.getOwnPropertySymbols(HTMLElement.prototype).length]`
    );
    run(first, patch);
    await first.teardown();
    const second = createEnvironment();
    await second.setup();
    expect(
      run<unknown[]>(
        second,
        `[HTMLElement.prototype.focus, HTMLElement.prototype.scrollIntoView,
          Object.getOwnPropertySymbols(HTMLElement.prototype).length]`
      )
    ).toEqual(before);
    // A value that isn't a function or object made by the file stays, as the runtime's own.
    expect(run(second, `["fileGetter" in Element.prototype, HTMLElement.extra]`)).toEqual([
      false,
      1
    ]);
    run(second, `delete HTMLElement.extra`);
    await second.teardown();
  });
});
