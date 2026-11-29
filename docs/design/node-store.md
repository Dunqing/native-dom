# Native node record

Every node pays for its record in `DocumentStore`, so its layout is a memory
decision (2026-11-29, t48's design study, designs 2 and 3).

- **Ids are 8 bytes.** `NodeId` holds the slot as a `u32` index plus one, so
  zero is the niche and `Option<NodeId>` is 8 bytes too, and a generation. The
  five tree links take 40 bytes, and maps, sets and index lists of ids halve.
  The number JavaScript sees is unchanged: `index + 1` at generation 1.
- **Names are atoms.** An element's lowercase local name and an attribute's
  qualified name are html5ever `LocalName`s. Most HTML, SVG and MathML names
  are static atoms and allocate nothing; other names (`data-v-*`, custom
  elements) are dynamic atoms shared by every element that uses them. Stylo
  matches on the same atoms, so its sync clones them instead of interning.
- **Short strings are inline.** Attribute values and text and comment data are
  `CompactString`s, inline up to 24 bytes. Setting a value or data copies into
  the existing buffer. napi arguments that become such strings are `StrArg`s,
  read into a stack buffer, so a short string crosses without a heap copy.
- **Attribute lists are one pointer.** A `ThinVec`: nothing allocated without
  attributes, one block holding the length and entries otherwise.
- **Rare data is boxed.** Doctype data is boxed so it does not size every
  record.

The record (`NodeSlot`) is 80 bytes, from 208; `document::tests` asserts the
sizes and `zero_alloc_tests` that creating elements and short text and setting
short attributes and data allocate nothing per node. On t48's card fixture
(16,008 nodes, release) the store holds 179 bytes per node, from 382, and
parsing makes 5.5 allocator calls per node, from 12.5.

Not done yet, and what freeing removed nodes (t56) needs from this layout:

- Links still carry the target's generation (8 bytes each). Storing them as
  `u32` indexes, or only in the link mirror (`document/link_mirror.rs`), saves
  20 more bytes per node; the mirror already holds them as `u32`.
- Slot reuse needs a generation that changes. JavaScript sees
  `generation * 2^32 + index` for generations other than 1, which is not a Smi;
  an encoding that stays a Smi (such as 24-bit index and 7-bit generation)
  belongs with the free list.
- `template_content` (8 bytes) could move to a side map: templates are rare.
