import { createRequire } from "node:module";
import { expect, it, vi } from "vite-plus/test";
import { skia } from "./canvas-backend.js";

it("does not let the Canvas loader treat the native-core override as a Skia binary", () => {
  const require = createRequire(import.meta.url);
  vi.stubEnv("NAPI_RS_NATIVE_LIBRARY_PATH", require.resolve("@native-dom/native-core"));
  try {
    expect(skia()).toBeNull();
    expect(skia("public")).toBeNull();
    expect(require.cache[require.resolve("@napi-rs/canvas/js-binding.js")]).toBeUndefined();
  } finally {
    vi.unstubAllEnvs();
  }
});
