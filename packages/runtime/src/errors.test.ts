import { expect, it } from "vite-plus/test";
import { Window } from "./index.js";

it("throws DOMExceptions with the names and codes Chromium uses", () => {
  // Expected values were read from Chromium.
  const window = new Window();
  const { document } = window;
  const thrown = (action: () => unknown) => {
    try {
      action();
      return "ok";
    } catch (error) {
      const exception = error as { name: string; code: number };
      return `${exception.name}:${exception.code}:${error instanceof window.DOMException}`;
    }
  };
  const text = document.createTextNode("x");
  const div = document.createElement("div");
  const span = document.createElement("span");
  div.append(span);
  expect([
    thrown(() => text.appendChild(document.createElement("b"))),
    thrown(() => span.appendChild(div)),
    thrown(() => div.insertBefore(document.createElement("i"), document.createElement("u"))),
    thrown(() => div.removeChild(document.createElement("u"))),
    thrown(() => div.replaceChild(document.createElement("i"), document.createElement("u"))),
    thrown(() => document.appendChild(document.createElement("x"))),
    thrown(() => document.appendChild(document.createTextNode("x"))),
    thrown(() => div.appendChild(document.implementation.createDocumentType("html", "", ""))),
    thrown(() => document.createProcessingInstruction("1x", "y")),
    thrown(() => document.createProcessingInstruction("x", "?>")),
    thrown(() => document.createElement("1")),
    thrown(() => text.splitText(5))
  ]).toEqual([
    "HierarchyRequestError:3:true",
    "HierarchyRequestError:3:true",
    "NotFoundError:8:true",
    "NotFoundError:8:true",
    "NotFoundError:8:true",
    "HierarchyRequestError:3:true",
    "HierarchyRequestError:3:true",
    "HierarchyRequestError:3:true",
    "InvalidCharacterError:5:true",
    "InvalidCharacterError:5:true",
    "InvalidCharacterError:5:true",
    "IndexSizeError:1:true"
  ]);
  expect(window.DOMException.HIERARCHY_REQUEST_ERR).toBe(3);
});
