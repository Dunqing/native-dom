# perf-2 backlog

Follow-ups reported by workers after the finishing rule (decisions.md 2026-12-01 ~14:58). Not queued; listed in the final report.

- t178: browser-mode Tab navigation skipping inert content outside a modal dialog (vitest-browser shim; user-event's tab order ignores inertness).
- t178: top-layer paint order and ::backdrop hit testing with layout on (Chromium's elementFromPoint returns the dialog for its backdrop).
- t178: a <button commandfor> without type inside a form submits in native-dom; Chromium 158 neither submits nor runs the command.
- t180: WPT runner support for idlharness (check out /interfaces/, alias /resources/WebIDLParser.js, serve same-origin fetch; add dom/svg/html idlharness and html/dom/reflection-* to the selection).
- t180: enumerable IDL members (~410 HTML + 92 SVG idlharness subtests, for...in over elements) without the 11-14 ms per-window cost, e.g. a build-time transform.
- t180: event handler attributes on HTMLElement/SVGElement/Document (GlobalEventHandlers) instead of Element/Node; HTMLOptionsCollection, HTMLAllCollection; accessor brand checks.
- t180: URL attribute getters return '' instead of the base URL for an empty attribute (~20 reflection subtests); innerText setter doesn't turn newlines into <br>.
- t180: parsed SVG elements' localName is lowercased (clipPath reads 'clippath').
