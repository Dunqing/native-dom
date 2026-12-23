// Accessible name of a link whose last child is a span holding " suffix" (leading space).
import { Window as NWindow } from '/home/user/langgenius/dify/node_modules/.pnpm/@native-dom+runtime@0.0.15/node_modules/@native-dom/runtime/dist/index.js';
import { Window as HWindow } from '/home/user/langgenius/dify/node_modules/.pnpm/happy-dom@21.0.4/node_modules/happy-dom/lib/index.js';
import * as a5 from '/home/user/langgenius/dify/node_modules/.pnpm/dom-accessibility-api@0.5.16/node_modules/dom-accessibility-api/dist/index.mjs';
import * as a6 from '/home/user/langgenius/dify/node_modules/.pnpm/dom-accessibility-api@0.6.3/node_modules/dom-accessibility-api/dist/index.mjs';
export const HTML = '<a href="#x">View<span aria-hidden="true">\u2060<span></span></span><span class="sr-only"> opens in new tab</span></a><button>Text<span> second</span></button>';
for (const [name, W] of [['native-dom', NWindow], ['happy-dom', HWindow]]) {
  const w = new W(); w.document.body.innerHTML = HTML;
  const a = w.document.querySelector('a'), b = w.document.querySelector('button');
  console.log(name, JSON.stringify({ a5: a5.computeAccessibleName(a), a6: a6.computeAccessibleName(a), btn5: a5.computeAccessibleName(b), spanDisplay: w.getComputedStyle(a.lastChild).display, text: a.lastChild.firstChild.data }));
}
