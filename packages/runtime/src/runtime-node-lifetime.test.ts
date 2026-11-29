import { describe, expect, it } from "vite-plus/test";
import { Window } from "./index.js";

// docs/design/node-lifetime.md: removed subtrees the runtime holds nothing in are freed.
describe("node lifetime", () => {
  function setup() {
    const window = new Window();
    const { document } = window;
    const host = document.createElement("div");
    document.body.append(host);
    const reclaim = (): number => document._native.reclaimRemovedNodes();
    return { document, host, reclaim };
  }

  it("frees replaced innerHTML nobody touched and reuses its slots", () => {
    const { host, reclaim } = setup();
    host.innerHTML = "<p class=a><b>x</b></p>";
    host.innerHTML = "<i>y</i>";
    // The p, b and text, and the parser's own temporary nodes.
    expect(reclaim()).toBeGreaterThanOrEqual(3);
    // The next parse reuses nothing (the parser takes new slots), but creating does.
    for (let i = 0; i < 20; i++) {
      host.innerHTML = `<p class=a><b>${i}</b></p>`;
    }
    expect(host.querySelectorAll(".a")).toHaveLength(1);
    expect(host.textContent).toBe("19");
    expect(host.ownerDocument!.getElementsByTagName("b")).toHaveLength(1);
  });

  it("keeps subtrees with a wrapper, and the wrapper's identity", () => {
    const { host, reclaim } = setup();
    host.innerHTML = "<p><b>x</b></p>";
    const b = host.querySelector("b")!;
    host.textContent = "";
    reclaim();
    expect(b.textContent).toBe("x");
    expect(b.parentNode!.firstChild).toBe(b);
    host.append(b.parentNode!);
    expect(host.querySelector("b")).toBe(b);
  });

  it("keeps the nodes of a static NodeList", () => {
    const { host, reclaim } = setup();
    host.innerHTML = "<p><b>1</b></p><p><b>2</b></p>";
    const list = host.querySelectorAll("b");
    host.innerHTML = "";
    reclaim();
    expect([...list].map((node) => node.textContent)).toEqual(["1", "2"]);
  });

  it("gives nodes in reused slots new ids that stay small integers", () => {
    const { document, host } = setup();
    const seen = new Set<number>();
    let reused = 0;
    for (let i = 0; i < 300; i++) {
      // The span is freed by the next round's innerHTML, and the element created after
      // that takes its slot at the next generation.
      host.innerHTML = "<span></span>";
      const p = document.createElement("p");
      host.append(p);
      const id = p._nativeId;
      expect(Number.isInteger(id) && id > 0 && id < 2 ** 31).toBe(true);
      expect(seen.has(id)).toBe(false);
      seen.add(id);
      if (id >= 2 ** 24) {
        reused++;
      }
    }
    expect(reused).toBeGreaterThan(200);
  });
});
