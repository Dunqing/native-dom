# Native node record

Every node pays for its record in `DocumentStore`, so its layout is a memory
decision.

- **Ids are 8 bytes.** `NodeId` holds the slot as a `u32` index plus one, so
  zero is the niche and `Option<NodeId>` is 8 bytes too, and a generation. The
  five tree links take 40 bytes, and maps, sets and index lists of ids halve.
  The number JavaScript sees is `index + 1` at generation 1, and stays a Smi at
  later generations (`node-lifetime.md`).
- **Names are atoms.** An element's lowercase local name and an attribute's
  qualified name are html5ever `LocalName`s. Most HTML, SVG and MathML names
  are static atoms and allocate nothing; other names (`data-v-*`, custom
  elements) are dynamic atoms shared by every element that uses them. Stylo
  matches on the same atoms, so its sync clones them instead of interning.
- **Namespaces are a code.** An element records HTML, SVG, MathML or another
  namespace (`ElementNamespace`), set by the parser, `createElementNS` and
  clones. The runtime reads it from the store (`readNodeMetadata` when it wraps
  a node) rather than inferring it from the parent, which is wrong at HTML
  integration points; it keeps a URI only for another namespace, which the
  store doesn't. SVG names the parser camel-cases (`clipPath`) are stored in
  lowercase and restored from the HTML Standard's table by the serializer and
  the runtime's `localName`. A fragment parse takes the context element's
  namespace and adjusted name (`FragmentContext`), so `svg.innerHTML` parses
  foreign content.
- **Short strings are inline.** Attribute values and text and comment data are
  `CompactString`s, inline up to 24 bytes. Setting a value or data copies into
  the existing buffer. napi arguments that become such strings are `StrArg`s,
  read into a stack buffer, so a short string crosses without a heap copy.
- **Strings are UTF-8.** Text, comment data and attribute values are stored as
  UTF-8, and napi converts a JavaScript string to UTF-8 when it crosses, so a
  lone surrogate becomes U+FFFD. Chromium keeps UTF-16 code units. Splitting a
  text node inside a surrogate pair destroys the character:
  `"a\u{1F600}b".splitText(2)` leaves `[97, 65533]` and `[65533, 98]`, where
  Chromium leaves `[97, 55357]` and `[56832, 98]`. An `id` set to `"\ud800x"`
  reads back as `"�x"`, and `getElementById("�x")` finds it. Recorded
  as a limit (2026-12-03 audit, B:R1-19): storing WTF-8 or UTF-16 for such
  strings is a large change, and real suites don't split surrogate pairs.
- **Attributes are keyed by qualified name.** The store keeps no attribute
  namespace; the runtime keeps Attr records for the namespaced ones. Where the
  store must know one, it infers it: `xml:lang` is in the XML namespace in an
  XML document and on SVG and MathML elements (the HTML parser's foreign
  attribute adjustment), and on an HTML element of an HTML document only when
  `setAttributeNS` set it, which the runtime records in a side set
  (`setXmlLangNamespaced`) that removing the attribute clears. `:lang()` reads
  it from there. Rare cases stay approximate: a script `setAttribute("xml:lang")`
  on an SVG element counts as namespaced, and when both an unnamespaced and a
  namespaced `xml:lang` exist the store holds the unnamespaced value.
- **Attribute lists are one pointer.** A `ThinVec`: nothing allocated without
  attributes, one block holding the length and entries otherwise. The parser
  sizes the block exactly; the first attribute script sets takes room for one
  (48 B, where ThinVec's own growth took four, 144 B), and later ones double it.
- **Index entries are inline when short.** The id, class and tag indexes key
  on a `CompactString` and hold a `SmallVec` of two ids, so a key up to 24
  bytes that one or two elements carry allocates nothing beyond its 48-byte
  table entry (a `String` and a `Vec` of capacity four cost 64 B more per
  unique id or class).
- **Parsed documents keep no growth slack.** A whole-document parse shrinks the
  arena and the index lists when their capacity exceeds the length by more than
  an eighth, so a parsed document is the size of its clone (35-60 B per node
  less, 2026-12-03 audit, B:r2-M9).
- **The parse cache is bounded by what it holds.** Repeated inputs are served
  from a per-thread cache of parsed stores (`parser/cache.rs`): 16 entries and
  4 MB of input plus `approximate_heap_bytes`, where a bound on input bytes
  alone (1 MB) let it keep about 22 MB per thread, 74 MB for node-dense markup.
- **Rare data is boxed.** Doctype data is boxed so it does not size every
  record.
- **Rare node kinds are side tables.** A CDATA section is a text record listed in a
  set, and a processing instruction a comment record with its target in a map, so
  neither widens `NodeKind`; both keep their kind through clones and serialization.
  A processing instruction serializes as `<?target data?>` in HTML too, as Chromium
  does, where the HTML Standard writes `<?target data>` (Chromium-specific, in
  `serializer.rs`).
- **Copies across documents are native.** Each document has its own store.
  `importNode` and `adoptNode` from another document copy the subtree with one call
  (`importNodeFrom`), which returns the ids of the source nodes JavaScript may hold
  with their copies', so the runtime copies clone state, or moves wrappers on
  adoption, for wrapped nodes only. Adoption copies shadow trees, template contents
  and per-node state (custom element and custom states, form control state); the
  old copy is freed with the old document's wrappers (`node-lifetime.md`). Within a
  document, `importNode` is `cloneNode`. 2026-12-08 (t332): the JavaScript
  node-by-node copy this replaces took about 18 µs per node and kept 200-260 B of JS
  heap per imported node.

The record (`NodeSlot`) is 80 bytes, from 208; `document::tests` asserts the
sizes and `zero_alloc_tests` that creating elements and short text and setting
short attributes and data allocate nothing per node. On a card fixture
(16,008 nodes, release) the store holds 179 bytes per node, from 382, and
parsing makes 5.5 allocator calls per node, from 12.5.

The binding is pinned to napi 3.10.5 (`packages/native-core/Cargo.toml`) for
method-call speed: 3.11 added a type-tag check on class arguments and 3.12.1
borrow tracking on every `&self` call, which made each `NativeDocument` call
about four times slower. Without them, napi doesn't check that an object passed
where a native class is expected is an instance of that class, and doesn't stop
JavaScript that runs inside a native call from calling back into the same
document while it is borrowed. The runtime is the only caller and passes the
right objects. The one JavaScript callback native-core makes inside a call, the
`pattern` evaluator, uses builtins captured at load, so a page's patched
`RegExp.prototype.exec` can't run there and re-enter the document (f4588f33);
a new callback has to keep that rule, since the binding won't catch a
re-entry. Raw-binding misuse can crash the process.

Not done yet:

- Links still carry the target's generation (8 bytes each). Storing them as
  `u32` indexes, or only in the link mirror (`document/link_mirror.rs`), saves
  20 more bytes per node; the mirror already holds them as `u32`.
- `template_content` (8 bytes) could move to a side map: templates are rare.
