import { getEventListeners } from "node:events";
import { setFlagsFromString } from "node:v8";
import { runInNewContext } from "node:vm";
import { describe, expect, it } from "vite-plus/test";
import { formNamedGetterCount } from "./forms.js";
import { Window } from "./index.js";
import type {
  Document,
  Element,
  HTMLInputElement,
  HTMLLinkElement,
  HTMLSelectElement,
  Node
} from "./index.js";

setFlagsFromString("--expose-gc");
const gc = runInNewContext("gc") as () => void;

/** Collects garbage and lets the wrapper groups' and static lists' finalizers run. */
async function collect(): Promise<void> {
  for (let round = 0; round < 3; round++) {
    gc();
    await new Promise((resolve) => setTimeout(resolve, 0));
  }
}

// docs/design/memory.md: removed subtrees the runtime holds nothing in are freed.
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

  it("frees a tree once the static lists naming it are collected", async () => {
    const { document, host, reclaim } = setup();
    const query = (): number => host.querySelectorAll("b").length;
    for (let i = 0; i < 20; i++) {
      host.innerHTML = `<p><b>${i}</b></p><p><b>x</b></p>`;
      expect(query()).toBe(2);
    }
    let kept: Iterable<Element> | null = host.querySelectorAll("b");
    host.innerHTML = "";
    await collect();
    // 20 trees of 6 nodes; the last one stays while `kept` lives.
    expect(reclaim()).toBeGreaterThanOrEqual(19 * 6);
    expect([...kept].map((node) => node.textContent)).toEqual(["19", "x"]);
    kept = null;
    await collect();
    // Reading the list wrapped its nodes: the released tree is grouped by the next sweep.
    document._sweepDetachedWrappers();
    await collect();
    expect(reclaim()).toBeGreaterThanOrEqual(6);
  });

  it("lets go of a removed element whose inline style already synced", async () => {
    const { document, host } = setup();
    const pending = document.createElement("div");
    document.body.append(pending);
    // Not the element noted last, and removed by a path that doesn't flush pending styles.
    function removeSynced(): WeakRef<Element> {
      const synced = document.createElement("div");
      host.append(synced);
      synced.style.color = "red";
      pending.style.color = "blue";
      expect(synced.getAttribute("style")).toBe("color: red;");
      host.textContent = "";
      return new WeakRef(synced);
    }
    const removed = removeSynced();
    expect(document._hasDirtyStyles()).toBe(true);
    document._sweepDetachedWrappers();
    await collect();
    expect(removed.deref()).toBeUndefined();
    expect(pending.getAttribute("style")).toBe("color: blue;");
  });

  it("keeps only its own pin group's trees for a list held through a query loop", async () => {
    const { host, reclaim } = setup();
    const trees = Array.from({ length: 200 }, (_, n) => `<p><b data-n=${n}></b></p>`).join("");
    host.innerHTML = `<i>kept</i>${trees}`;
    // Lists made in one task at one mutation version share their pins, up to 64 lists.
    const kept = host.querySelectorAll("i");
    for (let n = 0; n < 200; n++) {
      expect(host.querySelectorAll(`[data-n="${n}"]`)).toHaveLength(1);
    }
    host.innerHTML = "";
    await collect();
    // The trees of the 63 lists that share `kept`'s group stay while it lives.
    expect(reclaim()).toBeGreaterThanOrEqual((200 - 63) * 2);
    expect(reclaim()).toBe(0);
    expect(kept[0]!.textContent).toBe("kept");
  });

  it("collects a dropped document whose selection has a range", async () => {
    // The live range registry held each range's slot, which reaches its document and the
    // document's selection range: a cycle through the registry that kept every such
    // document (each Jest test file's, t78).
    const documents = [false, true].map((select) => {
      const { document } = new Window();
      document.body.innerHTML = "<p>text</p>";
      if (select) {
        document.getSelection()!.selectAllChildren(document.body);
        (document as unknown as { range: unknown }).range = document.createRange();
      }
      return new WeakRef(document);
    });
    await collect();
    expect(documents.map((document) => document.deref() === undefined)).toEqual([true, true]);
  });

  it("collects a dropped document that holds its node iterator", async () => {
    function makeDocument(): WeakRef<Document> {
      const { document } = new Window();
      document.body.innerHTML = "<p>text</p>";
      Object.assign(document, { iterator: document.createNodeIterator(document.body) });
      return new WeakRef(document);
    }
    const reference = makeDocument();
    await collect();
    expect(reference.deref()).toBeUndefined();
  });

  it("collects a document whose node was adopted, after the node's lists were read", async () => {
    // A node's cached lists (childNodes, children, getElementsByTagName) held the document
    // they were made in, so the node they followed into another document kept its old
    // document, tree and store alive: each DOMPurify sanitize leaked one (VS Code's
    // markdown renderer).
    // So did its tagName, classList, attributes and Attr nodes, a <link>'s sheet check, an
    // <input>'s type and a <select>'s options.
    const { document, DOMParser } = new Window();
    const moved: Element[] = [];
    const sources = ["append", "adoptNode"].map((how) => {
      const source = new DOMParser().parseFromString(
        "<div class='a b' title='t'><p>a</p><p>b</p><link rel=stylesheet href='data:text/css,'>" +
          "<input type=checkbox><select><option>x</option><option selected>y</option></select></div>",
        "text/html"
      );
      const node = source.body.firstElementChild!;
      expect([node.childNodes.length, node.children.length]).toEqual([5, 5]);
      expect(node.getElementsByTagName("p")).toHaveLength(2);
      expect((node.querySelector("input") as HTMLInputElement).type).toBe("checkbox");
      expect((node.querySelector("select") as HTMLSelectElement).selectedIndex).toBe(1);
      expect([node.tagName, node.classList.length, node.attributes.length]).toEqual(["DIV", 2, 2]);
      expect(node.getAttributeNode("title")!.ownerDocument).toBe(source);
      expect((node.querySelector("link") as HTMLLinkElement).sheet).not.toBeUndefined();
      if (how === "append") {
        document.body.append(node);
      } else {
        document.adoptNode(node);
      }
      moved.push(node);
      return new WeakRef(source);
    });
    await collect();
    expect(sources.map((source) => source.deref() === undefined)).toEqual([true, true]);
    // The adopted node's lists still read its new tree, and stay live, and its attributes
    // belong to the new document, removed or not.
    for (const node of moved) {
      node.append(document.createElement("p"));
      expect([node.childNodes.length, node.children.length]).toEqual([6, 6]);
      expect((node.querySelector("input") as HTMLInputElement).type).toBe("checkbox");
      expect((node.querySelector("select") as HTMLSelectElement).selectedIndex).toBe(1);
      expect(node.getElementsByTagName("p")).toHaveLength(3);
      expect(node.lastChild!.ownerDocument).toBe(document);
      node.classList.add("c");
      expect([node.tagName, node.classList.length, node.attributes.length]).toEqual(["DIV", 3, 2]);
      const title = node.getAttributeNode("title")!;
      expect(title.ownerDocument).toBe(document);
      node.removeAttributeNode(title);
      expect([title.ownerDocument, node.attributes.length]).toEqual([document, 1]);
    }
  });

  it("reports the store's native memory to V8 as it grows and shrinks", () => {
    const { document, host, reclaim } = setup();
    const reported = (): number => document._native.reportedExternalMemory();
    const before = reported();
    // 30,000 nodes, at least 280 B each in the estimate (8.4 MB).
    host.innerHTML = "<p><b>x</b></p>".repeat(10_000);
    reclaim();
    const grown = reported();
    expect(grown - before).toBeGreaterThan(6 * 2 ** 20);
    host.innerHTML = "";
    reclaim();
    expect(grown - reported()).toBeGreaterThan(6 * 2 ** 20);
  });

  it("frees what a closed window's file removed, and keeps what script reaches", async () => {
    const { document, reclaim } = setup();
    const reported = (): number => document._native.reportedExternalMemory();
    const kept = document.createElement("section");
    kept.innerHTML = "<i>kept</i>";
    // A test renders 30,000 nodes and reads one, and its cleanup removes them: the removed
    // tree's root has no wrapper and holds a wrapped node.
    const host = document.body.firstElementChild!;
    function render(): void {
      host.innerHTML = `<div>${"<p><b>x</b></p>".repeat(10_000)}</div>`;
      expect(host.querySelector("b")!.textContent).toBe("x");
    }
    render();
    reclaim();
    const grown = reported();
    host.innerHTML = "";
    document.defaultView!.close();
    await collect();
    // The removed trees went with their wrappers, without a node-creating call (freed
    // slots still count their 80-byte records).
    expect(grown - reported()).toBeGreaterThan(5 * 2 ** 20);
    expect(kept.firstElementChild!.textContent).toBe("kept");
    // The document stays usable, as for a task that runs after a Jest teardown.
    kept.append(document.createElement("u"));
    expect(kept.innerHTML).toBe("<i>kept</i><u></u>");
  });

  it("lets a closed window's document go at the first collection", async () => {
    let collected = false;
    const registry = new FinalizationRegistry(() => {
      collected = true;
    });
    (() => {
      const window = new Window();
      const { document } = window;
      document.body.innerHTML = "<p><b>x</b></p>";
      // A static list's pins are registered in a process-wide registry, which holds the
      // document's TreeLinks until the list's cleanup runs.
      expect(document.querySelectorAll("b")).toHaveLength(1);
      window.close();
      registry.register(document, 0);
    })();
    await new Promise((resolve) => setTimeout(resolve, 0));
    gc();
    // One collection; the finalizer then needs a few turns to run.
    for (let turn = 0; turn < 5 && !collected; turn++) {
      await new Promise((resolve) => setTimeout(resolve, 5));
    }
    expect(collected).toBe(true);
  });

  it("frees churn under one parent while a :has() rule waits for a style read", () => {
    const window = new Window({
      html: "<!DOCTYPE html><style>section:has(> p.x) { color: red }</style><div id=c></div>"
    });
    const { document } = window;
    const counter = document.getElementById("c")!;
    // A style read creates the style engine, whose :has() invalidation wants removed
    // nodes kept until the next flush.
    expect(window.getComputedStyle(counter).color).toBe("rgb(0, 0, 0)");
    const reported = (): number => document._native.reportedExternalMemory();
    const before = reported();
    // One logged change however long it runs: without a bound, all 20,000 removed texts
    // (about 9 MB in the estimate) waited for a style read.
    for (let i = 0; i < 20_000; i++) {
      counter.textContent = String(i);
    }
    document.createElement("i");
    expect(reported() - before).toBeLessThan(3 * 2 ** 20);
    counter.innerHTML = "<section><p class=x></p></section>";
    expect(window.getComputedStyle(counter.firstElementChild!).color).toBe("rgb(255, 0, 0)");
  });

  it("counts string bytes, and sweeps removed trees that hold large ones early", async () => {
    const { document, host } = setup();
    const reported = (): number => document._native.reportedExternalMemory();
    const before = reported();
    // The report moves in steps of 256 KB.
    const text = document.createTextNode("x".repeat(2 ** 20));
    host.append(text);
    document.createElement("i");
    expect(reported() - before).toBeGreaterThan(2 ** 20);
    text.remove();
    const big = "x".repeat(64 * 1024);
    // 200 removed elements with 64 KB of text each: 12.8 MB their wrappers kept strong
    // until 4,096 wrappers were made. A sweep is due every 4 MB of new strings.
    for (let i = 0; i < 200; i++) {
      const pre = document.createElement("pre");
      pre.textContent = big + i;
      host.append(pre);
      pre.remove();
    }
    await collect();
    document.createElement("i");
    expect(reported() - before).toBeLessThan(4 * 2 ** 20);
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

  describe("wrappers of detached trees", () => {
    // A framework render: every node made and wrapped by script.
    function mount(document: Document, host: Element): Element {
      const card = document.createElement("div");
      for (let i = 0; i < 4; i++) {
        const item = document.createElement("p");
        item.append(document.createTextNode(`item ${i}`));
        card.append(item);
      }
      host.append(card);
      return card;
    }

    it("frees unmounted trees once script drops their wrappers", async () => {
      const { document, host, reclaim } = setup();
      for (let i = 0; i < 50; i++) {
        mount(document, host).remove();
      }
      document._sweepDetachedWrappers();
      await collect();
      // 50 trees of 9 nodes.
      expect(reclaim()).toBeGreaterThanOrEqual(400);
      expect(host.childNodes).toHaveLength(0);
      mount(document, host);
      expect(host.textContent).toBe("item 0item 1item 2item 3");
    });

    it("keeps a tree's wrappers while script holds any of them", async () => {
      const { document, host, reclaim } = setup();
      const card = mount(document, host);
      const first = card.firstChild as Element & { expando?: number };
      first.expando = 1;
      let clicks = 0;
      first.addEventListener("click", () => clicks++);
      const last = card.lastChild!;
      card.remove();
      document._sweepDetachedWrappers();
      await collect();
      expect(reclaim()).toBe(0);
      const again = last.parentNode!.firstChild as Element & { expando?: number };
      expect(again).toBe(first);
      expect(again.expando).toBe(1);
      host.append(last.parentNode!);
      document._sweepDetachedWrappers();
      await collect();
      (host.querySelector("p") as Element & { click(): void }).click();
      expect(clicks).toBe(1);
      expect((host.querySelector("p") as Element & { expando?: number }).expando).toBe(1);
    });

    it("keeps wrappers made after the sweep with the tree", async () => {
      const { document, host } = setup();
      host.innerHTML = "<section><div><p><b>x</b></p></div></section>";
      const b = host.querySelector("b")!;
      const section = host.firstChild!;
      section.remove();
      document._sweepDetachedWrappers();
      // Wrapped after the sweep, in the swept tree: it joins the tree's group.
      const div = b.parentNode!.parentNode as Element & { expando?: number };
      div.expando = 2;
      await collect();
      expect((section.firstChild as Element & { expando?: number }).expando).toBe(2);
      // Only the text node is held now; the rest stays with it.
      const text = b.firstChild!;
      document._sweepDetachedWrappers();
      await collect();
      expect(text.parentNode!.parentNode!.parentNode).toBe(div);
      expect(
        (text.parentNode!.parentNode!.parentNode as Element & { expando?: number }).expando
      ).toBe(2);
    });

    it("gives a lone wrapper a group when another joins it", async () => {
      const { document, host, reclaim } = setup();
      const div = document.createElement("div");
      div.innerHTML = "<p><b>x</b></p>";
      // The parser's own temporary nodes.
      reclaim();
      host.append(div);
      div.remove();
      // The div is its tree's only wrapper.
      document._sweepDetachedWrappers();
      const p = div.firstChild as Element & { expando?: number };
      p.expando = 5;
      await collect();
      expect((div.firstChild as Element & { expando?: number }).expando).toBe(5);
      host.append(div);
      expect(host.querySelector("p")).toBe(div.firstChild);
      div.remove();
      document._sweepDetachedWrappers();
      await collect();
      expect(reclaim()).toBe(0);
      expect((div.firstChild as Element & { expando?: number }).expando).toBe(5);
    });

    it("keeps nodes added to a swept tree, and moved ones, with it", async () => {
      const { document, host } = setup();
      const table = document.createElement("table");
      document._sweepDetachedWrappers();
      const added: (Element & { expando?: number })[] = [];
      for (let i = 0; i < 3; i++) {
        // A new node, a new subtree, and a node moved out of the document.
        const row = document.createElement("tr") as Element & { expando?: number };
        if (i === 1) {
          row.append(document.createElement("td"));
        }
        if (i === 2) {
          host.append(row);
        }
        row.expando = i;
        table.append(row);
        added.push(row);
        document._sweepDetachedWrappers();
      }
      const last = added[2]!;
      added.length = 0;
      await collect();
      expect(
        [...(last.parentNode as Element).childNodes].map(
          (row) => (row as Element & { expando?: number }).expando
        )
      ).toEqual([0, 1, 2]);
      host.append(table);
      expect(host.querySelector("td")!.parentNode).toBe(table.childNodes.item(1));
    });

    it("keeps a shadow root and template contents with their tree", async () => {
      const { document, host } = setup();
      const element = document.createElement("div") as unknown as Element & {
        attachShadow(init: { mode: "open" }): Node;
      };
      const shadow = element.attachShadow({ mode: "open" }) as Node & { expando?: number };
      shadow.expando = 3;
      shadow.appendChild(document.createElement("span"));
      const template = document.createElement("template") as unknown as Element & {
        content: Node & { expando?: number };
      };
      template.innerHTML = "<i>t</i>";
      template.content.expando = 4;
      element.append(template);
      host.append(element);
      element.remove();
      const span = shadow.firstChild!;
      document._sweepDetachedWrappers();
      await collect();
      const root = span.parentNode as Node & { host: Element };
      expect((root as Node & { expando?: number }).expando).toBe(3);
      const kept = root.host.firstChild as typeof template;
      expect(kept.content.expando).toBe(4);
      expect(kept.content.textContent).toBe("t");
    });

    it("frees a swept tree once the static lists over it are collected", async () => {
      const { document, host, reclaim } = setup();
      const unmount = (): void => {
        const card = mount(document, host);
        card.remove();
        expect(card.querySelectorAll("p")).toHaveLength(4);
      };
      for (let i = 0; i < 20; i++) {
        unmount();
      }
      document._sweepDetachedWrappers();
      await collect();
      // The lists' trees were left strong; their released pins queue them for the next sweep.
      document._sweepDetachedWrappers();
      await collect();
      expect(reclaim()).toBeGreaterThanOrEqual(20 * 9);
    });

    it("frees custom elements once their constructors ran and script dropped them", async () => {
      const { document, reclaim } = setup();
      const window = document.defaultView!;
      window.customElements.define("x-card", class extends window.HTMLElement {});
      for (let i = 0; i < 20; i++) {
        document.createElement("x-card").append(document.createElement("span"));
      }
      await collect();
      document._sweepDetachedWrappers();
      await collect();
      expect(reclaim()).toBeGreaterThanOrEqual(40);
    });

    it("frees parsed trees script touched, with or without events dispatched in them", async () => {
      const { document, host, reclaim } = setup();
      const window = document.defaultView!;
      const once = (dispatch: boolean): void => {
        host.innerHTML = "<div><section><p><button>x</button></p></section></div>";
        const button = host.querySelector("button")!;
        if (dispatch) {
          // The event path skips the unwrapped ancestors and caches them by id.
          button.dispatchEvent(new window.Event("click", { bubbles: true }));
        }
        host.innerHTML = "";
      };
      for (let i = 0; i < 20; i++) {
        once(i % 2 === 0);
      }
      // The trees' roots had no wrapper: a failed reclaim hands them to the sweep, once the
      // dispatches' brief pins are gone.
      reclaim();
      await Promise.resolve();
      document._sweepDetachedWrappers();
      await collect();
      expect(reclaim()).toBeGreaterThanOrEqual(20 * 5);
    });

    it("keeps nodes a static list holds", async () => {
      const { document, host, reclaim } = setup();
      const card = mount(document, host);
      card.remove();
      const list = card.querySelectorAll("p");
      document._sweepDetachedWrappers();
      await collect();
      reclaim();
      expect([...list].map((node) => node.textContent)).toEqual([
        "item 0",
        "item 1",
        "item 2",
        "item 3"
      ]);
    });
  });
});

// Objects a window or a node outlives: none of them may keep a closed window, a removed
// node or a dropped listener alive (t255's leak findings, F07). Objects are made in helper
// functions, so no test frame keeps the last one.
describe("what outlives a window or a node", () => {
  const tick = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));
  const collected = (references: WeakRef<object>[]): boolean[] =>
    references.map((reference) => reference.deref() === undefined);

  /** Collects garbage, sweeping `document`'s detached wrappers each round. */
  async function collectDetached(document: Document): Promise<void> {
    for (let round = 0; round < 6; round++) {
      document._sweepDetachedWrappers();
      gc();
      await tick(1);
    }
  }

  async function useAndClose(
    layout: boolean,
    use: (window: Window, target: Element) => void
  ): Promise<WeakRef<Window>> {
    const window = new Window({
      html: "<!DOCTYPE html><body><div style='width:10px;height:10px'></div></body>",
      layout,
      width: 800,
      height: 600
    });
    use(window, window.document.body.firstElementChild!);
    // Let the observation step run.
    await tick(25);
    window.close();
    return new WeakRef(window);
  }

  async function closedWindowsCollected(
    layout: boolean,
    use: (window: Window, target: Element) => void
  ): Promise<boolean[]> {
    const references: WeakRef<Window>[] = [];
    for (let i = 0; i < 3; i++) {
      references.push(await useAndClose(layout, use));
    }
    await collect();
    return collected(references);
  }

  it("collects closed windows with observers nobody disconnected", async () => {
    const all = [true, true, true];
    expect(
      await closedWindowsCollected(true, (window, target) =>
        new window.ResizeObserver(() => {}).observe(target)
      )
    ).toEqual(all);
    expect(
      await closedWindowsCollected(true, (window, target) =>
        new window.IntersectionObserver(() => {}).observe(target)
      )
    ).toEqual(all);
    expect(
      await closedWindowsCollected(true, (window, target) => {
        const observer = new window.ResizeObserver(() => {});
        observer.observe(target);
        setTimeout(() => observer.unobserve(target), 10);
      })
    ).toEqual(all);
  });

  it("collects a closed window whose animation is still running", async () => {
    expect(
      await closedWindowsCollected(false, (_window, target) => {
        target.animate({ opacity: [0, 1] }, 4000);
      })
    ).toEqual([true, true, true]);
  });

  it("keeps the process alive for an animation only while script waits for it", async () => {
    const timers = (): number =>
      process.getActiveResourcesInfo().filter((type) => type === "Timeout").length;
    const window = new Window();
    const target = window.document.createElement("div");
    window.document.body.append(target);
    const animation = target.animate({ opacity: [0, 1] }, 4000);
    await animation.ready;
    expect(animation.playState).toBe("running");
    // The finish timer counts once script listens for `finish`, and goes at close.
    const unwatched = timers();
    animation.addEventListener("finish", () => {});
    const watched = timers();
    window.close();
    expect([watched - unwatched, timers() - unwatched]).toEqual([1, 0]);
  });

  it("collects a removed animated element, and keeps its fill while it lives", async () => {
    const window = new Window();
    const { document } = window;
    async function animateAndRemove(fill: FillMode): Promise<WeakRef<Element>> {
      const element = document.createElement("div");
      document.body.append(element);
      await element.animate({ opacity: [0, 0.5] }, { duration: 1, fill }).finished;
      element.remove();
      return new WeakRef(element);
    }
    const references = [await animateAndRemove("none"), await animateAndRemove("forwards")];
    // A removed element that keeps its animation shows the fill once reinserted.
    const kept = document.createElement("div");
    document.body.append(kept);
    await kept.animate({ opacity: [0, 0.5] }, { duration: 1, fill: "forwards" }).finished;
    kept.remove();
    window.getComputedStyle(document.body).opacity;
    await collectDetached(document);
    expect(collected(references)).toEqual([true, true]);
    document.body.append(kept);
    expect(window.getComputedStyle(kept).opacity).toBe("0.5");
    expect(document.getAnimations()).toHaveLength(1);
    window.close();
  });

  it("collects a removed shadow host after styles were read", async () => {
    const window = new Window();
    const { document } = window;
    function styledHost(): { host: Element; inner: Element } {
      const host = document.createElement("div");
      const root = host.attachShadow({ mode: "open" });
      root.innerHTML = "<style>i { color: red }</style><i>x</i>";
      document.body.append(host);
      return { host, inner: root.querySelector("i")! };
    }
    function removedHost(): WeakRef<object> {
      const { host, inner } = styledHost();
      window.getComputedStyle(inner).color;
      host.remove();
      return new WeakRef(host);
    }
    const references = [removedHost(), removedHost(), removedHost()];
    window.getComputedStyle(document.body).color;
    await collectDetached(document);
    expect(collected(references)).toEqual([true, true, true]);
    // A host attached later is still styled.
    expect(window.getComputedStyle(styledHost().inner).color).toBe("rgb(255, 0, 0)");
    window.close();
  });

  it("collects undefined custom elements removed by any path, and define() still upgrades", async () => {
    const window = new Window();
    const { document } = window;
    // A definition for another name makes the runtime run custom element reactions.
    window.customElements.define("x-other", class extends window.HTMLElement {});
    const host = document.body.appendChild(document.createElement("div"));
    const removals: ((host: Element) => void)[] = [
      (host) => host.firstChild!.remove(),
      (host) => (host.innerHTML = ""),
      (host) => (host.textContent = ""),
      (host) => host.replaceChildren()
    ];
    // What a framework test renders for an unregistered component or a stub.
    function removedStub(remove: (host: Element) => void): WeakRef<object> {
      const stub = host.appendChild(document.createElement("child-stub"));
      stub.appendChild(document.createElement("span"));
      remove(host);
      return new WeakRef(stub);
    }
    const references = removals.map(removedStub);
    const connected = host.appendChild(document.createElement("child-stub"));
    await collectDetached(document);
    expect(collected(references)).toEqual([true, true, true, true]);

    class Stub extends window.HTMLElement {}
    window.customElements.define("child-stub", Stub);
    expect(connected).toBeInstanceOf(Stub);
    window.close();
  });

  it("drops a signal's abort listener with the listener it removes", async () => {
    const window = new Window();
    const { document } = window;
    const controller = new window.AbortController();
    const removed = document.createElement("div");
    const once = document.createElement("div");
    function listen(target: Element, options: { once?: boolean } = {}): WeakRef<object> {
      const callback = (): void => {};
      target.addEventListener("click", callback, { ...options, signal: controller.signal });
      if (target === removed) {
        target.removeEventListener("click", callback);
      }
      return new WeakRef(callback);
    }
    // Removed, run once, and on a target that is gone.
    const references = [
      listen(removed),
      listen(once, { once: true }),
      listen(document.createElement("div"))
    ];
    once.dispatchEvent(new window.Event("click"));
    await collectDetached(document);
    expect(collected(references)).toEqual([true, true, true]);
    expect(getEventListeners(controller.signal, "abort")).toHaveLength(0);
    // An abort still removes the listeners it was given for.
    let calls = 0;
    removed.addEventListener("click", () => calls++, { signal: controller.signal });
    controller.abort();
    removed.dispatchEvent(new window.Event("click"));
    expect(calls).toBe(0);
    window.close();
  });

  it("doesn't keep the named-property getters of controls that are gone", async () => {
    const before = formNamedGetterCount();
    function churnNames(): void {
      const window = new Window({ html: "<form id=f></form>" });
      const { document } = window;
      const form = document.getElementById("f") as unknown as Element & { elements: unknown };
      form.elements;
      for (let i = 0; i < 100; i++) {
        const input = document.createElement("input");
        input.setAttribute("name", `gone-${i}`);
        form.append(input);
        form.elements;
        input.remove();
        form.elements;
      }
      window.close();
    }
    churnNames();
    await collect();
    expect(formNamedGetterCount() - before).toBeLessThan(10);
  });
});

// Maps and caches that only grew (t254 M4, m2-m5 and low 16): each is dropped or bounded.
describe("what a document's caches keep", () => {
  const HTML = "http://www.w3.org/1999/xhtml";
  const SVG = "http://www.w3.org/2000/svg";
  const collected = (references: WeakRef<object>[]): boolean[] =>
    references.map((reference) => reference.deref() === undefined);

  /** Heap used after collecting garbage, sweeping `document`'s detached wrappers. */
  async function settledHeap(document?: Document): Promise<number> {
    for (let round = 0; round < 6; round++) {
      document?._sweepDetachedWrappers();
      gc();
      await new Promise((resolve) => setTimeout(resolve, 1));
    }
    return process.memoryUsage().heapUsed;
  }

  it("doesn't keep a removed node's former ancestors after it dispatched an event", async () => {
    const window = new Window();
    const { document } = window;
    function dispatchAndDetach(): { leaf: Element; ancestor: WeakRef<object> } {
      const root = document.createElement("section");
      const ancestor = root.appendChild(document.createElement("div"));
      const leaf = ancestor.appendChild(document.createElement("span"));
      document.body.append(root);
      leaf.dispatchEvent(new window.Event("x", { bubbles: true }));
      leaf.remove();
      root.remove();
      return { leaf, ancestor: new WeakRef(ancestor) };
    }
    const kept = [dispatchAndDetach(), dispatchAndDetach(), dispatchAndDetach()];
    await settledHeap(document);
    expect(collected(kept.map(({ ancestor }) => ancestor))).toEqual([true, true, true]);
    // The leaf dispatches along its new path.
    const seen: string[] = [];
    document.body.addEventListener("x", () => seen.push("body"));
    document.body.append(kept[0]!.leaf);
    kept[0]!.leaf.dispatchEvent(new window.Event("x", { bubbles: true }));
    expect(seen).toEqual(["body"]);
    window.close();
  });

  it("doesn't keep the text textContent read once the content is replaced", async () => {
    const window = new Window();
    const { document } = window;
    const element = document.body.appendChild(document.createElement("div"));
    element.innerHTML = `<p>${"x".repeat(4_000_000)}</p>`;
    const before = await settledHeap(document);
    expect(element.textContent.length).toBe(4_000_000);
    // Read again at the same version: the cached string.
    expect(element.textContent.length).toBe(4_000_000);
    element.innerHTML = "";
    expect(element.childNodes.length).toBe(0);
    expect((await settledHeap(document)) - before).toBeLessThan(1_000_000);
    expect(element.textContent).toBe("");
    window.close();
  });

  it("collects wrappers adopted into another document and frees their old copy", async () => {
    const window = new Window();
    const { document } = window;
    const helper = document.implementation.createHTMLDocument("");
    function adoptAndDrop(): WeakRef<object> {
      helper.body.innerHTML = "<div><span>x</span></div>";
      const node = document.adoptNode(helper.body.firstChild!);
      document.body.append(node);
      node.remove();
      return new WeakRef(node);
    }
    const references = [adoptAndDrop(), adoptAndDrop(), adoptAndDrop()];
    await settledHeap(document);
    expect(collected(references)).toEqual([true, true, true]);

    helper.body.innerHTML = "<div><span>x</span></div>";
    const node = helper.body.firstChild!;
    helper._native.reclaimRemovedNodes();
    document.adoptNode(node);
    // The old div, span and text go back to the helper's store once the adoption is done.
    await Promise.resolve();
    expect(helper._native.reclaimRemovedNodes()).toBeGreaterThanOrEqual(3);
    expect(node.ownerDocument).toBe(document);
    expect(node.textContent).toBe("x");

    // A static list made before the adoption still names the adopted wrapper.
    helper.body.innerHTML = "<p></p>";
    const list = helper.querySelectorAll("p");
    const paragraph = list.item(0)!;
    document.adoptNode(paragraph);
    await Promise.resolve();
    expect(list.item(0)).toBe(paragraph);
    window.close();
  });

  it("doesn't keep window named properties for the ids of closed windows", async () => {
    const ids = (round: number): string =>
      Array.from({ length: 2000 }, (_, i) => `<p id="r${round}-${i}"></p>`).join("");
    function useAndClose(round: number): void {
      const window = new Window({ html: `<!DOCTYPE html><body>${ids(round)}` });
      expect(window[`r${round}-1` as keyof Window]).toBe(
        window.document.getElementById(`r${round}-1`)
      );
      window.close();
    }
    useAndClose(0);
    const before = await settledHeap();
    for (let round = 1; round <= 5; round++) {
      useAndClose(round);
    }
    // A process-wide map kept about 260 B per id: 2.6 MB here.
    expect((await settledHeap()) - before).toBeLessThan(1_000_000);
  });

  it("bounds selector results cached between two mutations", async () => {
    const window = new Window();
    const { document } = window;
    const root = document.body.appendChild(document.createElement("div"));
    const query = (i: number): void => {
      document.querySelector(`[data-a='${i}']`);
      document.querySelectorAll(`[data-b='${i}']`);
      root.closest(`[data-c='${i}']`);
      void document.getElementsByClassName(`c${i}`).length;
    };
    query(0);
    const before = await settledHeap(document);
    for (let i = 1; i <= 5000; i++) {
      query(i);
    }
    // About 820 B per round stayed until the next mutation: 4 MB here.
    expect((await settledHeap(document)) - before).toBeLessThan(1_000_000);
    window.close();
  });

  it("gives createElementNS(HTML) elements the names createElement does, kept on the wrapper", () => {
    const window = new Window();
    const { document } = window;
    const element = document.createElementNS(HTML, "div");
    expect([element.localName, element.tagName, element.namespaceURI]).toEqual([
      "div",
      "DIV",
      HTML
    ]);
    expect(element).toBeInstanceOf(window.HTMLDivElement);
    // Nothing in the document's maps, which outlive the node.
    expect(document._recordedLocalName(element._nativeId)).toBeUndefined();
    expect(document.createElementNS(HTML, "Div")).toBeInstanceOf(window.HTMLUnknownElement);
    expect(document.createElementNS(HTML, "x:div").prefix).toBe("x");
    // Clones keep the namespace the store records, without a map entry.
    const tree = document.createElement("div");
    tree.append(document.createElementNS(SVG, "circle"), element, document.createElement("p"));
    const names = (node: Element): string[] =>
      [...node.children].map(
        (child) => `${child.namespaceURI} ${child.localName} ${child.tagName}`
      );
    expect(names(tree.cloneNode(true) as Element)).toEqual(names(tree));
    window.close();
  });
});

type FillMode = "none" | "forwards";

// Wrappers that outlive their node (t254's C4 and L1-L3, F08): each case matches Chromium.
describe("wrappers that outlive their node", () => {
  type WithExpando = { expando?: unknown };

  it("keeps the wrapper new Text() and new Comment() make", () => {
    const window = new Window("<!DOCTYPE html><body>");
    const { document } = window;
    const host = document.body.appendChild(document.createElement("div"));
    const text = new window.Text("x") as InstanceType<typeof window.Text> & WithExpando;
    const comment = new window.Comment("y");
    // ProcessingInstruction has no constructor (Chromium); createProcessingInstruction's.
    const instruction = document.createProcessingInstruction("t", "z");
    text.expando = 1;
    host.append(text, comment, instruction);
    expect(host.firstChild).toBe(text);
    expect((host.firstChild as WithExpando).expando).toBe(1);
    expect(text.nextSibling).toBe(comment);
    expect(comment.nextSibling).toBe(instruction);
    // Removed and held only by script: the store keeps them, as createTextNode()'s.
    text.remove();
    comment.remove();
    instruction.remove();
    host.innerHTML = "<b>1</b><i>2</i>";
    expect([text.data, comment.data, instruction.data]).toEqual(["x", "y", "z"]);
    host.append(text);
    expect(host.lastChild).toBe(text);
  });

  it("gives new Text() the window's document without building a window", () => {
    const window = new Window("<!DOCTYPE html><body>");
    const text = new window.Text("x");
    expect(text.ownerDocument).toBe(window.document);
    expect(new window.Comment("y").ownerDocument).toBe(window.document);
    expect(() => new window.ProcessingInstruction("t", "")).toThrow(TypeError);
    // A closed window's constructors fall back to the newest open window.
    const other = new Window("<!DOCTYPE html><body>");
    other.close();
    expect(new window.Text("z").ownerDocument).toBe(window.document);
  });

  async function dropped<T>(document: Document, make: () => T): Promise<T> {
    const value = make();
    for (let round = 0; round < 6; round++) {
      document._sweepDetachedWrappers();
      gc();
      await new Promise((resolve) => setTimeout(resolve, 1));
    }
    // A node-creating call frees what nothing holds.
    document.createElement("i");
    return value;
  }

  it("keeps the root of getElementsByTagName() and getElementsByTagNameNS() lists", async () => {
    const { document } = new Window("<!DOCTYPE html><body>");
    for (const make of [
      (root: Element) => root.getElementsByTagName("li"),
      (root: Element) => root.getElementsByTagName("LI"),
      (root: Element) => root.getElementsByTagNameNS("*", "li")
    ]) {
      const items = await dropped(document, () => {
        const root = document.createElement("ul") as Element & WithExpando;
        root.innerHTML = "<li>1</li><li>2</li>";
        root.expando = "root";
        return make(root);
      });
      document.body.append(document.createElement("p"));
      expect(items).toHaveLength(2);
      expect((items.item(0)!.parentNode as WithExpando).expando).toBe("root");
    }
  });

  it("follows the root of a getElementsByTagName() list into another document", () => {
    const { document } = new Window("<!DOCTYPE html><body>");
    const root = document.createElement("div");
    root.innerHTML = "<li></li>";
    const items = root.getElementsByTagName("li");
    const other = document.implementation.createHTMLDocument("");
    other.body.append(root);
    root.append(other.createElement("li"));
    expect(items).toHaveLength(2);
  });

  it("keeps the wrappers of a static list's nodes made after a sweep", async () => {
    const { document } = new Window("<!DOCTYPE html><body>");
    let clicks = 0;
    const list = await dropped(document, () => {
      const root = document.createElement("ul");
      root.innerHTML = "<li>1</li><li>2</li>";
      const item = root.querySelector("li")! as Element & WithExpando;
      item.expando = "kept";
      item.addEventListener("click", () => clicks++);
      // The tree's wrappers are now in a group the document holds weakly.
      document._sweepDetachedWrappers();
      return root.querySelectorAll("li");
    });
    const item = list.item(0)! as Element & WithExpando;
    item.dispatchEvent(new document.defaultView!.Event("click"));
    expect(item.expando).toBe("kept");
    expect(clicks).toBe(1);
  });

  it("parses document.open() and write() into the same store", () => {
    const window = new Window(
      "<!DOCTYPE html><body><div id=old class=k><b>x</b></div><p id=second></p>"
    );
    const { document } = window;
    const old = document.getElementById("old")! as Element & WithExpando;
    old.expando = "kept";
    const b = old.firstChild!;
    const body = document.body;
    const list = document.querySelectorAll("#old, #old b, #second");
    let fired = 0;
    old.addEventListener("x", () => fired++);
    document.open();
    expect(document.documentElement).toBeNull();
    document.write("<section id=new><i>n</i><i>m</i></section><p>1</p>");
    document.close();
    expect(document.body.innerHTML).toBe('<section id="new"><i>n</i><i>m</i></section><p>1</p>');
    // The old nodes are the old tree, detached, not nodes of the new document.
    expect(old.outerHTML).toBe('<div id="old" class="k"><b>x</b></div>');
    expect([old.expando, old.firstChild === b, old.parentNode === body]).toEqual([
      "kept",
      true,
      true
    ]);
    expect([old.isConnected, document.contains(old)]).toEqual([false, false]);
    expect([list.length, list.item(0) === old, list.item(1) === b, list.item(2)!.id]).toEqual([
      3,
      true,
      true,
      "second"
    ]);
    // open() erased the listeners of the document's nodes.
    old.dispatchEvent(new window.Event("x"));
    expect(fired).toBe(0);
    document.body.append(old);
    expect(document.getElementById("old")).toBe(old);
    expect(document.getElementById("new")!.outerHTML).toBe(
      '<section id="new"><i>n</i><i>m</i></section>'
    );
  });

  it("gives an opened document nothing was written to its elements at close()", () => {
    const { document } = new Window("<!DOCTYPE html><body><p>x");
    document.open();
    expect(document.childNodes).toHaveLength(0);
    document.close();
    expect(document.documentElement!.outerHTML).toBe("<html><head></head><body></body></html>");
    document.open();
    document.writeln("z");
    document.close();
    expect(document.body.innerHTML).toBe("z\n");
  });
});
