# HTML parser

native-core parses HTML with html5ever's tokenizer and tree builder into the node store
through `parser/sink.rs`. This file records what the sink adds to html5ever's tree and
where native-dom follows Chromium 158 rather than the HTML Standard. The checks are the
`html/syntax`, `domparsing` and `shadow-dom/declarative` WPT folders (their gaps are in
`tests/compat/wpt/manifest.json`) and t252's r2 differential probes against Chromium.

## The tree is html5ever's

The parser keeps the tree html5ever builds. A post-parse "table repair" pass used to move a
`<table>` out of a `<p>` and out of a `<caption>`; html5ever already implements both cases
as the standard says, and Chromium keeps a table inside a `<p>` in quirks mode (any
document without a doctype, which is what `new Window()` parses by default). The pass was
deleted (t258 decision D6, default accepted). happy-dom's upstream suite may expect the
repaired trees; such expectations are recorded as known differences, since Chromium is the
reference.

html5ever 0.40.1 has tree-builder bugs no sink can work around, recorded as a gap rather
than patched (D6): its `table_outer` set lists `table` where the standard says `thead`, so in
template contents an unclosed `<thead>` swallows the next `<tbody>`; its special category
lacks SVG `foreignObject`, `desc`, `title` and the MathML text integration points, so
`<li>`, `<dd>` and `<dt>` close an ancestor through them; a breakout tag inside
`<annotation-xml encoding=text/html><svg>` pops past the annotation-xml; and it ignores a
`<form>` in table modes inside a template, which Chromium inserts. Reporting them upstream
is an outward action and is held. The r2 probes `p07-template-table.mjs`,
`p08-template-omitted.mjs` and `p04-misc.mjs` (`math_misc`, `li_in_*`) reproduce them.

## Fragment parses

A fragment parse (`innerHTML`, `insertAdjacentHTML`, `outerHTML`, `createContextualFragment`)
takes the document's quirks mode and sets the parser's form element pointer to the
context's nearest inclusive ancestor form, so a nested `<form>` start tag is ignored there,
as the fragment parsing algorithm says.

## Scripting

The store has a scripting flag: true for a window's document, false for documents without
a browsing context (`DOMParser`, `createHTMLDocument()`). The parser reads `<noscript>`
contents as text only when scripting is enabled, and the serializer writes them unescaped
only then. Template contents are inert, so neither holds inside them. A fragment parse
takes the flag from where its nodes go: Chromium parses `noscript.innerHTML` as text in a
scripted document and `template.innerHTML` with scripting off. The document parse cache
keys on the flag with the markup.

## Parser form owners

A control the parser inserts while its form element pointer names a form that won't be the
control's ancestor (`<table><form><tr><td><input>`, misnested end tags) is owned by that
form. The store keeps those pairs in `parser_form_owners`, only for misnested controls, and
`form`, `form.elements` and the style engine's form lookups read them before the ancestor
walk: as in Chromium, the parser's owner wins over a form ancestor while it holds. It holds
until Chromium's `ResetFormOwner` would drop it: a removal that takes the control or the
form out of the other's tree (moving the control within the document, even back to where it
was, or removing the form and putting it back), or any change to the control's `form`
attribute. Moving an ancestor of both keeps it. The store drops the pair at that point
rather than checking on read. Chromium sets none in fragment parses, so neither does
native-dom.

## Declarative shadow roots

A whole-document parse with scripting (a window's document and `document.write()`) attaches
a shadow root for `<template shadowrootmode=open|closed>` and builds the template's contents
in it; fragment parses and `DOMParser` don't, as in Chromium. The mode is ASCII
case-insensitive (`OPEN` attaches), which html5ever 0.40.1 doesn't do: a token adapter
between its tokenizer and tree builder lowercases the value first, and the template element
keeps the value as written when it stays. A host that already has a
shadow root, or that `attachShadow()` refuses, keeps the template (Chromium; the standard
would empty the first root). The store queues each new root with its flags (closed,
clonable, serializable, delegatesFocus, manual slot assignment), and the runtime wraps them
right after the parse, before any script runs. `attachShadow()` with the same mode on a host
with a declarative root empties and returns it, and ElementInternals sees a closed
declarative root. `setHTMLUnsafe()` and `parseHTMLUnsafe()` are not implemented yet.

## selectedcontent

After a parse, each select's first `<selectedcontent>` (no `multiple`) gets a copy of its
selected option's children: the last option with `selected`, else the first enabled option
(no `disabled`, and its nearest `optgroup` ancestor without `disabled`), as Chromium 158's
customizable select leaves parsed markup. Later changes of the
selection don't update it yet.
