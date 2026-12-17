const { Window } = await import((process.argv[2] || "/home/user/native-dom/packages/runtime") + "/dist/index.js");
const win = new Window(); const n = 20000;
const f = () => new win.DOMParser().parseFromString("<a/>", "image/svg+xml");
for (let i = 0; i < 2000; i++) f();
const t = process.hrtime.bigint(); for (let i = 0; i < n; i++) f(); console.log("emptyXml", (Number(process.hrtime.bigint() - t) / n / 1000).toFixed(2), "us");
