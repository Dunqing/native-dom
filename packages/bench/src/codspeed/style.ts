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
// CSS-in-JS rules in the shape antd's cssinjs inserts: one <style> per component, selectors
// scoped by a hash class in :where(), and values read from custom properties a theme root sets.
// In antd's suite about 93% of restyles are first styles of newly rendered elements (t871). No
// :first-child rules: with one, each insertion here also restyles the earlier components (t885).
const themeTokens = 120;
const themeCss = `.theme { ${Array.from(
  { length: themeTokens },
  (_, index) => `--token-${index}: rgb(${index}, ${(index * 7) % 256}, 200);`
).join(" ")} --token-size: 14px; --token-radius: 6px; --token-padding: 4px 15px; }`;
const componentParts = ["root", "icon", "label", "addon", "suffix", "content", "extra", "footer"];
const componentSheets = Array.from({ length: 30 }, (_, component) => {
  const scope = `:where(.css-h${component})`;
  const base = `${scope}.c${component}`;
  let sheet = `${base}-root { display: inline-flex; box-sizing: border-box; color: var(--token-${component}); font-size: var(--token-size); border-radius: var(--token-radius); padding: var(--token-padding); transition: all 0.2s; }`;
  sheet += `${base}-root:hover { color: var(--token-${component + 1}); }`;
  sheet += `${base}-root[disabled], ${base}-root.c${component}-disabled { opacity: 0.5; cursor: not-allowed; }`;
  sheet += `${base}-root.c${component}-lg { font-size: calc(var(--token-size) + 2px); }`;
  for (const [index, part] of componentParts.entries()) {
    sheet += `${base}-${part} { margin-inline-start: ${index}px; color: var(--token-${(component + index) % themeTokens}); background: var(--token-${(component * 3 + index) % themeTokens}, transparent); }`;
  }
  return sheet;
});
const renderedComponents = 20;

function cssInJsPage() {
  const window = new NativeWindow('<div class="theme"><main id="app"></main></div>');
  const document = window.document;
  for (const sheet of [themeCss, ...componentSheets]) {
    const style = document.createElement("style");
    style.textContent = sheet;
    document.head.appendChild(style);
  }
  // Built detached, so the measured call appends and styles them for the first time.
  const components = Array.from({ length: renderedComponents }, (_, index) => {
    const component = index % componentSheets.length;
    const root = document.createElement("div");
    root.className = `css-h${component} c${component}-root${index % 4 === 0 ? ` c${component}-lg` : ""}`;
    for (const part of componentParts) {
      const child = document.createElement("span");
      child.className = `css-h${component} c${component}-${part}`;
      child.textContent = part;
      root.appendChild(child);
    }
    return root;
  });
  const app = document.getElementById("app")!;
  // Builds the cascade data for the sheets, so the measured call styles only the new elements.
  consume(window.getComputedStyle(app).getPropertyValue("color").length);
  return { window, app, components };
}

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

export function cssInJsBenchmarks(): void {
  // A component renders, then a test reads its computed style, which styles the new subtree.
  benchEach(
    "getComputedStyle first styles under CSS-in-JS rules with custom properties",
    { setup: cssInJsPage, teardown: closeWindow },
    ({ window, app, components }) => {
      for (const component of components) {
        app.appendChild(component);
        // The last part: styling it needs its ancestors' styles too.
        const footer = component.lastElementChild!;
        consume(window.getComputedStyle(footer).getPropertyValue("color").length);
      }
    }
  );
}
