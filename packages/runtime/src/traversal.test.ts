import { expect, it } from "vite-plus/test";
import { HTMLElement, Window } from "./index.js";

it("supports tree walking and scroll stubs", () => {
  const window = new Window("<main><p>A</p><!--note--><span>B</span></main>");
  const main = window.document.querySelector("main") as HTMLElement;
  const walker = window.document.createTreeWalker(main, window.NodeFilter.SHOW_ELEMENT);

  expect(walker.whatToShow).toBe(window.NodeFilter.SHOW_ELEMENT);
  expect(walker.nextNode()).toBe(main.firstChild);
  expect(walker.nextNode()).toBe(main.lastChild);
  expect(walker.nextNode()).toBeNull();

  const defaultWalker = window.document.createTreeWalker(main);
  expect(defaultWalker.whatToShow).toBe(0xffffffff);

  const rejectingWalker = window.document.createTreeWalker(main, window.NodeFilter.SHOW_ALL, {
    acceptNode: (node) =>
      node.nodeName === "P" ? window.NodeFilter.FILTER_REJECT : window.NodeFilter.FILTER_ACCEPT
  });
  expect(rejectingWalker.nextNode()).toBe(main.childNodes.item(1));

  const documentWalker = window.document.createTreeWalker(
    window.document,
    window.NodeFilter.SHOW_ELEMENT | window.NodeFilter.SHOW_COMMENT
  );
  expect(documentWalker.nextNode()).toBe(window.document.documentElement);
  expect(main.scrollIntoView()).toBeUndefined();
});

it("moves a NodeIterator's reference when its node is removed", () => {
  const window = new Window("<main><p>A</p><p>B</p><p>C</p></main>");
  const main = window.document.querySelector("main") as HTMLElement;
  const [first, second, third] = main.children;
  const iterator = window.document.createNodeIterator(main, window.NodeFilter.SHOW_ELEMENT);
  iterator.nextNode();
  iterator.nextNode();
  expect(iterator.nextNode()).toBe(second);

  second.remove();
  // The last node before the removed one, which is the first paragraph's text.
  expect(iterator.referenceNode).toBe(first.firstChild);
  expect(iterator.pointerBeforeReferenceNode).toBe(false);
  expect(iterator.nextNode()).toBe(third);
});

it("supports NodeIterator basics", () => {
  const window = new Window("<main><p>A</p><p>B</p><!--note--></main>");
  const main = window.document.querySelector("main") as HTMLElement;
  const iterator = window.document.createNodeIterator(main, window.NodeFilter.SHOW_ELEMENT);

  expect(window.NodeIterator).toBeTypeOf("function");
  expect(iterator.root).toBe(main);
  expect(iterator.nextNode()).toBe(main);
  expect(iterator.nextNode()).toBe(main.firstElementChild);
  expect(iterator.nextNode()).toBe(main.lastElementChild);
  expect(iterator.nextNode()).toBeNull();
  // The pointer is after the last node, so going back returns it first.
  expect(iterator.previousNode()).toBe(main.lastElementChild);
  expect(iterator.previousNode()).toBe(main.firstElementChild);

  const filtered = window.document.createNodeIterator(main, window.NodeFilter.SHOW_ALL, {
    acceptNode: (node) =>
      node.nodeType === window.Node.TEXT_NODE
        ? window.NodeFilter.FILTER_ACCEPT
        : window.NodeFilter.FILTER_SKIP
  });
  expect([filtered.nextNode()?.textContent, filtered.nextNode()?.textContent]).toEqual(["A", "B"]);
  expect(filtered.nextNode()).toBeNull();
});
