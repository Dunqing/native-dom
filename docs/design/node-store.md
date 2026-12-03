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
  attributes, one block holding the length and entries otherwise.
- **Rare data is boxed.** Doctype data is boxed so it does not size every
  record.

The record (`NodeSlot`) is 80 bytes, from 208; `document::tests` asserts the
sizes and `zero_alloc_tests` that creating elements and short text and setting
short attributes and data allocate nothing per node. On a card fixture
(16,008 nodes, release) the store holds 179 bytes per node, from 382, and
parsing makes 5.5 allocator calls per node, from 12.5.

Not done yet:

- Links still carry the target's generation (8 bytes each). Storing them as
  `u32` indexes, or only in the link mirror (`document/link_mirror.rs`), saves
  20 more bytes per node; the mirror already holds them as `u32`.
- `template_content` (8 bytes) could move to a side map: templates are rare.
