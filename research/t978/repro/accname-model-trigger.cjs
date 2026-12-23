// Chromium's accessible name for Dify's model trigger button markup (no stylesheet, as in the Vitest run).
const { chromium } = require('playwright');
(async () => {
  const b = await chromium.launch(); const p = await b.newPage();
  await p.setContent('<button type="button"><span><span><span aria-hidden="true"><span></span></span></span><span><span><span class="truncate" title="GPT-4">GPT-4</span><span class="flex items-center gap-0.5"><span class="inline-flex">CHAT</span><span><span><span aria-hidden="true"></span></span></span></span></span></span></span></button>');
  console.log(b.version(), JSON.stringify(await p.locator('body').ariaSnapshot()));
  await b.close();
})();
