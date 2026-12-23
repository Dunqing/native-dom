// Does Blob.text() keep a leading U+FEFF?
export async function run() { const t = await new Blob(['\uFEFFa,b']).text(); return { keepsBom: t.charCodeAt(0) === 0xfeff, len: t.length } }
