// Parse a multipart body back with Request#formData() / Response#formData():
// is the result a FormData of the test's global scope, and are its file entries Files?
// Chromium: both instanceof checks are true (see ../formdata-parse-chromium.js).
import { test } from 'vitest'
test('Request#formData() / Response#formData() result identity', async () => {
  const fd = new FormData()
  fd.set('file', new File(['%PDF'], 'report.pdf', { type: 'application/pdf' }))
  const out = {}
  try {
    const req = new Request('http://localhost/upload', { method: 'POST', body: fd })
    out.contentType = req.headers.get('content-type')?.slice(0, 30)
    const parsed = await req.formData()
    out.requestFormDataIsFormData = parsed instanceof FormData
    out.entryIsFile = parsed.get('file') instanceof File
    out.entryIsBlob = parsed.get('file') instanceof Blob
    out.responseFormDataIsFormData = (await new Response(fd).formData()) instanceof FormData
  } catch (e) { out.error = String(e) }
  console.log(JSON.stringify(out))
})
