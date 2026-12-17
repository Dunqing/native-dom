import { describe, expect, it } from "vite-plus/test";
import { HAPPY_DOM_API } from "../internal-symbols.js";
import {
  DOMRect,
  HTMLElement,
  type MutationRecord as NativeMutationRecord,
  type Node as NativeNode,
  Text,
  Window
} from "../index.js";
import { getRuntimeStats, resetRuntimeStats } from "../stats.js";

/** Resolves after `window`'s next rendering step, where observations are gathered. */
// Layout off, geometry is zero (docs/design/architecture.md): tests give the element a border
// box through a page-replaced getBoundingClientRect(), which the observers read.
function stubBorderBox(
  element: { getBoundingClientRect(): unknown },
  size: () => [number, number]
): void {
  element.getBoundingClientRect = () => {
    const [width, height] = size();
    return new DOMRect(0, 0, width, height) as never;
  };
}

/**
 * The end of the next rendering step: a task after its frame callbacks, since observers run
 * after the microtask checkpoint that follows the last callback, as in Chromium.
 */
function frame(window: Window): Promise<void> {
  return new Promise((resolve) =>
    window.requestAnimationFrame(() => window.setTimeout(() => resolve(), 0))
  );
}

describe("runtime observers", () => {
  it("supports DOMParser and XMLSerializer basics", () => {
    const window = new Window();
    const parsed = new window.DOMParser().parseFromString("<main><p>A</p></main>", "text/html");
    const element = window.document.createElement("div");
    const serializer = new window.XMLSerializer();

    element.innerHTML = "<span>B</span>";

    expect(parsed.body.innerHTML).toBe("<main><p>A</p></main>");
    expect(parsed.documentElement.outerHTML).toBe(
      "<html><head></head><body><main><p>A</p></main></body></html>"
    );
    expect(serializer.serializeToString(element)).toBe(
      '<div xmlns="http://www.w3.org/1999/xhtml"><span>B</span></div>'
    );
    expect(
      serializer.serializeToString(
        new window.DOMParser().parseFromString("<!doctype html><?xml?><main></main>", "text/html")
      )
    ).toBe(
      '<!DOCTYPE html><!--?xml?--><html xmlns="http://www.w3.org/1999/xhtml"><head></head><body><main></main></body></html>'
    );
    expect(serializer.serializeToString(window.document.createTextNode("x<y"))).toBe("x&lt;y");
    expect(serializer.serializeToString(window.document.createTextNode("\u00a0"))).toBe("\u00a0");
    expect(serializer.serializeToString(window.document.createComment("ok"))).toBe("<!--ok-->");
  });

  it("delivers basic mutation observer records asynchronously", async () => {
    const window = new Window("<section id='host'><p>Old</p></section>");
    const host = window.document.getElementById("host") as HTMLElement;
    const child = host.firstChild as HTMLElement;
    const records: string[] = [];
    const observer = new window.MutationObserver((mutations) => {
      for (const mutation of mutations) {
        records.push(
          [
            mutation.type,
            mutation.target.nodeName,
            mutation.attributeName ?? "",
            mutation.oldValue ?? "",
            mutation.addedNodes.length,
            mutation.removedNodes.length
          ].join(":")
        );
      }
    });

    observer.observe(host, {
      attributes: true,
      attributeOldValue: true,
      childList: true,
      characterData: true,
      characterDataOldValue: true,
      subtree: true
    });

    host.setAttribute("data-state", "ready");
    child.textContent = "New";
    host.appendChild(window.document.createElement("span"));
    host.removeChild(child);

    expect(records).toEqual([]);
    await Promise.resolve();

    expect(records).toEqual([
      "attributes:SECTION:data-state::0:0",
      // textContent replaces all children: one record, as in Chromium.
      "childList:P:::1:1",
      "childList:SECTION:::1:0",
      "childList:SECTION:::0:1"
    ]);
    observer.disconnect();
  });

  it("queues one childList record per multi-node insertion or replacement, as Chromium", () => {
    // Expectations recorded in Chromium 158.
    const window = new Window();
    const document = window.document;
    const describe = (node: NativeNode | null): string => {
      if (node === null) {
        return "null";
      }
      if (node instanceof Text) {
        return JSON.stringify(node.data);
      }
      return node instanceof HTMLElement && node.id !== "" ? node.id : node.nodeName;
    };
    const run = (html: string, act: (byId: (id: string) => HTMLElement) => void): string[] => {
      const root = document.createElement("div");
      root.innerHTML = html;
      document.body.append(root);
      const byId = (id: string) => root.querySelector(`#${id}`) as HTMLElement;
      const observer = new window.MutationObserver(() => {});
      observer.observe(root, { childList: true, subtree: true });
      act(byId);
      const records = observer
        .takeRecords()
        .map(
          (record) =>
            `${describe(record.target)} +[${[...record.addedNodes].map(describe).join(",")}] -[${[
              ...record.removedNodes
            ]
              .map(describe)
              .join(",")}] ${describe(record.previousSibling)} ${describe(record.nextSibling)}`
        );
      observer.disconnect();
      root.remove();
      return records;
    };
    const twoTexts = () => {
      const fragment = document.createDocumentFragment();
      fragment.append("11", "22");
      return fragment;
    };
    const items =
      '<p id="p"><i id="w"></i><i id="x"></i><i id="y"></i></p><b id="a"></b><b id="b"></b>';

    expect(run(items, (byId) => byId("p").append(byId("a"), byId("b"), "t"))).toEqual([
      "DIV +[] -[a] p b",
      "DIV +[] -[b] p null",
      'p +[a,b,"t"] -[] y null'
    ]);
    expect(run(items, (byId) => byId("p").prepend(byId("a"), byId("b")))).toEqual([
      "DIV +[] -[a] p b",
      "DIV +[] -[b] p null",
      "p +[a,b] -[] null w"
    ]);
    expect(run(items, (byId) => byId("p").insertBefore(twoTexts(), byId("x")))).toEqual([
      'p +["11","22"] -[] w x'
    ]);
    expect(run(items, (byId) => byId("x").replaceWith(byId("a"), byId("b")))).toEqual([
      "DIV +[] -[a] p b",
      "DIV +[] -[b] p null",
      "p +[a,b] -[x] w y"
    ]);
    expect(run(items, (byId) => byId("p").replaceChildren(byId("x")))).toEqual([
      "p +[x] -[w,x,y] null null"
    ]);
    expect(run(items, (byId) => byId("p").replaceChildren(byId("a"), "t"))).toEqual([
      "DIV +[] -[a] p b",
      'p +[a,"t"] -[w,x,y] null null'
    ]);
    expect(run(items, (byId) => byId("p").replaceChildren())).toEqual(["p +[] -[w,x,y] null null"]);
    expect(run(items, (byId) => byId("p").replaceChild(byId("a"), byId("x")))).toEqual([
      "DIV +[] -[a] p b",
      "p +[a] -[x] w y"
    ]);
    expect(run(items, (byId) => byId("p").replaceChild(byId("w"), byId("x")))).toEqual([
      "p +[] -[w] null x",
      "p +[w] -[x] null y"
    ]);
    expect(run(items, (byId) => byId("p").replaceChild(byId("y"), byId("x")))).toEqual([
      "p +[] -[y] x null",
      "p +[y] -[x] w null"
    ]);
    expect(run(items, (byId) => byId("p").replaceChild(twoTexts(), byId("x")))).toEqual([
      'p +["11","22"] -[x] w y'
    ]);
    expect(run(items, (byId) => byId("p").replaceChild(byId("x"), byId("x")))).toEqual([
      "p +[] -[x] w y",
      "p +[x] -[] w y"
    ]);
    expect(
      run(items, (byId) => {
        byId("p").textContent = "new";
      })
    ).toEqual(['p +["new"] -[w,x,y] null null']);
    expect(
      run(items, (byId) => {
        byId("x").outerHTML = "<u></u><s></s>";
      })
    ).toEqual(["p +[U,S] -[x] w y"]);

    const fragment = twoTexts();
    const [first, second] = [...fragment.childNodes];
    const fragmentObserver = new window.MutationObserver(() => {});
    fragmentObserver.observe(fragment, { childList: true });
    document.body.appendChild(fragment);
    const fragmentRecords = fragmentObserver.takeRecords();
    expect(fragmentRecords).toHaveLength(1);
    expect([...fragmentRecords[0]!.removedNodes]).toEqual([first, second]);
    expect(fragmentRecords[0]!.previousSibling).toBeNull();
    expect(fragmentRecords[0]!.nextSibling).toBeNull();
  });

  it("includes attributeNamespace on mutation records", async () => {
    const window = new Window();
    const target = window.document.createElement("div");
    const records: NativeMutationRecord[] = [];
    const observer = new window.MutationObserver((batch) => {
      records.push(...batch);
    });

    observer.observe(target, { attributes: true });
    target.setAttribute("data-state", "ready");
    await Promise.resolve();

    expect(window.MutationRecord).toBeTypeOf("function");
    expect(records[0]).toBeInstanceOf(window.MutationRecord);
    expect(records[0]?.attributeNamespace).toBeNull();
  });

  it("matches subtree observers through the link mirror, without native ancestor lookups", () => {
    resetRuntimeStats(true);
    try {
      const window = new Window("<main><section><span></span></section></main>");
      const main = window.document.querySelector("main") as HTMLElement;
      const section = window.document.querySelector("section") as HTMLElement;
      const span = window.document.querySelector("span") as HTMLElement;
      const observer = new window.MutationObserver(() => {});

      observer.observe(main, { childList: true, subtree: true });
      observer.observe(section, { childList: true, subtree: true });

      resetRuntimeStats(true);
      span.appendChild(window.document.createTextNode("value"));

      const stats = getRuntimeStats();
      expect(stats.nativeCalls.contains ?? 0).toBe(0);
      expect(stats.nativeCalls.ancestorPathIds ?? 0).toBe(0);
      observer.disconnect();
    } finally {
      resetRuntimeStats(false);
    }
  });

  it("defers a parentless element's attributes while observers watch other nodes", async () => {
    resetRuntimeStats(true);
    const window = new Window("<main></main>");
    const main = window.document.querySelector("main") as HTMLElement;
    const records: NativeMutationRecord[] = [];
    const observer = new window.MutationObserver((list) => records.push(...list));
    observer.observe(window.document, { attributes: true, childList: true, subtree: true });

    resetRuntimeStats(true);
    try {
      // In React's order: children first, then the element's own attributes. The label
      // defers its attributes; the card has a child, so its attributes apply at once, where
      // selectors run from the label see them.
      const label = window.document.createElement("span");
      label.setAttribute("class", "label");
      const card = window.document.createElement("div");
      card.appendChild(label);
      card.setAttribute("id", "card");
      card.style.color = "red";
      expect(label.closest("#card")).toBe(card);
      main.appendChild(card);

      const stats = getRuntimeStats();
      expect(stats.nativeCalls.setAttribute).toBe(2);
      expect(stats.nativeCalls.appendChildWithAttributeAndTextInit).toBe(1);
      expect(stats.nativeCalls.appendChildWithElementInit ?? 0).toBe(0);
    } finally {
      resetRuntimeStats(false);
    }
    expect(main.innerHTML).toBe(
      '<div id="card" style="color: red;"><span class="label"></span></div>'
    );

    // A parentless element passed to observe() still gets its records.
    const detached = window.document.createElement("p");
    observer.observe(detached, { attributes: true, attributeOldValue: true });
    detached.setAttribute("title", "a");
    detached.setAttribute("title", "b");

    await Promise.resolve();
    expect(
      records.map((record) => [
        record.type,
        record.target.nodeName,
        record.attributeName,
        record.oldValue
      ])
    ).toEqual([
      ["childList", "MAIN", null, null],
      ["attributes", "P", "title", null],
      ["attributes", "P", "title", "a"]
    ]);
    observer.disconnect();
  });

  it("disconnects document mutation observers when the window closes", async () => {
    const window = new Window();
    const target = window.document.createElement("div");
    const records: NativeMutationRecord[] = [];
    const observer = new window.MutationObserver((batch) => records.push(...batch));

    window.document.body.appendChild(target);
    observer.observe(target, { attributes: true });
    target.setAttribute("data-before", "1");
    window[HAPPY_DOM_API].close();
    target.setAttribute("data-after", "2");

    expect(observer.takeRecords()).toEqual([]);
    await Promise.resolve();
    expect(records).toEqual([]);
  });

  it("keeps happyDOM.close bound to the native close implementation", async () => {
    const nativeClose = Window.prototype.close;
    const window = new Window();
    const target = window.document.createElement("div");
    const records: NativeMutationRecord[] = [];
    const observer = new window.MutationObserver((batch) => records.push(...batch));

    window.document.body.appendChild(target);
    observer.observe(target, { attributes: true });

    try {
      Window.prototype.close = () => {};
      target.setAttribute("data-before", "1");
      window[HAPPY_DOM_API].close();
      target.setAttribute("data-after", "2");

      await Promise.resolve();
      expect(records).toEqual([]);
    } finally {
      Window.prototype.close = nativeClose;
    }
  });

  it("normalizes mutation observer options", async () => {
    const window = new Window();
    const target = window.document.createElement("div");
    const text = window.document.createTextNode("old");
    const records: string[] = [];

    target.appendChild(text);
    new window.MutationObserver((batch) => {
      for (const mutation of batch) {
        records.push(`${mutation.type}:${mutation.attributeName ?? ""}:${mutation.oldValue ?? ""}`);
      }
    }).observe(target, {
      attributeFilter: ["DATA-STATE"],
      attributeOldValue: true,
      subtree: true,
      characterDataOldValue: true
    });

    target.setAttribute("data-state", "ready");
    target.setAttribute("data-other", "ignored");
    text.data = "new";
    await Promise.resolve();

    // The filter matches local names as given (Chromium): "DATA-STATE" isn't "data-state".
    expect(records).toEqual(["characterData::old"]);

    const observer = new window.MutationObserver(() => {});
    expect(() => observer.observe(target, {})).toThrow(/must set at least one/);
    expect(() => observer.observe(target, { attributes: false, attributeOldValue: true })).toThrow(
      /attributeOldValue/
    );
    expect(() =>
      observer.observe(target, { attributes: false, attributeFilter: ["data-state"] })
    ).toThrow(/attributeFilter/);
    expect(() =>
      observer.observe(target, { characterData: false, characterDataOldValue: true })
    ).toThrow(/characterDataOldValue/);
  });

  it("reports mutation observer sibling metadata for removals", async () => {
    const window = new Window("<section id='host'><span>A</span><span>B</span></section>");
    const host = window.document.getElementById("host") as HTMLElement;
    const first = host.firstChild as HTMLElement;
    const second = first.nextSibling as HTMLElement;
    const records: string[] = [];

    new window.MutationObserver((batch) => {
      for (const mutation of batch) {
        records.push(
          [
            mutation.type,
            mutation.target.nodeName,
            mutation.attributeName ?? "",
            mutation.previousSibling?.nodeName ?? "",
            mutation.nextSibling?.nodeName ?? "",
            mutation.addedNodes.length,
            mutation.removedNodes.length
          ].join(":")
        );
      }
    }).observe(host, { childList: true, attributes: true, attributeOldValue: true });

    host.removeAttribute("missing");
    host.setAttribute("data-state", "ready");
    host.setAttribute("data-state", "ready");
    host.removeChild(first);
    await Promise.resolve();

    expect(records).toEqual([
      "attributes:SECTION:data-state:::0:0",
      "attributes:SECTION:data-state:::0:0",
      `childList:SECTION:::${second.nodeName}:0:1`
    ]);
  });

  it("sets textContent through native mutations", () => {
    const window = new Window();
    const element = window.document.createElement("div");

    element.textContent = "Updated";
    window.document.body.appendChild(element);

    expect(element.textContent).toBe("Updated");
    expect(window.document.body.innerHTML).toBe("<div>Updated</div>");
  });

  it("queues basic ResizeObserver entries", async () => {
    const window = new Window();
    window.devicePixelRatio = 2;
    const element = window.document.createElement("div");
    element.style.width = "120px";
    element.style.height = "40px";
    element.style.padding = "4px 6px";
    element.style.border = "2px solid black";
    window.document.body.appendChild(element);
    // The content box plus padding and borders.
    let content: [number, number] = [120, 40];
    stubBorderBox(element, () => [content[0] + 16, content[1] + 12]);
    const batches: Array<Array<InstanceType<typeof window.ResizeObserverEntry>>> = [];
    const observer = new window.ResizeObserver((entries) => {
      batches.push([...entries]);
    });

    observer.observe(element);
    // Sizes are read at the next rendering step, as in browsers.
    expect(observer.takeRecords()).toEqual([]);
    observer.observe(element);
    expect(() => observer.observe(element, { box: "bad" as never })).toThrow(TypeError);
    expect(() => observer.observe(element, null as never)).not.toThrow();
    await Promise.resolve();
    expect(batches).toEqual([]);

    observer.unobserve(element);
    observer.observe(element, { box: "content-box" });
    await frame(window);

    expect(batches).toHaveLength(1);
    expect(batches[0][0]).toBeInstanceOf(window.ResizeObserverEntry);
    expect(batches[0][0].target).toBe(element);
    expect(batches[0][0].contentRect.width).toBe(120);
    expect(batches[0][0].contentRect.height).toBe(40);
    expect(batches[0][0].contentBoxSize[0]).toBeInstanceOf(window.ResizeObserverSize);
    expect(batches[0][0].contentBoxSize[0].inlineSize).toBe(120);
    expect(batches[0][0].borderBoxSize[0].inlineSize).toBe(136);
    expect(batches[0][0].borderBoxSize[0].blockSize).toBe(52);
    expect(batches[0][0].devicePixelContentBoxSize[0].inlineSize).toBe(240);

    // Several changes before a rendering step are one observation.
    // A style change makes the observer measure again.
    element.style.width = "180px";
    element.style.height = "50px";
    element.style.width = "200px";
    content = [200, 50];
    expect(observer.takeRecords()).toEqual([]);
    await Promise.resolve();
    expect(batches).toHaveLength(1);
    await frame(window);
    expect(batches).toHaveLength(2);
    expect(batches[1][0].contentRect.width).toBe(200);
    expect(batches[1][0].contentRect.height).toBe(50);
    batches.splice(1, 1);

    element.style.height = "75px";
    content = [200, 75];
    await frame(window);
    expect(batches).toHaveLength(2);
    expect(batches[1][0].contentRect.width).toBe(200);
    expect(batches[1][0].contentRect.height).toBe(75);

    element.style.height = "75px";
    await frame(window);
    expect(batches).toHaveLength(2);

    // Without padding and borders, the border box is the content box.
    element.removeAttribute("style");
    content = [260, 90];
    stubBorderBox(element, () => content);
    await frame(window);
    expect(batches).toHaveLength(3);
    expect(batches[2][0].contentRect.width).toBe(260);
    expect(batches[2][0].contentRect.height).toBe(90);

    observer.disconnect();
  });

  it("keeps attribute record order and old values while skipping unneeded reads", async () => {
    const window = new Window();
    const document = window.document;
    document.body.innerHTML =
      '<section id="outer"><div id="target"></div></section><aside></aside>';
    const outer = document.getElementById("outer")!;
    const target = document.getElementById("target")!;
    const aside = document.querySelector("aside")!;
    // Count old-value reads of the target's attributes in the native store,
    // which internal reads reach without the overridable getAttribute().
    let reads = 0;
    const native = (document as unknown as { _native: { getAttribute: Function } })._native;
    const nativeGetAttribute = native.getAttribute.bind(native);
    const targetId = (target as unknown as { _nativeId: number })._nativeId;
    native.getAttribute = (id: number, name: string) => {
      if (id === targetId) {
        reads++;
      }
      return nativeGetAttribute(id, name);
    };
    const plain: NativeMutationRecord[] = [];
    const withOld: NativeMutationRecord[] = [];
    const filtered: NativeMutationRecord[] = [];
    const elsewhere: NativeMutationRecord[] = [];
    const plainObserver = new window.MutationObserver((batch) => plain.push(...batch));
    plainObserver.observe(target, { attributes: true, childList: true });
    const filteredObserver = new window.MutationObserver((batch) => filtered.push(...batch));
    filteredObserver.observe(outer, { subtree: true, attributeFilter: ["data-b"] });
    const elsewhereObserver = new window.MutationObserver((batch) => elsewhere.push(...batch));
    elsewhereObserver.observe(aside, { subtree: true, attributes: true, attributeOldValue: true });

    // No interested observer asks for old values: none are read.
    target.setAttribute("data-a", "1");
    target.setAttribute("data-b", "1");
    expect(reads).toBe(0);

    const withOldObserver = new window.MutationObserver((batch) => withOld.push(...batch));
    withOldObserver.observe(outer, { subtree: true, attributes: true, attributeOldValue: true });
    target.setAttribute("data-a", "2");
    target.appendChild(document.createElement("i"));
    target.setAttribute("data-b", "2");
    target.setAttribute("data-a", "3");
    expect(reads).toBe(3);
    await Promise.resolve();

    const summary = (records: NativeMutationRecord[]) =>
      records.map((record) => `${record.type}:${record.attributeName ?? ""}:${record.oldValue}`);
    expect(summary(plain)).toEqual([
      "attributes:data-a:null",
      "attributes:data-b:null",
      "attributes:data-a:null",
      "childList::null",
      "attributes:data-b:null",
      "attributes:data-a:null"
    ]);
    expect(summary(withOld)).toEqual([
      "attributes:data-a:1",
      "attributes:data-b:1",
      "attributes:data-a:2"
    ]);
    expect(summary(filtered)).toEqual(["attributes:data-b:null", "attributes:data-b:null"]);
    expect(elsewhere).toEqual([]);
    // Each observer gets records of its own.
    expect(plain[2]).not.toBe(withOld[0]);
    expect(plain[2].target).toBe(target);

    // After a move, subtree observers follow the target's new ancestors; the old ones keep a
    // transient registration on it until their next delivery.
    aside.appendChild(target);
    plain.length = 0;
    withOld.length = 0;
    target.setAttribute("data-a", "4");
    await Promise.resolve();
    expect(summary(withOld)).toEqual(["attributes:data-a:3"]);
    expect(summary(elsewhere)).toEqual(["attributes:data-a:3"]);
    expect(summary(plain)).toEqual(["attributes:data-a:null"]);
    withOld.length = 0;
    target.setAttribute("data-a", "5");
    await Promise.resolve();
    expect(summary(withOld)).toEqual([]);
    for (const observer of [plainObserver, filteredObserver, elsewhereObserver, withOldObserver]) {
      observer.disconnect();
    }
  });

  it("keeps tree caches across attribute changes and refreshes them on tree changes", () => {
    const window = new Window();
    const document = window.document;
    document.body.innerHTML = "<ul><li>a</li><li>b</li></ul><p></p>";
    const list = document.querySelector("ul")!;
    const [first, second] = list.children;
    const paragraph = document.querySelector("p")!;
    const childNodes = list.childNodes;
    expect(childNodes.length).toBe(2);
    expect(list.textContent).toBe("ab");
    expect(list.contains(second)).toBe(true);
    expect(first.compareDocumentPosition(second)).toBe(4);

    first.setAttribute("data-x", "1");
    second.setAttribute("class", "y");
    expect(childNodes.length).toBe(2);
    expect(list.textContent).toBe("ab");
    expect(list.contains(second)).toBe(true);
    expect(first.compareDocumentPosition(second)).toBe(4);

    paragraph.appendChild(second);
    expect(childNodes.length).toBe(1);
    expect(list.textContent).toBe("a");
    expect(list.contains(second)).toBe(false);
    expect(first.compareDocumentPosition(second)).toBe(4);
    list.insertBefore(second, first);
    expect(first.compareDocumentPosition(second)).toBe(2);
    second.firstChild!.nodeValue = "c";
    expect(list.textContent).toBe("ca");
    expect([...childNodes]).toEqual([second, first]);
  });

  it("records the removal from the old parent when a node is moved", async () => {
    const window = new Window();
    const document = window.document;
    document.body.innerHTML =
      '<section><i id="before"></i><p id="moved"></p><b id="after"></b></section>';
    const section = document.querySelector("section")!;
    const moved = document.getElementById("moved")!;
    const before = document.getElementById("before")!;
    const after = document.getElementById("after")!;
    const records: NativeMutationRecord[] = [];
    const observer = new window.MutationObserver((batch) => records.push(...batch));
    observer.observe(document, { childList: true, subtree: true });

    // Moving into a detached container, as Vue's KeepAlive does, leaves only
    // the removal in the observed tree.
    const storage = document.createElement("div");
    storage.insertBefore(moved, null);
    await Promise.resolve();
    expect(records).toHaveLength(1);
    expect(records[0].target).toBe(section);
    expect(records[0].removedNodes[0]).toBe(moved);
    expect(records[0].addedNodes).toHaveLength(0);
    expect(records[0].previousSibling).toBe(before);
    expect(records[0].nextSibling).toBe(after);

    // Moving within the observed tree records the removal, then the insertion.
    records.length = 0;
    section.insertBefore(moved, after);
    section.appendChild(before);
    await Promise.resolve();
    expect(
      records.map((record) => [
        record.removedNodes.length,
        record.addedNodes.length,
        (record.removedNodes[0] as unknown as Element | undefined)?.id ?? null,
        (record.previousSibling as Element | null)?.id ?? null,
        (record.nextSibling as Element | null)?.id ?? null
      ])
    ).toEqual([
      [0, 1, null, "before", "after"],
      [1, 0, "before", null, "moved"],
      [0, 1, null, "after", null]
    ]);
    expect(records.every((record) => record.target === section)).toBe(true);
    observer.disconnect();
  });

  it("calls ResizeObservers back in creation order with a checkpoint after each (Chromium)", async () => {
    const window = new Window();
    const element = window.document.createElement("div");
    element.style.width = "100px";
    element.style.height = "10px";
    window.document.body.appendChild(element);
    const log: string[] = [];
    const first = new window.ResizeObserver(() => {
      log.push("first");
      queueMicrotask(() => queueMicrotask(() => log.push("microtask")));
    });
    const second = new window.ResizeObserver(() => log.push(`second after ${log.join(",")}`));
    // The second is scheduled first; creation order still decides.
    second.observe(element);
    first.observe(element);
    await frame(window);
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(log).toEqual(["first", "microtask", "second after first,microtask"]);
    first.disconnect();
    second.disconnect();
  });

  it("broadcasts deeper changes in the same step and reports a loop for shallower ones", async () => {
    const window = new Window();
    const document = window.document;
    const parent = document.createElement("div");
    const child = document.createElement("div");
    parent.style.width = "100px";
    child.style.width = "50px";
    parent.appendChild(child);
    document.body.appendChild(parent);
    // No layout here: sizes follow the style width.
    stubBorderBox(parent, () => [parseFloat(parent.style.width), 10]);
    stubBorderBox(child, () => [parseFloat(child.style.width), 10]);
    const log: string[] = [];
    const errors: string[] = [];
    window.addEventListener("error", (event) => {
      errors.push((event as unknown as { message: string }).message);
      event.preventDefault();
    });
    let step = 0;
    let resizeParent = false;
    const observer = new window.ResizeObserver((entries) => {
      for (const entry of entries) {
        const name = entry.target === parent ? "parent" : "child";
        log.push(
          `${step}:${name}:${entry.contentRect.width}${errors.length > 0 ? " after the error" : ""}`
        );
        if (name === "parent" && child.style.width === "50px") {
          // Deeper than the parent: observed again in this step.
          child.style.width = "60px";
        } else if (name === "child" && resizeParent) {
          resizeParent = false;
          // Not deeper than the child: skipped until the next step, with a loop error.
          parent.style.width = "200px";
        }
      }
    });
    observer.observe(parent);
    observer.observe(child);
    await frame(window);
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(log).toEqual(["0:parent:100", "0:child:50", "0:child:60"]);
    expect(errors).toEqual([]);

    // The step that skips the parent ends with the error; a later one reports the parent.
    step = 1;
    resizeParent = true;
    child.style.width = "70px";
    await frame(window);
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(log.slice(3)).toEqual(["1:child:70", "1:parent:200 after the error"]);
    expect(errors).toEqual(["ResizeObserver loop completed with undelivered notifications."]);
    observer.disconnect();
  });

  it("sizes ResizeObserver entries without calling a mocked getComputedStyle", async () => {
    const window = new Window();
    const element = window.document.createElement("div");
    element.style.cssText = "width: 100px; height: 30px; padding: 4px";
    window.document.body.appendChild(element);
    stubBorderBox(element, () => [112, 42]);
    let mockedCalls = 0;
    window.getComputedStyle = (() => {
      mockedCalls++;
      return { paddingLeft: "0px" };
    }) as unknown as typeof window.getComputedStyle;
    const batches: Array<Array<InstanceType<typeof window.ResizeObserverEntry>>> = [];
    const observer = new window.ResizeObserver((entries) => {
      batches.push([...entries]);
    });

    observer.observe(element, { box: "border-box" });
    element.style.padding = "6px";
    await frame(window);

    expect(mockedCalls).toBe(0);
    expect(batches).toHaveLength(1);
    expect(batches[0][0].contentBoxSize[0].inlineSize).toBe(100);
    expect(batches[0][0].borderBoxSize[0].inlineSize).toBe(112);
    observer.disconnect();
  });

  it("tracks ResizeObserver box options for virtual size changes", async () => {
    const window = new Window();
    const element = window.document.createElement("div");
    const batches: Array<Array<InstanceType<typeof window.ResizeObserverEntry>>> = [];
    const observer = new window.ResizeObserver((entries) => {
      batches.push([...entries]);
    });
    element.style.cssText = "width: 100px; height: 30px; padding: 4px; border: 1px solid black";
    window.document.body.appendChild(element);
    // A 100 x 30 content box, as a browser lays it out.
    const frameSize = () => 2 * Number.parseFloat(element.style.padding) + 2;
    stubBorderBox(element, () => [100 + frameSize(), 30 + frameSize()]);

    observer.observe(element, { box: "content-box" });
    await frame(window);
    expect(batches).toHaveLength(1);
    element.style.padding = "10px";
    await frame(window);
    expect(batches).toHaveLength(1);

    observer.observe(element, { box: "border-box" });
    await frame(window);
    expect(batches).toHaveLength(2);
    expect(batches[1][0].borderBoxSize[0].inlineSize).toBe(122);

    element.style.padding = "12px";
    await frame(window);
    expect(batches).toHaveLength(3);
    expect(batches[2][0].contentBoxSize[0].inlineSize).toBe(100);
    expect(batches[2][0].borderBoxSize[0].inlineSize).toBe(126);

    observer.disconnect();
  });

  it("doesn't intersect contents that content-visibility: hidden skips", async () => {
    // Chromium 158: the skipped contents keep their boxes but stop intersecting.
    const window = new Window({ width: 800, height: 600, layout: true });
    window.document.body.innerHTML =
      "<div id=outer style='width:100px;height:50px'><div id=inner style='height:20px'>x</div></div>";
    const outer = window.document.getElementById("outer")!;
    const inner = window.document.getElementById("inner")!;
    const seen: Array<[string, boolean, number]> = [];
    const observer = new window.IntersectionObserver((entries) => {
      for (const entry of entries) {
        seen.push([entry.target.id, entry.isIntersecting, entry.intersectionRatio]);
      }
    });
    observer.observe(inner);
    observer.observe(outer);
    await frame(window);
    outer.style.setProperty("content-visibility", "hidden");
    await frame(window);
    expect(inner.getBoundingClientRect().height).toBe(20);
    outer.style.removeProperty("content-visibility");
    await frame(window);
    expect(seen).toEqual([
      ["inner", true, 1],
      ["outer", true, 1],
      ["inner", false, 0],
      ["inner", true, 1]
    ]);
    observer.disconnect();
  });

  it("queues initial IntersectionObserver entries", async () => {
    const window = new Window();
    const target = window.document.createElement("div");
    const root = window.document.createElement("main");
    target.style.width = "80px";
    target.style.height = "20px";
    root.style.width = "200px";
    root.style.height = "100px";
    window.document.body.append(root, target);
    stubBorderBox(target, () => [80, 20]);
    stubBorderBox(root, () => [200, 100]);
    const batches: Array<Array<InstanceType<typeof window.IntersectionObserverEntry>>> = [];
    const observer = new window.IntersectionObserver(
      (entries) => {
        batches.push([...entries]);
      },
      {
        rootMargin: "10px 5%",
        root,
        threshold: [1, 0.25, 0]
      }
    );

    expect(observer.root).toBe(root);
    expect(observer.rootMargin).toBe("10px 5% 10px 5%");
    expect(new window.IntersectionObserver(() => {}).rootMargin).toBe("0px 0px 0px 0px");
    expect(observer.thresholds).toEqual([0, 0.25, 1]);
    expect(() => new window.IntersectionObserver(null as never)).toThrow(TypeError);
    expect(() => new window.IntersectionObserver(() => {}, { rootMargin: "10em" })).toThrow(
      SyntaxError
    );
    expect(
      () => new window.IntersectionObserver(() => {}, { rootMargin: "1px 2px 3px 4px 5px" })
    ).toThrow(SyntaxError);
    expect(() => new window.IntersectionObserver(() => {}, { threshold: [-0.1] })).toThrow(
      RangeError
    );
    expect(
      () =>
        new window.IntersectionObserver(() => {}, {
          root: {} as never
        })
    ).toThrow(TypeError);
    expect(() => observer.observe({} as never)).toThrow(TypeError);
    expect(() => observer.unobserve({} as never)).toThrow(TypeError);

    observer.observe(target);
    // The first entry is computed at the next rendering step, as in browsers.
    expect(observer.takeRecords()).toEqual([]);
    await Promise.resolve();
    expect(batches).toEqual([]);
    await frame(window);
    expect(batches).toHaveLength(1);
    const [entry] = batches[0];
    expect(entry).toBeInstanceOf(window.IntersectionObserverEntry);
    expect(entry.target).toBe(target);
    expect(entry.boundingClientRect.width).toBe(80);
    expect(entry.rootBounds?.width).toBe(200);
    expect(entry.isIntersecting).toBe(false);
    expect(entry.intersectionRatio).toBe(0);

    observer.observe(target);
    await frame(window);
    expect(batches).toHaveLength(1);

    observer.unobserve(target);
    observer.observe(target);
    observer.disconnect();
    await frame(window);
    expect(batches).toHaveLength(1);
  });
});
