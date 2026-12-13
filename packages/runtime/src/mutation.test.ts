import { setFlagsFromString } from "node:v8";
import { runInNewContext } from "node:vm";
import { describe, expect, it, vi } from "vite-plus/test";
import { type ErrorEvent, type MutationRecord, type Node, type Text, Window } from "./index.js";
import { hasMutationObservers } from "./mutation.js";

setFlagsFromString("--expose-gc");
const gc = runInNewContext("gc") as () => void;

const describeRecord = (record: MutationRecord): string =>
  [
    record.type,
    (record.target as { nodeName?: string }).nodeName,
    record.attributeName,
    record.attributeNamespace,
    record.oldValue,
    record.addedNodes.length,
    record.removedNodes.length
  ].join("|");

describe("MutationObserver registrations", () => {
  it("records mutations of the observed document only", async () => {
    const window = new Window("<div id=a></div>");
    const other = new Window("<div id=b></div>");
    const created = window.document.implementation.createHTMLDocument("t");
    const records: MutationRecord[] = [];
    const observer = new window.MutationObserver((batch) => records.push(...batch));
    observer.observe(window.document, {
      attributes: true,
      childList: true,
      characterData: true,
      subtree: true
    });

    other.document.getElementById("b")!.setAttribute("class", "x");
    other.document.body.append(other.document.createElement("section"));
    created.body.innerHTML = "<p>x</p>";
    created.body.firstElementChild!.setAttribute("a", "1");
    await Promise.resolve();
    expect(records).toEqual([]);

    // A document with no registrations doesn't take the observed paths.
    expect(hasMutationObservers(window.document)).toBe(true);
    expect(hasMutationObservers(other.document)).toBe(false);
    expect(hasMutationObservers(created)).toBe(false);
    observer.disconnect();
    expect(hasMutationObservers(window.document)).toBe(false);
  });

  it("moves a node's registrations with it when another document adopts it", async () => {
    const window = new Window();
    const other = window.document.implementation.createHTMLDocument("t");
    const element = window.document.createElement("div");
    const records: MutationRecord[] = [];
    const observer = new window.MutationObserver((batch) => records.push(...batch));
    observer.observe(element, { attributes: true });
    other.body.append(element);
    expect(hasMutationObservers(window.document)).toBe(false);
    expect(hasMutationObservers(other)).toBe(true);
    element.setAttribute("a", "1");
    await Promise.resolve();
    expect(records.map(describeRecord)).toEqual(["attributes|DIV|a|||0|0"]);
    observer.disconnect();
  });

  it("keeps transient registrations on removed nodes until the next delivery", async () => {
    const window = new Window("<p id=p><span id=s>t</span></p>");
    const { document } = window;
    const records: MutationRecord[] = [];
    const observer = new window.MutationObserver((batch) => records.push(...batch));
    observer.observe(document.getElementById("p")!, {
      attributes: true,
      childList: true,
      characterData: true,
      subtree: true
    });
    const span = document.getElementById("s")!;
    const text = span.firstChild as unknown as Text;
    span.remove();
    span.setAttribute("after", "1");
    text.data = "u";
    span.append(document.createElement("em"));
    expect(observer.takeRecords().map(describeRecord)).toEqual([
      "childList|P||||0|1",
      "attributes|SPAN|after|||0|0",
      "characterData|#text||||0|0",
      "childList|SPAN||||1|0"
    ]);
    // takeRecords() leaves the transient registrations; the delivery removes them.
    span.setAttribute("after", "2");
    expect(observer.takeRecords().map(describeRecord)).toEqual(["attributes|SPAN|after|||0|0"]);
    span.setAttribute("after", "3");
    await Promise.resolve();
    expect(records.map(describeRecord)).toEqual(["attributes|SPAN|after|||0|0"]);
    span.setAttribute("later", "1");
    expect(observer.takeRecords()).toEqual([]);
    observer.disconnect();
  });

  it("keeps one transient registration per node however often it is removed", () => {
    const window = new Window("<p id=p></p>");
    const { document } = window;
    const p = document.getElementById("p")!;
    const child = document.createElement("i");
    const observer = new window.MutationObserver(() => {});
    observer.observe(document, { childList: true, subtree: true });
    for (let index = 0; index < 1000; index++) {
      p.appendChild(child);
      child.remove();
    }
    // The document's registration, and one transient one on the removed child.
    expect(document._mutationObservedNodes?.size).toBe(1);
    expect(document._mutationTransients?.get(child._nativeId)).toHaveLength(1);
    child.setAttribute("x", "1");
    expect(observer.takeRecords()).toHaveLength(2000);
    observer.disconnect();
  });

  it("matches by the target's ancestors once a document has transient registrations", () => {
    const window = new Window("<main><section><p id=p></p></section></main><aside></aside>");
    const { document } = window;
    const p = document.getElementById("p")!;
    const section = document.querySelector("section")!;
    const aside = document.querySelector("aside")!;
    const subtree = new window.MutationObserver(() => {});
    subtree.observe(section, { attributes: true, subtree: true });
    const direct = new window.MutationObserver(() => {});
    direct.observe(p, { attributes: true });
    const elsewhere = new window.MutationObserver(() => {});
    elsewhere.observe(aside, { attributes: true, subtree: true });
    // Many removed nodes with transient registrations from the section's subtree observer.
    for (let index = 0; index < 20; index++) {
      section.append(document.createElement("i"));
      section.lastChild!.remove();
    }
    expect(document._mutationTransients!.size).toBe(20);
    subtree.takeRecords();
    p.setAttribute("a", "1");
    expect(subtree.takeRecords().map(describeRecord)).toEqual(["attributes|P|a|||0|0"]);
    expect(direct.takeRecords().map(describeRecord)).toEqual(["attributes|P|a|||0|0"]);
    expect(elsewhere.takeRecords()).toEqual([]);
    section.setAttribute("b", "1");
    expect(subtree.takeRecords()).toHaveLength(1);
    expect(direct.takeRecords()).toEqual([]);
    for (const observer of [subtree, direct, elsewhere]) {
      observer.disconnect();
    }
  });

  it("drops a transient registration at the next checkpoint even without a record", async () => {
    const window = new Window("<p id=p><span id=s></span></p>");
    const { document } = window;
    const observer = new window.MutationObserver(() => {});
    // No childList: the removal queues no record, but still leaves a transient registration.
    observer.observe(document.getElementById("p")!, { attributes: true, subtree: true });
    const span = document.getElementById("s")!;
    span.remove();
    await Promise.resolve();
    span.setAttribute("after", "1");
    expect(observer.takeRecords()).toEqual([]);
    observer.disconnect();
  });

  it("delivers every observer at one checkpoint, in creation order (Chromium)", async () => {
    const window = new Window("<p id=p><q id=q></q></p>");
    const { document } = window;
    const p = document.getElementById("p")!;
    const q = document.getElementById("q")!;
    const order: string[] = [];
    const a = new window.MutationObserver(() => order.push("A"));
    const b = new window.MutationObserver(() => order.push("B"));
    const c = new window.MutationObserver(() => order.push("C"));
    c.observe(q, { attributes: true });
    b.observe(p, { attributes: true });
    a.observe(q, { childList: true });
    p.setAttribute("o", "1");
    void Promise.resolve().then(() => order.push("promise"));
    q.setAttribute("o", "1");
    q.append(document.createElement("u"));
    await Promise.resolve();
    await Promise.resolve();
    expect(order).toEqual(["A", "B", "C", "promise"]);
    for (const observer of [a, b, c]) {
      observer.disconnect();
    }
  });

  it("delivers records queued during a callback at the next checkpoint", async () => {
    const window = new Window("<q id=q></q>");
    const q = window.document.getElementById("q")!;
    const order: string[] = [];
    let calls = 0;
    const a = new window.MutationObserver(function (this: unknown, records) {
      order.push(`A${records.length}${this === a}`);
      if (calls++ < 2) {
        q.setAttribute("n", String(calls));
      }
    });
    const b = new window.MutationObserver((records) => order.push(`B${records.length}`));
    a.observe(q, { attributes: true });
    b.observe(q, { attributes: true });
    q.setAttribute("n", "x");
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(order).toEqual(["A1true", "B2", "A1true", "B1", "A1true"]);
    a.disconnect();
    b.disconnect();
  });

  it("reports a throwing callback to the window and goes on", async () => {
    const window = new Window();
    const { document } = window;
    const out: string[] = [];
    window.addEventListener("error", (event) => {
      out.push(`error:${((event as unknown as ErrorEvent).error as Error | null)?.message}`);
      event.preventDefault();
    });
    const first = new window.MutationObserver(() => {
      out.push("first");
      throw new Error("boom");
    });
    const second = new window.MutationObserver(() => out.push("second"));
    first.observe(document.body, { attributes: true });
    second.observe(document.body, { attributes: true });
    document.body.setAttribute("a", "1");
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(out).toEqual(["first", "error:boom", "second"]);
    first.disconnect();
    second.disconnect();
  });

  it("names namespaced attributes by local name and namespace", async () => {
    const window = new Window("<div id=a></div>");
    const element = window.document.getElementById("a")!;
    const xlink = "http://www.w3.org/1999/xlink";
    const records: MutationRecord[] = [];
    const observer = new window.MutationObserver((batch) => records.push(...batch));
    observer.observe(element, { attributes: true, attributeOldValue: true });
    element.setAttributeNS(xlink, "xlink:href", "#a");
    element.setAttributeNS(xlink, "xlink:href", "#b");
    element.removeAttributeNS(xlink, "href");
    await Promise.resolve();
    expect(records.map(describeRecord)).toEqual([
      `attributes|DIV|href|${xlink}||0|0`,
      `attributes|DIV|href|${xlink}|#a|0|0`,
      `attributes|DIV|href|${xlink}|#b|0|0`
    ]);

    // A filter matches null-namespace attributes only.
    const filtered: MutationRecord[] = [];
    const filteredObserver = new window.MutationObserver((batch) => filtered.push(...batch));
    filteredObserver.observe(element, { attributeFilter: ["href"] });
    element.setAttributeNS(xlink, "xlink:href", "#c");
    element.setAttribute("href", "#d");
    await Promise.resolve();
    expect(filtered.map(describeRecord)).toEqual(["attributes|DIV|href|||0|0"]);
    observer.disconnect();
    filteredObserver.disconnect();
  });

  it("keeps the old value an overlapping registration of the same observer asks for", () => {
    const window = new Window("<p><i></i></p>");
    const p = window.document.querySelector("p")!;
    const i = p.firstElementChild!;
    const observer = new window.MutationObserver(() => {});
    observer.observe(p, { attributes: true, subtree: true });
    observer.observe(i, { attributes: true, attributeOldValue: true });
    i.setAttribute("z", "1");
    i.setAttribute("z", "2");
    expect(observer.takeRecords().map((record) => record.oldValue)).toEqual([null, "1"]);
    observer.disconnect();
  });

  it("finds transient registrations when neither the link mirror nor the native ancestor list can answer", () => {
    const window = new Window("<section><span id=s><b id=b></b></span></section><aside></aside>");
    const { document } = window;
    const section = document.querySelector("section")!;
    const span = document.getElementById("s")!;
    const b = document.getElementById("b")!;
    const observer = new window.MutationObserver(() => {});
    observer.observe(section, { attributes: true, subtree: true });
    span.remove();
    expect(document._mutationTransients!.size).toBe(1);
    // Force the fallback: no parents from the mirror, and the native ancestor list throws.
    const read = vi.spyOn(document._links, "read").mockReturnValue(undefined);
    const ancestors = vi.spyOn(document._native, "ancestorPathIds").mockImplementation(() => {
      throw new Error("no ancestors");
    });
    try {
      span.setAttribute("on-span", "1");
      b.setAttribute("in-span", "1");
      section.setAttribute("on-section", "1");
      document.querySelector("aside")!.setAttribute("elsewhere", "1");
      expect(read).toHaveBeenCalled();
      expect(observer.takeRecords().map(describeRecord)).toEqual([
        "attributes|SPAN|on-span|||0|0",
        "attributes|B|in-span|||0|0",
        "attributes|SECTION|on-section|||0|0"
      ]);
      // With the observed node adopted elsewhere, the document has only the transient one.
      window.document.implementation.createHTMLDocument("t").body.append(section);
      expect(document._mutationObservedNodes).toBe(null);
      b.setAttribute("adopted", "1");
      expect(observer.takeRecords().map(describeRecord)).toEqual(["attributes|B|adopted|||0|0"]);
    } finally {
      read.mockRestore();
      ancestors.mockRestore();
      observer.disconnect();
    }
  });

  it("lets go of the collected nodes an observer that is never disconnected observed", async () => {
    const window = new Window();
    const { document } = window;
    const observer = new window.MutationObserver(() => {});
    const batch = 20_000;
    const observeBatch = (): void => {
      for (let index = 0; index < batch; index++) {
        observer.observe(document.createElement("p"), { attributes: true });
      }
    };
    // A WeakRef keeps its node alive until the job that made it ends, so each batch is a job.
    const heapAfterBatch = async (): Promise<number> => {
      observeBatch();
      for (let round = 0; round < 3; round++) {
        await new Promise((resolve) => setTimeout(resolve, 0));
        gc();
      }
      return process.memoryUsage().heapUsed;
    };
    await heapAfterBatch();
    const settled = await heapAfterBatch();
    let last = settled;
    for (let round = 0; round < 4; round++) {
      last = await heapAfterBatch();
    }
    // Each batch's references are pruned once the next one doubles the lists, so neither the
    // observer's nor the document's list grows past twice a batch.
    expect(document._mutationObservedNodes!.size).toBeLessThanOrEqual(2 * batch);
    // Unpruned, the observer keeps a reference for each of the four batches' 80k nodes (about
    // 1.9 MB more heap); pruned, the heap doesn't grow.
    expect(last - settled).toBeLessThan(500_000);
    observer.disconnect();
  });

  it("validates the callback and target", () => {
    const window = new Window();
    expect(() => new window.MutationObserver(undefined as never)).toThrow(TypeError);
    const observer = new window.MutationObserver(() => {});
    expect(() => observer.observe({} as never, { childList: true })).toThrow(TypeError);
    // An Attr can be observed, though no record targets it.
    expect(() =>
      observer.observe(window.document.createAttribute("x") as never, { attributes: true })
    ).not.toThrow();
  });
});

describe("MutationObserver record order (Chromium)", () => {
  const observe = (window: Window, node: Node) => {
    const observer = new window.MutationObserver(() => {});
    observer.observe(node, {
      childList: true,
      characterData: true,
      characterDataOldValue: true,
      subtree: true
    });
    return observer;
  };

  it("queues splitText()'s data change before its insertion", () => {
    const window = new Window("<p>hello</p>");
    const p = window.document.querySelector("p")!;
    const observer = observe(window, p);
    const range = window.document.createRange();
    range.setStart(p.firstChild!, 4);
    (p.firstChild as unknown as Text).splitText(2);
    expect(observer.takeRecords().map(describeRecord)).toEqual([
      "characterData|#text|||hello|0|0",
      "childList|P||||1|0"
    ]);
    // Live ranges still split as the DOM Standard has it.
    expect(range.startContainer).toBe(p.lastChild);
    expect(range.startOffset).toBe(2);
    observer.disconnect();
  });

  it("appends each following text node in turn in normalize()", () => {
    const window = new Window("<p>he</p>");
    const p = window.document.querySelector("p")!;
    p.append("llo", "", "!");
    const observer = observe(window, p);
    p.normalize();
    expect(observer.takeRecords().map(describeRecord)).toEqual([
      "characterData|#text|||he|0|0",
      "childList|P||||0|1",
      "childList|P||||0|1",
      "characterData|#text|||hello|0|0",
      "childList|P||||0|1"
    ]);
    expect(p.textContent).toBe("hello!");
    expect(p.childNodes.length).toBe(1);
    observer.disconnect();
  });

  it("changes both partial text nodes before moving the nodes between in extractContents()", () => {
    const window = new Window("<p>ab<i>cd</i>ef</p>");
    const p = window.document.querySelector("p")!;
    const observer = observe(window, p);
    const range = window.document.createRange();
    range.setStart(p.firstChild!, 1);
    range.setEnd(p.lastChild!, 1);
    const fragment = range.extractContents();
    expect(observer.takeRecords().map(describeRecord)).toEqual([
      "characterData|#text|||ab|0|0",
      "characterData|#text|||ef|0|0",
      "childList|P||||0|1"
    ]);
    expect([...fragment.childNodes].map((node) => node.textContent)).toEqual(["b", "cd", "e"]);
    expect(p.innerHTML).toBe("af");
    observer.disconnect();
  });

  it("does not observe shadow-tree mutations from a single document subtree observer", () => {
    const window = new Window();
    const { document } = window;
    const host = document.body.appendChild(document.createElement("div"));
    const root = host.attachShadow({ mode: "open" });
    const inner = root.appendChild(document.createElement("div"));
    const observer = new window.MutationObserver(() => {});

    observer.observe(document, { subtree: true, attributes: true, childList: true });
    inner.setAttribute("data-x", "1");
    root.append("Hi");
    expect(observer.takeRecords()).toEqual([]);

    host.setAttribute("data-light", "1");
    expect(observer.takeRecords().map((record) => record.type)).toEqual(["attributes"]);
    observer.disconnect();
  });
});
