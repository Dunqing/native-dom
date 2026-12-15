const fs = require('fs');
const pss = () => Number(/Pss:\s+(\d+)/.exec(fs.readFileSync('/proc/self/smaps_rollup','utf8'))[1]) / 1024;
const threads = () => fs.readdirSync('/proc/self/task').length;
const before = pss(), t0 = threads();
const what = process.argv[2];
require(what);
setTimeout(() => {
  console.log(JSON.stringify({ what: what.split('/').slice(-2).join('/'), env: `${process.env.TOKIO_WORKER_THREADS ?? '-'}/${process.env.RAYON_NUM_THREADS ?? '-'}`, addedThreads: threads() - t0, addedPssMB: +(pss() - before).toFixed(2) }));
}, 300);
