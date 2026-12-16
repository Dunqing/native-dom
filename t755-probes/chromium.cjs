const { chromium } = require("playwright"); const http = require("http"); const fs = require("fs");
const src = fs.readFileSync(__dirname + "/probe.js", "utf8");
const server = http.createServer((q, s) => { s.setHeader("content-type","text/html"); s.end("<!doctype html><body></body>"); }).listen(0, async () => {
  const b = await chromium.launch(); const p = await b.newPage(); await p.goto("http://127.0.0.1:" + server.address().port);
  console.log("version", b.version());
  const r = await p.evaluate(src + "; probe()"); fs.writeFileSync(__dirname + "/chromium.json", JSON.stringify(r, null, 1));
  const { lists, ...rest } = r; console.log(JSON.stringify(rest)); await b.close(); server.close();
});
