// Run with chromium.cjs: dom-accessibility-api in Chromium on the same markup as accname.mjs.
export async function run() {
  const a5 = await import('/dap/index.mjs');
  document.body.innerHTML = '<a href="#x">View<span aria-hidden="true">\u2060<span></span></span><span class="sr-only"> opens in new tab</span></a><button>Text<span> second</span></button>';
  const a = document.querySelector('a'), b = document.querySelector('button');
  return { a5: a5.computeAccessibleName(a), btn5: a5.computeAccessibleName(b), spanDisplay: getComputedStyle(a.lastChild).display };
}
