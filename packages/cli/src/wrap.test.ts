import { describe, expect, it } from "vite-plus/test";
import { transformConfig, wrapConfig } from "./wrap.js";

const base = { nativeEnvironment: "/env.js" } as const;

describe("transformConfig", () => {
  it("swaps jsdom and happy-dom scopes on the native run only", async () => {
    const config = {
      test: {
        environment: "jsdom",
        setupFiles: "setup.ts",
        projects: [
          { extends: true, test: { name: "inherits" } },
          { test: { name: "happy", environment: "happy-dom" } },
          { test: { name: "node" } },
          "packages/*"
        ]
      }
    };
    const baseline = await transformConfig(config, { ...base, variant: "baseline" });
    expect(baseline.config.test.environment).toBe("jsdom");
    const { config: out, info } = await transformConfig(config, {
      ...base,
      variant: "native",
      setupFiles: ["/box.js"]
    });
    expect(out.test.environment).toBe("/env.js");
    expect(out.test.setupFiles).toEqual(["/box.js", "setup.ts"]);
    const [inherits, happy, node, glob] = out.test.projects;
    expect(inherits.test).toEqual({ name: "inherits", environment: "/env.js" });
    expect(happy.test).toEqual({ name: "happy", environment: "/env.js", setupFiles: ["/box.js"] });
    expect(node.test.environment).toBeUndefined();
    expect(glob).toBe("packages/*");
    expect(info.scopes.map((s) => [s.scope, s.kind, s.swapped])).toEqual([
      ["root", "jsdom", true],
      ["inherits", "jsdom", true],
      ["happy", "happy-dom", true],
      ["node", "node", false]
    ]);
    expect(info.unhandledProjects).toEqual(["packages/*"]);
    // The input is left as it was.
    expect(config.test.environment).toBe("jsdom");
  });

  it("asks for @native-dom/vitest-browser for browser projects", async () => {
    await expect(
      transformConfig({ test: { browser: { enabled: true } } }, { ...base, variant: "native" })
    ).rejects.toThrow(/install @native-dom\/vitest-browser/);
  });

  it("resolves function configs", async () => {
    const wrapped = wrapConfig(() => ({ test: { environment: "happy-dom" } }), {
      ...base,
      variant: "native"
    });
    expect((await wrapped({})).test.environment).toBe("/env.js");
  });
});
