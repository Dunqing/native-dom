import { describe, expect, it } from "vite-plus/test";
import { splitConfig, stayReasons } from "./split.js";

const differences = [
  { file: "b.test.ts", name: "x", cause: "snapshot", evidence: "rules", message: "", line: "" },
  {
    file: "a.test.ts",
    name: "y",
    cause: "needs-browser",
    evidence: "rules",
    message: "",
    line: ""
  },
  { file: "b.test.ts", name: "z", cause: "snapshot", evidence: "rules", message: "", line: "" },
  { file: "b.test.ts", name: "w", cause: "timing", evidence: "rules", message: "", line: "" }
] as const;

describe("split", () => {
  it("lists each differing file with its causes", () => {
    expect([...stayReasons([...differences])]).toEqual([
      ["a.test.ts", "Needs a real browser (media, canvas, CDP, real input devices) (1)"],
      [
        "b.test.ts",
        "Snapshot differs (Chromium serialization) (2); Times out (waitFor, timers, events that never come) (1)"
      ]
    ]);
  });

  it("writes a projects config", () => {
    const jsdom = splitConfig({
      kind: "jsdom",
      baseImport: "./vitest.config",
      layout: true,
      differences: [...differences]
    });
    expect(jsdom).toContain('import base from "./vitest.config";');
    expect(jsdom).toContain('environment: "native-dom",');
    expect(jsdom).toContain("environmentOptions: { nativeDom: { layout: true } }");
    expect(jsdom).toContain('name: "jsdom", include: files');
    const browser = splitConfig({ kind: "browser", layout: false, differences: [] });
    expect(browser).toContain("plugins: [nativeDomBrowser()]");
    expect(browser).toContain('name: "chromium"');
    expect(browser).not.toContain("import base");
  });
});
