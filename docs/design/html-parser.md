# HTML parser

native-core parses HTML with html5ever's tokenizer and tree builder into the node store through `parser/sink.rs`. This doc covers what the sink adds to html5ever's tree and where native-dom follows Chromium 158 rather than the HTML Standard. The checks are the `html/syntax`, `domparsing` and `shadow-dom/declarative` WPT folders (their gaps are in `tests/compat/wpt/manifest.json`) and differential probes against Chromium.

## The tree is html5ever's

The parser keeps the tree html5ever builds. No post-parse pass moves a `<table>` out of a `<p>` or a `<caption>`. html5ever implements both cases as the standard says, and Chromium keeps a table inside a `<p>` in quirks mode (any document without a doctype, which is what `new Window()` parses by default). happy-dom's upstream suite may expect the repaired trees. Those expectations are recorded as known differences, since Chromium is the reference.

html5ever 0.40.1 has tree-builder bugs no sink can work around. They are recorded as gaps, not patched, and not reported upstream yet:

- Its `table_outer` set lists `table` where the standard says `thead`, so in template contents an unclosed `<thead>` swallows the next `<tbody>`.
- Its special category lacks SVG `foreignObject`, `desc`, `title` and the MathML text integration points, so `<li>`, `<dd>` and `<dt>` close an ancestor through them.
- A breakout tag inside `<annotation-xml encoding=text/html><svg>` pops past the annotation-xml.
- It ignores a `<form>` in table modes inside a template, which Chromium inserts.

## Processing instructions

Chromium 158 parses `<?target data?>` as a ProcessingInstruction (its `HTMLProcessingInstruction` feature has status "stable"). The HTML Standard and Firefox make the bogus comment `<!--?target data?-->`. The Chromium profile follows Chromium. [`vendor/html5ever-0.40.1`](../../vendor/html5ever-0.40.1/src/tokenizer/mod.rs) adds the five tokenizer states of Blink's `html_tokenizer.cc` behind a `processing_instructions` tokenizer option, which `parse_options` in `parser.rs` turns on for that profile. The sink's `create_pi` makes the node.

- The target is an ASCII letter or `_`, then letters, digits, `-` and `_`. Any other character after `<?`, or the target `xml` or `xml-stylesheet` in any case, gives Chromium's bogus comment.
- The data ends at the first `>`. A `?` right before it is dropped. NUL becomes U+FFFD.
- End of file drops an unfinished instruction and its `<?`.
- The tree builder puts a processing instruction where it would put a comment, as Blink's `ProcessProcessingInstruction` does. The patch runs the instruction through html5ever's comment rules with its data, and the insertion creates a ProcessingInstruction with the pending target.

The cases in `parser/tests.rs` are Playwright's Chromium 158.0.8127.88 results for `innerHTML`. `DOMParser` text/html, `createContextualFragment()` and `<template>` give the same nodes there.

## Fragment parses

A fragment parse (`innerHTML`, `insertAdjacentHTML`, `outerHTML`, `createContextualFragment`) takes the document's quirks mode and sets the parser's form element pointer to the context's nearest inclusive ancestor form, so a nested `<form>` start tag is ignored there, as the fragment parsing algorithm says.

## Scripting

The store has a scripting flag. It is true for a window's document and false for documents without a browsing context (`DOMParser`, `createHTMLDocument()`). The parser reads `<noscript>` contents as text only when scripting is enabled, and the serializer writes them unescaped only then. Template contents are inert, so neither holds inside them. A fragment parse takes the flag from where its nodes go. Chromium parses `noscript.innerHTML` as text in a scripted document and `template.innerHTML` with scripting off. The document parse cache keys on the flag with the markup.

## Parser form owners

A control the parser inserts while its form element pointer names a form that won't be the control's ancestor (`<table><form><tr><td><input>`, misnested end tags) is owned by that form. The store keeps those pairs in `parser_form_owners`, only for misnested controls. `form`, `form.elements` and the style engine's form lookups read them before the ancestor walk, so, as in Chromium, the parser's owner wins over a form ancestor while it holds. It holds until Chromium's `ResetFormOwner` would drop it. That happens on a removal that takes the control or the form out of the other's tree (moving the control within the document, even back to where it was, or removing the form and putting it back), or on any change to the control's `form` attribute. Moving an ancestor of both keeps it. The store drops the pair at that point rather than checking on read. Chromium sets none in fragment parses, so neither does native-dom.

## Declarative shadow roots

A whole-document parse with scripting (a window's document and `document.write()`) attaches a shadow root for `<template shadowrootmode=open|closed>` and builds the template's contents in it. So do `setHTMLUnsafe()` (on elements, templates and shadow roots) and `Document.parseHTMLUnsafe()`, which parses without a browsing context or scripting. Other fragment parses (`innerHTML` and the rest) and `DOMParser` don't, as in Chromium. The mode is ASCII case-insensitive (`OPEN` attaches), which html5ever 0.40.1 doesn't handle. A token adapter between its tokenizer and tree builder lowercases the value first, and the template element keeps the value as written when it stays. A host that already has a shadow root, or that `attachShadow()` refuses, keeps the template, as in Chromium. The standard would empty the first root. The store queues each new root with its flags (closed, clonable, serializable, delegatesFocus, manual slot assignment), and the runtime wraps them right after the parse, before any script runs. `attachShadow()` with the same mode on a host with a declarative root empties and returns it, and ElementInternals sees a closed declarative root.

## selectedcontent

After a parse, each select's first `<selectedcontent>` (no `multiple`) gets a copy of its selected option's children, as Chromium 158's customizable select leaves parsed markup. The selected option is the last option with `selected`, else the first enabled option (no `disabled`, and its nearest `optgroup` ancestor without `disabled`). Later changes of the selection don't update it yet.

## Tree depth

The native code recurses per tree level, so markup alone must not build a tree deep enough to overflow the native stack. The parser follows Chromium's `kMaximumHTMLParserDOMTreeDepth`: past 512 open elements it attaches an element or comment to its parent's parent (`MAX_PARSER_TREE_DEPTH` in `parser/sink.rs`, labeled Chromium). Trees script builds node by node have no limit. Selectors have a nesting limit of their own ([Selector engine](selector-engine.md#nesting-limit)).

## Cost

- **Fragment parses work on the store in place.** The sink borrows the document's store instead of moving it out and leaving an empty one behind. Empty markup clears the children or inserts nothing without starting the parser, except in an `html` element, where the end of input still makes a head and a body. `innerHTML = ""`, which every Testing Library cleanup runs, went from 0.9 to 0.09 us (5a78032).
- **Text is appended in place.** html5ever delivers a text run in chunks of a few bytes inside `<style>`, and the sink extends the previous text node's buffer rather than copying its string per chunk. Copying made parsing quadratic in the text's length: `innerHTML` of Vuetify's 716 KB stylesheet requested 35 GB in 118,050 allocations and took about a second, against 30 allocations, 2.6 MB and about 8 ms now (7f619be). Parsed elements reserve exactly their attribute count.
- **Whole-document parses are cached.** Test suites build many windows from the same markup, so `parser/cache.rs` keeps up to 16 parsed stores per thread and serves a repeat as a clone. An input is cached the second time it is seen, so markup that never repeats pays no clone, and inputs over 64 KB are always parsed. The cache's size bound and the trimming of parsed stores are in [Memory](memory.md).
