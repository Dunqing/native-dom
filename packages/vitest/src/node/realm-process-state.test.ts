import { describe, expect, it } from "vite-plus/test";
import { captureProcessState, type ProcessStateHost } from "./realm-process-state.js";

function host() {
  const calls: string[] = [];
  const state = { directory: "/project", mask: 0o22 };
  const fake: ProcessStateHost = {
    env: { HOME: "/home/me", TZ: "UTC", EMPTY: "" },
    argv: ["node", "worker.js"],
    title: "node",
    cwd: () => state.directory,
    chdir(directory) {
      calls.push(`chdir ${directory}`);
      state.directory = directory;
    },
    umask(mask) {
      const before = state.mask;
      if (mask !== undefined) {
        calls.push(`umask ${mask.toString(8)}`);
        state.mask = mask;
      }
      return before;
    }
  };
  return { fake, calls, state };
}

describe("realm process state", () => {
  it("puts back what a file changed and writes nothing it left alone", () => {
    const { fake, calls, state } = host();
    const env = fake.env;
    const writes: string[] = [];
    fake.env = new Proxy(env, {
      set(target, key, value) {
        writes.push(`set ${String(key)}`);
        return Reflect.set(target, key, value);
      },
      deleteProperty(target, key) {
        writes.push(`delete ${String(key)}`);
        return Reflect.deleteProperty(target, key);
      }
    });
    const argv = fake.argv;
    const restore = captureProcessState(fake, true);

    fake.env.ADDED = "1";
    fake.env.TZ = "Pacific/Kiritimati";
    delete fake.env.EMPTY;
    fake.argv = ["cli", "--flag"];
    argv.push("--leak");
    fake.title = "leak";
    fake.chdir("/tmp");
    fake.umask(0o77);
    writes.length = 0;
    calls.length = 0;
    restore();

    expect(env).toEqual({ HOME: "/home/me", TZ: "UTC", EMPTY: "" });
    expect(writes.sort()).toEqual(["delete ADDED", "set EMPTY", "set TZ"]);
    expect(fake.argv).toBe(argv);
    expect(argv).toEqual(["node", "worker.js"]);
    expect(fake.title).toBe("node");
    expect(state).toEqual({ directory: "/project", mask: 0o22 });
    expect(calls).toEqual(["chdir /project", "umask 22"]);

    // A file that changed nothing: no variable is written and the directory stays.
    const untouched = captureProcessState(fake, true);
    writes.length = 0;
    calls.length = 0;
    untouched();
    expect(writes).toEqual([]);
    expect(calls).toEqual(["umask 22"]);
  });

  it("keeps restoring the other state when a step throws", () => {
    const { fake, calls, state } = host();
    const restore = captureProcessState(fake, true);
    fake.env = Object.freeze({ LEAK: "1" }) as Record<string, string | undefined>;
    fake.title = "leak";
    fake.chdir("/tmp");
    fake.umask(0o77);
    calls.length = 0;
    restore();
    expect(fake.title).toBe("node");
    expect(state).toEqual({ directory: "/project", mask: 0o22 });
    expect(calls).toEqual(["chdir /project", "umask 22"]);
  });

  it("leaves the directory and umask alone in a worker thread, and survives a removed directory", () => {
    const { fake, calls, state } = host();
    const restore = captureProcessState(fake, false);
    fake.env.ADDED = "1";
    restore();
    expect(fake.env.ADDED).toBeUndefined();
    expect(calls).toEqual([]);

    const moved = captureProcessState(fake, true);
    state.directory = "/gone";
    fake.cwd = () => {
      throw new Error("ENOENT: uv_cwd");
    };
    moved();
    expect(calls).toContain("chdir /project");
  });
});
