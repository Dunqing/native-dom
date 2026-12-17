import { chromium } from "playwright";
const cases = {
  A: `content: "\\ea50" / ""`,
  B: `content: "x" / "alt " attr(data-a)`,
  C: `content: "a\\"b" "c"`,
  D: `content: counter(x)`,
  E: `content: "q"; display: block`,
  F: `content: "q"; visibility: hidden`,
  G: `content: "\\ea50"`,
  H: `content: "q" / counter(x)`,
  I: `content: "q" / ""; display: block`,
};
const css = Object.entries(cases).map(([k, v]) => `#${k}::after { ${v} }`).join("\n");
const html = `<style>${css}</style>` + Object.keys(cases).map((k) => `<h2 id=${k} data-a=Z>Beta</h2>`).join("");
const browser = await chromium.launch();
const page = await browser.newPage();
await page.setContent(html);
const out = {};
for (const k of Object.keys(cases)) {
  out[k] = await page.locator(`#${k}`).ariaSnapshot();
  const n = await page.getByRole("heading", { name: "Beta", exact: true }).and(page.locator(`#${k}`)).count();
  out[k] += ` | exactBeta=${n}`;
}
console.log(JSON.stringify(out, null, 1));
console.log(await browser.version());
await browser.close();
