export async function run() {
  const f = document.createElement('iframe'); f.src = 'https://marketplace.example.com/plugins/x'; document.body.append(f)
  let r; try { new MessageEvent('message', { source: f.contentWindow }); r = 'ok' } catch (e) { r = String(e) }
  return { r, type: Object.prototype.toString.call(f.contentWindow) }
}
