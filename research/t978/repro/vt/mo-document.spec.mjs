import { test } from 'vitest'
test('MutationObserver on document vs body', async () => {
  const got = { document: 0, body: 0 }
  new MutationObserver(r => { got.document += r.length }).observe(document, { subtree: true, childList: true, attributes: true, characterData: true })
  new MutationObserver(r => { got.body += r.length }).observe(document.body, { subtree: true, childList: true, attributes: true, characterData: true })
  const d = document.createElement('div'); document.body.append(d); d.textContent = 'x'; d.setAttribute('a', '1')
  await new Promise(r => setTimeout(r, 20))
  console.log(JSON.stringify(got))
})
