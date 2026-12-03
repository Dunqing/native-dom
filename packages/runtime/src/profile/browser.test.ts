import { createRequire } from "node:module";
import { expect, it } from "vite-plus/test";
import { Window } from "../index.js";
import { fixProcessBrowser } from "./browser.js";

const nativeCore = createRequire(import.meta.url)("@native-dom/native-core") as {
  setBrowserProfile(browser: string): void;
};

it("emulates Chromium by default and takes browser: chromium", () => {
  new Window().close();
  new Window({ browser: "chromium" }).close();
});

it("refuses firefox until its profile exists, and unknown browsers", () => {
  expect(() => new Window({ browser: "firefox" })).toThrow(
    'Window option `browser` "firefox" is not supported yet'
  );
  expect(() => new Window({ browser: "webkit" as never })).toThrow(
    /^Window option `browser` must be "chromium" or "firefox", not "webkit"\./
  );
});

it("fixes the profile per process, in the runtime and in the binding", () => {
  new Window().close();
  expect(() => fixProcessBrowser("firefox")).toThrow(
    'this process already emulates "chromium", so a window can\'t use "firefox"'
  );
  // Another copy of the runtime in the process asks the binding directly.
  expect(() => nativeCore.setBrowserProfile("firefox")).toThrow(
    'this process already emulates "chromium"'
  );
  expect(() => nativeCore.setBrowserProfile("chromium")).not.toThrow();
  expect(() => nativeCore.setBrowserProfile("webkit")).toThrow("unknown browser profile");
});
