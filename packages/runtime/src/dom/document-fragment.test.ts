import { expect, it } from "vite-plus/test";
import { Comment, DocumentFragment, Window } from "../index.js";

it("supports comments, document fragments, and containment helpers", () => {
  const window = new Window();
  const fragment = window.document.createDocumentFragment();
  const section = window.document.createElement("section");
  const comment = window.document.createComment("marker");

  expect(fragment).toBeInstanceOf(DocumentFragment);
  expect(fragment.nodeType).toBe(11);
  expect(comment).toBeInstanceOf(Comment);
  expect(comment.nodeType).toBe(8);
  expect(comment.nodeValue).toBe("marker");
  comment.textContent = "updated";
  expect(comment.nodeValue).toBe("updated");
  const coercionComment = window.document.createComment("coerce");
  coercionComment.textContent = 0 as unknown as string;
  expect(coercionComment.nodeValue).toBe("0");
  coercionComment.nodeValue = true as unknown as string;
  expect(coercionComment.textContent).toBe("true");

  fragment.appendChild(section);
  fragment.appendChild(comment);
  expect(section.isConnected).toBe(false);

  window.document.body.appendChild(fragment);

  expect(fragment.childNodes.length).toBe(0);
  expect(section.isConnected).toBe(true);
  expect(section.parentElement).toBe(window.document.body);
  expect(window.document.body.contains(section)).toBe(true);
  expect(window.document.body.contains(comment)).toBe(true);
  expect(window.document.body.innerHTML).toBe("<section></section><!--updated-->");

  section.remove();
  expect(section.isConnected).toBe(false);
  expect(window.document.body.contains(section)).toBe(false);
});

it("keeps manually constructed document fragment parent identity stable", () => {
  const window = new Window();
  const fragment = new window.DocumentFragment();
  const first = window.document.createTextNode("");
  const second = window.document.createTextNode("");

  fragment.appendChild(first);
  fragment.appendChild(second);

  expect(first.parentNode).toBe(fragment);
  expect(second.parentNode).toBe(fragment);
  expect(() => fragment.insertBefore(window.document.createTextNode("next"), second)).not.toThrow();
  expect(fragment.childNodes.length).toBe(3);
});

it("supports DocumentFragment parent-node queries", () => {
  const window = new Window();
  const fragment = window.document.createDocumentFragment();
  const div = window.document.createElement("div");
  const span = window.document.createElement("span");

  div.id = "root";
  span.className = "item";
  span.textContent = "Item";
  div.appendChild(span);
  fragment.append("text", div, window.document.createComment("marker"));

  expect([...fragment.children]).toEqual([div]);
  expect(fragment.childElementCount).toBe(1);
  expect(fragment.firstElementChild).toBe(div);
  expect(fragment.lastElementChild).toBe(div);
  expect(fragment.querySelector(".item")).toBe(span);
  expect([...fragment.querySelectorAll("span")]).toEqual([span]);
  expect(fragment.getElementById("root")).toBe(div);
  expect(fragment.getElementById("missing")).toBeNull();
});
