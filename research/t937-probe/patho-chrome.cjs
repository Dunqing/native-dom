const { chromium } = require('playwright');
(async () => {
  const browser = await chromium.launch();


  for (const which of ['colspans','colspansNoBorder','rowspan0','bigspan']) { const page = await browser.newPage({ viewport: { width: 800, height: 600 } }); await page.setContent('<!DOCTYPE html><body></body>'); try {
    const r = await page.evaluate((which) => {
      const rows = (n, f) => Array.from({ length: n }, f).join("");
      const cases = {
        colspans: `<table style='border-collapse:collapse;border:1px solid'><tr>${rows(100, () => "<td colspan=1000>c</td>")}</tr>${rows(1000, () => "<tr><td style='border:1px solid'>x</td><td>y</td></tr>")}</table>`,
        colspansNoBorder: `<table style='border-collapse:collapse'><tr>${rows(100, () => "<td colspan=1000>c</td>")}</tr>${rows(1000, () => "<tr><td style='border:1px solid'>x</td><td>y</td></tr>")}</table>`,
        rowspan0: `<table><tbody>${rows(3000, () => "<tr><td rowspan=0>a</td><td>b</td></tr>")}</tbody></table>`,
        bigspan: `<table style='border-collapse:collapse;border:1px solid'>${rows(200, () => "<tr><td rowspan=65534 colspan=1000 style='border:1px solid'>a</td></tr>")}</table>`,
      };
      const t = performance.now();
      document.body.innerHTML = cases[which];
      const h = document.body.firstChild.getBoundingClientRect().height;
      return `${which} ${Math.round(performance.now() - t)} ms ${h}`;
    }, which);
    console.log('chrome', r); } catch (e) { console.log('chrome', which, String(e).slice(0,60)); }
  }
  await browser.close();
})();
