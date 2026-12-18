import { describe, expect, it } from "vite-plus/test";
import { createSharedStateRestore, type SharedKey } from "./realm-shared-objects.js";

describe("shared state restore", () => {
  it("deletes added members and puts back changed, removed and redefined ones", () => {
    const target = {
      value: 1,
      method() {
        return "original";
      },
      get accessor() {
        return "kept";
      }
    };
    class Prototype {
      inherited = "yes";
    }
    const instance = new Prototype();
    const restore = createSharedStateRestore([target, Prototype.prototype]);

    (target as Record<string, unknown>).added = true;
    target.value = 2;
    target.method = () => "patched";
    delete (target as Record<string, unknown>).accessor;
    Object.defineProperty(target, "value", { enumerable: false });
    (Prototype.prototype as unknown as Record<string, unknown>).addedToPrototype = true;
    (Prototype.prototype as unknown as Record<string, unknown>).inherited = "changed";
    expect(restore()).toBeGreaterThanOrEqual(5);

    expect(Object.hasOwn(target, "added")).toBe(false);
    expect(target.value).toBe(1);
    expect(target.method()).toBe("original");
    expect(target.accessor).toBe("kept");
    expect(Object.getOwnPropertyDescriptor(target, "value")?.enumerable).toBe(true);
    expect(Object.hasOwn(Prototype.prototype, "addedToPrototype")).toBe(false);
    expect(instance.inherited).toBe("yes");

    // A clean target restores nothing.
    expect(restore()).toBe(0);
  });

  it("puts back accessor-backed values, and leaves skipped keys and non-configurable members alone", () => {
    let limit = 10;
    const watched = { fixed: true, exit: "guard" };
    const restore = createSharedStateRestore(
      [watched],
      [
        {
          get: () => limit,
          set: (value) => {
            limit = value as number;
          }
        }
      ],
      new Map<object, ReadonlySet<SharedKey>>([[watched, new Set<SharedKey>(["exit"])]])
    );
    limit = 42;
    watched.exit = "patched";
    watched.fixed = false;
    expect(restore()).toBe(2);
    expect(limit).toBe(10);
    expect(watched).toEqual({ fixed: true, exit: "patched" });

    // A key a file made non-configurable can't be put back; the restore still returns.
    const locked = {};
    const restoreLocked = createSharedStateRestore([locked]);
    Object.defineProperty(locked, "sealed", { value: 1, configurable: false });
    expect(() => restoreLocked()).not.toThrow();
    expect((locked as Record<string, unknown>).sealed).toBe(1);
  });
});
