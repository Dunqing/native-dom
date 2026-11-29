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

  it("adds --setup files to the swapped projects and lists browser commands", async () => {
    const config = {
      test: {
        setupFiles: ["root.ts"],
        projects: [
          { extends: true, test: { name: "unit", environment: "jsdom" } },
          {
            extends: true,
            test: { name: "browser", browser: { enabled: true, commands: { waitStable() {} } } }
          },
          { extends: true, test: { name: "node" } }
        ]
      }
    };
    const { config: out, info } = await transformConfig(config, {
      ...base,
      variant: "native",
      nativeBrowser: new URL("../fixtures/browser-plugin.mjs", import.meta.url).pathname,
      nativeSetupFiles: ["/commands.ts"]
    });
    expect(out.test.setupFiles).toEqual(["root.ts"]);
    const [unit, browser, node] = out.test.projects;
    expect(unit.test.setupFiles).toEqual(["/commands.ts"]);
    expect(browser.test.setupFiles).toEqual(["/commands.ts"]);
    expect(node.test.setupFiles).toBeUndefined();
    expect(info.scopes.find((s) => s.scope === "browser")?.commands).toEqual(["waitStable"]);
    const baseline = await transformConfig(config, {
      ...base,
      variant: "baseline",
      nativeSetupFiles: ["/commands.ts"]
    });
    expect(baseline.config.test.projects[1].test.setupFiles).toBeUndefined();
  });

  it("resolves function configs", async () => {
    const wrapped = wrapConfig(() => ({ test: { environment: "happy-dom" } }), {
      ...base,
      variant: "native"
    });
    expect((await wrapped({})).test.environment).toBe("/env.js");
  });
});
