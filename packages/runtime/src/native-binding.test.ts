import { createRequire } from "node:module";
import { describe, expect, it } from "vitest";
import { nativeCore, platformBinary } from "./native-binding.js";

describe("native binding", () => {
  // native-binding.ts follows the file choice of native-core's generated loader; if a
  // napi-rs upgrade changes that loader, these show whether the two still agree.
  it("loads the binary the generated loader loads", () => {
    const loaderBinding = createRequire(import.meta.url)("@native-dom/native-core");
    expect(nativeCore).toBe(loaderBinding);
    expect(typeof nativeCore.parseHtmlDocumentNative).toBe("function");
  });

  it("finds the binary without the loader on the platforms CI runs", () => {
    if (!["linux", "darwin", "win32"].includes(process.platform)) return;
    if (process.arch !== "x64" && process.arch !== "arm64") return;
    expect(platformBinary()).toBe(createRequire(import.meta.url)("@native-dom/native-core"));
  });
});
