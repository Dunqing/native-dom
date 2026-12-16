const { chromium } = require("playwright"); const http = require("http"); const fs = require("fs");
const src = fs.readFileSync(__dirname + "/" + process.argv[2], "utf8");
const server = http.createServer((q, s) => { s.setHeader("content-type","text/html"); s.end("<!doctype html><body></body>"); }).listen(0, async () => {
  const b = await chromium.launch(); const p = await b.newPage(); await p.goto("http://127.0.0.1:" + server.address().port);
  console.log(JSON.stringify(await p.evaluate("(() => {" + src + "; return " + process.argv[3] + "(); })()"), null, 1)); await b.close(); server.close();
});
