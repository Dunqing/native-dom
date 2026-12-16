// 1600 empty class evaluations per run in a new vm context, 300 runs; for --prof.
import vm from "node:vm";
const script = new vm.Script(`for (let i = 0; i < 1600; i++) { const C = class {}; }`);
for (let i = 0; i < 300; i++) script.runInContext(vm.createContext({}));
