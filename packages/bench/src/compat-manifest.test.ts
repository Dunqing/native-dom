import { describe, expect, it } from "vitest";
import manifest from "../../../tests/compat/happy-dom/manifest.json" with { type: "json" };

describe("happy-dom compatibility manifest", () => {
  it("uses only known status values", () => {
    const statuses = new Set(manifest.statusValues);

    for (const area of manifest.areas) {
      expect(statuses.has(area.status)).toBe(true);
    }
  });

  it("pins an upstream commit", () => {
    expect(manifest.upstream.commit).toMatch(/^[0-9a-f]{40}$/);
  });
});

