# Internal state, not page-overridable properties

The runtime's own algorithms (dispatch, activation behavior, focus, editing, forms,
dialogs, serialization, cloning) read and change state through internal accessors, never
through the IDL attributes and methods a page or test can shadow or replace. Browsers
work on their internal state, so in Chromium 158 an override only changes what script
that reads the property sees.

Pages do override them. user-event cancels an event and then shadows `defaultPrevented`
and `preventDefault` on it, so activation behavior that read `defaultPrevented` ran twice
(t213, 6 base-ui-solid tests). Base UI's FloatingFocusManager tests set
`HTMLElement.prototype.inert`, which made every element unfocusable (7 tests). Solid's
event delegation shadows `currentTarget`, which `composedPath()` read (t232, 1 test).
Spies and wrappers on `Element.prototype.setAttribute` saw the runtime's own class,
style and dialog writes.

## The accessors

- Events: `Event` keeps its state in private fields and exposes it to the runtime as
  `_canceled`, `_internalType`, `_internalTarget`, `_bubblesFlag`, `_composedFlag` and
  `_trustedFlag`, beside the older `_propagationStopped` and `_dispatching`. `_cancel()`
  is `preventDefault()`'s steps, for `returnValue = false` and a window `onerror` that
  returns true. `cancelBubble = true` sets the stop flag directly.
- Attributes: `getAttributeOf`, `hasAttributeOf`, `setAttributeOf` and
  `removeAttributeOf` (`attribute-access.ts`) call the implementations `Element.prototype`
  defined, captured once it exists.
- Derived element state has an internal function where the runtime needs it:
  `isContentEditableElement` (`html-helpers.ts`) for `isContentEditable`; `inert`,
  `hidden` and `disabled` checks read the attributes.

The underscore accessors are reachable from script, but no page has a reason to override
them; they cost the same as the getters they replace (one monomorphic prototype getter).

## Not covered

- Internal firing goes through the element's `dispatchEvent` method (`click()`,
  `reset()`, `checkValidity()`'s invalid event, a checkbox's input and change events),
  because `HTMLElement.dispatchEvent` still notes input modality and runs keydown's
  default actions; a page that replaces `dispatchEvent` sees those events. Label
  activation already calls `HTMLElement.prototype.dispatchEvent` directly. A click's
  activation behavior runs in `EventTarget.prototype.dispatchEvent` (the
  `setClickActivation` hook from `html-element.ts`), which finds the DOM Standard's
  activation target on the event path, so a click dispatched at an SVG icon or a text
  node inside a link, label or button activates it, as in Chromium 158. The search reads
  an unwrapped ancestor's name from native-core and wraps only a link, label, button,
  `input` or `summary`.
- An `on*` content attribute's handler is read through `getAttributeNSOf` (the attribute without a namespace). It is compiled
  once per attribute value, as `function onclick(event) { ... }` (`evt` for SVG
  elements) with the element, its form owner, its document and the window in scope; a
  syntax error is reported to the window and leaves no handler. Parsed attributes don't
  pass through JavaScript, so the runtime notices an attribute change lazily: a property
  handler records the attribute's value when it is set, and a different value later
  (set or removed) replaces it, as the HTML Standard's attribute change steps do. Setting
  the attribute again to the value it had is not noticed.
- A `once` listener is removed through the target's `removeEventListener`, so that
  `MediaQueryList` can stop watching resizes.
- Reads of tree and naming properties (`parentElement`, `localName`, `namespaceURI`,
  `isConnected`, `id`) and of form control properties whose page overrides keep the
  value (React's value tracker wraps `value` and `checked` but returns the original
  getter's value).
