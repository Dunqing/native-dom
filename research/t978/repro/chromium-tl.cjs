// Run a page script in Chromium with @testing-library/dom's UMD build loaded (global TestingLibraryDom).
// usage: node chromium-tl.cjs <script.js>  (the script's last expression value is printed as JSON)
const fs = require('fs'), path = require('path');
const { chromium } = require('playwright');
(async () => {
  const b = await chromium.launch(); const p = await b.newPage();
  p.on('pageerror', e => console.log('pageerror:', e.message));
  await p.setContent('<!doctype html><html><body></body></html>');
  await p.addScriptTag({ path: '/home/user/langgenius/dify/node_modules/.pnpm/@testing-library+dom@10.4.2/node_modules/@testing-library/dom/dist/@testing-library/dom.umd.js' });
  const src = fs.readFileSync(path.resolve(process.argv[2]), 'utf8');
  const r = await p.evaluate(src);
  console.log('chromium', b.version(), JSON.stringify(r)); await b.close();
})();
