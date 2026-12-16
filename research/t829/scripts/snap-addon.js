// P3(b) probe: can a Node startup snapshot contain native-dom's napi addon?
const v8 = require('node:v8');
let binding;
try { binding = require('/tmp/native-dom-realworld/.native-dom-install/node_modules/@native-dom/native-core/native_dom_native_core.linux-x64-gnu.node'); console.log('required addon at build time'); } catch (e) { console.log('require(addon) at build time failed:', e.code || '', e.message.split('\n')[0]); }
v8.startupSnapshot.setDeserializeMainFunction(() => { console.log('deserialized; addon loaded:', !!binding); });
