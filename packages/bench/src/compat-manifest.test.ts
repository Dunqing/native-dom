import { describe, expect, it } from "vite-plus/test";
import manifest from "../../../tests/compat/happy-dom/manifest.json" with { type: "json" };

describe("happy-dom compatibility manifest", () => {
  it("uses only known status values", () => {
    const statuses = new Set(manifest.statusValues);

    for (const area of manifest.areas) {
      expect(statuses.has(area.status)).toBe(true);
    }
    for (const selectedTest of manifest.selectedTests) {
      expect(statuses.has(selectedTest.status)).toBe(true);
    }
  });

  it("pins an upstream commit", () => {
    expect(manifest.upstream.commit).toMatch(/^[0-9a-f]{40}$/);
  });

  it("tracks executable selected compatibility tests", () => {
    expect(manifest.selectedTests).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          name: "mvp-runtime-subset",
          runner: "packages/bench/src/happy-dom-compat-subset.test.ts",
          status: "pass"
        })
      ])
    );
  });
});
