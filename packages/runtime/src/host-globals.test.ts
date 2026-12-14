import { expect, it } from "vite-plus/test";
import { Window } from "./index.js";
import { isUntouchedHostGlobal, windowLazyHostProperties } from "./host-globals.js";

it("recognizes each unread host property without loading it and respects replacements", () => {
  const window = new Window();
  try {
    for (const name of Object.keys(windowLazyHostProperties)) {
      expect(isUntouchedHostGlobal(window, name), name).toBe(true);
      expect(Object.getOwnPropertyDescriptor(window, name)?.get).toBe(
        windowLazyHostProperties[name]!.get
      );
    }
    expect(isUntouchedHostGlobal(window, "constructor")).toBe(false);
    expect(window.Headers).toBe(globalThis.Headers);
    expect(isUntouchedHostGlobal(window, "Headers")).toBe(false);
    Object.defineProperty(window, "Response", {
      get() {
        throw new Error("checking a host property must not invoke its getter");
      }
    });
    expect(isUntouchedHostGlobal(window, "Response")).toBe(false);
  } finally {
    window.close();
  }
});
