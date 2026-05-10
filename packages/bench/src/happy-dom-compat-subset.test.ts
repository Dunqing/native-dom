import { Window as HappyWindow } from "happy-dom";
import { describe, expect, it } from "vitest";
import { Window as NativeWindow } from "@native-dom/runtime";

// Selected compatibility checks derived from happy-dom's MIT-licensed suite.
// Upstream: https://github.com/capricorn86/happy-dom
// Pinned commit: cd6f87ff6bcf9636294272e49c8265d12d8439ec

type WindowLike = {
  document: any;
};

function createNativeWindow(html = ""): WindowLike {
  return new NativeWindow(html) as WindowLike;
}

function createHappyWindow(html = ""): WindowLike {
  const window = new HappyWindow() as unknown as WindowLike;
  window.document.body.innerHTML = html;
  return window;
}

function compareWithHappyDom<T>(scenario: (window: WindowLike) => T): void {
  expect(scenario(createNativeWindow())).toEqual(scenario(createHappyWindow()));
}

describe("happy-dom selected compatibility subset", () => {
  it("matches body parsing, serialization, and query selectors", () => {
    const html = "<main id='app'><p class='item'>A</p><p class='item'>B</p></main>";

    expect(
      ((window: WindowLike) => {
        window.document.body.innerHTML = html;
        const app = window.document.getElementById("app");
        return {
          bodyHTML: window.document.body.innerHTML,
          firstItemText: window.document.querySelector(".item")?.textContent,
          itemTexts: [...window.document.querySelectorAll(".item")].map(
            (item: any) => item.textContent
          ),
          appText: app?.textContent
        };
      })(createNativeWindow())
    ).toEqual(
      ((window: WindowLike) => {
        window.document.body.innerHTML = html;
        const app = window.document.getElementById("app");
        return {
          bodyHTML: window.document.body.innerHTML,
          firstItemText: window.document.querySelector(".item")?.textContent,
          itemTexts: [...window.document.querySelectorAll(".item")].map(
            (item: any) => item.textContent
          ),
          appText: app?.textContent
        };
      })(createHappyWindow())
    );
  });

  it("matches core child mutation and traversal APIs", () => {
    compareWithHappyDom((window) => {
      const list = window.document.createElement("ul");
      const first = window.document.createElement("li");
      const second = window.document.createElement("li");
      const inserted = window.document.createElement("li");
      const replacement = window.document.createElement("li");
      const text = window.document.createTextNode("text");

      first.id = "first";
      second.id = "second";
      inserted.id = "inserted";
      replacement.id = "replacement";

      list.appendChild(first);
      list.appendChild(second);
      list.insertBefore(inserted, second);
      list.appendChild(text);
      const removed = list.replaceChild(replacement, inserted);
      list.removeChild(first);

      return {
        childNodes: [...list.childNodes].map((node: any) => node.nodeName),
        children: [...list.children].map((node: any) => node.id),
        firstChild: list.firstChild?.id,
        lastChild: list.lastChild?.nodeName,
        previousSibling: replacement.previousSibling?.nodeName ?? null,
        nextSibling: replacement.nextSibling?.id,
        removedParent: removed.parentNode === null,
        firstParent: first.parentNode === null
      };
    });
  });

  it("matches attributes, classList, dataset, and form basics", () => {
    compareWithHappyDom((window) => {
      const element = window.document.createElement("div");
      const input = window.document.createElement("input");
      const button = window.document.createElement("button");

      element.className = "panel selected";
      element.classList.add("active", "panel");
      element.classList.remove("selected");
      element.classList.toggle("active");
      element.classList.toggle("forced", true);
      element.dataset.userId = "42";
      element.setAttribute("data-mode", "test");
      input.value = "Ada";
      input.checked = true;
      button.disabled = true;

      return {
        className: element.className,
        classList: [...element.classList],
        datasetUserId: element.dataset.userId,
        datasetMode: element.dataset.mode,
        datasetKeys: Object.keys(element.dataset).sort(),
        hasDataUserId: element.hasAttribute("data-user-id"),
        value: input.value,
        checked: input.checked,
        disabled: button.disabled
      };
    });
  });

  it("matches basic click bubbling", () => {
    compareWithHappyDom((window) => {
      const parent = window.document.createElement("section");
      const button = window.document.createElement("button");
      const calls: string[] = [];

      button.addEventListener("click", (event: any) => {
        calls.push(`button:${event.target === button}:${event.currentTarget === button}`);
      });
      parent.addEventListener("click", (event: any) => {
        calls.push(`parent:${event.target === button}:${event.currentTarget === parent}`);
      });

      parent.appendChild(button);
      window.document.body.appendChild(parent);
      button.click();

      return calls;
    });
  });
});
