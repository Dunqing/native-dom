// Serve ky's distribution and the repro module, run them in Chromium.
const http = require('http'), fs = require('fs'), path = require('path');
const { chromium } = require('playwright');
const roots = { '/dap/': '/home/user/langgenius/dify/node_modules/.pnpm/dom-accessibility-api@0.5.16/node_modules/dom-accessibility-api/dist/', '/ky/': '/home/user/langgenius/dify/node_modules/.pnpm/ky@2.3.0/node_modules/ky/distribution/', '/r/': __dirname + '/' };
const srv = http.createServer((req, res) => {
  for (const [p, dir] of Object.entries(roots)) if (req.url.startsWith(p)) {
    const f = path.join(dir, req.url.slice(p.length));
    if (fs.existsSync(f)) { res.writeHead(200, { 'content-type': f.endsWith('.html') ? 'text/html' : 'text/javascript' }); return res.end(fs.readFileSync(f)); }
  }
  if (req.url === '/') { res.writeHead(200, { 'content-type': 'text/html' }); return res.end('<!doctype html>'); }
  res.writeHead(404); res.end();
}).listen(0, async () => {
  const b = await chromium.launch(); const p = await b.newPage();
  await p.goto('http://localhost:' + srv.address().port + '/');
  const r = await p.evaluate(async (m) => { const { run } = await import('/r/' + m); return run((await import('/ky/index.js')).default); }, process.argv[2] || 'ky-request.mjs');
  console.log('chromium', b.version(), JSON.stringify(r)); await b.close(); srv.close();
});
