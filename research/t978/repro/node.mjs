import ky from '/home/user/langgenius/dify/node_modules/.pnpm/ky@2.3.0/node_modules/ky/distribution/index.js';
import { run } from './ky-request.mjs';
console.log('node', process.version, JSON.stringify(await run(ky)));
