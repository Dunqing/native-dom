import { expect, it } from "vite-plus/test";
import { Text, Window } from "./index.js";
import { getRuntimeStats, resetRuntimeStats } from "./stats.js";

it("materializes deferred detached element initialization on tree reads", () => {
  resetRuntimeStats(true);
  try {
    const window = new Window();
    const element = window.document.createElement("div");
    element.className = "card";
    element.textContent = "Hello";

    expect(element.getAttribute("class")).toBe("card");
    expect(element.textContent).toBe("Hello");
    expect(element.firstChild).toBeInstanceOf(Text);
    expect(element.innerHTML).toBe("Hello");

    const stats = getRuntimeStats();
    expect(stats.nativeCalls.setAttribute).toBe(1);
    expect(stats.nativeCalls.setTextContent).toBe(1);
    expect(stats.nativeCalls.appendChildWithElementInit ?? 0).toBe(0);
  } finally {
    resetRuntimeStats(false);
  }
});
