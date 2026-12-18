import { describe, expect, it } from "vite-plus/test";
import { type Node, Window } from "./index.js";
import { TreeLinks } from "./tree-links.js";

describe("tree links", () => {
  it("follow mutations past the first mirror chunk and into shadow trees", () => {
    const { document } = new Window();
    const host = document.createElement("div");
    document.body.append(host);
    const root = host.attachShadow({ mode: "open" });
    // Enough nodes that later ones land in a chunk read after the first.
    let parent: Node = root;
    for (let i = 0; i < 1100; i++) {
      const child = document.createElement("span");
      parent.appendChild(child);
      parent = child;
    }
    const deepest = parent;
    expect(deepest.isConnected).toBe(true);
    expect(deepest.parentNode?.firstChild).toBe(deepest);
    host.remove();
    expect(deepest.isConnected).toBe(false);
    document.body.append(host);
    expect(deepest.isConnected).toBe(true);

    const a = document.createElement("a");
    const b = document.createElement("b");
    document.body.append(a, b);
    expect(a.nextSibling).toBe(b);
    expect(b.previousSibling).toBe(a);
    b.after(a);
    expect(b.nextSibling).toBe(a);
    expect(document.body.lastChild).toBe(a);
    a.remove();
    expect(b.nextSibling).toBeNull();
    expect(a.parentNode).toBeNull();
  });

  it("send every read to native without a mirror chunk", () => {
    const links = new TreeLinks({ linkChunk: () => null }, 1);
    expect(links.read(2, 0)).toBeUndefined();
    expect(links.isConnected(2)).toBeUndefined();
  });

  it("reject a binding whose chunks are sized for another runtime", () => {
    // 0.0.13's binding hands out 1024-node chunks; this runtime reads 256-node chunks.
    const links = new TreeLinks({ linkChunk: () => new Uint32Array(1024 * 8) }, 1);
    expect(() => links.read(2, 0)).toThrow(/don't match/);
    expect(
      () => new TreeLinks({ linkChunk: () => null, heldChunk: () => new Uint32Array(96) }, 1)
    ).toThrow(/don't match/);
  });
});
