// Does a Request that ky passes to a mocked fetch stay readable after the call? (Dify service tests copy it with new Request(input, init).)
export async function run(ky) {
  let seen;
  const fetch = async (input, init) => { seen = [input, init]; return new Response('{}', { headers: { 'content-type': 'application/json' } }); };
  await ky('http://localhost/x', { method: 'POST', json: { a: 1 }, retry: { methods: [] }, fetch }).json();
  const [input, init] = seen;
  const out = { inputIsRequest: input instanceof Request, bodyUsedAfter: input.bodyUsed };
  try { out.copied = await new Request(input, init).json(); } catch (e) { out.copyError = String(e); }
  return out;
}
