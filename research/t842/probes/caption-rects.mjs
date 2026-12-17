import { chromium } from "playwright";
const html = process.argv[2], css = process.argv[3];
const browser = await chromium.launch();
const page = await browser.newPage();
await page.setContent(`<!DOCTYPE html><style>${css}</style>${html}`);
const out = await page.evaluate(() => [...document.querySelectorAll("[id]")].map((e) => { const r = e.getBoundingClientRect(); return `("${e.id}", (${[r.x, r.y, r.width, r.height].map((v) => Number.isInteger(v) ? v.toFixed(1) : String(v)).join(", ")})),`; }).join("\n"));
console.log(out);
await browser.close();
