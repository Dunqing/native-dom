// Accessible names from ::before/::after content on the action path, against Vitest's
// Chromium mode (Playwright 1.66, Chromium 158): an action resolves its locator in
// Playwright, which reads `content` alternative text; expect.element and the locator
// methods resolve with Vitest's in-page engine, which strips only the outer quotes of
// the whole value. The expected names are Playwright's (locator.ariaSnapshot() in
// Chromium 158); the file passes unchanged in Chromium mode.
import { afterEach, expect, test } from "vitest";
import { page } from "vitest/browser";

const cases: Record<string, [content: string, name: string]> = {
  alt: [`"\\ea50" / ""`, "Beta"],
  altAttr: [`"x" / "alt " attr(data-a)`, "Betaalt Z"],
  strings: [`"a\\"b" "c"`, 'Betaa"bc'],
  counter: [`counter(x)`, "Beta"],
  block: [`"q"; display: block`, "Beta q"],
  hidden: [`"q"; visibility: hidden`, "Beta"],
  noAlt: [`"\\ea50"`, "Beta\uea50"],
  altCounter: [`"q" / counter(x)`, "Beta"]
};

afterEach(() => {
  document.body.innerHTML = "";
  document.head.querySelector("style[data-pseudo-names]")?.remove();
});

function render(id: string) {
  const style = document.createElement("style");
  style.dataset.pseudoNames = "";
  style.textContent = `#${id}::after { content: ${cases[id][0]} }`;
  document.head.append(style);
  document.body.innerHTML = `<h2 id=${id} data-a=Z>Beta</h2>`;
  const clicks: string[] = [];
  document.body.addEventListener("click", (event) => clicks.push((event.target as Element).id));
  return clicks;
}

for (const [id, [, name]] of Object.entries(cases)) {
  test(`an action finds the heading named "${name}" from ::after { content: ${cases[id][0]} }`, async () => {
    const clicks = render(id);
    await page.getByRole("heading", { name, exact: true }).click({ timeout: 1000 });
    expect(clicks).toEqual([id]);
  });
}

test("hover resolves the alternative-text name too", async () => {
  render("alt");
  let hovered = false;
  document.getElementById("alt")!.addEventListener("pointerover", () => (hovered = true));
  await page.getByRole("heading", { name: "Beta", exact: true }).hover({ timeout: 1000 });
  expect(hovered).toBe(true);
});

test("expect.element and the locator methods keep the in-page engine's names", async () => {
  render("alt");
  const before = Object.getOwnPropertyDescriptor(window, "getComputedStyle");
  await page.getByRole("heading", { name: "Beta", exact: true }).click({ timeout: 1000 });
  // The action restored the window's getComputedStyle.
  expect(Object.getOwnPropertyDescriptor(window, "getComputedStyle")).toEqual(before);
  const heading = document.getElementById("alt");
  const byName = page.getByRole("heading", { name: "Beta", exact: true });
  expect(byName.query()).toBeNull();
  await expect.element(byName).not.toBeInTheDocument();
  // The engine's own name: the whole value minus its outer quotes.
  expect(page.getByRole("heading", { name: 'Beta\uea50" / "', exact: true }).query()).toBe(heading);
  expect(getComputedStyle(heading!, "::after").content).toBe(`"\uea50" / ""`);
});
