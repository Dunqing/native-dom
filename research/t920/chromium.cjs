const { chromium } = require('playwright');
const scenarios = require('./scenarios.cjs');
(async () => {
  const b = await chromium.launch();
  console.log('chromium', b.version());
  const p = await b.newPage();
  for (const [name, fn] of Object.entries(scenarios)) { if (typeof fn !== "function") continue;
    await p.setContent('<!doctype html><html><head></head><body></body></html>');
    const r = await p.evaluate(`const STYLE = ${JSON.stringify(scenarios.STYLE)}; (${fn.toString()})(window, (ms) => new Promise(r => setTimeout(r, ms)))`);
    console.log(name, JSON.stringify(r));
  }
  await b.close();
})();
