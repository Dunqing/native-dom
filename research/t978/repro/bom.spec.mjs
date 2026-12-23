import { test } from 'vitest'
test('blob bom', async () => { const t = await new Blob(['\uFEFFa,b']).text(); console.log(JSON.stringify({ keepsBom: t.charCodeAt(0) === 0xfeff, len: t.length })) })
