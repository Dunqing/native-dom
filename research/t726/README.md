Probes for t726. fuzz.mjs and fuzz-small.mjs compare extracted parser copies
(p-old.ts from main before t726, p-new.ts, and p-small*.ts with tiny limits and
readText disabled for the token-path oracle); build them from xml-parser.ts by
dropping its imports and everything from parseXmlIntoDocument on, then run with
node --experimental-transform-types. chr.js / dt-chr.js / rdbl*.js run in
Playwright Chromium 158; attrs*.mjs, dt-nd.mjs need packages/runtime/dist.
