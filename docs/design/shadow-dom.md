# Shadow DOM

How the runtime decides which elements can be shadow hosts. Chromium 158 is the reference
where it and the DOM Standard differ; those places are labeled in the code.

## Shadow hosts

`attachShadow()` checks the mode first (WebIDL), then the host: the DOM Standard's valid
shadow host names (`article`, `aside`, `blockquote`, `body`, `div`, `footer`, `h1`-`h6`,
`header`, `main`, `nav`, `p`, `section`, `span`) or a valid custom element name, and a
custom element definition whose `disabledFeatures` has `"shadow"` refuses it
(`"internals"` refuses `attachInternals()`). The Standard also requires the HTML
namespace; Chromium checks it only for custom element names, so an SVG-namespace `div`
can be a host, which the runtime follows.

`getRootNode({ composed: true })` goes through every shadow root to its host's root,
whether or not the host is connected.
