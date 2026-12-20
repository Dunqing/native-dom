//! A copy of every node's tree links in memory JavaScript reads directly, so the runtime's
//! `parentNode`, `firstChild`, `nextSibling` and similar getters don't make a napi call per
//! read (docs/design/performance.md, "Count napi calls first").
//!
//! The links live in fixed-size chunks of [`LINK_CHUNK_NODES`] nodes, [`LINK_SLOTS`] `u32`s
//! per node: parent, first child, last child, previous sibling, next sibling and, for a
//! shadow root, its host. Each value is the linked node's JavaScript id
//! ([`NodeId::to_js_number`]), 0 for none, or [`LINK_UNKNOWN`] when the id doesn't fit a
//! `u32` and the runtime must ask the store. A chunk is allocated only when the runtime asks
//! for it, and is then kept up to date by every link write, so a store nobody reads through
//! JavaScript pays nothing. Chunks never move or shrink: the store growing appends chunks,
//! and a typed array over a chunk stays valid for as long as JavaScript holds it, since the
//! array's finalizer owns a reference to the chunk.

use super::{DocumentStore, NodeData, NodeId, NodeSlot};
use std::{
    fmt,
    ops::{Deref, DerefMut},
    ptr::NonNull,
    sync::Arc,
};

// 256 nodes, not 1024: every document allocates its first chunk on its first link read,
// DOMParser's and createHTMLDocument()'s too. A 1024-node chunk is 32 KB, 8-10 us to allocate
// and hand out, and external memory that brings GC forward; a 256-node chunk takes 3 us.
// CKEditor's tests make about 3,400 such documents in 8 files (t847, docs/design/performance.md).
pub(crate) const LINK_CHUNK_NODES: usize = 256;
pub(crate) const LINK_SLOTS: usize = 8;
pub(crate) const LINK_UNKNOWN: u32 = u32::MAX;
const CHUNK_LEN: usize = LINK_CHUNK_NODES * LINK_SLOTS;
const MIRROR_CHUNK_LEN: usize = CHUNK_LEN + LINK_CHUNK_NODES;
const HOST_SLOT: usize = 5;
const CHILD_COUNT_SLOT: usize = 6;
const FLAGS_SLOT: usize = 7;
/// After the nodes' link slots, one word per node: the code of an HTML element's node name
/// ([`html_name_code`]), 0 for any other node.
const NAME_CODES_OFFSET: usize = CHUNK_LEN;

// Node flag bits in FLAGS_SLOT:
// bits 0..=3: nodeType (1..=11)
// bits 4..=6: namespaceCode (0 HTML, 1 SVG, 2 MathML, 3 Other, 4 non-element)
// bit 7: element has at least one attribute
// bit 8: element has a `disabled` attribute
// bit 9: HTML element with click activation behavior tag (a, area, button, input, label, summary)
// bit 10: element with local name `fieldset`
// bit 11: element may hide/collapse itself or descendants under UA CSS or inline style/hidden/popover
// bit 12: element may set pointer-events (non-HTML namespace or inline style mentioning pointer-events/all)
// bit 13: element may set opacity (non-HTML namespace or inline style mentioning opacity/all)
// bit 14: element may set overflow (non-HTML namespace, UA overflow tag, popover, or inline style)
// bit 15: HTML element whose UA display is unconditionally `block`
// bit 16: element may set animation/transition (non-HTML namespace or inline style)
// bit 17: element may set direction (non-HTML namespace, <bdi>, [dir], or inline style)
// bit 18: element may set position (non-HTML namespace, <dialog>, [popover], or inline style)
// bit 19: element may create a containing block via transform/translate/scale/rotate/perspective/filter/backdrop-filter/will-change/contain (non-HTML or inline style)
// bit 20: element has a `style` attribute
// bit 21: element may affect margin, padding, border, z-index, or scrollbar-gutter (non-HTML, UA-styled tag, presentational hint attr, or inline style)
// bit 22: HTML element whose UA display is unconditionally `inline`
// bit 23: HTML table part, whose UA display is `table` or one of the `table-*` displays
// bits 24..=31: conservative 8-bit attribute-name Bloom filter
pub(crate) const FLAG_HAS_ATTRIBUTES: u32 = 1 << 7;
pub(crate) const FLAG_HAS_DISABLED_ATTR: u32 = 1 << 8;
pub(crate) const FLAG_IS_ACTIVATION_TAG: u32 = 1 << 9;
pub(crate) const FLAG_IS_FIELDSET: u32 = 1 << 10;
pub(crate) const FLAG_MAY_AFFECT_VISIBILITY: u32 = 1 << 11;
pub(crate) const FLAG_MAY_AFFECT_POINTER_EVENTS: u32 = 1 << 12;
pub(crate) const FLAG_MAY_AFFECT_OPACITY: u32 = 1 << 13;
pub(crate) const FLAG_MAY_AFFECT_OVERFLOW: u32 = 1 << 14;
pub(crate) const FLAG_UA_DISPLAY_BLOCK: u32 = 1 << 15;
pub(crate) const FLAG_MAY_AFFECT_ANIMATION: u32 = 1 << 16;
pub(crate) const FLAG_MAY_AFFECT_DIRECTION: u32 = 1 << 17;
pub(crate) const FLAG_MAY_AFFECT_POSITION: u32 = 1 << 18;
pub(crate) const FLAG_MAY_AFFECT_CONTAINING_BLOCK: u32 = 1 << 19;
pub(crate) const FLAG_HAS_STYLE_ATTR: u32 = 1 << 20;
pub(crate) const FLAG_MAY_AFFECT_BOX_MISC: u32 = 1 << 21;
pub(crate) const FLAG_UA_DISPLAY_INLINE: u32 = 1 << 22;
pub(crate) const FLAG_UA_DISPLAY_TABLE_PART: u32 = 1 << 23;

const ALL_INLINE_STYLE_NODE_FLAGS: u32 = FLAG_MAY_AFFECT_VISIBILITY
    | FLAG_MAY_AFFECT_POINTER_EVENTS
    | FLAG_MAY_AFFECT_OPACITY
    | FLAG_MAY_AFFECT_OVERFLOW
    | FLAG_MAY_AFFECT_ANIMATION
    | FLAG_MAY_AFFECT_DIRECTION
    | FLAG_MAY_AFFECT_POSITION
    | FLAG_MAY_AFFECT_CONTAINING_BLOCK
    | FLAG_MAY_AFFECT_BOX_MISC;

/// Conservative 8-bit attribute-name Bloom bit stored in bits 24..=31 of `FLAGS_SLOT`.
/// ASCII-lowercases sampled bytes so CSS attribute selectors match soundly across both
/// HTML and XML/NS mixed-case attributes. Must match `attrBloomMask` in
/// `packages/runtime/src/dom/element.ts` for lowercase ASCII names.
#[inline]
pub(crate) fn attr_bloom_mask(name: &str) -> u32 {
    let bytes = name.as_bytes();
    let len = bytes.len();
    if len == 0 {
        return 1 << 24;
    }
    let mut h = len as u32;
    h = h
        .wrapping_mul(31)
        .wrapping_add(bytes[0].to_ascii_lowercase() as u32);
    h = h
        .wrapping_mul(31)
        .wrapping_add(bytes[len >> 1].to_ascii_lowercase() as u32);
    h = h
        .wrapping_mul(31)
        .wrapping_add(bytes[len - 1].to_ascii_lowercase() as u32);
    let bit = (h ^ (h >> 3) ^ (h >> 6)) & 7;
    1u32 << (24 + bit)
}

/// Whether an inline CSS animation/transition declaration value is provably inert (matches
/// CSS initial values and cannot start an animation or transition on its own, e.g.
/// `transition-duration: 0s`, `animation-name: none`, `transition: none`, `animation: none`).
#[inline]
pub(crate) fn is_inert_animation_declaration(name: &str, value: &str) -> bool {
    let trimmed_prop = name.trim();
    let prop = if trimmed_prop.len() > 8
        && trimmed_prop.as_bytes()[..8].eq_ignore_ascii_case(b"-webkit-")
    {
        &trimmed_prop[8..]
    } else {
        trimmed_prop
    };
    let mut val = value.trim();
    // Strip an optional trailing `!important`.
    if val.len() >= 10 && val.as_bytes()[val.len() - 9..].eq_ignore_ascii_case(b"important") {
        let before = val[..val.len() - 9].trim_end();
        if let Some(stripped) = before.strip_suffix('!') {
            val = stripped.trim_end();
        }
    }
    if val.is_empty() {
        return true;
    }
    if prop.eq_ignore_ascii_case("animation-name")
        || prop.eq_ignore_ascii_case("transition-property")
    {
        return val.eq_ignore_ascii_case("none");
    }
    if prop.eq_ignore_ascii_case("animation") {
        // Stylo serializes `animation: none` as `auto ease 0s 1 normal none running none`;
        // Chromium serializes it as `0s ease 0s 1 normal none running none`.
        return val.eq_ignore_ascii_case("none")
            || val.eq_ignore_ascii_case("auto ease 0s 1 normal none running none")
            || val.eq_ignore_ascii_case("0s ease 0s 1 normal none running none");
    }
    if prop.eq_ignore_ascii_case("transition") {
        return val.eq_ignore_ascii_case("none")
            || val.eq_ignore_ascii_case("all 0s ease 0s")
            || val.eq_ignore_ascii_case("none 0s ease 0s");
    }
    if prop.eq_ignore_ascii_case("transition-duration")
        || prop.eq_ignore_ascii_case("animation-duration")
        || prop.eq_ignore_ascii_case("transition-delay")
        || prop.eq_ignore_ascii_case("animation-delay")
    {
        return val == "0" || val.eq_ignore_ascii_case("0s") || val.eq_ignore_ascii_case("0ms");
    }
    false
}

/// Maps a single CSS property name and value to conservative `(node_flags, may_animate)` for
/// inline style writes, skipping `FLAG_MAY_AFFECT_ANIMATION` / `may_animate` for inert
/// animation/transition declarations like `transition-duration: 0s` and `animation-name: none`.
#[inline]
pub(crate) fn property_name_to_node_flags_with_value(name: &str, value: &str) -> (u32, bool) {
    let (flags, animates) = property_name_to_node_flags(name);
    if animates && flags == FLAG_MAY_AFFECT_ANIMATION && is_inert_animation_declaration(name, value)
    {
        return (0, false);
    }
    (flags, animates)
}

/// Maps a single CSS property name to conservative `(node_flags, may_animate)` for deferred
/// inline style writes, avoiding a full `css_text` serialization and scan.
#[inline]
pub(crate) fn property_name_to_node_flags(name: &str) -> (u32, bool) {
    let bytes = name.as_bytes();
    if bytes.is_empty() || (bytes.len() >= 2 && bytes[0] == b'-' && bytes[1] == b'-') {
        return (0, false);
    }
    let trimmed = if bytes.len() > 8 && bytes[..8].eq_ignore_ascii_case(b"-webkit-") {
        &name[8..]
    } else if bytes.len() > 5 && bytes[..5].eq_ignore_ascii_case(b"-moz-") {
        &name[5..]
    } else {
        name
    };
    let b = trimmed.as_bytes();
    if b.is_empty() {
        return (0, false);
    }
    match b[0] | 0x20 {
        b'a' => {
            if trimmed.eq_ignore_ascii_case("all") {
                return (ALL_INLINE_STYLE_NODE_FLAGS, true);
            }
            if b.len() >= 9 && b[..9].eq_ignore_ascii_case(b"animation") {
                return (FLAG_MAY_AFFECT_ANIMATION, true);
            }
        }
        b'b' => {
            if b.len() >= 6 && b[..6].eq_ignore_ascii_case(b"border") {
                return (FLAG_MAY_AFFECT_BOX_MISC, false);
            }
            if trimmed.eq_ignore_ascii_case("backdrop-filter") {
                return (FLAG_MAY_AFFECT_CONTAINING_BLOCK, false);
            }
        }
        b'c' => {
            if trimmed.eq_ignore_ascii_case("content-visibility") {
                return (FLAG_MAY_AFFECT_VISIBILITY, false);
            }
            if b.len() >= 7 && b[..7].eq_ignore_ascii_case(b"contain") {
                return (FLAG_MAY_AFFECT_CONTAINING_BLOCK, false);
            }
        }
        b'd' => {
            if trimmed.eq_ignore_ascii_case("display") {
                return (FLAG_MAY_AFFECT_VISIBILITY, false);
            }
            if trimmed.eq_ignore_ascii_case("direction") {
                return (FLAG_MAY_AFFECT_DIRECTION, false);
            }
        }
        b'f' => {
            if trimmed.eq_ignore_ascii_case("filter") {
                return (FLAG_MAY_AFFECT_CONTAINING_BLOCK, false);
            }
        }
        b'm' => {
            if b.len() >= 6 && b[..6].eq_ignore_ascii_case(b"margin") {
                return (FLAG_MAY_AFFECT_BOX_MISC, false);
            }
        }
        b'o' => {
            if trimmed.eq_ignore_ascii_case("opacity") {
                return (FLAG_MAY_AFFECT_OPACITY, false);
            }
            if b.len() >= 8 && b[..8].eq_ignore_ascii_case(b"overflow") {
                return (FLAG_MAY_AFFECT_OVERFLOW, false);
            }
        }
        b'p' => {
            if trimmed.eq_ignore_ascii_case("position") {
                return (FLAG_MAY_AFFECT_POSITION, false);
            }
            if trimmed.eq_ignore_ascii_case("pointer-events") {
                return (FLAG_MAY_AFFECT_POINTER_EVENTS, false);
            }
            if b.len() >= 7 && b[..7].eq_ignore_ascii_case(b"padding") {
                return (FLAG_MAY_AFFECT_BOX_MISC, false);
            }
            if b.len() >= 11 && b[..11].eq_ignore_ascii_case(b"perspective") {
                return (FLAG_MAY_AFFECT_CONTAINING_BLOCK, false);
            }
        }
        b'r' => {
            if trimmed.eq_ignore_ascii_case("rotate") {
                return (FLAG_MAY_AFFECT_CONTAINING_BLOCK, false);
            }
        }
        b's' => {
            if trimmed.eq_ignore_ascii_case("scale") {
                return (FLAG_MAY_AFFECT_CONTAINING_BLOCK, false);
            }
            if b.len() >= 9 && b[..9].eq_ignore_ascii_case(b"scrollbar") {
                return (FLAG_MAY_AFFECT_BOX_MISC, false);
            }
        }
        b't' => {
            if b.len() >= 10 && b[..10].eq_ignore_ascii_case(b"transition") {
                return (FLAG_MAY_AFFECT_ANIMATION, true);
            }
            if b.len() >= 9
                && (b[..9].eq_ignore_ascii_case(b"transform")
                    || b[..9].eq_ignore_ascii_case(b"translate"))
            {
                return (FLAG_MAY_AFFECT_CONTAINING_BLOCK, false);
            }
        }
        b'v' => {
            if trimmed.eq_ignore_ascii_case("visibility") {
                return (FLAG_MAY_AFFECT_VISIBILITY, false);
            }
        }
        b'w' => {
            if trimmed.eq_ignore_ascii_case("writing-mode") {
                return (FLAG_MAY_AFFECT_VISIBILITY, false);
            }
            if trimmed.eq_ignore_ascii_case("will-change") {
                return (FLAG_MAY_AFFECT_CONTAINING_BLOCK, false);
            }
        }
        b'z' if trimmed.eq_ignore_ascii_case("z-index") => {
            return (FLAG_MAY_AFFECT_BOX_MISC, false);
        }
        _ => {}
    }
    (0, false)
}

/// Word indices in the document status chunk (`DocumentStore::status_chunk`).
pub(crate) const STATUS_WORDS: usize = 12;
pub(crate) const STATUS_MAY_HAVE_CHECKED: usize = 0;
pub(crate) const STATUS_MAY_HAVE_EVENT_HANDLERS: usize = 1;
pub(crate) const STATUS_MAY_HAVE_DISABLED: usize = 2;
pub(crate) const STATUS_MAY_HAVE_FIELDSET: usize = 3;
pub(crate) const STATUS_SHEET_OWNER_ATTRIBUTES: usize = 4;
pub(crate) const STATUS_HAS_SHEET_OWNERS: usize = 5;
pub(crate) const STATUS_SWEEP_DUE: usize = 6;
pub(crate) const STATUS_MAY_ANIMATE: usize = 7;
pub(crate) const STATUS_SHEET_CAPABILITIES: usize = 8;
pub(crate) const STATUS_MAY_HAVE_CONTENTEDITABLE: usize = 9;
pub(crate) const STATUS_SHEET_OWNER_TREE_EPOCH: usize = 10;
pub(crate) const STATUS_MAY_HAVE_FORM: usize = 11;

/// Bit flags in `STATUS_SHEET_CAPABILITIES`.
pub(crate) const SHEET_CAP_MAY_HIDE: u32 = 1 << 0;
pub(crate) const SHEET_CAP_MAY_ANIMATE: u32 = 1 << 1;
pub(crate) const SHEET_CAP_MAY_POINTER_EVENTS: u32 = 1 << 2;
pub(crate) const SHEET_CAP_SYNCED: u32 = 1 << 3;
pub(crate) const SHEET_CAP_MAY_OPACITY: u32 = 1 << 4;
pub(crate) const SHEET_CAP_MAY_OVERFLOW: u32 = 1 << 5;
pub(crate) const SHEET_CAP_MAY_DIRECTION: u32 = 1 << 6;
pub(crate) const SHEET_CAP_MAY_POSITION: u32 = 1 << 7;
pub(crate) const SHEET_CAP_MAY_CONTAINING_BLOCK: u32 = 1 << 8;
pub(crate) const SHEET_CAP_MAY_BOX_MISC: u32 = 1 << 9;
pub(crate) const SHEET_CAP_MAY_FLOAT: u32 = 1 << 10;
// Rule flag only. No declaration, including `all`, can introduce @starting-style.
pub(crate) const SHEET_CAP_STARTING_STYLE: u32 = 1 << 11;
pub(crate) const SHEET_CAP_ALL_STYLE_PROPS: u32 = SHEET_CAP_MAY_HIDE
    | SHEET_CAP_MAY_ANIMATE
    | SHEET_CAP_MAY_POINTER_EVENTS
    | SHEET_CAP_MAY_OPACITY
    | SHEET_CAP_MAY_OVERFLOW
    | SHEET_CAP_MAY_DIRECTION
    | SHEET_CAP_MAY_POSITION
    | SHEET_CAP_MAY_CONTAINING_BLOCK
    | SHEET_CAP_MAY_BOX_MISC
    | SHEET_CAP_MAY_FLOAT;

/// One chunk's memory, freed when the store and every typed array over it are gone.
pub struct LinkChunk {
    data: NonNull<u32>,
    len: usize,
}

// SAFETY: the chunk is plain memory. The store writes it and JavaScript reads it on the
// thread that owns the store's `NativeDocument`; nothing else touches it.
unsafe impl Send for LinkChunk {}
unsafe impl Sync for LinkChunk {}

impl LinkChunk {
    fn new() -> Self {
        Self::with_len(MIRROR_CHUNK_LEN)
    }

    pub(super) fn with_len(len: usize) -> Self {
        let data: Box<[u32]> = vec![0; len].into_boxed_slice();
        // SAFETY: a boxed slice's pointer is non-null.
        let data = unsafe { NonNull::new_unchecked(Box::into_raw(data).cast::<u32>()) };
        Self { data, len }
    }

    /// The chunk's memory, for a typed array over it.
    pub fn as_ptr(&self) -> *mut u32 {
        self.data.as_ptr()
    }

    pub fn len(&self) -> usize {
        self.len
    }

    fn read(&self, offset: usize) -> u32 {
        debug_assert!(offset < self.len);
        // SAFETY: in bounds; JavaScript writes the chunk only between native calls on this
        // thread.
        unsafe { self.data.as_ptr().add(offset).read() }
    }

    pub(super) fn write(&self, offset: usize, value: u32) {
        debug_assert!(offset < self.len);
        // SAFETY: in bounds; no Rust reference into the chunk exists, and JavaScript only
        // reads it between native calls on this thread.
        unsafe { self.data.as_ptr().add(offset).write(value) }
    }
}

impl Drop for LinkChunk {
    fn drop(&mut self) {
        // SAFETY: `data` came from `Box::into_raw` of a `len` slice in `with_len`.
        unsafe {
            drop(Box::from_raw(std::ptr::slice_from_raw_parts_mut(
                self.data.as_ptr(),
                self.len,
            )));
        }
    }
}

#[derive(Default)]
pub struct LinkMirror {
    chunks: Vec<Option<Arc<LinkChunk>>>,
    /// The runtime's held marks, three bits per node, in chunks of [`LINK_CHUNK_NODES`]
    /// nodes: the first [`HELD_WORDS`] words mark nodes with a wrapper, which the runtime
    /// clears when a detached tree's wrappers are collected, and the next [`HELD_WORDS`]
    /// pin nodes whose ids it keeps without a wrapper, for good, and the last
    /// [`HELD_WORDS`] mark wrappers it holds weakly. The store never frees a wrapped or
    /// pinned node (`lifetime`). A chunk the runtime never asked for has no marks.
    held: Vec<Option<Arc<LinkChunk>>>,
    /// Document-wide status words (`STATUS_*`) read directly by JavaScript without napi calls.
    status: Option<Arc<LinkChunk>>,
}

/// A cloned store starts without a mirror: its runtime asks for its own chunks.
impl Clone for LinkMirror {
    fn clone(&self) -> Self {
        Self::default()
    }
}

/// Words of one kind of held mark per chunk.
pub(crate) const HELD_WORDS: usize = LINK_CHUNK_NODES / 32;
/// Words after the pins mark wrapped nodes the runtime holds weakly, in a group
/// (`wrapper-groups.ts`): their tree needs no sweep.
const GROUPED_OFFSET: usize = HELD_WORDS * 2;
const HELD_CHUNK_LEN: usize = HELD_WORDS * 3;

impl fmt::Debug for LinkMirror {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        let live = self.chunks.iter().filter(|c| c.is_some()).count();
        f.debug_struct("LinkMirror").field("chunks", &live).finish()
    }
}

fn js_link(id: Option<NodeId>) -> u32 {
    match id {
        None => 0,
        Some(id) if id.is_small() => id.to_js_number() as u32,
        Some(_) => LINK_UNKNOWN,
    }
}

impl LinkMirror {
    fn chunk_for(&self, index: usize) -> Option<&LinkChunk> {
        self.chunks
            .get(index / LINK_CHUNK_NODES)
            .and_then(|chunk| chunk.as_deref())
    }

    fn write_links(&self, index: usize, node: &NodeData) {
        if let Some(chunk) = self.chunk_for(index) {
            let base = (index % LINK_CHUNK_NODES) * LINK_SLOTS;
            chunk.write(base, js_link(node.parent));
            chunk.write(base + 1, js_link(node.first_child));
            chunk.write(base + 2, js_link(node.last_child));
            chunk.write(base + 3, js_link(node.previous_sibling));
            chunk.write(base + 4, js_link(node.next_sibling));
        }
    }

    fn write_host(&self, index: usize, host: Option<NodeId>) {
        if let Some(chunk) = self.chunk_for(index) {
            chunk.write(
                (index % LINK_CHUNK_NODES) * LINK_SLOTS + HOST_SLOT,
                js_link(host),
            );
        }
    }

    pub(crate) fn write_child_count(&self, index: usize, count: u32) {
        if let Some(chunk) = self.chunk_for(index) {
            chunk.write(
                (index % LINK_CHUNK_NODES) * LINK_SLOTS + CHILD_COUNT_SLOT,
                count,
            );
        }
    }

    pub(crate) fn write_flags(&self, index: usize, flags: u32) {
        if let Some(chunk) = self.chunk_for(index) {
            chunk.write((index % LINK_CHUNK_NODES) * LINK_SLOTS + FLAGS_SLOT, flags);
        }
    }

    /// Writes the node's name code beside its flags (see `NAME_CODES_OFFSET`).
    pub(crate) fn write_name_code(&self, index: usize, code: u32) {
        if let Some(chunk) = self.chunk_for(index) {
            chunk.write(NAME_CODES_OFFSET + index % LINK_CHUNK_NODES, code);
        }
    }

    pub(crate) fn or_flags(&self, index: usize, bits: u32) {
        if bits != 0 {
            if let Some(chunk) = self.chunk_for(index) {
                let slot = (index % LINK_CHUNK_NODES) * LINK_SLOTS + FLAGS_SLOT;
                chunk.write(slot, chunk.read(slot) | bits);
            }
        }
    }

    pub(crate) fn write_status(&self, word: usize, value: u32) {
        if let Some(status) = &self.status {
            status.write(word, value);
        }
    }

    fn held_for(&self, index: usize) -> Option<&LinkChunk> {
        self.held
            .get(index / LINK_CHUNK_NODES)
            .and_then(|chunk| chunk.as_deref())
    }

    /// Whether the runtime marked the node at `index` as held, wrapped or pinned.
    pub(crate) fn is_held(&self, index: usize) -> bool {
        self.held_for(index).is_some_and(|chunk| {
            let bit = index % LINK_CHUNK_NODES;
            (chunk.read(bit / 32) | chunk.read(HELD_WORDS + bit / 32)) & (1 << (bit % 32)) != 0
        })
    }

    /// Whether the runtime pinned the node at `index`: it keeps the id without a wrapper.
    pub(crate) fn is_pinned(&self, index: usize) -> bool {
        self.held_bit(index, HELD_WORDS)
    }

    /// Whether the node at `index` has a wrapper mark.
    pub(crate) fn is_wrapped(&self, index: usize) -> bool {
        self.held_bit(index, 0)
    }

    /// Whether the runtime holds the wrapper of the node at `index` weakly, in a group.
    pub(crate) fn is_grouped(&self, index: usize) -> bool {
        self.held_bit(index, GROUPED_OFFSET)
    }

    /// The bit of the node at `index` in the held-mark words starting at `offset`.
    fn held_bit(&self, index: usize, offset: usize) -> bool {
        self.held_for(index).is_some_and(|chunk| {
            let bit = index % LINK_CHUNK_NODES;
            chunk.read(offset + bit / 32) & (1 << (bit % 32)) != 0
        })
    }

    /// Clears the bits of the node at `index` in the held-mark words starting at each
    /// of `offsets`.
    fn clear_held_bits(&self, index: usize, offsets: &[usize]) {
        if let Some(chunk) = self.held_for(index) {
            let bit = index % LINK_CHUNK_NODES;
            let mask = !(1 << (bit % 32));
            for &offset in offsets {
                let word = offset + bit / 32;
                chunk.write(word, chunk.read(word) & mask);
            }
        }
    }

    /// Clears the wrapper and group marks of the node at `index`, whose wrapper was
    /// collected.
    pub(crate) fn clear_wrapped(&self, index: usize) {
        self.clear_held_bits(index, &[0, GROUPED_OFFSET]);
    }

    /// Zeroes a freed slot's links and held marks.
    pub(crate) fn clear(&self, index: usize) {
        if let Some(chunk) = self.chunk_for(index) {
            let base = (index % LINK_CHUNK_NODES) * LINK_SLOTS;
            for slot in 0..LINK_SLOTS {
                chunk.write(base + slot, 0);
            }
            chunk.write(NAME_CODES_OFFSET + index % LINK_CHUNK_NODES, 0);
        }
        self.clear_held_bits(index, &[0, HELD_WORDS]);
    }

    /// The held-mark chunk `chunk`, allocated on first use.
    pub(crate) fn held_chunk(&mut self, chunk: usize) -> Arc<LinkChunk> {
        if self.held.len() <= chunk {
            self.held.resize(chunk + 1, None);
        }
        self.held[chunk]
            .get_or_insert_with(|| Arc::new(LinkChunk::with_len(HELD_CHUNK_LEN)))
            .clone()
    }
}

/// A node borrowed for link writes; its links are copied to the mirror when it is dropped.
pub(crate) struct LinksMut<'a> {
    node: &'a mut NodeData,
    mirror: &'a LinkMirror,
    index: usize,
}

impl Deref for LinksMut<'_> {
    type Target = NodeData;
    fn deref(&self) -> &NodeData {
        self.node
    }
}

impl DerefMut for LinksMut<'_> {
    fn deref_mut(&mut self) -> &mut NodeData {
        self.node
    }
}

impl Drop for LinksMut<'_> {
    fn drop(&mut self) {
        self.mirror.write_links(self.index, self.node);
    }
}

fn slot_node_mut(nodes: &mut [NodeSlot], id: NodeId) -> Option<&mut NodeData> {
    nodes
        .get_mut(id.index())
        .filter(|slot| slot.generation == id.generation())
        .and_then(|slot| slot.node.as_mut())
}

/// Whether `bytes[i..]` matches `all` at ASCII identifier boundaries.
#[inline]
fn matches_ascii_word_all(bytes: &[u8], i: usize) -> bool {
    if bytes.len() < i + 3 || !bytes[i..i + 3].eq_ignore_ascii_case(b"all") {
        return false;
    }
    let before_ident = i > 0
        && (bytes[i - 1].is_ascii_alphanumeric() || bytes[i - 1] == b'-' || bytes[i - 1] == b'_');
    let after_ident = bytes.len() > i + 3
        && (bytes[i + 3].is_ascii_alphanumeric() || bytes[i + 3] == b'-' || bytes[i + 3] == b'_');
    !before_ident && !after_ident
}

/// Single-pass conservative scan of CSS text for property families that disable fast paths:
/// `display`/`visibility`/`content-visibility`, `animation`/`transition`/`keyframes`,
/// `pointer-events`, `opacity`, `overflow*`, `direction`, `position`, containing-block
/// properties (`transform`/`translate`/`scale`/`rotate`/`perspective`/`filter`/`will-change`/`contain`),
/// `all`, or any CSS escape `\`. Returns `SHEET_CAP_*` bits.
pub(crate) fn scan_style_capabilities(value: &str) -> u32 {
    let bytes = value.as_bytes();
    if bytes.is_empty() {
        return 0;
    }
    let mut caps = 0u32;
    let len = bytes.len();
    for (i, &b) in bytes.iter().enumerate() {
        if b == b'\\' {
            return SHEET_CAP_ALL_STYLE_PROPS;
        }
        let lower = b | 0x20;
        match lower {
            b'd' => {
                if caps & SHEET_CAP_MAY_HIDE == 0
                    && len >= i + 7
                    && bytes[i..i + 7].eq_ignore_ascii_case(b"display")
                {
                    caps |= SHEET_CAP_MAY_HIDE;
                } else if caps & SHEET_CAP_MAY_DIRECTION == 0
                    && len >= i + 9
                    && bytes[i..i + 9].eq_ignore_ascii_case(b"direction")
                {
                    caps |= SHEET_CAP_MAY_DIRECTION;
                } else {
                    continue;
                }
            }
            b'v' if caps & SHEET_CAP_MAY_HIDE == 0
                && len >= i + 10
                && bytes[i..i + 10].eq_ignore_ascii_case(b"visibility") =>
            {
                caps |= SHEET_CAP_MAY_HIDE;
            }
            b'p' => {
                if caps & SHEET_CAP_MAY_POINTER_EVENTS == 0
                    && len >= i + 14
                    && bytes[i..i + 14].eq_ignore_ascii_case(b"pointer-events")
                {
                    caps |= SHEET_CAP_MAY_POINTER_EVENTS;
                } else if caps & SHEET_CAP_MAY_POSITION == 0
                    && len >= i + 8
                    && bytes[i..i + 8].eq_ignore_ascii_case(b"position")
                {
                    caps |= SHEET_CAP_MAY_POSITION;
                } else if caps & SHEET_CAP_MAY_CONTAINING_BLOCK == 0
                    && len >= i + 11
                    && bytes[i..i + 11].eq_ignore_ascii_case(b"perspective")
                {
                    caps |= SHEET_CAP_MAY_CONTAINING_BLOCK;
                } else if caps & SHEET_CAP_MAY_BOX_MISC == 0
                    && len >= i + 7
                    && bytes[i..i + 7].eq_ignore_ascii_case(b"padding")
                {
                    caps |= SHEET_CAP_MAY_BOX_MISC;
                } else {
                    continue;
                }
            }
            b'o' => {
                if caps & SHEET_CAP_MAY_OPACITY == 0
                    && len >= i + 7
                    && bytes[i..i + 7].eq_ignore_ascii_case(b"opacity")
                {
                    caps |= SHEET_CAP_MAY_OPACITY;
                } else if caps & SHEET_CAP_MAY_OVERFLOW == 0
                    && len >= i + 8
                    && bytes[i..i + 8].eq_ignore_ascii_case(b"overflow")
                {
                    caps |= SHEET_CAP_MAY_OVERFLOW;
                } else {
                    continue;
                }
            }
            b'a' => {
                if matches_ascii_word_all(bytes, i) {
                    return SHEET_CAP_ALL_STYLE_PROPS;
                } else if caps & SHEET_CAP_MAY_ANIMATE == 0
                    && len >= i + 9
                    && bytes[i..i + 9].eq_ignore_ascii_case(b"animation")
                {
                    caps |= SHEET_CAP_MAY_ANIMATE;
                } else {
                    continue;
                }
            }
            b't' => {
                if caps & SHEET_CAP_MAY_ANIMATE == 0
                    && len >= i + 10
                    && bytes[i..i + 10].eq_ignore_ascii_case(b"transition")
                {
                    caps |= SHEET_CAP_MAY_ANIMATE;
                } else if caps & SHEET_CAP_MAY_CONTAINING_BLOCK == 0
                    && len >= i + 9
                    && (bytes[i..i + 9].eq_ignore_ascii_case(b"transform")
                        || bytes[i..i + 9].eq_ignore_ascii_case(b"translate"))
                {
                    caps |= SHEET_CAP_MAY_CONTAINING_BLOCK;
                } else {
                    continue;
                }
            }
            b'k' if caps & SHEET_CAP_MAY_ANIMATE == 0
                && len >= i + 9
                && bytes[i..i + 9].eq_ignore_ascii_case(b"keyframes") =>
            {
                caps |= SHEET_CAP_MAY_ANIMATE;
            }
            b's' => {
                if caps & SHEET_CAP_MAY_CONTAINING_BLOCK == 0
                    && len >= i + 5
                    && bytes[i..i + 5].eq_ignore_ascii_case(b"scale")
                {
                    caps |= SHEET_CAP_MAY_CONTAINING_BLOCK;
                } else if caps & SHEET_CAP_MAY_BOX_MISC == 0
                    && len >= i + 9
                    && bytes[i..i + 9].eq_ignore_ascii_case(b"scrollbar")
                {
                    caps |= SHEET_CAP_MAY_BOX_MISC;
                } else {
                    continue;
                }
            }
            b'r' if caps & SHEET_CAP_MAY_CONTAINING_BLOCK == 0
                && len >= i + 6
                && bytes[i..i + 6].eq_ignore_ascii_case(b"rotate") =>
            {
                caps |= SHEET_CAP_MAY_CONTAINING_BLOCK;
            }
            b'f' => {
                if caps & SHEET_CAP_MAY_CONTAINING_BLOCK == 0
                    && len >= i + 6
                    && bytes[i..i + 6].eq_ignore_ascii_case(b"filter")
                {
                    caps |= SHEET_CAP_MAY_CONTAINING_BLOCK;
                } else if caps & SHEET_CAP_MAY_FLOAT == 0
                    && len >= i + 5
                    && bytes[i..i + 5].eq_ignore_ascii_case(b"float")
                {
                    caps |= SHEET_CAP_MAY_FLOAT;
                } else {
                    continue;
                }
            }
            b'm' if caps & SHEET_CAP_MAY_BOX_MISC == 0
                && len >= i + 6
                && bytes[i..i + 6].eq_ignore_ascii_case(b"margin") =>
            {
                caps |= SHEET_CAP_MAY_BOX_MISC;
            }
            b'b' if caps & SHEET_CAP_MAY_BOX_MISC == 0
                && len >= i + 6
                && bytes[i..i + 6].eq_ignore_ascii_case(b"border") =>
            {
                caps |= SHEET_CAP_MAY_BOX_MISC;
            }
            b'z' if caps & SHEET_CAP_MAY_BOX_MISC == 0
                && len >= i + 7
                && bytes[i..i + 7].eq_ignore_ascii_case(b"z-index") =>
            {
                caps |= SHEET_CAP_MAY_BOX_MISC;
            }
            b'w' if caps & SHEET_CAP_MAY_HIDE == 0
                && len >= i + 12
                && bytes[i..i + 12].eq_ignore_ascii_case(b"writing-mode") =>
            {
                caps |= SHEET_CAP_MAY_HIDE;
            }
            b'w' if caps & SHEET_CAP_MAY_CONTAINING_BLOCK == 0
                && len >= i + 11
                && bytes[i..i + 11].eq_ignore_ascii_case(b"will-change") =>
            {
                caps |= SHEET_CAP_MAY_CONTAINING_BLOCK;
            }
            b'c' if caps & SHEET_CAP_MAY_CONTAINING_BLOCK == 0
                && len >= i + 7
                && bytes[i..i + 7].eq_ignore_ascii_case(b"contain") =>
            {
                caps |= SHEET_CAP_MAY_CONTAINING_BLOCK;
            }
            _ => continue,
        }
        if caps == SHEET_CAP_ALL_STYLE_PROPS {
            return caps;
        }
    }
    caps
}

/// Scans an inline `style` attribute value into conservative `FLAG_MAY_AFFECT_*` node flags.
/// For declaration lists without escapes, quotes, or comments (and with balanced parentheses,
/// e.g. `var(...)`, `calc(...)`, `translate3d(...)`), inspects each top-level `name: value` pair
/// so custom properties and inert animation/transition declarations (`transition-duration: 0s`,
/// `animation: none`, etc.) do not set spurious `FLAG_MAY_AFFECT_*` flags or trigger document-wide
/// animation ticks.
pub(crate) fn scan_inline_style_node_flags(value: &str) -> u32 {
    let bytes = value.as_bytes();
    if bytes.is_empty() {
        return 0;
    }
    let has_unescaped_complex = bytes
        .iter()
        .any(|&b| matches!(b, b'\\' | b'"' | b'\'' | b'/' | b'{' | b'}' | b'[' | b']'));
    if !has_unescaped_complex {
        let mut flags = 0u32;
        let mut paren_depth = 0i32;
        let mut decl_start = 0usize;
        let mut simple = true;
        for (index, &b) in bytes.iter().enumerate() {
            match b {
                b'(' => {
                    // Unquoted CSS `url(...)` tokens have special bad-url recovery rules; fall
                    // back conservatively whenever `url(` appears.
                    if index >= 3 && bytes[index - 3..index].eq_ignore_ascii_case(b"url") {
                        simple = false;
                        break;
                    }
                    paren_depth += 1;
                }
                b')' => {
                    paren_depth -= 1;
                    if paren_depth < 0 {
                        simple = false;
                        break;
                    }
                }
                b';' => {
                    if paren_depth != 0 {
                        simple = false;
                        break;
                    }
                    if let Some((raw_prop, raw_val)) = value[decl_start..index].split_once(':') {
                        let prop = raw_prop.trim();
                        if !prop.is_empty() {
                            if !prop
                                .bytes()
                                .all(|c| c.is_ascii_alphanumeric() || c == b'-' || c == b'_')
                            {
                                simple = false;
                                break;
                            }
                            let (prop_flags, _) =
                                property_name_to_node_flags_with_value(prop, raw_val);
                            flags |= prop_flags;
                            if flags == ALL_INLINE_STYLE_NODE_FLAGS {
                                return flags;
                            }
                        }
                    }
                    decl_start = index + 1;
                }
                _ => {}
            }
        }
        if simple && paren_depth == 0 {
            if decl_start < bytes.len() {
                if let Some((raw_prop, raw_val)) = value[decl_start..].split_once(':') {
                    let prop = raw_prop.trim();
                    if !prop.is_empty() {
                        if !prop
                            .bytes()
                            .all(|c| c.is_ascii_alphanumeric() || c == b'-' || c == b'_')
                        {
                            simple = false;
                        } else {
                            let (prop_flags, _) =
                                property_name_to_node_flags_with_value(prop, raw_val);
                            flags |= prop_flags;
                        }
                    }
                }
            }
            if simple {
                return flags;
            }
        }
    }
    let caps = scan_style_capabilities(value);
    let mut flags = 0u32;
    if caps & SHEET_CAP_MAY_HIDE != 0 {
        flags |= FLAG_MAY_AFFECT_VISIBILITY;
    }
    if caps & SHEET_CAP_MAY_ANIMATE != 0 {
        flags |= FLAG_MAY_AFFECT_ANIMATION;
    }
    if caps & SHEET_CAP_MAY_POINTER_EVENTS != 0 {
        flags |= FLAG_MAY_AFFECT_POINTER_EVENTS;
    }
    if caps & SHEET_CAP_MAY_OPACITY != 0 {
        flags |= FLAG_MAY_AFFECT_OPACITY;
    }
    if caps & SHEET_CAP_MAY_OVERFLOW != 0 {
        flags |= FLAG_MAY_AFFECT_OVERFLOW;
    }
    if caps & SHEET_CAP_MAY_DIRECTION != 0 {
        flags |= FLAG_MAY_AFFECT_DIRECTION;
    }
    if caps & SHEET_CAP_MAY_POSITION != 0 {
        flags |= FLAG_MAY_AFFECT_POSITION;
    }
    if caps & SHEET_CAP_MAY_CONTAINING_BLOCK != 0 {
        flags |= FLAG_MAY_AFFECT_CONTAINING_BLOCK;
    }
    if caps & SHEET_CAP_MAY_BOX_MISC != 0 {
        flags |= FLAG_MAY_AFFECT_BOX_MISC;
    }
    flags
}

/// Whether an inline `style` attribute value may start a CSS transition or animation.
#[inline]
pub(crate) fn inline_style_may_animate(value: &str) -> bool {
    (scan_inline_style_node_flags(value) & FLAG_MAY_AFFECT_ANIMATION) != 0
}

impl DocumentStore {
    /// `node_mut` for writes to tree links, which keeps the mirror in step.
    pub(crate) fn links_mut(&mut self, id: NodeId) -> Result<LinksMut<'_>, super::StoreError> {
        let mirror = &self.link_mirror;
        let node = slot_node_mut(&mut self.nodes, id).ok_or(super::StoreError::InvalidNode(id))?;
        Ok(LinksMut {
            node,
            mirror,
            index: id.index(),
        })
    }

    pub(crate) fn mirror_shadow_host(&self, root: NodeId, host: Option<NodeId>) {
        self.link_mirror.write_host(root.index(), host);
    }

    /// The mirror chunk `chunk`, allocated and filled from the current links on first use.
    pub fn link_chunk(&mut self, chunk: usize) -> Arc<LinkChunk> {
        if self.link_mirror.chunks.len() <= chunk {
            self.link_mirror.chunks.resize(chunk + 1, None);
        }
        if let Some(existing) = &self.link_mirror.chunks[chunk] {
            return existing.clone();
        }
        let new_chunk = Arc::new(LinkChunk::new());
        self.link_mirror.chunks[chunk] = Some(new_chunk.clone());
        let start = chunk * LINK_CHUNK_NODES;
        let end = (start + LINK_CHUNK_NODES).min(self.nodes.len());
        for index in start..end {
            let slot = &self.nodes[index];
            if let Some(node) = slot.node.as_ref() {
                let id = NodeId::new(index, slot.generation);
                self.link_mirror.write_links(index, node);
                self.link_mirror.write_child_count(index, slot.child_count);
                let flags = self.compute_node_flags(id, &node.kind);
                self.link_mirror.write_flags(index, flags);
                self.link_mirror
                    .write_name_code(index, self.html_name_code_of(&node.kind));
            }
        }
        if !self.shadow_hosts.is_empty() {
            for (root, host) in &self.shadow_hosts {
                if (start..end).contains(&root.index()) {
                    self.link_mirror.write_host(root.index(), Some(*host));
                }
            }
        }
        new_chunk
    }

    /// Document-wide status words (`STATUS_*`) as a shared buffer, allocated on first use.
    pub fn status_chunk(&mut self) -> Arc<LinkChunk> {
        let status = self
            .link_mirror
            .status
            .get_or_insert_with(|| Arc::new(LinkChunk::with_len(STATUS_WORDS)))
            .clone();
        self.sync_all_status_words();
        status
    }

    pub(crate) fn compute_node_flags(&self, id: NodeId, kind: &crate::node::NodeKind) -> u32 {
        use crate::node::{ElementNamespace, NodeKind};
        match kind {
            NodeKind::Element(element) => {
                let mut flags = 1 | (element.namespace.code() << 4);
                let is_html = element.namespace == ElementNamespace::Html;
                if is_html {
                    match element.local_name {
                        html5ever::local_name!("div")
                        | html5ever::local_name!("body")
                        | html5ever::local_name!("html")
                        | html5ever::local_name!("p")
                        | html5ever::local_name!("section")
                        | html5ever::local_name!("main")
                        | html5ever::local_name!("article")
                        | html5ever::local_name!("aside")
                        | html5ever::local_name!("header")
                        | html5ever::local_name!("footer")
                        | html5ever::local_name!("nav")
                        | html5ever::local_name!("form")
                        | html5ever::local_name!("h1")
                        | html5ever::local_name!("h2")
                        | html5ever::local_name!("h3")
                        | html5ever::local_name!("h4")
                        | html5ever::local_name!("h5")
                        | html5ever::local_name!("h6")
                        | html5ever::local_name!("hgroup")
                        | html5ever::local_name!("search") => {
                            flags |= FLAG_UA_DISPLAY_BLOCK;
                        }
                        html5ever::local_name!("ul") | html5ever::local_name!("ol") => {
                            flags |= FLAG_UA_DISPLAY_BLOCK | FLAG_MAY_AFFECT_BOX_MISC;
                        }
                        html5ever::local_name!("span")
                        | html5ever::local_name!("strong")
                        | html5ever::local_name!("em")
                        | html5ever::local_name!("b")
                        | html5ever::local_name!("i")
                        | html5ever::local_name!("small")
                        | html5ever::local_name!("code")
                        | html5ever::local_name!("abbr")
                        | html5ever::local_name!("cite")
                        | html5ever::local_name!("kbd")
                        | html5ever::local_name!("q")
                        | html5ever::local_name!("samp")
                        | html5ever::local_name!("var")
                        | html5ever::local_name!("bdo")
                        | html5ever::local_name!("data")
                        | html5ever::local_name!("dfn")
                        | html5ever::local_name!("time")
                        | html5ever::local_name!("u")
                        | html5ever::local_name!("s")
                        | html5ever::local_name!("del")
                        | html5ever::local_name!("ins")
                        | html5ever::local_name!("sub")
                        | html5ever::local_name!("sup")
                        | html5ever::local_name!("mark") => {
                            flags |= FLAG_UA_DISPLAY_INLINE;
                        }
                        html5ever::local_name!("a") | html5ever::local_name!("label") => {
                            flags |= FLAG_IS_ACTIVATION_TAG | FLAG_UA_DISPLAY_INLINE;
                        }
                        html5ever::local_name!("button") | html5ever::local_name!("summary") => {
                            flags |= FLAG_IS_ACTIVATION_TAG | FLAG_MAY_AFFECT_BOX_MISC;
                        }
                        html5ever::local_name!("input") => {
                            flags |= FLAG_IS_ACTIVATION_TAG
                                | FLAG_MAY_AFFECT_OVERFLOW
                                | FLAG_MAY_AFFECT_BOX_MISC;
                        }
                        html5ever::local_name!("area") => {
                            flags |= FLAG_IS_ACTIVATION_TAG
                                | FLAG_MAY_AFFECT_VISIBILITY
                                | FLAG_MAY_AFFECT_BOX_MISC;
                        }
                        html5ever::local_name!("fieldset") => {
                            flags |= FLAG_IS_FIELDSET | FLAG_MAY_AFFECT_BOX_MISC;
                        }
                        html5ever::local_name!("select")
                        | html5ever::local_name!("textarea")
                        | html5ever::local_name!("img")
                        | html5ever::local_name!("video")
                        | html5ever::local_name!("canvas")
                        | html5ever::local_name!("iframe")
                        | html5ever::local_name!("embed")
                        | html5ever::local_name!("object")
                        | html5ever::local_name!("hr")
                        | html5ever::local_name!("frameset")
                        | html5ever::local_name!("marquee")
                        // The Firefox profile's UA sheet clips their overflow.
                        | html5ever::local_name!("progress")
                        | html5ever::local_name!("meter") => {
                            flags |= FLAG_MAY_AFFECT_OVERFLOW | FLAG_MAY_AFFECT_BOX_MISC;
                        }
                        html5ever::local_name!("dialog") => {
                            flags |= FLAG_MAY_AFFECT_VISIBILITY
                                | FLAG_MAY_AFFECT_OVERFLOW
                                | FLAG_MAY_AFFECT_POSITION
                                | FLAG_MAY_AFFECT_BOX_MISC;
                        }
                        html5ever::local_name!("bdi") => {
                            flags |= FLAG_MAY_AFFECT_DIRECTION | FLAG_MAY_AFFECT_BOX_MISC;
                        }
                        html5ever::local_name!("table")
                        | html5ever::local_name!("caption")
                        | html5ever::local_name!("colgroup")
                        | html5ever::local_name!("col")
                        | html5ever::local_name!("thead")
                        | html5ever::local_name!("tbody")
                        | html5ever::local_name!("tfoot")
                        | html5ever::local_name!("tr")
                        | html5ever::local_name!("td")
                        | html5ever::local_name!("th") => {
                            flags |= FLAG_UA_DISPLAY_TABLE_PART | FLAG_MAY_AFFECT_BOX_MISC;
                        }
                        html5ever::local_name!("base")
                        | html5ever::local_name!("basefont")
                        | html5ever::local_name!("head")
                        | html5ever::local_name!("link")
                        | html5ever::local_name!("meta")
                        | html5ever::local_name!("noembed")
                        | html5ever::local_name!("noframes")
                        | html5ever::local_name!("param")
                        | html5ever::local_name!("rp")
                        | html5ever::local_name!("script")
                        | html5ever::local_name!("style")
                        | html5ever::local_name!("template")
                        | html5ever::local_name!("title")
                        | html5ever::local_name!("datalist")
                        | html5ever::local_name!("details")
                        | html5ever::local_name!("audio")
                        | html5ever::local_name!("slot") => {
                            flags |= FLAG_MAY_AFFECT_VISIBILITY | FLAG_MAY_AFFECT_BOX_MISC;
                        }
                        _ => {
                            flags |= FLAG_MAY_AFFECT_BOX_MISC;
                        }
                    }
                } else {
                    // Non-HTML elements (SVG, MathML, XML) may differ from HTML UA defaults for
                    // geometry/display/overflow, but UA stylesheets never define animations or
                    // transitions; leaving `FLAG_MAY_AFFECT_ANIMATION` clear avoids turning on
                    // document-wide animation ticks whenever an `<svg style="display: block">`
                    // writes an unrelated inline style.
                    flags |= FLAG_MAY_AFFECT_VISIBILITY
                        | FLAG_MAY_AFFECT_POINTER_EVENTS
                        | FLAG_MAY_AFFECT_OPACITY
                        | FLAG_MAY_AFFECT_OVERFLOW
                        | FLAG_MAY_AFFECT_DIRECTION
                        | FLAG_MAY_AFFECT_POSITION
                        | FLAG_MAY_AFFECT_CONTAINING_BLOCK
                        | FLAG_MAY_AFFECT_BOX_MISC;
                    if element.local_name == html5ever::local_name!("fieldset") {
                        flags |= FLAG_IS_FIELDSET;
                    }
                }
                if !element.attributes.is_empty() {
                    flags |= FLAG_HAS_ATTRIBUTES;
                    let is_html_input =
                        is_html && element.local_name == html5ever::local_name!("input");
                    for (name, value) in element.attributes.iter() {
                        flags |= attr_bloom_mask(name);
                        match name {
                            "disabled" => flags |= FLAG_HAS_DISABLED_ATTR,
                            "hidden" => flags |= FLAG_MAY_AFFECT_VISIBILITY,
                            "dir" if !value.eq_ignore_ascii_case("ltr") => {
                                flags |= FLAG_MAY_AFFECT_DIRECTION;
                            }
                            "popover" => {
                                flags |= FLAG_MAY_AFFECT_VISIBILITY
                                    | FLAG_MAY_AFFECT_OVERFLOW
                                    | FLAG_MAY_AFFECT_POSITION
                                    | FLAG_MAY_AFFECT_BOX_MISC;
                            }
                            "marginwidth" | "marginheight" | "leftmargin" | "topmargin"
                            | "rightmargin" | "bottommargin" | "border" | "cellpadding"
                            | "cellspacing" | "hspace" | "vspace" => {
                                flags |= FLAG_MAY_AFFECT_BOX_MISC;
                            }
                            "type" if is_html_input && value.eq_ignore_ascii_case("hidden") => {
                                flags |= FLAG_MAY_AFFECT_VISIBILITY;
                            }
                            "style" => {
                                flags |= FLAG_HAS_STYLE_ATTR | scan_inline_style_node_flags(value);
                            }
                            _ => {}
                        }
                    }
                }
                if !self.deferred_style_flags.is_empty() {
                    if let Some(&deferred) = self.deferred_style_flags.get(&id) {
                        flags |= deferred;
                    }
                }
                flags
            }
            NodeKind::Text(_) => {
                let ty = if self.cdata_sections.contains(&id) {
                    4
                } else {
                    3
                };
                ty | (4 << 4)
            }
            NodeKind::Comment(_) => {
                let ty = if !self.processing_instructions.is_empty()
                    && self.processing_instructions.contains_key(&id)
                {
                    7
                } else {
                    8
                };
                ty | (4 << 4)
            }
            NodeKind::Document => 9 | (4 << 4),
            NodeKind::DocumentType(_) => 10 | (4 << 4),
            NodeKind::DocumentFragment => 11 | (4 << 4),
        }
    }

    pub(crate) fn mirror_node_flags(&self, id: NodeId) -> Option<u32> {
        self.link_mirror.chunk_for(id.index())?;
        if let Ok(node) = self.node(id) {
            let flags = self.compute_node_flags(id, &node.kind);
            self.link_mirror.write_flags(id.index(), flags);
            self.link_mirror
                .write_name_code(id.index(), self.html_name_code_of(&node.kind));
            return Some(flags);
        }
        None
    }

    /// The name code the mirror carries for `kind`: an HTML element's, else 0.
    pub(crate) fn html_name_code_of(&self, kind: &crate::node::NodeKind) -> u32 {
        match kind {
            crate::node::NodeKind::Element(element)
                if element.namespace == crate::node::ElementNamespace::Html =>
            {
                html_name_code(&element.local_name)
            }
            _ => 0,
        }
    }
}

/// Codes of the HTML elements whose node name the mirror carries, so wrapping one needs no
/// napi call: code `n` is `MIRRORED_HTML_NAMES[n - 1]` in `packages/runtime/src/element-names.ts`,
/// which must list the same names in the same order. 0 means the runtime asks the store.
pub(crate) fn html_name_code(local_name: &str) -> u32 {
    match local_name {
        "a" => 1,
        "abbr" => 2,
        "acronym" => 3,
        "address" => 4,
        "area" => 5,
        "article" => 6,
        "aside" => 7,
        "audio" => 8,
        "b" => 9,
        "base" => 10,
        "basefont" => 11,
        "bdi" => 12,
        "bdo" => 13,
        "big" => 14,
        "blockquote" => 15,
        "body" => 16,
        "br" => 17,
        "button" => 18,
        "canvas" => 19,
        "caption" => 20,
        "center" => 21,
        "cite" => 22,
        "code" => 23,
        "col" => 24,
        "colgroup" => 25,
        "data" => 26,
        "datalist" => 27,
        "dd" => 28,
        "del" => 29,
        "details" => 30,
        "dfn" => 31,
        "dialog" => 32,
        "dir" => 33,
        "div" => 34,
        "dl" => 35,
        "dt" => 36,
        "em" => 37,
        "embed" => 38,
        "fieldset" => 39,
        "figcaption" => 40,
        "figure" => 41,
        "font" => 42,
        "footer" => 43,
        "form" => 44,
        "frame" => 45,
        "frameset" => 46,
        "h1" => 47,
        "h2" => 48,
        "h3" => 49,
        "h4" => 50,
        "h5" => 51,
        "h6" => 52,
        "head" => 53,
        "header" => 54,
        "hgroup" => 55,
        "hr" => 56,
        "html" => 57,
        "i" => 58,
        "iframe" => 59,
        "img" => 60,
        "input" => 61,
        "ins" => 62,
        "kbd" => 63,
        "label" => 64,
        "legend" => 65,
        "li" => 66,
        "link" => 67,
        "listing" => 68,
        "main" => 69,
        "map" => 70,
        "mark" => 71,
        "marquee" => 72,
        "menu" => 73,
        "meta" => 74,
        "meter" => 75,
        "nav" => 76,
        "nobr" => 77,
        "noembed" => 78,
        "noframes" => 79,
        "noscript" => 80,
        "object" => 81,
        "ol" => 82,
        "optgroup" => 83,
        "option" => 84,
        "output" => 85,
        "p" => 86,
        "param" => 87,
        "picture" => 88,
        "plaintext" => 89,
        "pre" => 90,
        "progress" => 91,
        "q" => 92,
        "rb" => 93,
        "rp" => 94,
        "rt" => 95,
        "rtc" => 96,
        "ruby" => 97,
        "s" => 98,
        "samp" => 99,
        "script" => 100,
        "search" => 101,
        "section" => 102,
        "select" => 103,
        "slot" => 104,
        "small" => 105,
        "source" => 106,
        "span" => 107,
        "strike" => 108,
        "strong" => 109,
        "style" => 110,
        "sub" => 111,
        "summary" => 112,
        "sup" => 113,
        "table" => 114,
        "tbody" => 115,
        "td" => 116,
        "template" => 117,
        "textarea" => 118,
        "tfoot" => 119,
        "th" => 120,
        "thead" => 121,
        "time" => 122,
        "title" => 123,
        "tr" => 124,
        "track" => 125,
        "tt" => 126,
        "u" => 127,
        "ul" => 128,
        "var" => 129,
        "video" => 130,
        "wbr" => 131,
        "xmp" => 132,
        _ => 0,
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn link(id: Option<NodeId>) -> u32 {
        id.map_or(0, |id| id.to_js_number() as u32)
    }

    /// Every node's mirrored links match the store's.
    fn assert_mirror_matches(store: &mut DocumentStore) {
        let chunks = store.nodes.len().div_ceil(LINK_CHUNK_NODES);
        for c in 0..chunks {
            let chunk = store.link_chunk(c);
            // SAFETY: a test-only read of a chunk no one writes meanwhile.
            let data = unsafe { std::slice::from_raw_parts(chunk.as_ptr(), chunk.len()) };
            for index in c * LINK_CHUNK_NODES..store.nodes.len().min((c + 1) * LINK_CHUNK_NODES) {
                let Some(node) = store.nodes[index].node.as_ref() else {
                    continue;
                };
                let id = NodeId::new(index, store.nodes[index].generation);
                let base = (index % LINK_CHUNK_NODES) * LINK_SLOTS;
                let host = store.shadow_hosts.get(&id).copied();
                let mut expected_children = 0u32;
                let mut cur = node.first_child;
                while let Some(c) = cur {
                    expected_children += 1;
                    cur = store.node(c).unwrap().next_sibling;
                }
                let expected_flags = store.compute_node_flags(id, &node.kind);
                assert_eq!(
                    &data[base..base + LINK_SLOTS],
                    &[
                        link(node.parent),
                        link(node.first_child),
                        link(node.last_child),
                        link(node.previous_sibling),
                        link(node.next_sibling),
                        link(host),
                        expected_children,
                        expected_flags,
                    ],
                    "node {index}"
                );
            }
        }
    }

    #[test]
    fn mirror_follows_every_link_write() {
        let mut store = DocumentStore::new();
        // Ask for the first chunk before the mutations, so later writes update it in place.
        store.link_chunk(0);
        let body = store.body();
        let a = store.create_element("div");
        let b = store.create_element("span");
        let c = store.create_text("c");
        store.append_child(body, a).unwrap();
        store.append_children(a, &[b, c]).unwrap();
        store.insert_before(a, c, Some(b)).unwrap();
        let fragment = store.create_document_fragment();
        let d = store.create_element("p");
        let e = store.create_element("p");
        store.append_children(fragment, &[d, e]).unwrap();
        store
            .insert_document_fragment(a, fragment, Some(b))
            .unwrap();
        store.remove_child(a, c).unwrap();
        let host = store.create_element("x-host");
        let root = store.create_document_fragment();
        store.attach_shadow_root(host, root).unwrap();
        store.append_child(root, c).unwrap();
        store.append_child(body, host).unwrap();
        assert_mirror_matches(&mut store);

        // Nodes past the first chunk, filled on first use and then written in place.
        let mut last = body;
        for _ in 0..LINK_CHUNK_NODES + 10 {
            let child = store.create_element("i");
            store.append_child(last, child).unwrap();
            last = child;
        }
        assert_mirror_matches(&mut store);
        store.remove_child(body, a).unwrap();
        store.append_child(host, a).unwrap();
        store.clear_children(body).unwrap();
        assert_mirror_matches(&mut store);
    }

    #[test]
    fn ua_overflow_tags_carry_the_overflow_flag() {
        let mut store = DocumentStore::new();
        let body = store.body();
        let elements = ["progress", "meter", "select", "marquee"].map(|tag| {
            let element = store.create_element(tag);
            store.append_child(body, element).unwrap();
            (tag, element)
        });
        let chunk = store.link_chunk(0);
        for (tag, element) in elements {
            // SAFETY: test-only read of the link chunk with no concurrent writer.
            let flags = unsafe {
                *chunk
                    .as_ptr()
                    .add(element.index() * LINK_SLOTS + FLAGS_SLOT)
            };
            assert_ne!(flags & FLAG_MAY_AFFECT_OVERFLOW, 0, "{tag}");
        }
    }

    #[test]
    fn deferred_style_bloom_and_contenteditable_status_stay_in_sync() {
        let mut store = DocumentStore::new();
        let body = store.body();
        let div = store.create_element("div");
        store.append_child(body, div).unwrap();
        let chunk = store.link_chunk(0);
        let status = store.status_chunk();
        let read_flags = || {
            // SAFETY: test-only read of the link chunk with no concurrent writer.
            unsafe { *chunk.as_ptr().add(div.index() * LINK_SLOTS + FLAGS_SLOT) }
        };
        let read_status = |slot: usize| {
            // SAFETY: test-only read of the status chunk with no concurrent writer.
            unsafe { *status.as_ptr().add(slot) }
        };

        // Attribute Bloom bit is set on add and cleared on remove.
        let data_bit = attr_bloom_mask("data-state");
        assert_eq!(read_flags() & data_bit, 0);
        assert!(store
            .set_attribute_changed(div, "data-state", "open")
            .unwrap());
        assert!(!store
            .set_attribute_changed(div, "data-state", "open")
            .unwrap());
        assert_ne!(read_flags() & data_bit, 0);
        assert!(!store.remove_attribute_changed(div, "data-absent").unwrap());
        assert!(store.remove_attribute_changed(div, "data-state").unwrap());
        assert_eq!(read_flags() & data_bit, 0);

        // contenteditable status word tracks live attributes.
        assert_eq!(read_status(STATUS_MAY_HAVE_CONTENTEDITABLE), 0);
        store
            .set_attribute_changed(div, "contenteditable", "true")
            .unwrap();
        assert_eq!(read_status(STATUS_MAY_HAVE_CONTENTEDITABLE), 1);
        store
            .remove_attribute_changed(div, "contenteditable")
            .unwrap();
        assert_eq!(read_status(STATUS_MAY_HAVE_CONTENTEDITABLE), 0);

        // Deferred inline style sets conservative flags and syncs exact css_text on flush.
        assert!(store
            .note_deferred_style_property(div, "animation-name", "fade")
            .unwrap());
        let flags = read_flags();
        assert_ne!(flags & FLAG_HAS_STYLE_ATTR, 0);
        assert_ne!(flags & FLAG_MAY_AFFECT_ANIMATION, 0);
        assert_eq!(read_status(STATUS_MAY_ANIMATE), 1);
        store
            .sync_deferred_style_attribute(div, "color: red;")
            .unwrap();
        assert_eq!(store.attribute(div, "style").unwrap(), Some("color: red;"));
        let synced_flags = read_flags();
        assert_eq!(synced_flags & FLAG_MAY_AFFECT_ANIMATION, 0);
        assert_ne!(synced_flags & FLAG_HAS_STYLE_ATTR, 0);
    }

    #[test]
    fn inert_inline_animations_svg_styles_and_case_insensitive_bloom() {
        // Case-insensitive attribute Bloom mask ensures uppercase/mixed-case attributes match
        // lowercase CSS attribute selectors in HTML documents.
        assert_eq!(attr_bloom_mask("DATA-STATE"), attr_bloom_mask("data-state"));
        assert_eq!(attr_bloom_mask("viewBox"), attr_bloom_mask("viewbox"));

        let mut store = DocumentStore::new();
        let body = store.body();
        let div = store.create_element("div");
        store.append_child(body, div).unwrap();

        // Inert inline animation/transition writes, including Stylo's expanded `animation: none`
        // alongside `var(...)` custom properties, do not flip `may_animate`.
        assert!(!store
            .note_deferred_style_property(div, "transition-duration", "0s")
            .unwrap());
        assert!(!store
            .note_deferred_style_property(div, "animation-name", "none")
            .unwrap());
        assert!(!store
            .note_deferred_style_property(div, "animation", "none")
            .unwrap());
        store
            .sync_deferred_style_attribute(
                div,
                "--reka-transform-origin: var(--popper-origin); animation: auto ease 0s 1 normal none running none; pointer-events: auto;",
            )
            .unwrap();
        assert!(!store.may_animate());

        // Non-HTML `<svg>` elements writing unrelated inline styles do not flip `may_animate`.
        let svg = store.create_element_with_attributes(
            html5ever::local_name!("svg"),
            crate::node::ElementNamespace::Svg,
            std::iter::empty::<(&str, &str)>(),
        );
        store.append_child(body, svg).unwrap();
        assert!(!store
            .note_deferred_style_property(svg, "display", "block")
            .unwrap());
        store
            .sync_deferred_style_attribute(svg, "display: block;")
            .unwrap();
        assert!(!store.may_animate());

        // Real animations and `var(...)` in an animation property still flip `may_animate`.
        assert!(inline_style_may_animate("animation: fade 1s;"));
        assert!(inline_style_may_animate("animation: var(--enter);"));
        assert!(inline_style_may_animate("transition-duration: 100ms;"));
        assert!(inline_style_may_animate("all: unset;"));
        assert!(!inline_style_may_animate(
            "--x: var(--y); animation: 0s ease 0s 1 normal none running none; transition: all 0s ease 0s;"
        ));
    }
}
