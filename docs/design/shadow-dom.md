# Shadow DOM

How the runtime retargets events and decides which elements can be shadow hosts. Chromium
158 is the reference where it and the DOM Standard differ; those places are labeled in the
code.

## Event retargeting

Dispatch follows the DOM Standard's path and Chromium agrees:

- A `MouseEvent`'s or `FocusEvent`'s `relatedTarget` is retargeted against each path entry
  when a shadow tree is in the path or holds it; the common path pays nothing.
- The path stops at the host the target climbs to when that host is the relatedTarget
  retargeted against it, so `focusin`/`focusout` and `mouseover`/`mouseout` between two
  elements of one shadow tree stay in it. Nothing runs when the relatedTarget retargeted
  against the target is the target (a `mouseover` at a host from inside its tree).
- After dispatch, `target` and `relatedTarget` are what the path's last entry saw, or
  `null` when that is in a shadow tree (the Standard's clearTargets): a composed event
  from inside a host leaves `target` at the host, a non-composed one `null`, so a closed
  tree's nodes don't leak.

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
