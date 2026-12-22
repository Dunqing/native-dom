// t855: time native import() of the app's ESM dependencies in a fresh process.
const mods = ['vue', 'vue-router', 'pinia', 'vue-i18n', 'lodash-es', 'date-fns', '@vueuse/core', 'reka-ui', '@vue/test-utils', 'axios', 'zod', 'marked', 'nanoid', 'p-queue', 'ofetch', 'mitt', 'dompurify', 'semver', 'chroma-js', 'uuid'];
const t0 = performance.now();
for (const m of mods) { try { await import(m); } catch (e) { } }
const t1 = performance.now();
console.log(process.version, (t1 - t0).toFixed(1));
