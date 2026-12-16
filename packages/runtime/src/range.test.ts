import { describe, expect, it } from "vite-plus/test";
import {
  type Element,
  HTMLElement,
  type HTMLInputElement,
  type HTMLTextAreaElement,
  Text,
  Window
} from "./index.js";

it("ignores nodes outside the document in selection changes, as Chromium does", () => {
  const window = new Window();
  const { document } = window;
  document.body.innerHTML = "<p>in</p>";
  const inside = document.querySelector("p")!.firstChild!;
  const detached = document.createElement("div");
  detached.textContent = "hello";
  const outside = detached.firstChild!;
  const selection = window.getSelection()!;

  selection.setBaseAndExtent(outside, 5, outside, 5);
  selection.collapse(outside, 1);
  selection.selectAllChildren(detached);
  const range = document.createRange();
  range.setStart(outside, 0);
  selection.addRange(range);
  expect(selection.rangeCount).toBe(0);

  selection.collapse(inside, 1);
  selection.extend(outside, 2);
  expect([selection.rangeCount, selection.focusNode, selection.focusOffset]).toEqual([
    1,
    inside,
    1
  ]);
  expect(selection.containsNode(outside)).toBe(false);

  // A connected shadow tree stays selectable.
  const host = document.createElement("div");
  document.body.append(host);
  const shadowText = host.attachShadow({ mode: "open" }).appendChild(document.createTextNode("x"));
  selection.collapse(shadowText, 1);
  expect(selection.rangeCount).toBe(1);
});

it("drops a queued selectionchange once the window is closed", async () => {
  const window = new Window();
  const { document } = window;
  document.body.innerHTML = "<p>one</p>";
  let events = 0;
  document.addEventListener("selectionchange", () => events++);
  window.getSelection()!.collapse(document.querySelector("p")!.firstChild, 1);
  window.close();
  await new Promise((resolve) => setTimeout(resolve, 0));
  expect(events).toBe(0);
});

it("queues one selectionchange per batch of document selection changes, as Chromium does", async () => {
  const window = new Window();
  const { document } = window;
  document.body.innerHTML = "<p>one</p><p>two</p>";
  const [first, second] = document.querySelectorAll("p");
  const selection = window.getSelection()!;
  let events = 0;
  document.addEventListener("selectionchange", () => events++);
  const nextTask = () => new Promise((resolve) => setTimeout(resolve, 0));

  selection.collapse(first!.firstChild, 1);
  selection.extend(second!.firstChild!, 2);
  expect(events).toBe(0);
  await nextTask();
  expect(events).toBe(1);

  // The same selection again changes nothing.
  selection.setBaseAndExtent(first!.firstChild!, 1, second!.firstChild!, 2);
  selection.removeAllRanges();
  selection.removeAllRanges();
  await nextTask();
  expect(events).toBe(2);
  selection.removeAllRanges();
  selection.collapse(first!.firstChild, 1);
  selection.collapse(first!.firstChild, 1);
  await nextTask();
  expect(events).toBe(3);
  selection.collapse(first!.firstChild, 1);
  await nextTask();
  expect(events).toBe(3);

  // A changed direction is a change.
  selection.setBaseAndExtent(first!.firstChild!, 1, second!.firstChild!, 2);
  await nextTask();
  selection.setBaseAndExtent(second!.firstChild!, 2, first!.firstChild!, 1);
  await nextTask();
  expect(events).toBe(5);
});

it("checks Selection arguments and ignores nodes outside the document, as Chromium does", () => {
  const window = new Window();
  const { document } = window;
  document.body.innerHTML = "<p>one</p>";
  const text = document.querySelector("p")!.firstChild!;
  const detached = document.createElement("p");
  const selection = window.getSelection()!;

  expect(() => selection.collapse(text, -1)).toThrow(
    expect.objectContaining({ name: "IndexSizeError" })
  );
  selection.collapse(detached, 0);
  expect(selection.rangeCount).toBe(0);
  const outside = document.createRange();
  outside.setStart(detached, 0);
  selection.addRange(outside);
  expect(selection.rangeCount).toBe(0);
  expect(() => selection.removeRange(null as never)).toThrow(TypeError);

  selection.collapse(text, 1);
  expect(selection.direction).toBe("none");
  selection.extend(detached, 0);
  expect(selection.focusOffset).toBe(1);
  expect(() => selection.extend(text, 9)).toThrow(
    expect.objectContaining({ name: "IndexSizeError" })
  );
  selection.extend(text, 0);
  expect(selection.direction).toBe("backward");
  expect([selection.anchorOffset, selection.focusOffset]).toEqual([1, 0]);
  selection.selectAllChildren(detached);
  expect(selection.anchorOffset).toBe(1);
  expect(() => (selection.setBaseAndExtent as (...args: unknown[]) => void)(text, 0, text)).toThrow(
    TypeError
  );

  // Moving the selection's range out of the document removes it.
  const range = selection.getRangeAt(0);
  range.setStart(detached, 0);
  expect(selection.rangeCount).toBe(0);
});

it("keeps a selection across shadow boundaries for getComposedRanges, as Chromium does", () => {
  const window = new Window();
  const { document } = window;
  document.body.innerHTML = "a<div></div>b";
  const host = document.querySelector("div")!;
  const shadowRoot = host.attachShadow({ mode: "closed" });
  shadowRoot.innerHTML = "hello, world";
  const shadowText = shadowRoot.firstChild!;
  const selection = window.getSelection()!;

  selection.setBaseAndExtent(shadowText, 7, document.body, 2);
  expect(selection.direction).toBe("forward");
  // The live range collapses, as a range's start and end in two trees do.
  expect(selection.isCollapsed).toBe(true);
  const [rescoped] = selection.getComposedRanges();
  expect([rescoped!.startContainer, rescoped!.startOffset]).toEqual([document.body, 1]);
  expect([rescoped!.endContainer, rescoped!.endOffset]).toEqual([document.body, 2]);
  const [composed] = selection.getComposedRanges({ shadowRoots: [shadowRoot] });
  expect([composed!.startContainer, composed!.startOffset]).toEqual([shadowText, 7]);
  expect(() => selection.getComposedRanges({ shadowRoots: [host] } as never)).toThrow(TypeError);
  selection.setBaseAndExtent(shadowText, 7, document.body, 1);
  expect(selection.direction).toBe("backward");
});

it("supports basic document ranges", () => {
  const window = new Window("<section><p>A</p><p>B</p></section>");
  const section = window.document.querySelector("section") as HTMLElement;
  const first = section.firstChild as HTMLElement;
  const range = window.document.createRange();

  range.selectNodeContents(section);

  expect(range.startContainer).toBe(section);
  expect(range.startOffset).toBe(0);
  expect(range.endContainer).toBe(section);
  expect(range.endOffset).toBe(2);
  expect(range.collapsed).toBe(false);
  expect(range.commonAncestorContainer).toBe(section);
  expect(String(range)).toBe("AB");
  expect([...range.cloneContents().childNodes].map((node) => node.nodeName)).toEqual(["P", "P"]);

  const fragment = range.createContextualFragment("<em>C</em>text");
  expect([...fragment.childNodes].map((node) => `${node.nodeName}:${node.textContent}`)).toEqual([
    "EM:C",
    "#text:text"
  ]);

  range.selectNode(first);
  expect(range.startContainer).toBe(section);
  expect(range.endOffset).toBe(1);
  range.collapse(true);
  expect(range.collapsed).toBe(true);
});

// Chromium 158 keeps a focused text control's selection inside the control: getSelection()
// is a caret before the control (before its shadow host), with the control's selected text.
it("moves the real selection into a focused text control when script replaced getSelection", () => {
  // Mattermost's utils tests replace document.getSelection with a plain object, then focus a
  // textarea. Chromium 158's focus steps use the document's own selection.
  const window = new Window();
  const { document } = window;
  document.body.innerHTML = "<p>page text</p><textarea>hello</textarea>";
  const selection = window.getSelection()!;
  selection.selectAllChildren(document.querySelector("p")!);
  const fake = { removeAllRanges() {}, addRange() {} };
  (document as unknown as { getSelection: () => unknown }).getSelection = () => fake;
  (window as unknown as { getSelection: () => unknown }).getSelection = () => fake;
  const textarea = document.querySelector("textarea") as unknown as HTMLTextAreaElement;
  textarea.focus();
  expect(document.activeElement).toBe(textarea);
  // The selection is in the control: reported as the point before it, as in Chromium.
  expect([
    selection.type,
    (selection.anchorNode as Element).localName,
    selection.anchorOffset
  ]).toEqual(["Caret", "body", 1]);
  window.close();
});

it("reports the selection of the text control it is in, as Chromium does", async () => {
  const window = new Window();
  const { document } = window;
  document.body.innerHTML =
    "<p>page text</p><input value='hello world'><textarea>hello world</textarea>" +
    "<input type=password value='secret\u{1F600}'><input type=number value=42><div></div>";
  const [input, password, number] = document.querySelectorAll(
    "input"
  ) as unknown as HTMLInputElement[];
  const textarea = document.querySelector("textarea") as unknown as HTMLTextAreaElement;
  const shadow = document.querySelector("div")!.attachShadow({ mode: "open" });
  shadow.innerHTML = "<input value='shadow val'>";
  const selection = window.getSelection()!;
  const events: string[] = [];
  document.addEventListener(
    "selectionchange",
    (e) => events.push((e.target as Element).localName ?? "document"),
    true
  );
  const read = () => [
    selection.type,
    (selection.anchorNode as Element).localName,
    selection.anchorOffset,
    selection.isCollapsed,
    selection.toString()
  ];
  const states: unknown[] = [];
  selection.selectAllChildren(document.querySelector("p")!);
  await new Promise((resolve) => setTimeout(resolve, 0));
  events.length = 0;
  input!.focus();
  states.push(read());
  input!.select();
  states.push(read());
  input!.setSelectionRange(2, 5);
  states.push(read());
  await new Promise((resolve) => setTimeout(resolve, 0));
  // Only the control's own selectionchange, not one for the page's selection moving.
  expect(events).toEqual(["input"]);
  selection.selectAllChildren(document.querySelector("p")!);
  states.push(read());
  input!.setSelectionRange(1, 4);
  input!.blur();
  states.push(read());
  textarea.select();
  states.push(read());
  // An unfocused control's selection doesn't move the page's.
  input!.setSelectionRange(0, 3);
  states.push(read());
  password!.select();
  states.push(read());
  number!.select();
  states.push(read());
  (shadow.querySelector("input") as unknown as HTMLInputElement).select();
  states.push(read());
  input!.select();
  const next = input!.nextSibling;
  input!.remove();
  states.push(read());
  // Put back in place, the control doesn't take the selection back.
  document.body.insertBefore(input!, next);
  states.push(read());
  expect(states).toEqual([
    ["Caret", "body", 1, true, ""],
    ["Range", "body", 1, true, "hello world"],
    ["Range", "body", 1, true, "llo"],
    ["Range", "p", 0, false, "page text"],
    ["Range", "body", 1, true, "ell"],
    ["Range", "body", 2, true, "hello world"],
    ["Range", "body", 2, true, "hello world"],
    // One bullet per character, as Chromium 158 masks an astral one.
    ["Range", "body", 3, true, "\u2022".repeat(7)],
    ["Range", "body", 4, true, "42"],
    ["Range", "body", 5, true, "shadow val"],
    ["Caret", "body", 1, true, ""],
    ["Caret", "body", 1, true, ""]
  ]);
});

// Each case selects the children of #c; the results are Chromium 158's (t790).
// Chromium 158 (t791 S-1 to S-3): the selection stays in a control that nodes are inserted
// before, and ends when the control is removed, even if it is put back. Moving the
// selection into a control fires selectionchange at the control, unless it is already there.
it("keeps the selection in a text control while the control stays, as Chromium does", async () => {
  const window = new Window();
  const { document } = window;
  document.body.innerHTML = "<p id=p>x</p><input id=c value='hello world'><button id=b></button>";
  const selection = window.getSelection()!;
  const input = document.getElementById("c") as unknown as HTMLInputElement;
  const events: string[] = [];
  document.addEventListener(
    "selectionchange",
    (event) => events.push((event.target as Element).id || "document"),
    true
  );
  const settle = () => new Promise((resolve) => window.setTimeout(resolve, 0));
  const read = () => [
    selection.type,
    selection.toString(),
    selection.anchorNode!.nodeName,
    selection.anchorOffset
  ];
  selection.selectAllChildren(document.getElementById("p")!);
  await settle();
  events.length = 0;
  input.focus();
  input.select();
  await settle();
  // Focus moved the selection: one event at the control, select() shares it.
  const states: unknown[] = [[...events], read()];
  input.before(document.createElement("span"));
  states.push(read());
  document.getElementById("b")!.focus();
  await settle();
  events.length = 0;
  input.focus();
  await settle();
  // Already in the control: no event.
  states.push([...events]);
  document.getElementById("b")!.focus();
  const next = input.nextSibling;
  input.remove();
  document.body.insertBefore(input, next);
  states.push(read());
  expect(states).toEqual([
    ["c"],
    ["Range", "hello world", "BODY", 1],
    ["Range", "hello world", "BODY", 1],
    [],
    ["Caret", "", "BODY", 1]
  ]);
});

it("serializes the selection as rendered text, as Chromium does", () => {
  const cases: [string, string][] = [
    ['<p>intro</p><p style="display:none">a1</p><p>b</p>', "intro\n\nb"],
    ["<div>a</div><div>b</div>", "a\nb"],
    ["a<br>b", "a\nb"],
    ["<p>  hello   world  </p>", "hello world"],
    ["<span> a </span> <span> b </span>", "a b"],
    ['<p>a<span style="visibility:hidden">X</span>b</p>', "ab"],
    ["<table><tr><td>a</td><td>b</td></tr><tr><td>c</td><td>d</td></tr></table>", "a\tb\nc\td"],
    ["<pre>a  b\n c</pre>", "a  b\n c"],
    ["<h1>T</h1><p>x</p>", "T\nx"],
    ["a<script>var x</script><style>p{}</style>b", "ab"],
    ['<p style="text-transform:uppercase">ab</p>', "AB"],
    ['<div style="display:flex"><span>a</span><span>b</span></div>', "a\nb"],
    ["a<select><option>o1</option></select>b<textarea>t</textarea>c", "abc"],
    ["<details><summary>S</summary>D</details>", "S"],
    ['<p>a</p><p style="position:absolute">b</p><p>c</p>', "a\n\nb\nc"],
    ["<p>a<br></p><p>b</p>", "a\n\nb"],
    ["x<p>a</p>y", "x\na\n\ny"],
    ["<label>L <input value=x></label> z", "L  z"],
    ["\n  <div>a</div>\n  <div>b</div>\n", "a\nb"],
    [
      "<table><tr><td>a</td><td><table><tr><td>x</td><td>y</td></tr></table></td><td>b</td></tr></table>",
      "a\t\nx\ty\nb"
    ]
  ];
  const window = new Window();
  const { document } = window;
  const selection = window.getSelection()!;
  const results = cases.map(([html]) => {
    document.body.innerHTML = `<div id=c>${html}</div>`;
    selection.selectAllChildren(document.getElementById("c")!);
    return selection.toString();
  });
  expect(results).toEqual(cases.map(([, text]) => text));
  // The range's own text stays the text data.
  expect(selection.getRangeAt(0).toString()).toBe("axyb");

  document.body.innerHTML = "<p id=a>  hello   world  </p><p id=b>bold</p>";
  const text = document.getElementById("a")!.firstChild!;
  const partial: string[] = [];
  // A collapsible space is rendered when text follows on its line, even past the range.
  selection.setBaseAndExtent(text, 0, text, 9);
  partial.push(selection.toString());
  selection.setBaseAndExtent(text, 4, document.getElementById("b")!.firstChild!, 2);
  partial.push(selection.toString());
  // A line break at the range's end is left out, unless the range starts in the block.
  selection.setBaseAndExtent(document.getElementById("a")!, 1, document.getElementById("b")!, 0);
  partial.push(selection.toString());
  // A boundary in a comment, a selection inside a hidden subtree, a closed shadow root.
  document.body.innerHTML = "<p id=a>a<!--xx-->b</p><div style='display:none'><p id=x>x</p></div>";
  const comment = document.getElementById("a")!.childNodes[1]!;
  selection.setBaseAndExtent(document.getElementById("a")!.firstChild!, 0, comment, 1);
  partial.push(selection.toString());
  selection.selectAllChildren(document.getElementById("x")!);
  partial.push(selection.toString());
  document.body.innerHTML = "<div id=c><div id=h>Hello</div></div>";
  document.getElementById("h")!.attachShadow({ mode: "closed" }).innerHTML = "<slot></slot>";
  selection.selectAllChildren(document.getElementById("c")!);
  partial.push(selection.toString());
  expect(partial).toEqual(["hello ", "llo world\n\nbo", "\n", "a", "", "Hello"]);
});

// Chromium 158 on the same markup (t791 S-4 to S-6): shadow-tree text takes its host's
// style, text slotted into a hidden slot isn't rendered, and an inline-block's own line
// edges drop their collapsible spaces.
it("serializes shadow trees, slots and inline-blocks as rendered text, as Chromium does", () => {
  const window = new Window();
  const { document } = window;
  const selection = window.getSelection()!;
  const results: string[] = [];
  const shadowText = (hostStyle: string, html: string) => {
    document.body.innerHTML = `<div id=h style="${hostStyle}"></div>`;
    const root = document.getElementById("h")!.attachShadow({ mode: "open" });
    root.innerHTML = html;
    const last = root.lastChild!;
    const end = last.nodeType === 3 ? (last as Text).data.length : last.childNodes.length;
    selection.setBaseAndExtent(root.firstChild!, 0, last, end);
    results.push(selection.toString());
  };
  shadowText("white-space:pre", "a   b");
  shadowText("visibility:hidden", "a b");
  shadowText("text-transform:uppercase", "<p>ab</p><p>cd</p>");
  const slotted = (light: string, shadow: string) => {
    document.body.innerHTML = `<x-t id=h>${light}</x-t>`;
    document.getElementById("h")!.attachShadow({ mode: "open" }).innerHTML = shadow;
    selection.selectAllChildren(document.body);
    results.push(selection.toString());
  };
  slotted(
    "<span slot=hidden>secret</span>visible",
    '<div style="display:none"><slot name=hidden></slot></div><slot></slot>'
  );
  slotted(
    "<span>a   b</span>",
    '<div style="white-space:pre;text-transform:uppercase"><slot></slot></div>'
  );
  for (const html of [
    "a<span style='display:inline-block'> b </span>c",
    "a <span style='display:inline-block'>b</span> c",
    "x<span style='display:inline-flex'> <b> y </b> z </span>w"
  ]) {
    document.body.innerHTML = `<div id=c>${html}</div>`;
    selection.selectAllChildren(document.getElementById("c")!);
    results.push(selection.toString());
  }
  expect(results).toEqual([
    "a   b",
    "",
    "AB\n\nCD",
    "visible",
    "A   B",
    "abc",
    "a b c",
    "x\ny\nzw"
  ]);
});

describe("live ranges", () => {
  function points(range: {
    startContainer: unknown;
    startOffset: number;
    endContainer: unknown;
    endOffset: number;
  }): unknown[] {
    return [range.startContainer, range.startOffset, range.endContainer, range.endOffset];
  }

  it("see a replaced node removed before its replacement is inserted, as Chromium does", () => {
    const replacements: Array<[string, (node: Element) => void]> = [
      [
        "replaceChild(fragment)",
        (node) => {
          const fragment = node.ownerDocument!.createDocumentFragment();
          fragment.append("1", "2");
          node.parentNode!.replaceChild(fragment, node);
        }
      ],
      ["replaceWith(two)", (node) => node.replaceWith("1", "2")],
      ["outerHTML", (node) => (node.outerHTML = "<q>1</q><q>2</q>")]
    ];
    for (const [name, replace] of replacements) {
      const { document } = new Window();
      document.body.innerHTML = "<div><i>a</i><b>b</b><u>cccc</u><s>d</s><em>e</em></div>";
      const parent = document.querySelector("div")!;
      const target = document.querySelector("u")!;
      const range = document.createRange();
      range.setStart(target.firstChild!, 1);
      range.setEnd(parent, 4);
      replace(target);
      expect([name, ...points(range)]).toEqual([name, parent, 2, parent, 5]);
    }
  });

  it("see insertBefore(node, node) remove and reinsert the node", () => {
    const { document } = new Window();
    document.body.innerHTML = "<div><i>a</i><b>bbbb</b><u>c</u></div>";
    const parent = document.querySelector("div")!;
    const bold = document.querySelector("b")!;
    const range = document.createRange();
    range.setStart(bold.firstChild!, 1);
    range.setEnd(parent, 3);
    parent.insertBefore(bold, bold);
    expect(points(range)).toEqual([parent, 1, parent, 3]);
  });

  it("track a range on a list while its children are removed from the end", () => {
    const { document } = new Window();
    const list = document.createElement("ul");
    document.body.append(list);
    for (let i = 0; i < 2000; i++) {
      list.append(document.createElement("li"));
    }
    const range = document.createRange();
    range.selectNodeContents(list);
    while (list.lastChild) {
      list.lastChild.remove();
      if (list.childNodes.length === 1000) {
        expect(points(range)).toEqual([list, 0, list, 1000]);
      }
    }
    expect(points(range)).toEqual([list, 0, list, 0]);
  });

  it("follow insertion, removal and character data changes", () => {
    const { document } = new Window();
    document.body.innerHTML = "<p><b>x</b>abcdef</p>";
    const paragraph = document.querySelector("p")!;
    const bold = paragraph.firstChild!;
    const text = paragraph.lastChild as Text;
    const range = document.createRange();
    range.setStart(bold.firstChild!, 1);
    range.setEnd(text, 4);

    paragraph.insertBefore(document.createElement("i"), bold);
    expect(points(range)).toEqual([bold.firstChild, 1, text, 4]);
    bold.remove();
    expect(points(range)).toEqual([paragraph, 1, text, 4]);

    text.replaceData(1, 2, "X");
    expect(points(range)).toEqual([paragraph, 1, text, 3]);
    text.data = "new";
    expect(points(range)).toEqual([paragraph, 1, text, 0]);
  });

  it("collapse on replaceChild(node, node) as on a removal and reinsertion", () => {
    const { document, MutationObserver } = new Window();
    document.body.innerHTML = "<div><span></span><b></b><i></i></div>";
    const div = document.querySelector("div")!;
    const bold = div.children.item(1)!;
    const range = document.createRange();
    range.setStart(div, 2);
    range.setEnd(div, 2);
    const observer = new MutationObserver(() => {});
    observer.observe(div, { childList: true });

    expect(div.replaceChild(bold, bold)).toBe(bold);
    expect(points(range)).toEqual([div, 1, div, 1]);
    expect(div.children.item(1)).toBe(bold);
    const records = observer.takeRecords();
    expect(records.map((r) => [r.removedNodes.length, r.addedNodes.length])).toEqual([
      [1, 0],
      [0, 1]
    ]);
  });

  it("disconnect and reconnect a custom element reinserted in place", () => {
    const window = new Window("<div id=d></div>");
    const log: string[] = [];
    window.customElements.define(
      "x-in-place",
      class extends window.HTMLElement {
        connectedCallback() {
          log.push("c");
        }
        disconnectedCallback() {
          log.push("d");
        }
      }
    );
    const { document } = window;
    const d = document.getElementById("d")!;
    const x = document.createElement("x-in-place");
    d.append(x);
    d.replaceChild(x, x);
    d.insertBefore(x, x);
    d.appendChild(x);
    expect(log.join("")).toBe("cdcdcdc");

    d.append("tail");
    const calls = (run: () => void) => {
      log.length = 0;
      run();
      return log.join("");
    };
    expect(calls(() => d.insertBefore(x, x.nextSibling))).toBe("dc");
    expect(calls(() => d.prepend(x))).toBe("dc");
    expect(calls(() => x.before(x))).toBe("dc");
    expect(calls(() => x.after(x))).toBe("dc");
    d.lastChild!.remove();
    expect(calls(() => d.append(x))).toBe("dc");
    // Same parent, other position: still a removal and an insertion.
    const y = d.appendChild(document.createElement("span"));
    expect(calls(() => d.replaceChild(x, y))).toBe("dc");
  });

  it("give addition records their siblings", () => {
    const { document, MutationObserver } = new Window();
    document.body.innerHTML = "<div><b></b><u></u></div>";
    const div = document.querySelector("div")!;
    const [b, u] = [...div.children];
    const observer = new MutationObserver(() => {});
    observer.observe(div, { childList: true });
    const i = document.createElement("i");
    div.insertBefore(i, u);
    const s = div.appendChild(document.createElement("s"));
    div.insertBefore(i, i);
    const added = observer
      .takeRecords()
      .filter((r) => r.addedNodes.length > 0)
      .map((r) => [r.addedNodes[0], r.previousSibling, r.nextSibling]);
    expect(added).toEqual([
      [i, b, u],
      [s, u, null],
      [i, b, u]
    ]);
  });

  it("move into the new node on splitText and back on normalize", () => {
    const { document } = new Window();
    document.body.innerHTML = "<p>abcdef</p>";
    const paragraph = document.querySelector("p")!;
    const text = paragraph.firstChild as Text;
    const range = document.createRange();
    range.setStart(text, 2);
    range.setEnd(text, 5);

    const tail = text.splitText(3);
    expect(points(range)).toEqual([text, 2, tail, 2]);
    paragraph.normalize();
    expect(points(range)).toEqual([text, 2, text, 5]);
    expect(paragraph.childNodes.length).toBe(1);
  });

  it("move with their nodes into another document", () => {
    const { document } = new Window();
    const container = document.createElement("div");
    const child = container.appendChild(document.createElement("span"));
    const range = document.createRange();
    range.selectNode(child);

    const other = document.implementation.createHTMLDocument("");
    other.body.append(container);
    child.remove();
    expect(points(range)).toEqual([container, 0, container, 0]);
  });

  it("surround contents and keep StaticRange points as given", () => {
    const { document, StaticRange } = new Window();
    document.body.innerHTML = "<p>abc</p>";
    const text = document.querySelector("p")!.firstChild!;
    const range = document.createRange();
    range.setStart(text, 1);
    range.setEnd(text, 2);
    range.surroundContents(document.createElement("em"));
    expect(document.body.innerHTML).toBe("<p>a<em>b</em>c</p>");

    const fixed = new StaticRange({
      startContainer: text,
      startOffset: 5,
      endContainer: text,
      endOffset: 5
    });
    text.remove();
    expect([fixed.startContainer, fixed.startOffset, fixed.collapsed]).toEqual([text, 5, true]);
  });
});
