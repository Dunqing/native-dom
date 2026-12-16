const { chromium } = require('playwright'); const { cases, dump } = require('./xml-cases.js');
(async () => { const b = await chromium.launch(); const p = await b.newPage(); await p.setContent("<p>");
 const r = await p.evaluate(([cases, src]) => { const dump = eval("(" + src + ")"); return cases.map(([d,t]) => { try { return dump(new DOMParser().parseFromString(d,t)); } catch(e) { return "throw " + e.name; } }); }, [cases, dump.toString()]);
 require('fs').writeFileSync('xml-chr.json', JSON.stringify(r)); await b.close(); })();
