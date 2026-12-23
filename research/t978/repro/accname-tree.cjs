// Chromium's own accessible names for the accname.mjs markup (via Playwright's aria snapshot).
const { chromium } = require('playwright');
(async () => {
  const b = await chromium.launch(); const p = await b.newPage();
  await p.setContent('<a href="#x">View<span aria-hidden="true">\u2060<span></span></span><span class="sr-only"> opens in new tab</span></a><button>Text<span> second</span></button>');
  console.log(b.version(), JSON.stringify(await p.locator('body').ariaSnapshot()));
  await b.close();
})();
