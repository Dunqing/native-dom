const v8 = require('node:v8'); const vm = require('node:vm');
let ctx; try { ctx = vm.createContext({}); vm.runInContext('globalThis.x = 1', ctx); console.log('vm context created at build time'); } catch (e) { console.log('vm at build time failed:', e.message.split('\n')[0]); }
v8.startupSnapshot.setDeserializeMainFunction(() => { console.log('deserialized; ctx.x =', ctx && vm.runInContext('x', ctx)); });
