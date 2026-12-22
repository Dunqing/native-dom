//! Computed and resolved values: getComputedStyle reads and the layout API.

use crate::stylo::carried;
use crate::stylo::declarations::{self, SvgLength};
use crate::stylo::dom::{Entry, SN};
use crate::stylo::profile;
use crate::stylo::profile::chromium::chromium_transform;
use crate::stylo::serialize::{property_names, serialize_property, textarea_overflow};
use crate::stylo::{pseudo_element, StyleEngine};
use crate::{DocumentStore, NodeId, NodeKind};
use style::context::{StyleContext, ThreadLocalStyleContext};
use style::properties::{ComputedValues, LonghandId, PropertyDeclarationId, PropertyId};
use style::selector_parser::PseudoElement;
use style::servo_arc::Arc;
use style::shared_lock::StylesheetGuards;
use style::stylist::RuleInclusion;
use style::thread_state::{self, ThreadState};
use style::traversal::resolve_style;

impl StyleEngine {
    /// Stylo's computed values for an element in the styled document tree, as of the last
    /// `flush`; `None` for non-elements and elements outside it. Elements inside
    /// `display: none` subtrees are resolved on demand. This is the read API for
    /// consumers such as layout; call `flush` first.
    pub fn computed_values(
        &self,
        store: &DocumentStore,
        id: NodeId,
    ) -> Option<Arc<ComputedValues>> {
        let entry = self.entry(id)?;
        let sty = entry.el.as_deref()?;
        self.shared.store.set(store);
        self.shared.nodes.set(&self.nodes);
        self.shared.shadow.set(&*self.shadow);
        if let Some(primary) = sty
            .element_data()
            .and_then(|d| d.styles.get_primary().cloned())
        {
            return Some(primary);
        }
        // Not styled by the traversal: inside a display:none subtree. Resolve on demand.
        Some(self.resolve_on_demand(entry, None).primary().clone())
    }

    /// Resolves the styles of `entry` (and of its unstyled ancestors) outside the
    /// traversal, with its eager pseudo-elements resolved even where they generate no
    /// box. `pseudo` only tells Stylo's debug checks why an already-styled element is
    /// resolved again.
    fn resolve_on_demand(
        &self,
        entry: &Entry,
        pseudo: Option<&PseudoElement>,
    ) -> style::data::ElementStyles {
        thread_state::enter(ThreadState::LAYOUT);
        let guard = self.shared.lock.read();
        let shared = self.style_context(StylesheetGuards::same(&guard));
        let styles = {
            let mut thread_local = ThreadLocalStyleContext::new();
            let mut context = StyleContext {
                shared: &shared,
                thread_local: &mut thread_local,
            };
            resolve_style(&mut context, SN(entry), RuleInclusion::All, pseudo, None)
        };
        drop(guard);
        thread_state::exit(ThreadState::LAYOUT);
        styles
    }

    /// The computed style of `id`'s `pseudo` pseudo-element, as getComputedStyle(element,
    /// pseudo) reports it whether or not the pseudo-element generates a box, or `None`
    /// when `id` has no style or `pseudo` names no pseudo-element.
    pub fn pseudo_computed_values(
        &self,
        store: &DocumentStore,
        id: NodeId,
        pseudo: &str,
    ) -> Option<Arc<ComputedValues>> {
        let pseudo = pseudo_element(pseudo)?;
        let originating = self.computed_values(store, id)?;
        let entry = self.nodes.get(id.index())?.as_deref()?;
        let matched = if pseudo.is_eager() {
            // The traversal keeps the eager pseudo-elements that generate a box, with their
            // running transitions and animations, which Chromium reports. Resolve the others.
            let stored = entry
                .el
                .as_ref()?
                .element_data()
                .and_then(|d| d.styles.pseudos.get(&pseudo).cloned());
            stored.or_else(|| {
                let styles = self.resolve_on_demand(entry, Some(&PseudoElement::Before));
                styles.pseudos.get(&pseudo).cloned()
            })
        } else if let Some(style) = self.lazy_pseudo_effect_style(id, &pseudo) {
            // With its script effects' values (effects.rs).
            Some(style)
        } else {
            thread_state::enter(ThreadState::LAYOUT);
            let guard = self.shared.lock.read();
            let style = self.stylist.lazily_compute_pseudo_element_style(
                &StylesheetGuards::same(&guard),
                SN(entry),
                &pseudo,
                RuleInclusion::All,
                &originating,
                false,
                None,
            );
            drop(guard);
            thread_state::exit(ThreadState::LAYOUT);
            style
        };
        Some(matched.unwrap_or_else(|| self.unmatched_pseudo(entry, &pseudo, &originating)))
    }

    /// The style of a pseudo-element no rule matches: what it inherits.
    fn unmatched_pseudo(
        &self,
        entry: &Entry,
        pseudo: &PseudoElement,
        originating: &ComputedValues,
    ) -> Arc<ComputedValues> {
        thread_state::enter(ThreadState::LAYOUT);
        let guard = self.shared.lock.read();
        let inputs = style::context::CascadeInputs {
            rules: Some(self.stylist.rule_tree().root().clone()),
            ..Default::default()
        };
        let style = self.stylist.compute_pseudo_element_style_with_inputs(
            inputs,
            pseudo,
            &StylesheetGuards::same(&guard),
            Some(originating),
            Some(SN(entry)),
        );
        drop(guard);
        thread_state::exit(ThreadState::LAYOUT);
        style
    }

    /// Whether `id`'s computed `overflow-x` or `overflow-y` is `auto` or `scroll`, the
    /// styles a keyboard-focusable scroller needs (the runtime checks that it overflows).
    /// Only the traversal's styles are read: an element it left unstyled is in a
    /// `display: none` subtree, has no box and doesn't scroll, so nothing is resolved
    /// on demand for it.
    pub fn scrolls_by_user(&self, id: NodeId) -> bool {
        use style::computed_values::overflow_x::T as Overflow;
        let Some(data) = self.sty(id).and_then(|sty| sty.element_data()) else {
            return false;
        };
        data.styles.get_primary().is_some_and(|styles| {
            let scrolls = |o| matches!(o, Overflow::Auto | Overflow::Scroll);
            let styles = styles.get_box();
            scrolls(styles.overflow_x) || scrolls(styles.overflow_y)
        })
    }

    /// checkVisibility()'s style checks for `id`, walking the flat tree in one call:
    /// false for `display: contents` on it or `display: none` on it or an ancestor (when
    /// `check_display`, i.e. without layout boxes), `content-visibility: hidden` on an
    /// ancestor, `opacity: 0` on it or an ancestor (when `check_opacity`), or a
    /// `visibility` other than visible on it (when `check_visibility`). Reads the values
    /// getComputedStyle reports, as the runtime's walk did.
    pub fn check_visibility(
        &self,
        store: &DocumentStore,
        id: NodeId,
        check_display: bool,
        check_opacity: bool,
        check_visibility: bool,
    ) -> bool {
        use style::values::computed::Display;
        // The typed values rule most elements out; a possible match is confirmed with the
        // serialized value, which is what the checks compare.
        let is = |element: NodeId, property: &str, expected: &str| {
            self.value(store, element, property).as_deref() == Some(expected)
        };
        let Some(own) = self.computed_values(store, id) else {
            return true;
        };
        // content-visibility is carried (see `carried`): its computed value is its
        // carrier's, trimmed.
        let content_visibility = carried::carrier("content-visibility");
        let content_visibility = PropertyDeclarationId::Custom(
            &style::custom_properties::Name::from(&content_visibility[2..]),
        );
        if check_display
            && own.get_box().display == Display::Contents
            && is(id, "display", "contents")
        {
            return false;
        }
        let mut current = Some(id);
        while let Some(element) = current {
            if !matches!(
                store.node(element).map(|n| &n.kind),
                Ok(NodeKind::Element(_))
            ) {
                break;
            }
            let Some(styles) = self.computed_values(store, element) else {
                break;
            };
            if check_display && styles.get_box().display.is_none() && is(element, "display", "none")
            {
                return false;
            }
            if element != id
                && can_skip_contents(styles.get_box().display)
                && styles
                    .computed_value_to_string(content_visibility)
                    .trim()
                    .eq("hidden")
            {
                return false;
            }
            if check_opacity && styles.get_effects().opacity <= 0.0 && is(element, "opacity", "0") {
                return false;
            }
            current = self.flat_parent(store, element);
        }
        if check_visibility {
            use style::computed_values::visibility::T as Visibility;
            if own.get_inherited_box().visibility != Visibility::Visible {
                let visibility = self.value(store, id, "visibility");
                return !matches!(visibility.as_deref(), Some("hidden" | "collapse"));
            }
        }
        true
    }

    /// Whether `id`'s box is a containing block for absolutely positioned descendants
    /// without being positioned, for offsetParent (Chromium's
    /// `CanContainAbsolutePositionObjects`): a transform or individual transform, a
    /// perspective, `transform-style: preserve-3d`, a filter or backdrop filter, layout or
    /// paint containment (or `container-type` or `content-visibility` that imply it), or
    /// `will-change` naming one of those. Reads the typed values, so nothing is serialized;
    /// the caller rules out non-replaced inline boxes, which none of these apply to.
    pub fn contains_absolutes(&self, store: &DocumentStore, id: NodeId) -> bool {
        use style::values::generics::box_::GenericPerspective;
        use style::values::generics::transform::{
            GenericRotate, GenericScale, GenericTranslate, TransformStyle,
        };
        use style::values::specified::box_::{Contain, WillChangeBits};
        let Some(styles) = self.computed_values(store, id) else {
            return false;
        };
        let b = styles.get_box();
        let effects = styles.get_effects();
        if !b.transform.0.is_empty()
            || !matches!(b.translate, GenericTranslate::None)
            || !matches!(b.rotate, GenericRotate::None)
            || !matches!(b.scale, GenericScale::None)
            || !matches!(b.perspective, GenericPerspective::None)
            || b.transform_style == TransformStyle::Preserve3d
            || !effects.filter.0.is_empty()
            || !effects.backdrop_filter.0.is_empty()
            || b.contain.intersects(Contain::LAYOUT | Contain::PAINT)
            || !b.container_type.is_normal()
            || b.will_change.bits.intersects(
                WillChangeBits::TRANSFORM
                    | WillChangeBits::PERSPECTIVE
                    | WillChangeBits::CONTAIN
                    | WillChangeBits::FIXPOS_CB_NON_SVG,
            )
        {
            return true;
        }
        // content-visibility is carried (see `carried`): its computed value is its
        // carrier's, trimmed.
        let content_visibility = carried::carrier("content-visibility");
        let content_visibility = PropertyDeclarationId::Custom(
            &style::custom_properties::Name::from(&content_visibility[2..]),
        );
        let value = styles.computed_value_to_string(content_visibility);
        !matches!(value.trim(), "" | "visible")
    }

    /// getComputedStyle's value of `property` for `id`'s `pseudo` pseudo-element.
    pub fn pseudo_value(
        &self,
        store: &DocumentStore,
        id: NodeId,
        pseudo: &str,
        property: &str,
    ) -> Option<String> {
        let styles = self.pseudo_computed_values(store, id, pseudo)?;
        if let Some(value) = Self::carried_value(&styles, property) {
            return Some(value);
        }
        let Ok(property_id) = PropertyId::parse_enabled_for_all_content(property) else {
            return Some(String::new());
        };
        Some(serialize_property(&styles, property, &property_id))
    }

    /// Every enabled longhand of `id`'s `pseudo` pseudo-element and its value.
    pub fn pseudo_all_values(
        &self,
        store: &DocumentStore,
        id: NodeId,
        pseudo: &str,
    ) -> Option<Vec<String>> {
        let styles = self.pseudo_computed_values(store, id, pseudo)?;
        let mut out = Vec::new();
        for name in property_names() {
            if let Ok(pid) = PropertyId::parse_enabled_for_all_content(name) {
                out.push((*name).to_owned());
                out.push(serialize_property(&styles, name, &pid));
            }
        }
        for name in carried::computed_names() {
            out.push(name.to_owned());
            out.push(Self::carried_value(&styles, name).unwrap_or_default());
        }
        Some(out)
    }

    /// The children of `id` in the flat tree as of the last flush, as Stylo traverses
    /// it: a shadow host's shadow root children, a slot's assigned nodes (its own
    /// children when none are assigned), else its children. For layout.
    pub fn flat_children(&self, store: &DocumentStore, id: NodeId, out: &mut Vec<NodeId>) {
        let first = if let Some(root) = store.shadow_root_of(id) {
            store.node(root).ok().and_then(|n| n.first_child)
        } else {
            if let Some(assigned) = self.shadow.slots.get(&id).filter(|a| !a.is_empty()) {
                out.extend_from_slice(assigned);
                return;
            }
            store.node(id).ok().and_then(|n| n.first_child)
        };
        let mut child = first;
        while let Some(c) = child {
            out.push(c);
            child = store.node(c).ok().and_then(|n| n.next_sibling);
        }
    }

    /// Moves the changes the flushes recorded since the last call into `into`, emptied
    /// first, for layout's box build.
    pub fn take_layout_changes(&self, into: &mut crate::stylo::LayoutChanges) {
        into.clear();
        std::mem::swap(into, &mut *self.shared.layout_changes.borrow_mut());
    }

    /// The parent of `id` in the flat tree as of the last flush, which layout's boxes
    /// follow: a slotted node's slot, the host for a shadow root and its children, else
    /// the parent.
    pub fn flat_tree_parent(&self, store: &DocumentStore, id: NodeId) -> Option<NodeId> {
        if let Some(host) = store.shadow_host_of(id) {
            return Some(host);
        }
        self.flat_parent(store, id)
    }

    /// The style of an anonymous block box whose parent box has `parent`'s style.
    pub fn anonymous_box_style(&self, parent: &ComputedValues) -> Arc<ComputedValues> {
        let guard = self.shared.lock.read();
        self.stylist.style_for_anonymous::<SN<'_>>(
            &StylesheetGuards::same(&guard),
            &style::selector_parser::PseudoElement::ServoAnonymousBox,
            parent,
        )
    }

    /// The style of a list box optgroup's label row, from the optgroup's `style`: sized as
    /// an option, with the UA sheet's `min-block-size: 1.2em` and 1px bottom padding.
    pub fn list_box_label_style(&self, style: &ComputedValues) -> Arc<ComputedValues> {
        use style::values::computed::{Length, LengthPercentage, Size};
        use style::values::generics::NonNegative;
        let anonymous = self.anonymous_box_style(style);
        let mut builder = style::properties::StyleBuilder::for_derived_style(
            self.stylist.device(),
            Some(&self.stylist),
            &anonymous,
            None,
        );
        let em = style.get_font().font_size.computed_size().px();
        builder.set_min_height(Size::LengthPercentage(NonNegative(
            LengthPercentage::new_length(Length::new(1.2 * em)),
        )));
        builder.set_padding_bottom(NonNegative(LengthPercentage::new_length(Length::new(1.0))));
        builder.build()
    }

    /// `style` with `aspect-ratio: auto`: the style layout gives Taffy for an image whose
    /// natural ratio overrides the `auto w / h` ratio its width and height attributes
    /// hint. Taffy's flex and grid algorithms would otherwise treat a size the ratio
    /// transfers from the specified width as definite; the image's own layout applies the
    /// ratio instead (`layout/replaced.rs`).
    pub fn without_aspect_ratio(&self, style: &ComputedValues) -> Arc<ComputedValues> {
        let mut builder = style::properties::StyleBuilder::for_derived_style(
            self.stylist.device(),
            Some(&self.stylist),
            style,
            None,
        );
        builder.set_aspect_ratio(style::values::computed::position::AspectRatio::auto());
        builder.build()
    }

    /// `style` laid out in the collapsing border model (`layout/table/collapse.rs`): with
    /// the border widths `[top, right, bottom, left]` in px, `solid` where it had no border
    /// style and gets a width, and without padding when `no_padding` (a table's).
    pub fn with_collapsed_borders(
        &self,
        style: &ComputedValues,
        widths: [f32; 4],
        no_padding: bool,
    ) -> Arc<ComputedValues> {
        use style::values::computed::{BorderSideWidth, BorderStyle};
        let mut builder = style::properties::StyleBuilder::for_derived_style(
            self.stylist.device(),
            Some(&self.stylist),
            style,
            None,
        );
        let border = style.get_border();
        let width = |px: f32| BorderSideWidth(app_units::Au::from_f32_px(px));
        let visible = |old: BorderStyle, px: f32| {
            if px > 0.0 && old.none_or_hidden() {
                BorderStyle::Solid
            } else {
                old
            }
        };
        let [top, right, bottom, left] = widths;
        builder.set_border_top_width(width(top));
        builder.set_border_right_width(width(right));
        builder.set_border_bottom_width(width(bottom));
        builder.set_border_left_width(width(left));
        builder.set_border_top_style(visible(border.border_top_style, top));
        builder.set_border_right_style(visible(border.border_right_style, right));
        builder.set_border_bottom_style(visible(border.border_bottom_style, bottom));
        builder.set_border_left_style(visible(border.border_left_style, left));
        if no_padding {
            let zero = || {
                style::values::generics::NonNegative(
                    style::values::computed::LengthPercentage::new_length(
                        style::values::computed::Length::new(0.0),
                    ),
                )
            };
            builder.set_padding_top(zero());
            builder.set_padding_right(zero());
            builder.set_padding_bottom(zero());
            builder.set_padding_left(zero());
        }
        builder.build()
    }

    /// The resolved value of `property` for an element synced by the last flush, or
    /// `None` when the element is not in the styled tree.
    pub fn value(&self, store: &DocumentStore, id: NodeId, property: &str) -> Option<String> {
        let styles = self.computed_values(store, id)?;
        if let Some(value) = Self::carried_value(&styles, property) {
            return Some(value);
        }
        let Ok(property_id) = PropertyId::parse_enabled_for_all_content(property) else {
            return Some(String::new());
        };
        if let Some(value) = self.resolved_min_size(store, id, &styles, property) {
            return Some(value);
        }
        // `-webkit-user-select` is an alias, so it inherits as `user-select` does.
        if property_id.longhand_id() == Some(LonghandId::UserSelect) && profile::is_chromium() {
            return self.inherited_user_select(store, id);
        }
        if let Some(value) = textarea_overflow(store, id, &styles, property) {
            return Some(value);
        }
        Some(serialize_property(&styles, property, &property_id))
    }

    /// getComputedStyle's `transform` of an element whose layout box is `width` by
    /// `height` CSS pixels (its border box; zero for a box transforms don't apply to):
    /// Chromium resolves percentages against the box layout gives the element, not the
    /// computed width and height. `None` when the element is not in the styled tree.
    pub fn transform_value(
        &self,
        store: &DocumentStore,
        id: NodeId,
        width: f32,
        height: f32,
    ) -> Option<String> {
        let styles = self.computed_values(store, id)?;
        // Layout sizes are zoomed, as Stylo's computed lengths are.
        let zoom = styles.effective_zoom.value();
        Some(
            chromium_transform(&styles, Some((width / zoom, height / zoom)))
                .unwrap_or_else(|| "none".to_owned()),
        )
    }

    /// getComputedStyle's value of a carried property (see `carried`), or `None` for
    /// another property.
    pub(in crate::stylo) fn carried_value(
        styles: &ComputedValues,
        property: &str,
    ) -> Option<String> {
        use style::logical_geometry::PhysicalSide;
        let longhands = carried::longhands(property)?;
        let index = |side: PhysicalSide| match side {
            PhysicalSide::Top => 0,
            PhysicalSide::Right => 1,
            PhysicalSide::Bottom => 2,
            PhysicalSide::Left => 3,
        };
        let mode = styles.writing_mode;
        let mapped = [
            index(mode.block_start_physical_side()),
            index(mode.block_end_physical_side()),
            index(mode.inline_start_physical_side()),
            index(mode.inline_end_physical_side()),
        ];
        let read = |carrier: &str| {
            styles.computed_value_to_string(PropertyDeclarationId::Custom(
                &style::custom_properties::Name::from(&carrier[2..]),
            ))
        };
        let values: Vec<String> = longhands
            .iter()
            .map(|longhand| carried::computed_side(longhand, mapped, &read).unwrap_or_default())
            .collect();
        Some(carried::combine(&values).unwrap_or_default())
    }

    /// Chromium inherits user-select and Stylo does not: an element whose rules don't
    /// declare it reports its flat-tree parent's value. The Firefox profile keeps Stylo's
    /// (Firefox's) value.
    fn inherited_user_select(&self, store: &DocumentStore, id: NodeId) -> Option<String> {
        let property = PropertyId::NonCustom(LonghandId::UserSelect.into());
        let declared = PropertyDeclarationId::Longhand(LonghandId::UserSelect);
        let guard = self.shared.lock.read();
        let mut current = Some(id);
        while let Some(element) = current {
            let Some(styles) = self.computed_values(store, element) else {
                break;
            };
            let declares = styles.rules.as_ref().is_some_and(|rules| {
                rules.self_and_ancestors().any(|node| {
                    node.style_source()
                        .is_some_and(|source| source.read(&guard).contains(declared))
                })
            });
            if declares {
                return Some(serialize_property(&styles, "user-select", &property));
            }
            current = self.flat_parent(store, element);
        }
        Some("auto".to_owned())
    }

    /// `min-width`/`min-height: auto` resolve to `0px` except on boxes with a preferred
    /// aspect ratio and on flex and grid items (CSSOM resolved values; as in Blitz).
    fn resolved_min_size(
        &self,
        store: &DocumentStore,
        id: NodeId,
        styles: &ComputedValues,
        property: &str,
    ) -> Option<String> {
        use style::values::generics::position::PreferredRatio;
        use style::values::specified::box_::DisplayInside;
        let position = styles.get_position();
        let is_auto = match property {
            "min-width" => position.min_width.is_auto(),
            "min-height" => position.min_height.is_auto(),
            _ => return None,
        };
        if !is_auto || !matches!(position.aspect_ratio.ratio, PreferredRatio::None) {
            return None;
        }
        let mut parent = store.node(id).ok()?.parent;
        while let Some(p) = parent {
            let Some(parent_styles) = self.computed_values(store, p) else {
                break;
            };
            let display = parent_styles.get_box().display;
            if display.is_contents() {
                parent = store.node(p).ok()?.parent;
                continue;
            }
            if matches!(display.inside(), DisplayInside::Flex | DisplayInside::Grid)
                && !styles.get_box().display.is_none()
            {
                return None;
            }
            break;
        }
        Some("0px".to_owned())
    }

    /// An SVG length attribute's value (see [`declarations::svg_length`]) in CSS pixels,
    /// resolved against `id`'s computed style as Stylo resolves the lengths it computes:
    /// font-relative units against the element's font, root ones against the root's,
    /// viewport units against the viewport. Percentages resolve against `basis`. `None`
    /// when the element isn't in the styled tree or `text` isn't a length.
    pub fn resolve_length(
        &self,
        store: &DocumentStore,
        id: NodeId,
        text: &str,
        basis: f32,
    ) -> Option<f32> {
        use style::context::TreeCountingCaches;
        use style::dom::DummyElementContext;
        use style::properties::StyleBuilder;
        use style::rule_cache::RuleCacheConditions;
        use style::rule_tree::RuleCascadeFlags;
        use style::stylesheets::container_rule::ContainerSizeQuery;
        use style::values::computed::{Context, Length, ToComputedValue};
        let styles = self.computed_values(store, id)?;
        let value = declarations::svg_length(text)?;
        let mut conditions = RuleCacheConditions::default();
        let mut caches = TreeCountingCaches::default();
        // A builder inheriting from the element's style, so font-relative units see the
        // element's own font, as a declaration on the element would.
        let context = Context::new(
            StyleBuilder::new(
                self.stylist.device(),
                Some(&self.stylist),
                Some(&styles),
                None,
                None,
                false,
            ),
            self.stylist.quirks_mode(),
            &mut conditions,
            ContainerSizeQuery::none(),
            RuleCascadeFlags::empty(),
            &DummyElementContext {},
            &mut caches,
        );
        // Stylo's computed lengths are zoomed; SVG user units aren't.
        let zoom = styles.effective_zoom.value();
        Some(match value {
            SvgLength::Length(length) => {
                length
                    .to_computed_value(&context)
                    .resolve(Length::new(basis * zoom))
                    .px()
                    / zoom
            }
            SvgLength::Number(number) => number.to_computed_value(&context),
        })
    }

    /// Every enabled longhand and its value, as `[name, value, name, value, ...]`.
    pub fn all_values(&self, store: &DocumentStore, id: NodeId) -> Option<Vec<String>> {
        let styles = self.computed_values(store, id)?;
        let mut out = Vec::new();
        for name in property_names() {
            if let Ok(pid) = PropertyId::parse_enabled_for_all_content(name) {
                out.push((*name).to_owned());
                out.push(if *name == "user-select" && profile::is_chromium() {
                    self.inherited_user_select(store, id).unwrap_or_default()
                } else if let Some(value) = textarea_overflow(store, id, &styles, name) {
                    value
                } else {
                    serialize_property(&styles, name, &pid)
                });
            }
        }
        for name in carried::computed_names() {
            out.push(name.to_owned());
            out.push(Self::carried_value(&styles, name).unwrap_or_default());
        }
        Some(out)
    }
}

/// Whether `content-visibility` can skip the contents of a box with this `display`: it
/// needs size containment, which has no effect without a principal box (`display:
/// contents`), on a non-atomic inline box, a table or an internal table box (CSS
/// Containment 2). Chromium 158 leaves the contents of those boxes rendered.
fn can_skip_contents(display: style::values::computed::Display) -> bool {
    use style::values::specified::box_::{DisplayInside, DisplayOutside};
    !(display.is_contents()
        || display.is_inline_flow()
        || display.inside() == DisplayInside::Table
        || display.outside() == DisplayOutside::InternalTable)
}
