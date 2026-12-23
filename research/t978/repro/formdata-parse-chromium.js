(async () => {
  const fd = new FormData()
  fd.set('file', new File(['%PDF'], 'report.pdf', { type: 'application/pdf' }))
  const req = new Request('http://localhost/upload', { method: 'POST', body: fd })
  const out = await req.formData()
  const res = await new Response(fd).formData()
  const f = out.get('file')
  return { contentType: req.headers.get('content-type').slice(0, 30), requestFormDataIsFormData: out instanceof FormData, responseFormDataIsFormData: res instanceof FormData, entryIsFile: f instanceof File, entryIsBlob: f instanceof Blob, name: f.name }
})()
