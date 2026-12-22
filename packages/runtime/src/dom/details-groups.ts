// Details name groups and the toggle a details element the parser or cloning creates open queues
// (HTML Standard, "the details element"; design note in docs/design/dialog-popover.md).
// The queries go through the document's store, not the page's querySelectorAll() or
// getRootNode(), so a test that spies on or replaces those doesn't see or change them.
import { getAttributeOf, hasAttributeOf, removeAttributeOf } from "../attribute-access.js";
import { NODE_DOCUMENT, NODE_ID } from "../internal-symbols.js";
import type { NodeId } from "../node-id.js";
import { queueDetailsToggleEvent } from "../top-layer.js";
import { HTML_NAMESPACE } from "./node-helpers.js";
import type { Document } from "./document.js";
import type { Element } from "./element.js";
import type { Node } from "./node.js";

/**
 * `Document._detailsFlags`: a details element may be in the store, open or not: a parse's
 * markup had one (in template contents too, which clones copy), or one was opened.
 */
export const DETAILS = 1;
/**
 * `Document._detailsFlags`: an open details element with a non-empty name may be in the
 * store, also one in template contents or a shadow root a parse made, which the parse's
 * query doesn't reach but an insertion of the contents does.
 */
export const DETAILS_OPEN_NAMED = 2;

const DETAILS_MARKUP = /<details/i;
// The parser also reads `<details/name=g>` and `<details id="a"name=g>`.
const NAME_MARKUP = /[\s/"']name\s*=/i;

/**
 * Whether a parse of `markup` into `document` may have made a details element, so the caller
 * runs `detailsCreated` on what it parsed. Notes the flags the markup may need.
 */
export function noteParsedDetails(document: Document, markup: string): boolean {
  if (!DETAILS_MARKUP.test(markup)) {
    return false;
  }
  document._detailsFlags |= NAME_MARKUP.test(markup) ? DETAILS | DETAILS_OPEN_NAMED : DETAILS;
  return true;
}

function isDetails(element: Element): boolean {
  return element.localName === "details" && element.namespaceURI === HTML_NAMESPACE;
}

/**
 * `id`'s wrapper. A new one is made without running a custom element constructor: the
 * element is upgraded by the reactions of the parse, clone or insertion that made it, as in
 * Chromium.
 */
function wrapperOf(document: Document, id: NodeId): Element {
  const existing = document._existingWrapper(id);
  if (existing !== undefined) {
    return existing as Element;
  }
  document._customElementConstructionSuppressed++;
  try {
    return document._wrap(id) as Element;
  } finally {
    document._customElementConstructionSuppressed--;
  }
}

/**
 * The details elements matching `selector` in `id`'s inclusive subtree, in tree order, or
 * only its descendants when `withRoot` is false.
 */
function detailsIn(
  document: Document,
  id: NodeId,
  selector: string,
  into: Element[],
  withRoot = true
): void {
  const type = document._native.nodeType(id);
  if (type === 1) {
    if (withRoot && document._matchesSelector(id, selector)) {
      const element = wrapperOf(document, id);
      if (isDetails(element)) {
        into.push(element);
      }
    }
  } else if (type !== 9 && type !== 11) {
    return;
  }
  for (const match of document._querySelectorAll(id, selector)) {
    const element = wrapperOf(document, match);
    if (isDetails(element)) {
      into.push(element);
    }
  }
}

/** Notes on `details`'s document that it is open, and named when `name` is non-empty. */
function noteOpenDetails(details: Element, name: string | null): void {
  details[NODE_DOCUMENT]._detailsFlags |= name ? DETAILS | DETAILS_OPEN_NAMED : DETAILS;
}

/**
 * The other open member of `details`'s name group `name`: a details element in the same tree
 * (the same root, so a shadow tree is a group of its own) with the same name, compared
 * case-sensitively, other than those in `skip`. At most one member is open. As in Chromium,
 * which walks the root's descendants, a details element that is the root of a disconnected
 * tree isn't a member of its descendants' groups, though they are members of its group.
 */
function openGroupMember(
  details: Element,
  name: string,
  skip: ReadonlySet<Element> | null = null
): Element | null {
  const document = details[NODE_DOCUMENT];
  const id = details[NODE_ID];
  const rootId = document._links.rootNodeId(id, false) ?? document._native.rootNode(id);
  const members: Element[] = [];
  detailsIn(document, rootId, "details[open][name]", members, false);
  for (const member of members) {
    if (
      member !== details &&
      skip?.has(member) !== true &&
      getAttributeOf(member, "name") === name
    ) {
      return member;
    }
  }
  return null;
}

/**
 * The attribute change steps after `open` was added to `details`: Chromium queued the toggle
 * first, then the HTML Standard's "ensure details exclusivity by closing other elements if
 * needed" closes the group's open member, whose toggle comes second.
 */
export function detailsOpened(details: Element): void {
  const name = getAttributeOf(details, "name");
  noteOpenDetails(details, name);
  if (name) {
    const other = openGroupMember(details, name);
    if (other !== null) {
      removeAttributeOf(other, "open");
    }
  }
}

/**
 * The HTML Standard's "ensure details exclusivity by closing the given element if needed":
 * an open `details` that joined a group with an open member, by a `name` change or an
 * insertion, closes.
 */
export function closeDetailsIfGroupIsOpen(details: Element): void {
  if (!hasAttributeOf(details, "open")) {
    return;
  }
  const name = getAttributeOf(details, "name");
  noteOpenDetails(details, name);
  if (name && openGroupMember(details, name) !== null) {
    removeAttributeOf(details, "open");
  }
}

/**
 * After the parser or cloning created the nodes `ids` with their subtrees in `document`: each
 * open details element queues a toggle from closed to open, as its attribute change steps do
 * in Chromium for the parser's and cloning's attributes, then, as each was inserted into the
 * parser's tree or the copy, one whose group already had an open member among those before
 * it closes. With `inserted`, the nodes went into a tree that held other nodes, as a fragment
 * parse's are inserted after it: one whose group is open there closes too, so the tree's
 * member stays open, and its toggle comes after the others'.
 */
export function detailsCreated(
  document: Document,
  ids: readonly NodeId[],
  inserted: boolean
): void {
  document._detailsFlags |= DETAILS;
  const created: Element[] = [];
  for (const id of ids) {
    detailsIn(document, id, "details[open]", created);
  }
  if (created.length === 0) {
    return;
  }
  for (const details of created) {
    queueDetailsToggleEvent(details, "closed", "open");
  }
  let names: Set<string> | null = null;
  for (const details of created) {
    const name = getAttributeOf(details, "name");
    noteOpenDetails(details, name);
    // A copy whose root is a details element: its descendants' groups leave it out
    // (`openGroupMember`), as Chromium appends them to it.
    if (!name || (!inserted && ids.length === 1 && details[NODE_ID] === ids[0])) {
      continue;
    }
    names ??= new Set();
    // The created nodes share one tree: a subtree query reaches neither template contents
    // nor shadow trees.
    if (names.has(name)) {
      removeAttributeOf(details, "open");
    } else {
      names.add(name);
    }
  }
  if (inserted && names !== null) {
    for (const details of created) {
      closeDetailsIfGroupIsOpen(details);
    }
  }
}

/**
 * The insertion steps of the details elements in `nodes`' inclusive subtrees, just inserted
 * in tree order into a tree of `document`: an open one whose group has an open member there
 * closes. The DOM Standard inserts the nodes one at a time, each with its subtree, so a
 * member counts only if it was there before or is in the same or an earlier node: of
 * several nodes with open ones, the first node's stay open, and within a node an open
 * details closes for an open one deeper in it. Callers run it only once the document may
 * hold an open named details element (`DETAILS_OPEN_NAMED`).
 */
export function closeInsertedDetails(document: Document, nodes: readonly Node[]): void {
  const inserted: Element[] = [];
  // Where each node's details start in `inserted`.
  const starts: number[] = [];
  for (const node of nodes) {
    starts.push(inserted.length);
    detailsIn(document, node._nativeId, "details[open][name]", inserted);
  }
  if (inserted.length < 2) {
    if (inserted.length === 1) {
      closeDetailsIfGroupIsOpen(inserted[0]!);
    }
    return;
  }
  // The details of the nodes after the one being inserted.
  const later = new Set(inserted);
  const open = new Set<string>();
  let node = 0;
  for (let index = 0; index < inserted.length; index++) {
    for (; node < starts.length && starts[node]! <= index; node++) {
      const end = node + 1 < starts.length ? starts[node + 1]! : inserted.length;
      for (let member = starts[node]!; member < end; member++) {
        later.delete(inserted[member]!);
      }
    }
    const details = inserted[index]!;
    const name = getAttributeOf(details, "name");
    if (!name || !hasAttributeOf(details, "open")) {
      continue;
    }
    noteOpenDetails(details, name);
    if (open.has(name) || openGroupMember(details, name, later) !== null) {
      removeAttributeOf(details, "open");
    } else {
      open.add(name);
    }
  }
}
