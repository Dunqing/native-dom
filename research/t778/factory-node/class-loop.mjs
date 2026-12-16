// Endless empty-class evaluations in fresh vm contexts, for stack sampling with gdb.
import vm from "node:vm";
const script = new vm.Script(`for (let i = 0; i < 1600; i++) { const C = class { m() {} get a() { return 1; } }; }`);
for (;;) script.runInContext(vm.createContext({}));
