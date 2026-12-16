const v8 = require('node:v8');
const m = { exports: {} };
try { process.dlopen(m, '/tmp/native-dom-realworld/.native-dom-install/node_modules/@native-dom/native-core/native_dom_native_core.linux-x64-gnu.node'); console.log('dlopen ok at build time, exports', Object.keys(m.exports).length); } catch (e) { console.log('dlopen failed:', e.message.split('\n')[0]); }
v8.startupSnapshot.setDeserializeMainFunction(() => { console.log('deserialized'); });
