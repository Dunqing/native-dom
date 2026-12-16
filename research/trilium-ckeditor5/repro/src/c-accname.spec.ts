import { expect, test } from "vitest";
import { page } from "vitest/browser";

const cases: Record<string, string> = {
  plain: "",
  after: `h2::after { content: "\\ea50"; }`,
  afterAlt: `h2::after { content: "\\ea50" / ""; }`,
  supportsAlt: `h2::after { content: "\\ea50"; } @supports (content: "x" / "") { h2::after { content: "\\ea50" / ""; } }`
};
for (const [name, css] of Object.entries(cases)) {
  test(name, async () => {
    document.body.innerHTML = `<style>${css}</style><h2>Beta</h2>`;
    await expect
      .element(page.getByRole("heading", { name: "Beta", exact: true }), { timeout: 500 })
      .toBeInTheDocument();
  });
}
