// Attributes, inline style, computed style, layout geometry and the CSSOM.
import { benchEach, closeWindow, consume, NativeWindow, pageHtml } from "./shared.js";

// Rules of the kind component libraries ship: classes, states, attributes and
// structural pseudo-classes, so a restyle has selectors to match.
const css = `
  main { display: block; width: 800px; font: 14px/20px sans-serif; }
  ul { display: block; margin: 0; padding: 0 8px; }
  .item { display: flex; align-items: center; height: 24px; color: rgb(20, 20, 20); }
  .item.selected { background: rgb(230, 240, 255); font-weight: 600; }
  .item:nth-child(odd) { border-bottom: 1px solid rgb(240, 240, 240); }
  .item[data-state="open"] > button { color: rgb(0, 90, 200); }
  #app button { display: inline-block; padding: 2px 6px; margin-left: 4px; }
  li:hover button, li:focus-within button { outline: 1px solid blue; }
  [aria-expanded="true"] { text-decoration: underline; }
  @media (min-width: 600px) { .item { padding: 0 12px; } }
`;
const styledPageHtml = `<style>${css}</style>${pageHtml}`;
const rules = Array.from(
  { length: 200 },
  (_, index) => `.css-${index} { color: rgb(${index}, 0, 0); margin: ${index}px; }`
);
const widths = Array.from({ length: 250 }, (_, index) => `${index}px`);
const mainWidths = Array.from({ length: 25 }, (_, index) => `${600 - index * 8}px`);

function styledPage() {
  const window = new NativeWindow(styledPageHtml);
  const items = Array.from(window.document.querySelectorAll("li"));
  const buttons = Array.from(window.document.querySelectorAll("button"));
  return { window, items, buttons };
}

export function styleBenchmarks(): void {
  benchEach(
    "setAttribute getAttribute removeAttribute on 250 elements",
    { setup: styledPage, teardown: closeWindow },
    ({ buttons }) => {
      for (const button of buttons) {
        button.setAttribute("aria-expanded", "true");
        button.setAttribute("data-state", "open");
        consume(button.getAttribute("id")?.length ?? 0);
        consume(button.hasAttribute("data-state") ? 1 : 0);
        button.removeAttribute("data-state");
      }
    }
  );

  benchEach(
    "element.style set and read on 250 elements",
    { setup: styledPage, teardown: closeWindow },
    ({ items }) => {
      for (let index = 0; index < items.length; index++) {
        const style = items[index].style;
        style.width = widths[index];
        style.transform = "translateX(1px)";
        consume(style.width.length);
        style.removeProperty("transform");
      }
    }
  );

  benchEach(
    "getComputedStyle after class change",
    { setup: styledPage, teardown: closeWindow },
    ({ window, items }) => {
      for (let index = 0; index < 25; index++) {
        const item = items[index * 10];
        item.classList.toggle("selected");
        consume(window.getComputedStyle(item).getPropertyValue("font-weight").length);
      }
    }
  );

  benchEach(
    "getBoundingClientRect after width change",
    {
      setup: () => {
        // Layout is off by default (zero-sized geometry, as in jsdom); browser mode turns it on.
        const window = new NativeWindow({ html: styledPageHtml, layout: true });
        const main = window.document.querySelector("main") as unknown as HTMLElement;
        const buttons = Array.from(window.document.querySelectorAll("button"));
        return { window, main, buttons };
      },
      teardown: closeWindow
    },
    ({ main, buttons }) => {
      for (let index = 0; index < 25; index++) {
        main.style.width = mainWidths[index];
        consume(buttons[index * 10].getBoundingClientRect().width);
      }
    }
  );

  benchEach(
    "CSSOM insertRule 200 rules",
    {
      setup: () => {
        const window = new NativeWindow(styledPageHtml);
        const style = window.document.createElement("style");
        window.document.head.appendChild(style);
        return { window, sheet: (style as unknown as HTMLStyleElement).sheet as CSSStyleSheet };
      },
      teardown: closeWindow
    },
    ({ sheet }) => {
      // CSS-in-JS libraries such as Emotion append one rule at a time.
      for (const rule of rules) {
        sheet.insertRule(rule, sheet.cssRules.length);
      }
      consume(sheet.cssRules.length);
    }
  );
}
