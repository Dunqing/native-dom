// t556: pins file order. ND_ORDER: a file listing test paths (relative to the root) in order,
// or "shuffle:<seed>" for a seeded shuffle. Set at the root config (AGENTS.md gotcha).
import { readFileSync } from "node:fs";
import { relative } from "node:path";
import { BaseSequencer } from "vitest/node";

function rng(seed) {
  let s = seed >>> 0;
  return () => (s = (s * 1664525 + 1013904223) >>> 0) / 2 ** 32;
}

export class OrderSequencer extends BaseSequencer {
  async sort(files) {
    const order = process.env.ND_ORDER;
    if (!order) return super.sort(files);
    const root = this.ctx.config.root;
    const key = (f) => relative(root, f.moduleId);
    const sorted = [...files].sort((a, b) => (key(a) < key(b) ? -1 : key(a) > key(b) ? 1 : 0));
    if (order.startsWith("shuffle:")) {
      const random = rng(Number(order.slice(8)));
      for (let i = sorted.length - 1; i > 0; i--) {
        const j = Math.floor(random() * (i + 1));
        [sorted[i], sorted[j]] = [sorted[j], sorted[i]];
      }
      return sorted;
    }
    const list = readFileSync(order, "utf8").split("\n").filter(Boolean);
    const rank = new Map(list.map((f, i) => [f, i]));
    return sorted.sort((a, b) => (rank.get(key(a)) ?? 1e9) - (rank.get(key(b)) ?? 1e9));
  }
}
