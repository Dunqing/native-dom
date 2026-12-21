import { expect, it } from "vite-plus/test";
import { Window } from "./index.js";

it("reads character data from the wrapper after the first read or write", () => {
  const { document } = new Window();
  document.body.innerHTML = "a<b>c</b><!--d-->";
  const text = document.body.firstChild as unknown as Text;
  const comment = document.body.lastChild!;
  expect([text.nodeValue, comment.nodeValue]).toEqual(["a", "d"]);
  text.nodeValue = "x";
  expect(text.nodeValue).toBe("x");
  text.appendData("y");
  expect(text.nodeValue).toBe("xy");
  text.deleteData(0, 1);
  expect(text.nodeValue).toBe("y");
  text.textContent = "z";
  expect([text.nodeValue, text.textContent]).toEqual(["z", "z"]);
  comment.nodeValue = null;
  expect(comment.nodeValue).toBe("");
  // A wrapper made after the write reads the store's value.
  expect(document.body.firstChild!.nodeValue).toBe("z");
});

it("reads merged text after normalize, with and without observers", () => {
  for (const observed of [false, true]) {
    const window = new Window();
    const { document } = window;
    const div = document.createElement("div");
    document.body.appendChild(div);
    const first = document.createTextNode("a");
    const second = document.createTextNode("b");
    div.append(first, second);
    expect([first.data, second.data]).toEqual(["a", "b"]);
    const records: string[] = [];
    if (observed) {
      new window.MutationObserver((list) => {
        for (const record of list) records.push(`${record.oldValue}>${record.target.nodeValue}`);
      }).observe(div, {
        characterData: true,
        characterDataOldValue: true,
        childList: true,
        subtree: true
      });
    }
    div.normalize();
    expect(first.data).toBe("ab");
    expect(div.firstChild).toBe(first);
    expect(first.nextSibling).toBeNull();
    if (observed) {
      return new Promise<void>((resolve) =>
        setTimeout(() => {
          expect(records).toContain("a>ab");
          resolve();
        }, 0)
      );
    }
  }
});

it("splits text and keeps both halves' cached data right", () => {
  const { document } = new Window();
  const text = document.createTextNode("hello");
  document.body.appendChild(text);
  expect(text.data).toBe("hello");
  const tail = text.splitText(2);
  expect([text.data, tail.data]).toEqual(["he", "llo"]);
});
