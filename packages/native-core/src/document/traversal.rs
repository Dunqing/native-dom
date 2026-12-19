use super::*;
use std::cmp::Ordering;

/// How a list of nodes is ordered relative to tree order.
#[derive(Clone, Copy, Debug, Eq, PartialEq)]
pub(crate) enum TreeOrder {
    Ascending,
    Descending,
    Mixed,
}

/// What an insertion updates, which `inserted_nodes` returns: the `id`s, the window-exposed
/// `name`s and the forms of the inserted subtrees, each in tree order, whether they have an
/// iframe, and the elements with HTML insertion steps.
#[derive(Debug, Default)]
pub struct InsertedNodes {
    pub names: Vec<String>,
    pub name_values: Vec<String>,
    pub forms: Vec<NodeId>,
    /// An iframe in the subtree gives the window a child navigable, and so an index.
    pub has_frames: bool,
    /// Elements with HTML insertion or post-connection steps, including scripts,
    /// in shadow-including tree order. Unlike the names, these include shadow trees.
    pub step_elements: Vec<NodeId>,
}

impl InsertedNodes {
    pub(crate) fn is_empty(&self) -> bool {
        self.names.is_empty()
            && self.name_values.is_empty()
            && self.forms.is_empty()
            && !self.has_frames
            && self.step_elements.is_empty()
    }
}

/// Whether the runtime runs insertion steps for this element (see
/// `InsertedNodes::step_elements`).
fn has_insertion_steps(element: &ElementData) -> bool {
    element.namespace == ElementNamespace::Html
        && (element.local_name == html5ever::local_name!("iframe")
            || element.local_name == html5ever::local_name!("link")
            || element.local_name == html5ever::local_name!("style")
            || element.local_name == html5ever::local_name!("meta")
            || element.local_name == html5ever::local_name!("script")
            || is_html_media(element))
}

fn is_html_media(element: &ElementData) -> bool {
    element.namespace == ElementNamespace::Html
        && (element.local_name == html5ever::local_name!("audio")
            || element.local_name == html5ever::local_name!("video"))
}

/// Whether the window's named properties include this element's `name`: the
/// HTML `embed`, `form`, `img` and `object` elements, and the frames, whose name
/// is their browsing context's (the HTML Standard's named objects).
pub(crate) fn exposes_window_name(element: &ElementData) -> bool {
    element.namespace == ElementNamespace::Html
        && WINDOW_NAME_TAGS.contains(&element.local_name.as_str())
}

/// The local names of the HTML elements whose `name` the window exposes.
pub(crate) const WINDOW_NAME_TAGS: [&str; 6] =
    ["embed", "form", "img", "object", "iframe", "frame"];

fn is_html_form(element: &ElementData) -> bool {
    element.namespace == ElementNamespace::Html
        && element.local_name == html5ever::local_name!("form")
}

fn is_html_label(element: &ElementData) -> bool {
    element.namespace == ElementNamespace::Html
        && element.local_name == html5ever::local_name!("label")
}

fn is_frame(element: &ElementData) -> bool {
    element.namespace == ElementNamespace::Html
        && matches!(element.local_name.as_str(), "iframe" | "frame")
}

/// The named objects of the window for one name, in tree order: the first frame
/// whose `name` matches, whose window the property returns, and the elements
/// with a matching `id` or exposed `name`.
#[derive(Debug, Default, PartialEq, Eq)]
pub struct WindowNamedObjects {
    pub frame: Option<NodeId>,
    pub elements: Vec<NodeId>,
}

/// The forms above an insertion point, nearest first, and the control names it adds to them.
pub type FormInsertionNames = Option<(Vec<NodeId>, Vec<(NodeId, String)>)>;

impl DocumentStore {
    pub fn children(&self, parent: NodeId) -> Result<Vec<NodeId>, StoreError> {
        self.node(parent)?;
        let mut children = Vec::new();
        let mut current = self.node(parent)?.first_child;
        while let Some(child) = current {
            children.push(child);
            current = self.node(child)?.next_sibling;
        }
        Ok(children)
    }

    pub fn document_order(&self, root: NodeId) -> Result<Vec<NodeId>, StoreError> {
        self.node(root)?;
        let mut nodes = Vec::new();
        let mut stack = vec![root];
        while let Some(id) = stack.pop() {
            nodes.push(id);
            let mut child = self.node(id)?.last_child;
            while let Some(child_id) = child {
                stack.push(child_id);
                child = self.node(child_id)?.previous_sibling;
            }
        }
        Ok(nodes)
    }

    /// Sorts nodes of one tree into tree order in place and drops duplicates.
    pub(crate) fn sort_nodes_in_tree_order(&self, nodes: &mut Vec<NodeId>) {
        let Some(&first) = nodes.first() else {
            return;
        };
        let root = self.root_node(first).unwrap_or(first);
        self.sort_descendants_in_tree_order(root, nodes);
    }

    /// Sorts nodes of the tree under `root` (inclusive) into tree order in place and
    /// drops duplicates.
    ///
    /// Index candidates usually arrive in tree order, which one pass over neighbours
    /// confirms: comparing two siblings walks the siblings between them, and for
    /// ascending neighbours those walks cover the tree about once. A comparison sort
    /// of a list a script reordered (rows re-appended in a sorted order) would walk
    /// those distances for every comparison, quadratic in the list's length, so past
    /// the first descending pair one walk of the tree puts the nodes in order.
    pub(crate) fn sort_descendants_in_tree_order(&self, root: NodeId, nodes: &mut Vec<NodeId>) {
        match self.tree_order_of(nodes.iter().copied()) {
            TreeOrder::Ascending => return,
            TreeOrder::Descending => {
                nodes.reverse();
                return;
            }
            TreeOrder::Mixed => {}
        }
        if nodes.len() <= 4 {
            // A few comparisons cost less than a walk of the tree.
            nodes.sort_unstable_by(|left, right| {
                self.compare_tree_order(*left, *right)
                    .unwrap_or(Ordering::Equal)
            });
            nodes.dedup();
            return;
        }
        let mut members = nodes.clone();
        members.sort_unstable();
        members.dedup();
        nodes.clear();
        let mut current = Some(root);
        while let Some(id) = current {
            if members.binary_search(&id).is_ok() {
                nodes.push(id);
                if nodes.len() == members.len() {
                    return;
                }
            }
            current = self.next_in_tree_order(root, id).ok().flatten();
        }
        // Some nodes are outside `root`'s tree: keep the comparison order for them.
        *nodes = members;
        nodes.sort_by(|left, right| {
            self.compare_tree_order(*left, *right)
                .unwrap_or(Ordering::Equal)
        });
    }

    /// Whether `nodes` strictly ascend or descend in tree order. It stops at the first
    /// pair that breaks the direction, so a list in order costs about one walk of the
    /// siblings it spans.
    pub(crate) fn tree_order_of(&self, mut nodes: impl Iterator<Item = NodeId>) -> TreeOrder {
        let Some(mut previous) = nodes.next() else {
            return TreeOrder::Ascending;
        };
        let mut direction = None;
        for id in nodes {
            let order = self.compare_tree_order(previous, id);
            let next = match order {
                Ok(Ordering::Less) => TreeOrder::Ascending,
                Ok(Ordering::Greater) => TreeOrder::Descending,
                _ => return TreeOrder::Mixed,
            };
            if direction.is_some_and(|direction| direction != next) {
                return TreeOrder::Mixed;
            }
            direction = Some(next);
            previous = id;
        }
        direction.unwrap_or(TreeOrder::Ascending)
    }

    /// The node after `id` in tree order within `root`'s subtree.
    pub(crate) fn next_in_tree_order(
        &self,
        root: NodeId,
        id: NodeId,
    ) -> Result<Option<NodeId>, StoreError> {
        match self.node(id)?.first_child {
            Some(child) => Ok(Some(child)),
            None => self.next_skipping_children(root, id),
        }
    }

    /// The node after `id`'s subtree in tree order within `root`'s subtree.
    pub(crate) fn next_skipping_children(
        &self,
        root: NodeId,
        id: NodeId,
    ) -> Result<Option<NodeId>, StoreError> {
        let mut current = id;
        loop {
            if current == root {
                return Ok(None);
            }
            let node = self.node(current)?;
            if let Some(next) = node.next_sibling {
                return Ok(Some(next));
            }
            match node.parent {
                Some(parent) => current = parent,
                None => return Ok(None),
            }
        }
    }

    /// Orders two nodes of the same tree by tree order without allocating: an
    /// ancestor precedes its descendants, and otherwise the order of the two
    /// ancestors that are siblings decides.
    pub(crate) fn compare_tree_order(
        &self,
        left: NodeId,
        right: NodeId,
    ) -> Result<Ordering, StoreError> {
        if left == right {
            return Ok(Ordering::Equal);
        }
        // Climb both in lockstep first: nodes at the same depth (cousins among query
        // matches, usually) meet at sibling ancestors without measuring either depth.
        // Nodes at different depths never share a parent here, and fall through once
        // one side reaches its root.
        let (mut left_ancestor, mut right_ancestor) = (left, right);
        loop {
            let left_parent = self.node(left_ancestor)?.parent;
            let right_parent = self.node(right_ancestor)?.parent;
            if left_parent == right_parent {
                if left_parent.is_some() {
                    return self.compare_sibling_order(left_ancestor, right_ancestor);
                }
                break;
            }
            match (left_parent, right_parent) {
                (Some(left_parent), Some(right_parent)) => {
                    left_ancestor = left_parent;
                    right_ancestor = right_parent;
                }
                _ => break,
            }
        }

        let left_depth = self.root_and_depth(left)?.1;
        let right_depth = self.root_and_depth(right)?.1;
        let (mut left_ancestor, mut right_ancestor) = (left, right);
        for _ in right_depth..left_depth {
            left_ancestor = self.parent_of(left_ancestor)?;
        }
        for _ in left_depth..right_depth {
            right_ancestor = self.parent_of(right_ancestor)?;
        }
        if left_ancestor == right_ancestor {
            return Ok(left_depth.cmp(&right_depth));
        }
        loop {
            let left_parent = self.node(left_ancestor)?.parent;
            let right_parent = self.node(right_ancestor)?.parent;
            if left_parent == right_parent {
                return self.compare_sibling_order(left_ancestor, right_ancestor);
            }
            match (left_parent, right_parent) {
                (Some(left_parent), Some(right_parent)) => {
                    left_ancestor = left_parent;
                    right_ancestor = right_parent;
                }
                // Equal depths reach their roots together; keep the old fallback
                // for nodes of different trees.
                _ => return self.compare_sibling_order(left_ancestor, right_ancestor),
            }
        }
    }

    fn parent_of(&self, node_id: NodeId) -> Result<NodeId, StoreError> {
        self.node(node_id)?
            .parent
            .ok_or(StoreError::InvalidNode(node_id))
    }

    pub fn ancestor_path(&self, node_id: NodeId) -> Result<Vec<NodeId>, StoreError> {
        let mut path = Vec::new();
        let mut current = Some(node_id);
        while let Some(id) = current {
            let node = self.node(id)?;
            path.push(id);
            current = node.parent;
        }
        Ok(path)
    }

    /// Orders two siblings by walking forward from both at once, so the cost is
    /// the distance between them whichever comes first. Walking from `left`
    /// alone would scan to the end of the list whenever `right` precedes it,
    /// which a sort does for nearly every comparison of already-ordered input.
    /// Nodes that are not siblings compare as `Greater`.
    fn compare_sibling_order(&self, left: NodeId, right: NodeId) -> Result<Ordering, StoreError> {
        let mut after_left = self.node(left)?.next_sibling;
        let mut after_right = self.node(right)?.next_sibling;
        loop {
            if after_left == Some(right) {
                return Ok(Ordering::Less);
            }
            if after_right == Some(left) {
                return Ok(Ordering::Greater);
            }
            match (after_left, after_right) {
                (None, None) => return Ok(Ordering::Greater),
                (left_next, right_next) => {
                    if let Some(id) = left_next {
                        after_left = self.node(id)?.next_sibling;
                    }
                    if let Some(id) = right_next {
                        after_right = self.node(id)?.next_sibling;
                    }
                }
            }
        }
    }

    pub fn document_order_by_filter(
        &self,
        root: NodeId,
        what_to_show: u32,
    ) -> Result<Vec<NodeId>, StoreError> {
        self.node(root)?;
        let mut nodes = vec![root];
        let mut stack = Vec::new();
        let mut child = self.node(root)?.last_child;
        while let Some(child_id) = child {
            stack.push(child_id);
            child = self.node(child_id)?.previous_sibling;
        }

        while let Some(id) = stack.pop() {
            let node = self.node(id)?;
            if self.node_filter_mask(id, &node.kind) & what_to_show != 0 {
                nodes.push(id);
            }
            let mut child = node.last_child;
            while let Some(child_id) = child {
                stack.push(child_id);
                child = self.node(child_id)?.previous_sibling;
            }
        }
        Ok(nodes)
    }

    /// The elements among `root`'s shadow-including inclusive descendants, in
    /// shadow-including tree order, that could be custom elements: those
    /// `has_custom_element_candidate` looks for (a `-` in the local name, or an
    /// `is` value or attribute). Template contents are not descendants. The
    /// runtime's connected, disconnected and upgrade walks visit only these,
    /// instead of a wrapper for every node of the subtree.
    pub fn custom_element_candidates(&self, root: NodeId) -> Result<Vec<NodeId>, StoreError> {
        self.shadow_including_elements(root, |id, element| self.may_be_custom_element(id, element))
    }

    /// The elements among `root`'s shadow-including inclusive descendants, in
    /// shadow-including tree order, that `define(name)` may upgrade: those whose
    /// local name is `name`, or whose `is` value (or, without one, `is`
    /// attribute, ASCII-lowercased) is `name`. Template contents are not
    /// descendants. The runtime checks each against the definition.
    pub fn custom_element_candidates_named(
        &self,
        root: NodeId,
        name: &str,
    ) -> Result<Vec<NodeId>, StoreError> {
        self.shadow_including_elements(root, |id, element| {
            let is_value = match self.is_values.get(&id) {
                Some(value) => Some(value.as_str() == name),
                None => element
                    .attributes
                    .get("is")
                    .map(|value| value.eq_ignore_ascii_case(name)),
            };
            &*element.local_name == name || is_value == Some(true)
        })
    }

    /// The elements among `root`'s shadow-including inclusive descendants that `keep`
    /// accepts, in shadow-including tree order. Template contents are not descendants.
    fn shadow_including_elements(
        &self,
        root: NodeId,
        mut keep: impl FnMut(NodeId, &ElementData) -> bool,
    ) -> Result<Vec<NodeId>, StoreError> {
        self.node(root)?;
        let mut nodes = Vec::new();
        let mut stack = vec![root];
        while let Some(id) = stack.pop() {
            let node = self.node(id)?;
            let mut shadow = None;
            if let NodeKind::Element(element) = &node.kind {
                if keep(id, element) {
                    nodes.push(id);
                }
                shadow = self.shadow_roots.get(&id).copied();
            }
            let mut child = node.last_child;
            while let Some(child_id) = child {
                stack.push(child_id);
                child = self.node(child_id)?.previous_sibling;
            }
            // A host's shadow tree comes before its children.
            if let Some(shadow) = shadow {
                stack.push(shadow);
            }
        }
        Ok(nodes)
    }

    /// Whether `element` could be a custom element: a `-` in its local name, or an `is`
    /// value or attribute.
    fn may_be_custom_element(&self, id: NodeId, element: &ElementData) -> bool {
        element.local_name.contains('-')
            || self.is_values.contains_key(&id)
            || element.attributes.get("is").is_some()
    }

    /// Whether `root`'s shadow-including inclusive descendants include an element
    /// that could be a custom element: one whose local name has a `-`, or with an
    /// `is` value or attribute. Template contents are not descendants. Insertion
    /// and removal skip their custom element callback walk when there is none.
    pub fn has_custom_element_candidate(&self, root: NodeId) -> Result<bool, StoreError> {
        let mut id = root;
        loop {
            let node = self.node(id)?;
            if let NodeKind::Element(element) = &node.kind {
                if self.may_be_custom_element(id, element) {
                    return Ok(true);
                }
                if let Some(&shadow) = self.shadow_roots.get(&id) {
                    if self.has_custom_element_candidate(shadow)? {
                        return Ok(true);
                    }
                }
            }
            // Next in tree order within `root`, without a stack.
            id = match node.first_child {
                Some(child) => child,
                None => match self.next_skipping_children(root, id)? {
                    Some(next) => next,
                    None => return Ok(false),
                },
            };
        }
    }

    /// What inserting the children of `parent` from `first` through `last` updates (see
    /// `InsertedNodes`); `None` for either end means the first or the last child. `None`
    /// when they have no ids, exposed names, forms or elements with insertion steps, so the
    /// many insertions without them allocate nothing.
    pub fn inserted_nodes(
        &self,
        parent: NodeId,
        first: Option<NodeId>,
        last: Option<NodeId>,
    ) -> Result<Option<InsertedNodes>, StoreError> {
        let mut inserted = InsertedNodes::default();
        let mut next = match first {
            Some(first) => Some(first),
            None => self.node(parent)?.first_child,
        };
        while let Some(root) = next {
            self.collect_inserted(root, &mut inserted)?;
            if Some(root) == last {
                break;
            }
            next = self.node(root)?.next_sibling;
        }
        Ok((!inserted.is_empty()).then_some(inserted))
    }

    fn collect_inserted(
        &self,
        root: NodeId,
        inserted: &mut InsertedNodes,
    ) -> Result<(), StoreError> {
        let has_shadow_roots = !self.shadow_roots.is_empty();
        // A preorder walk through the sibling links, which needs no stack.
        let mut id = root;
        loop {
            let node = self.node(id)?;
            if let NodeKind::Element(element) = &node.kind {
                if let Some(name) = element.attributes.get("id").filter(|name| !name.is_empty()) {
                    inserted.names.push(name.to_owned());
                }
                if exposes_window_name(element) {
                    if let Some(name) = element
                        .attributes
                        .get("name")
                        .filter(|name| !name.is_empty())
                    {
                        inserted.name_values.push(name.to_owned());
                    }
                }
                if is_html_form(element) {
                    inserted.forms.push(id);
                }
                // A source's steps start its media parent's load; a picture's sources have none.
                let media_source = element.namespace == ElementNamespace::Html
                    && element.local_name == html5ever::local_name!("source")
                    && node.parent.is_some_and(|parent| {
                        matches!(
                            self.node(parent).map(|parent| &parent.kind),
                            Ok(NodeKind::Element(parent)) if is_html_media(parent)
                        )
                    });
                if media_source || has_insertion_steps(element) {
                    inserted.step_elements.push(id);
                    // Frame elements get no browsing context (see `HTMLFrameElement`).
                    if element.local_name == html5ever::local_name!("iframe") {
                        inserted.has_frames = true;
                    }
                }
                if has_shadow_roots {
                    if let Some(&shadow) = self.shadow_roots.get(&id) {
                        self.collect_step_elements(shadow, &mut inserted.step_elements)?;
                    }
                }
            }
            id = match node.first_child {
                Some(child) => child,
                None => match self.next_skipping_children(root, id)? {
                    Some(next) => next,
                    None => return Ok(()),
                },
            };
        }
    }

    /// The elements with insertion steps in `root`'s shadow-including inclusive
    /// descendants, in shadow-including tree order: a host's shadow tree comes before its
    /// children.
    fn collect_step_elements(
        &self,
        root: NodeId,
        elements: &mut Vec<NodeId>,
    ) -> Result<(), StoreError> {
        let mut id = root;
        loop {
            let node = self.node(id)?;
            if let NodeKind::Element(element) = &node.kind {
                if has_insertion_steps(element) {
                    elements.push(id);
                }
                if let Some(&shadow) = self.shadow_roots.get(&id) {
                    self.collect_step_elements(shadow, elements)?;
                }
            }
            id = match node.first_child {
                Some(child) => child,
                None => match self.next_skipping_children(root, id)? {
                    Some(next) => next,
                    None => return Ok(()),
                },
            };
        }
    }

    /// The window's named objects for `name` (see `WindowNamedObjects`), read from
    /// the id and tag indexes. Only elements in the document tree count: not
    /// detached ones, and not those in shadow trees. `include_name_attributes`
    /// is false when no exposed element has had that `name`, which skips the tag
    /// indexes.
    pub fn window_named_objects(
        &self,
        name: &str,
        include_name_attributes: bool,
    ) -> Result<WindowNamedObjects, StoreError> {
        let mut objects = WindowNamedObjects::default();
        if name.is_empty() {
            return Ok(objects);
        }
        for &candidate in self.indexed_elements_by_id(name) {
            if self.root_node(candidate)? == self.document_node {
                objects.elements.push(candidate);
            }
        }
        if include_name_attributes {
            for tag in WINDOW_NAME_TAGS {
                for &candidate in self.indexed_elements_by_tag_name(tag) {
                    let NodeKind::Element(element) = &self.node(candidate)?.kind else {
                        continue;
                    };
                    if !exposes_window_name(element)
                        || element.attributes.get("name") != Some(name)
                        || self.root_node(candidate)? != self.document_node
                    {
                        continue;
                    }
                    if is_frame(element) {
                        let first = match objects.frame {
                            Some(frame) => {
                                self.compare_tree_order(candidate, frame)? == Ordering::Less
                            }
                            None => true,
                        };
                        if first {
                            objects.frame = Some(candidate);
                        }
                    } else if !objects.elements.contains(&candidate) {
                        objects.elements.push(candidate);
                    }
                }
            }
        }
        if objects.frame.is_none() {
            self.sort_nodes_in_tree_order(&mut objects.elements);
        }
        Ok(objects)
    }

    pub fn root_node(&self, node_id: NodeId) -> Result<NodeId, StoreError> {
        self.node(node_id)?;
        let mut root = node_id;
        while let Some(parent) = self.node(root)?.parent {
            root = parent;
        }
        Ok(root)
    }

    /// Whether the node's shadow-including root is the document: shadow trees of
    /// connected hosts are connected.
    pub fn is_connected(&self, node_id: NodeId) -> Result<bool, StoreError> {
        let mut root = self.root_node(node_id)?;
        while let Some(host) = self.shadow_host_of(root) {
            root = self.root_node(host)?;
        }
        Ok(root == self.document_node)
    }

    /// Whether `ancestor_id` is a host-including inclusive ancestor of `node_id`:
    /// an inclusive ancestor in its tree, or of the shadow host of a shadow root
    /// it is in. Insertion checks this for every node that can have children.
    pub fn host_including_contains(
        &self,
        ancestor_id: NodeId,
        node_id: NodeId,
    ) -> Result<bool, StoreError> {
        self.node(ancestor_id)?;
        self.node(node_id)?;
        // As for insertion: a node with no host-including descendants contains only itself.
        if ancestor_id != node_id && self.has_no_host_including_descendants(ancestor_id)? {
            return Ok(false);
        }
        let mut current = node_id;
        loop {
            if current == ancestor_id {
                return Ok(true);
            }
            current = match self.node(current)?.parent {
                Some(parent) => parent,
                None => match self.host_of_root(current) {
                    Some(host) => host,
                    None => return Ok(false),
                },
            };
        }
    }

    /// The host of a tree's root, as the DOM Standard's host-including ancestors cross it:
    /// a shadow root's host, or the template element whose contents `root` is (the HTML
    /// Standard sets that fragment's host to the template).
    pub(crate) fn host_of_root(&self, root: NodeId) -> Option<NodeId> {
        if let Some(host) = self.shadow_host_of(root) {
            return Some(host);
        }
        if self.template_contents.is_empty() {
            return None;
        }
        self.template_contents.get(&root).copied()
    }

    /// Whether `root` is a template's contents.
    pub(crate) fn is_template_content(&self, root: NodeId) -> bool {
        !self.template_contents.is_empty() && self.template_contents.contains_key(&root)
    }

    /// Whether the node is in an inert subtree: it or a host-including ancestor is
    /// an HTML element with the `inert` attribute. Hit testing skips such nodes,
    /// as if they had `pointer-events: none` (HTML "inert").
    pub fn in_inert_subtree(&self, node_id: NodeId) -> bool {
        let mut current = node_id;
        loop {
            let Ok(node) = self.node(current) else {
                return false;
            };
            if let NodeKind::Element(element) = &node.kind {
                if element.namespace == ElementNamespace::Html
                    && element.attributes.get("inert").is_some()
                {
                    return true;
                }
            }
            current = match node.parent {
                Some(parent) => parent,
                None => match self.shadow_host_of(current) {
                    Some(host) => host,
                    None => return false,
                },
            };
        }
    }

    pub fn contains(&self, ancestor_id: NodeId, node_id: NodeId) -> Result<bool, StoreError> {
        if ancestor_id == node_id {
            self.node(ancestor_id)?;
            return Ok(true);
        }
        self.is_descendant_of(node_id, ancestor_id)
    }

    pub fn is_descendant_of(
        &self,
        node_id: NodeId,
        ancestor_id: NodeId,
    ) -> Result<bool, StoreError> {
        self.node(node_id)?;
        self.node(ancestor_id)?;

        let mut current = self.node(node_id)?.parent;
        while let Some(parent) = current {
            if parent == ancestor_id {
                return Ok(true);
            }
            current = self.node(parent)?.parent;
        }
        Ok(false)
    }

    pub fn compare_document_position(
        &self,
        reference: NodeId,
        other: NodeId,
    ) -> Result<i32, StoreError> {
        self.node(reference)?;
        self.node(other)?;
        if reference == other {
            return Ok(0);
        }

        // One walk to the root from each node gives both roots and depths; then the deeper
        // node climbs to the other's depth, and both climb until they are siblings. No
        // path is collected, as this runs once per comparison of a sort.
        let (root, reference_depth) = self.root_and_depth(reference)?;
        let (other_root, other_depth) = self.root_and_depth(other)?;
        if root != other_root {
            // Disconnected trees are ordered by their roots, so that comparing
            // the other way gives the opposite answer, as the standard requires.
            let order = if root.index() < other_root.index() {
                DOCUMENT_POSITION_FOLLOWING
            } else {
                DOCUMENT_POSITION_PRECEDING
            };
            return Ok(DOCUMENT_POSITION_DISCONNECTED
                | order
                | DOCUMENT_POSITION_IMPLEMENTATION_SPECIFIC);
        }

        let mut left = reference;
        let mut right = other;
        for _ in other_depth..reference_depth {
            left = self.parent_of(left)?;
        }
        for _ in reference_depth..other_depth {
            right = self.parent_of(right)?;
        }
        if left == other {
            return Ok(DOCUMENT_POSITION_PRECEDING | DOCUMENT_POSITION_CONTAINS);
        }
        if right == reference {
            return Ok(DOCUMENT_POSITION_FOLLOWING | DOCUMENT_POSITION_CONTAINED_BY);
        }
        loop {
            let left_parent = self.node(left)?.parent;
            let right_parent = self.node(right)?.parent;
            if left_parent == right_parent {
                break;
            }
            left = left_parent.ok_or(StoreError::InvalidNode(left))?;
            right = right_parent.ok_or(StoreError::InvalidNode(right))?;
        }
        Ok(
            if self.compare_sibling_order(left, right)? == Ordering::Less {
                DOCUMENT_POSITION_FOLLOWING
            } else {
                DOCUMENT_POSITION_PRECEDING
            },
        )
    }

    /// The node's root and its number of ancestors.
    fn root_and_depth(&self, node_id: NodeId) -> Result<(NodeId, usize), StoreError> {
        let mut root = node_id;
        let mut depth = 0;
        while let Some(parent) = self.node(root)?.parent {
            root = parent;
            depth += 1;
        }
        Ok((root, depth))
    }

    pub fn first_element_child(&self, node_id: NodeId) -> Result<Option<NodeId>, StoreError> {
        let mut current = self.node(node_id)?.first_child;
        while let Some(id) = current {
            let node = self.node(id)?;
            if matches!(node.kind, NodeKind::Element(_)) {
                return Ok(Some(id));
            }
            current = node.next_sibling;
        }
        Ok(None)
    }

    pub fn last_element_child(&self, node_id: NodeId) -> Result<Option<NodeId>, StoreError> {
        let mut current = self.node(node_id)?.last_child;
        while let Some(id) = current {
            let node = self.node(id)?;
            if matches!(node.kind, NodeKind::Element(_)) {
                return Ok(Some(id));
            }
            current = node.previous_sibling;
        }
        Ok(None)
    }

    pub fn next_element_sibling(&self, node_id: NodeId) -> Result<Option<NodeId>, StoreError> {
        let mut current = self.node(node_id)?.next_sibling;
        while let Some(id) = current {
            let node = self.node(id)?;
            if matches!(node.kind, NodeKind::Element(_)) {
                return Ok(Some(id));
            }
            current = node.next_sibling;
        }
        Ok(None)
    }

    pub fn previous_element_sibling(&self, node_id: NodeId) -> Result<Option<NodeId>, StoreError> {
        let mut current = self.node(node_id)?.previous_sibling;
        while let Some(id) = current {
            let node = self.node(id)?;
            if matches!(node.kind, NodeKind::Element(_)) {
                return Ok(Some(id));
            }
            current = node.previous_sibling;
        }
        Ok(None)
    }

    pub fn child_element_count(&self, node_id: NodeId) -> Result<u32, StoreError> {
        let mut count = 0;
        let mut current = self.node(node_id)?.first_child;
        while let Some(id) = current {
            let node = self.node(id)?;
            if matches!(node.kind, NodeKind::Element(_)) {
                count += 1;
            }
            current = node.next_sibling;
        }
        Ok(count)
    }

    /// A select's option list, or a datalist's (or any other root's) option descendants. A
    /// select's list, as Chromium 158 builds it for customizable selects
    /// (HTMLSelectElement::OptionList): option descendants in tree order, without the
    /// descendants of an option, a nested select or datalist, or an optgroup inside another
    /// optgroup. Only HTML elements count as any of these: same-named elements in other
    /// namespaces are walked through, and an SVG `select` root gets its option descendants.
    pub fn option_element_ids(&self, root: NodeId) -> Result<Vec<NodeId>, StoreError> {
        let node = self.node(root)?;
        let mut result = Vec::new();
        if matches!(&node.kind, NodeKind::Element(element) if element.namespace == ElementNamespace::Html
            && element.local_name == html5ever::local_name!("select"))
        {
            self.collect_select_options(root, false, &mut result)?;
        } else {
            self.collect_descendant_elements_matching(root, &mut result, &mut |_, element| {
                element.namespace == ElementNamespace::Html
                    && element.local_name == html5ever::local_name!("option")
            })?;
        }
        Ok(result)
    }

    fn collect_select_options(
        &self,
        parent: NodeId,
        in_optgroup: bool,
        result: &mut Vec<NodeId>,
    ) -> Result<(), StoreError> {
        let mut child = self.node(parent)?.first_child;
        while let Some(child_id) = child {
            let node = self.node(child_id)?;
            child = node.next_sibling;
            let NodeKind::Element(element) = &node.kind else {
                continue;
            };
            // Only HTML elements are options, optgroups, selects and datalists; any other
            // element is walked through like a div (`IsA<HTMLOptionElement>` and so on).
            if element.namespace != ElementNamespace::Html {
                self.collect_select_options(child_id, in_optgroup, result)?;
                continue;
            }
            match element.local_name.as_str() {
                "option" => result.push(child_id),
                "select" | "datalist" => {}
                "optgroup" if in_optgroup => {}
                "optgroup" => self.collect_select_options(child_id, true, result)?,
                _ => self.collect_select_options(child_id, in_optgroup, result)?,
            }
        }
        Ok(())
    }

    /// The listed elements `form` owns, in tree order (the HTML Standard's "reset the form
    /// owner"): a connected control with a `form` attribute belongs to the first element in its
    /// tree with that ID if that is a form (none for an empty value), any other control to its
    /// nearest ancestor form.
    pub fn form_control_ids(&self, form: NodeId) -> Result<Vec<NodeId>, StoreError> {
        let form_element = self.element_data(form)?;
        if !is_html_form(form_element) {
            return Err(StoreError::InvalidNode(form));
        }
        let connected = self.is_connected(form)?;
        let root = self.root_node(form)?;
        let form_id = form_element
            .attributes
            .get("id")
            .filter(|id| !id.is_empty());
        let form_id = match form_id {
            Some(id) if connected && self.element_by_id(root, id)? == Some(form) => Some(id),
            _ => None,
        };
        let mut result = Vec::new();
        let walk = FormControlWalk {
            form,
            connected,
            form_id,
        };
        // Controls that name the form by ID can be anywhere in its tree; the others are its
        // descendants.
        if form_id.is_some() {
            self.collect_form_controls(root, None, &walk, &mut result)?;
        } else {
            self.collect_form_controls(form, Some(form), &walk, &mut result)?;
        }

        // Controls the parser gave this form without putting them below it.
        if !self.parser_form_owners.is_empty() {
            let before = result.len();
            for (&control, &owner) in &self.parser_form_owners {
                if owner == form
                    && self
                        .element_data(control)
                        .is_ok_and(is_form_elements_member)
                    && !result.contains(&control)
                {
                    result.push(control);
                }
            }
            if result.len() != before {
                result.sort_by(|left, right| {
                    self.compare_tree_order(*left, *right)
                        .unwrap_or(Ordering::Equal)
                });
            }
        }

        Ok(result)
    }

    fn collect_form_controls(
        &self,
        parent: NodeId,
        nearest_form: Option<NodeId>,
        walk: &FormControlWalk<'_>,
        result: &mut Vec<NodeId>,
    ) -> Result<(), StoreError> {
        let mut child = self.node(parent)?.first_child;
        while let Some(child_id) = child {
            let node = self.node(child_id)?;
            child = node.next_sibling;
            let NodeKind::Element(element) = &node.kind else {
                continue;
            };
            if is_form_elements_member(element) {
                let owned = match element.attributes.get("form") {
                    Some(value) if walk.connected => walk.form_id == Some(value),
                    // A parser form owner wins over the form ancestor.
                    _ => {
                        self.parser_form_owner(child_id).map_or(nearest_form, Some)
                            == Some(walk.form)
                    }
                };
                if owned {
                    result.push(child_id);
                }
            }
            let is_form = is_html_form(element);
            // Below another form, only controls that name this form by ID can belong to it.
            if is_form && walk.form_id.is_none() {
                continue;
            }
            let nearest = if is_form {
                Some(child_id)
            } else {
                nearest_form
            };
            self.collect_form_controls(child_id, nearest, walk, result)?;
        }
        Ok(())
    }

    /// The form the parser associated `control` with although it isn't below it (a
    /// `<form>` start tag in a table, or misnested end tags), until the association
    /// resets. As in Chromium's `ResetFormOwner`, removing the control or the form from
    /// the other's tree and any change to the control's `form` attribute end it; a move
    /// that keeps both in one tree (an ancestor of both) keeps it.
    pub fn parser_form_owner(&self, control: NodeId) -> Option<NodeId> {
        if self.parser_form_owners.is_empty() {
            return None;
        }
        self.parser_form_owners.get(&control).copied()
    }

    /// The form owner of `control` while it has no `form` attribute: the form the parser
    /// associated it with, which wins over a form ancestor as in Chromium, or else its
    /// nearest HTML `form` ancestor.
    pub fn form_owner_without_form_attribute(&self, control: NodeId) -> Option<NodeId> {
        if let Some(form) = self.parser_form_owner(control) {
            return Some(form);
        }
        let mut current = self.node(control).ok()?.parent;
        while let Some(id) = current {
            let node = self.node(id).ok()?;
            if matches!(&node.kind, NodeKind::Element(element) if is_html_form(element)) {
                return Some(id);
            }
            current = node.parent;
        }
        None
    }

    /// Ends the parser form owners that removing `root` separates: the control's or the
    /// form's, when only one of them is in the removed subtree (Chromium's
    /// `ListedElement::RemovedFrom` and `FormRemovedFromTree`).
    pub(super) fn parser_form_owners_after_remove(&mut self, root: NodeId) {
        let inside = |store: &Self, mut id: NodeId| loop {
            if id == root {
                return true;
            }
            match store.node(id).map(|node| node.parent) {
                Ok(Some(parent)) => id = parent,
                _ => return false,
            }
        };
        let separated: Vec<NodeId> = self
            .parser_form_owners
            .iter()
            .filter(|(control, form)| inside(self, **control) != inside(self, **form))
            .map(|(control, _)| *control)
            .collect();
        for control in separated {
            self.parser_form_owners.remove(&control);
        }
    }

    /// Returns each non-empty `name` and `id` of the form's controls, in control order.
    pub fn form_control_names(&self, form: NodeId) -> Result<Vec<(NodeId, String)>, StoreError> {
        self.control_names(self.form_control_ids(form)?)
    }

    /// Returns the nearest form at or above `parent` and each non-empty `name` and `id` of the
    /// controls that inserting the subtrees of `roots` below `parent` gives it: those without a
    /// `form` attribute (any, when disconnected) and not in a nested form, in tree order. Returns
    /// `None` when there is no such form or no such name.
    pub fn inserted_form_control_names(
        &self,
        parent: NodeId,
        roots: &[NodeId],
    ) -> Result<FormInsertionNames, StoreError> {
        let mut form = None;
        let mut current = Some(parent);
        while let Some(id) = current {
            let node = self.node(id)?;
            if matches!(&node.kind, NodeKind::Element(element) if is_html_form(element)) {
                form = Some(id);
                break;
            }
            current = node.parent;
        }
        let Some(form) = form else {
            return Ok(None);
        };
        let walk = FormControlWalk {
            form,
            connected: self.is_connected(parent)?,
            form_id: None,
        };
        let mut controls = Vec::new();
        for &root in roots {
            if let NodeKind::Element(element) = &self.node(root)?.kind {
                if is_html_form(element) {
                    continue;
                }
                if is_form_elements_member(element)
                    && (!walk.connected || element.attributes.get("form").is_none())
                {
                    controls.push(root);
                }
            }
            self.collect_form_controls(root, Some(form), &walk, &mut controls)?;
        }
        let names = self.control_names(controls)?;
        Ok((!names.is_empty()).then_some((vec![form], names)))
    }

    fn control_names(&self, controls: Vec<NodeId>) -> Result<Vec<(NodeId, String)>, StoreError> {
        let mut names = Vec::new();
        for control in controls {
            let attributes = &self.element_data(control)?.attributes;
            for attribute in ["name", "id"] {
                if let Some(value) = attributes.get(attribute).filter(|value| !value.is_empty()) {
                    names.push((control, value.to_owned()));
                }
            }
        }
        Ok(names)
    }

    pub fn label_control_id(&self, label: NodeId) -> Result<Option<NodeId>, StoreError> {
        let label_element = self.element_data(label)?;
        if !is_html_label(label_element) {
            return Err(StoreError::InvalidNode(label));
        }

        // A `for` attribute, even an empty one that matches no ID, names the
        // control within the label's own tree.
        if let Some(for_id) = label_element.attributes.get("for") {
            if for_id.is_empty() {
                return Ok(None);
            }
            return self.element_by_id(self.root_node(label)?, for_id);
        }

        self.first_labelable_descendant(label)
    }

    pub fn label_ids_for_control(&self, control: NodeId) -> Result<Vec<NodeId>, StoreError> {
        let control_element = self.element_data(control)?;
        if !self.is_labelable(control, control_element) {
            return Err(StoreError::InvalidNode(control));
        }

        let control_id = control_element
            .attributes
            .get("id")
            .filter(|id| !id.is_empty());
        let root = match control_id {
            Some(_) => self.root_node(control)?,
            None => control,
        };
        let mut labels = |id: NodeId, element: &ElementData| {
            if !is_html_label(element) {
                return false;
            }
            if let Some(for_id) = element.attributes.get("for") {
                return control_id == Some(for_id)
                    && self.element_by_id(root, for_id).ok().flatten() == Some(control);
            }
            self.first_labelable_descendant(id).ok().flatten() == Some(control)
        };
        let mut result = Vec::new();
        // Without an id, only a label without `for` that contains the control labels it, so
        // the ancestors are the only candidates.
        if control_id.is_none() {
            let mut current = self.node(control)?.parent;
            while let Some(id) = current {
                let node = self.node(id)?;
                if matches!(&node.kind, NodeKind::Element(element) if labels(id, element)) {
                    result.push(id);
                }
                current = node.parent;
            }
            result.reverse();
            return Ok(result);
        }
        // The tree's root can itself be a label, in a tree outside the document.
        if matches!(&self.node(root)?.kind, NodeKind::Element(element) if labels(root, element)) {
            result.push(root);
        }
        self.collect_descendant_elements_matching(root, &mut result, &mut labels)?;
        Ok(result)
    }

    fn first_labelable_descendant(&self, root: NodeId) -> Result<Option<NodeId>, StoreError> {
        let mut child = self.node(root)?.first_child;
        while let Some(child_id) = child {
            let node = self.node(child_id)?;
            if let NodeKind::Element(element) = &node.kind {
                if self.is_labelable(child_id, element) {
                    return Ok(Some(child_id));
                }
            }
            if let Some(found) = self.first_labelable_descendant(child_id)? {
                return Ok(Some(found));
            }
            child = node.next_sibling;
        }
        Ok(None)
    }

    /// HTML's labelable elements: the built-in ones and form-associated custom elements.
    fn is_labelable(&self, id: NodeId, element: &ElementData) -> bool {
        is_labelable_element(element)
            || (element.namespace == ElementNamespace::Html
                && self.is_form_associated_custom_element(id, &element.local_name))
    }

    fn element_data(&self, id: NodeId) -> Result<&ElementData, StoreError> {
        match &self.node(id)?.kind {
            NodeKind::Element(element) => Ok(element),
            _ => Err(StoreError::InvalidNode(id)),
        }
    }
}

impl DocumentStore {
    /// The `NodeFilter.SHOW_*` bit of `id`, whose kind is `kind`.
    fn node_filter_mask(&self, id: NodeId, kind: &NodeKind) -> u32 {
        match kind {
            NodeKind::Comment(_) if self.processing_instruction_target(id).is_some() => 0x40,
            _ => node_filter_mask_of(kind),
        }
    }
}

fn node_filter_mask_of(kind: &NodeKind) -> u32 {
    match kind {
        NodeKind::Element(_) => 0x1,
        NodeKind::Text(_) => 0x4,
        NodeKind::Comment(_) => 0x80,
        NodeKind::Document => 0x100,
        NodeKind::DocumentType(_) => 0x200,
        NodeKind::DocumentFragment => 0x400,
    }
}

struct FormControlWalk<'a> {
    form: NodeId,
    connected: bool,
    /// The form's ID when it is the first element in its tree with that ID.
    form_id: Option<&'a str>,
}

/// A listed element that `form.elements` lists: an image button is left out.
fn is_form_elements_member(element: &ElementData) -> bool {
    is_form_associated_element(element)
        && !(element.local_name == html5ever::local_name!("input")
            && element
                .attributes
                .get("type")
                .is_some_and(|value| value.eq_ignore_ascii_case("image")))
}

fn is_form_associated_element(element: &ElementData) -> bool {
    element.namespace == ElementNamespace::Html
        && matches!(
            element.local_name.as_str(),
            "button" | "fieldset" | "input" | "object" | "output" | "select" | "textarea"
        )
}

fn is_labelable_element(element: &ElementData) -> bool {
    if element.namespace != ElementNamespace::Html {
        return false;
    }
    if element.local_name == html5ever::local_name!("input")
        && element
            .attributes
            .get("type")
            .is_some_and(|value| value.eq_ignore_ascii_case("hidden"))
    {
        return false;
    }
    matches!(
        element.local_name.as_str(),
        "button" | "meter" | "output" | "progress" | "select" | "textarea" | "input"
    )
}
