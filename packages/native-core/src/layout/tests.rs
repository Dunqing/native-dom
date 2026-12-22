use super::LayoutEngine;
use crate::parser::parse_html_document;
use crate::stylo::StyleEngine;
use crate::{DocumentStore, NodeId};

struct Doc {
    store: DocumentStore,
    styles: StyleEngine,
    layout: LayoutEngine,
}

fn layout(html: &str, css: &str) -> Doc {
    let mut store = parse_html_document(html).unwrap();
    let mut styles = StyleEngine::new(800, 600);
    styles.set_author_sheets(vec![css.to_owned()]);
    styles.flush(&mut store, 1.0);
    let mut layout = LayoutEngine::new();
    layout.update(&store, &styles, 1.0, (800, 600));
    Doc {
        store,
        styles,
        layout,
    }
}

impl Doc {
    fn id(&self, id: &str) -> NodeId {
        crate::query_selector(&self.store, self.store.document_node(), &format!("#{id}"))
            .unwrap()
            .unwrap()
    }

    fn rect(&self, id: &str) -> (f32, f32, f32, f32) {
        let g = self.layout.geometry(self.id(id)).expect("box");
        (g.x, g.y, g.width, g.height)
    }
}

#[test]
fn blocks_stack_inside_the_body_margin() {
    let doc = layout(
        "<div id=a style='height:10px'></div><div id=b style='height:20px; margin-top: 5px'></div>",
        "",
    );
    assert_eq!(doc.rect("a"), (8.0, 8.0, 784.0, 10.0));
    assert_eq!(doc.rect("b"), (8.0, 23.0, 784.0, 20.0));
}

#[test]
fn flex_row_with_gap_and_calc() {
    let doc = layout(
        "<div id=row style='display:flex; gap:10px; width:300px'>\
         <div id=a style='flex:1'></div><div id=b style='width:calc(50% - 20px); height:7px'></div></div>",
        "body { margin: 0 }",
    );
    assert_eq!(doc.rect("b"), (170.0, 0.0, 130.0, 7.0));
    assert_eq!(doc.rect("a"), (0.0, 0.0, 160.0, 7.0));
}

#[test]
fn absolute_box_against_positioned_ancestor() {
    let doc = layout(
        "<div id=cb style='position:relative; margin:20px; width:200px; height:100px'>\
         <div><div id=abs style='position:absolute; right:10px; bottom:0; width:30px; height:40px'></div></div></div>",
        "body { margin: 0 }",
    );
    assert_eq!(doc.rect("abs"), (180.0, 80.0, 30.0, 40.0));
}

#[test]
fn fixed_box_against_viewport() {
    let doc = layout(
        "<div style='position:relative; margin:50px'><div id=f style='position:fixed; inset:0'></div></div>",
        "",
    );
    assert_eq!(doc.rect("f"), (0.0, 0.0, 800.0, 600.0));
}

#[test]
fn text_wraps_into_lines() {
    let doc = layout(
        "<div id=box style='width:60px; font: 16px Arial'>aaaa bbbb cccc</div><div id=after></div>",
        "body { margin: 0 }",
    );
    // "aaaa" is 35.6px wide; two words do not fit in 60px: three lines of 18px.
    assert_eq!(doc.rect("box").3, 54.0);
    assert_eq!(doc.rect("after").1, 54.0);
}

#[test]
fn inline_span_fragments() {
    let doc = layout(
        "<div style='width:1000px; font: 16px Arial'>ab <span id=s>cd</span></div>",
        "body { margin: 0 }",
    );
    let (x, _, w, _) = doc.rect("s");
    // "ab " = 8.9 + 8.9 + 4.45
    assert!((x - 22.25).abs() < 0.02, "{x}");
    assert!((w - 16.9).abs() < 0.02, "{w}");
}

#[test]
fn many_spans_on_one_line_each_get_their_fragment() {
    // Recorded in time linear in the spans (a per-span search made it quadratic).
    let spans: String = (0..2000)
        .map(|i| format!("<span id=s{i}>ab</span>"))
        .collect();
    let doc = layout(
        &format!("<div style='white-space:nowrap; font: 16px Arial'>{spans}</div>"),
        "body { margin: 0 }",
    );
    let (x0, _, w0, _) = doc.rect("s0");
    let (x, _, w, _) = doc.rect("s1999");
    assert_eq!(x0, 0.0);
    assert_eq!(w, w0);
    assert!((x - 1999.0 * w0).abs() < 0.5, "{x}");
}

#[test]
fn half_leading_is_floored_above_the_ascent() {
    // 16px Arial: ascent 14, descent 3; a 20px line leaves 3px of leading, 1px of it above.
    let doc = layout(
        "<div>aaaa <span id=s>bbbb</span></div>\
         <div id=d>x <span style='display:inline-block; width:20px; height:30px'></span> \
         <span id=ib style='display:inline-block; height:30px'>y</span></div>",
        "body { margin: 0; font: 16px/20px Arial }",
    );
    assert_eq!(doc.rect("s").1, 1.0);
    assert_eq!(doc.rect("s").3, 17.0);
    assert_eq!(doc.rect("d").3, 45.0);
    assert_eq!(doc.rect("ib").1, 35.0);
}

#[test]
fn sub_and_sup_shift_by_the_parent_font_size() {
    let doc = layout(
        "<div id=d>x<sub id=a>sub</sub><sup id=b>sup</sup></div>",
        "body { margin: 0; font: 16px/20px Arial }",
    );
    assert_eq!(doc.rect("d").3, 30.515625);
    assert_eq!(doc.rect("a").1, 12.515625);
    assert_eq!(doc.rect("b").1, 2.0);
}

#[test]
fn an_empty_span_on_a_line_without_content_has_no_height() {
    let doc = layout(
        "<div style='height:20px'></div><div><span id=s></span></div>",
        "body { margin: 0; font: 16px/20px Arial }",
    );
    assert_eq!(doc.rect("s"), (0.0, 20.0, 0.0, 0.0));
}

#[test]
fn nowrap_keeps_atomic_inlines_on_one_line() {
    let ib = |id: &str| {
        format!("<span id={id} style='display:inline-block; width:80px; height:20px'></span>")
    };
    let doc = layout(
        &format!(
            "<div id=c style='white-space:nowrap; width:100px'>{}{}</div>\
             <div id=d style='width:100px'>{}{}</div>",
            ib("a"),
            ib("b"),
            ib("e"),
            ib("f")
        ),
        "body { margin: 0; font: 16px/20px Arial }",
    );
    assert_eq!(doc.rect("c").3, 25.0);
    assert_eq!(doc.rect("b").0, 80.0);
    assert_eq!(doc.rect("d").3, 50.0);
    assert_eq!(doc.rect("f").0, 0.0);
}

#[test]
fn rtl_atomic_inlines_advance_from_the_right_of_each_line() {
    let doc = layout(
        "<div dir=rtl><span id=first>1</span><span id=second>2</span>\
         <span id=third>3</span></div>",
        "body { margin: 0; font: 16px/20px Arial } div { width: 65px } \
         span { display: inline-block; width: 20px; height: 20px; margin: 0 5px 0 2px } \
         #second { width: 23px }",
    );
    assert_eq!(doc.rect("first"), (40.0, 0.0, 20.0, 20.0));
    assert_eq!(doc.rect("second"), (10.0, 0.0, 23.0, 20.0));
    assert_eq!(doc.rect("third"), (40.0, 20.0, 20.0, 20.0));
}

#[test]
fn rtl_atomic_inlines_keep_their_group_alignment() {
    let doc = layout(
        "<div> <span id=first></span> <span id=second></span> </div>",
        "body { margin: 0 } div { direction: rtl; text-align: center; width: 100px; font-size: 0 } \
         span { display: inline-block; width: 30px; height: 20px }",
    );
    assert_eq!(doc.rect("first").0, 50.0);
    assert_eq!(doc.rect("second").0, 20.0);
}

#[test]
fn rtl_atomic_inlines_overflow_toward_the_computed_inline_end() {
    let doc = layout(
        "<div dir=rtl><span id=first></span><span></span><span id=last></span></div>\
         <div dir=rtl id=override><span id=left></span><span></span><span id=right></span></div>",
        "body { margin: 0 } div { width: 65px; white-space: nowrap } #override { direction: ltr } \
         span { display: inline-block; width: 30px; height: 20px }",
    );
    assert_eq!(doc.rect("first").0, 35.0);
    assert_eq!(doc.rect("last").0, -25.0);
    assert_eq!(doc.rect("left").0, 0.0);
    assert_eq!(doc.rect("right").0, 60.0);
}

#[test]
fn words_break_where_overflow_wrap_word_break_and_wbr_allow() {
    let a40 = "a".repeat(40);
    let doc = layout(
        &format!(
            "<div id=any style='width:100px; overflow-wrap:anywhere'>{a40}</div>\
             <div id=all style='width:100px; word-break:break-all'>{a40}</div>\
             <div id=normal style='width:100px'>{a40}</div>\
             <div id=wbr style='width:60px; white-space:nowrap'>aaaaaa<wbr id=w>bbbbbb</div>\
             <div id=bw style='width:min-content; overflow-wrap:break-word'>{a40} bb</div>\
             <div id=anymin style='width:min-content; overflow-wrap:anywhere'>{a40} bb</div>"
        ),
        "body { margin: 0; font: 16px/20px Arial }",
    );
    assert_eq!(doc.rect("any").3, 80.0);
    assert_eq!(doc.rect("all").3, 80.0);
    assert_eq!(doc.rect("normal").3, 20.0);
    assert_eq!(doc.rect("wbr").3, 40.0);
    assert!(doc.layout.geometry(doc.id("w")).is_none());
    // break-word isn't a min-content opportunity; anywhere is.
    assert!(doc.rect("bw").2 > 350.0, "{:?}", doc.rect("bw"));
    assert!(doc.rect("anymin").2 < 10.0, "{:?}", doc.rect("anymin"));
}

#[test]
fn text_advances_in_font_units_round_per_run() {
    let doc = layout(
        "<div><span id=a>aaaaaaaaaaaaaaaaaaaa</span></div>\
         <div id=m style='width:max-content'>aaa bbb cccc</div>",
        "body { margin: 0; font: 16px/20px Arial }",
    );
    // 'a' is 1139/2048 em: twenty of them are 177.96875px, not 20 x 556/1000 em.
    assert_eq!(doc.rect("a").2, 177.96875);
    // One run of text rounds up to 1/64px once, not once per word.
    assert_eq!(doc.rect("m").2, 94.28125);
}

#[test]
fn positioned_spans_move_and_contain_absolute_boxes() {
    let mut doc = layout(
        "<div style='padding:50px'><div>aaaa <span id=s style='position:relative'>bbbb\
           <span id=abs style='position:absolute; top:100%; left:0; width:10px; height:10px'></span>\
         </span></div></div>\
         <div>aaaa <span id=r style='position:relative; top:10px; left:5px'>bbbb \
           <span id=ib style='display:inline-block; width:10px; height:10px'></span></span></div>\
         <div style='padding:30px'><label id=l style='position:relative'>\
           <input id=i type=checkbox style='position:absolute; inset:0; margin:0; width:100%; height:100%'>\
           <span>Check me</span></label></div>",
        "body { margin: 0; font: 16px/20px Arial }",
    );
    let (sx, sy, _, sh) = doc.rect("s");
    assert_eq!(doc.rect("abs"), (sx, sy + sh, 10.0, 10.0));
    let (rx, ry, _, _) = doc.rect("r");
    assert_eq!((rx, ry), (40.046875 + 5.0, 120.0 + 1.0 + 10.0));
    let (ibx, _, _, _) = doc.rect("ib");
    // After "bbbb ", one run: 5125/2048 em at 16px, rounded up to 40.046875.
    assert_eq!(ibx, 45.046875 + 40.046875);
    let label = doc.rect("l");
    assert_eq!(doc.rect("i"), label);
    let top = |doc: &Doc, x, y| doc.layout.hit_test(x, y, (0.0, 0.0), false, |_| false);
    assert!(!top(&doc, 600.0, 500.0).contains(&doc.id("i")));
    assert_eq!(top(&doc, label.0 + 1.0, label.1 + 1.0), vec![doc.id("i")]);

    // The boxes follow the span when it moves.
    let s = doc.id("s");
    doc.store
        .set_attribute(
            s,
            "style".to_owned(),
            "position:relative; left:7px".to_owned(),
        )
        .unwrap();
    doc.styles.flush(&mut doc.store, 2.0);
    doc.layout.update(&doc.store, &doc.styles, 2.0, (800, 600));
    let (sx2, sy2, _, sh2) = doc.rect("s");
    assert_eq!(sx2, sx + 7.0);
    assert_eq!(doc.rect("abs"), (sx2, sy2 + sh2, 10.0, 10.0));
}

#[test]
fn colspan_takes_the_leading_digits() {
    let doc = layout(
        "<table style='border-spacing:0'><tr><td id=a colspan='2abc'>x</td></tr>\
         <tr><td style='width:50px'>y</td><td style='width:70px'>z</td></tr></table>",
        "body { margin: 0; font: 16px/20px Arial } td { padding: 1px }",
    );
    assert_eq!(doc.rect("a").2, 124.0);
}

#[test]
fn grid_template_columns() {
    let doc = layout(
        "<div style='display:grid; grid-template-columns: 100px 1fr; width: 400px'>\
         <div id=a style='height:5px'></div><div id=b></div><div id=c style='height:3px'></div></div>",
        "body { margin: 0 }",
    );
    assert_eq!(doc.rect("b"), (100.0, 0.0, 300.0, 5.0));
    assert_eq!(doc.rect("c"), (0.0, 5.0, 100.0, 3.0));
}

#[test]
fn display_none_has_no_box_and_relayout_follows_mutations() {
    let mut doc = layout("<div id=a style='display:none'><p id=p>x</p></div>", "");
    assert!(doc.layout.geometry(doc.id("a")).is_none());
    assert!(doc.layout.geometry(doc.id("p")).is_none());
    let a = doc.id("a");
    doc.store
        .set_attribute(a, "style".to_owned(), "height: 30px".to_owned())
        .unwrap();
    doc.styles.flush(&mut doc.store, 2.0);
    doc.layout.update(&doc.store, &doc.styles, 2.0, (800, 600));
    assert_eq!(doc.rect("a").3, 30.0);
}

#[test]
fn hit_testing_follows_paint_order_and_clipping() {
    let doc = layout(
        "<div id=base style='position:relative; width:200px; height:200px'>\
           <div id=low style='position:absolute; inset:0; z-index:1'></div>\
           <div id=high style='position:absolute; left:0; top:0; width:50px; height:50px; z-index:2'></div>\
           <div id=ghost style='position:absolute; left:0; top:0; width:80px; height:80px; z-index:3; pointer-events:none'></div>\
         </div>\
         <div id=clip style='overflow:hidden; width:20px; height:20px'><div id=wide style='width:100px; height:10px'></div></div>",
        "body { margin: 0 }",
    );
    let top = |x, y| doc.layout.hit_test(x, y, (0.0, 0.0), false, |_| false);
    assert_eq!(top(10.0, 10.0), vec![doc.id("high")]);
    assert_eq!(top(60.0, 60.0), vec![doc.id("low")]);
    assert_eq!(top(10.0, 205.0), vec![doc.id("wide")]);
    // Outside the clip the wide child is not hit; the body is.
    let body = doc.store.body();
    assert_eq!(top(50.0, 205.0), vec![body]);
    let all = doc.layout.hit_test(10.0, 10.0, (0.0, 0.0), true, |_| false);
    assert_eq!(&all[..3], &[doc.id("high"), doc.id("low"), doc.id("base")]);
}

/// Columns and column groups have geometry but are never hit, as in Chromium: the cell
/// under them is.
#[test]
fn hit_testing_skips_table_columns() {
    let doc = layout(
        "<table id=t style='border-spacing:0'><colgroup><col style='width:100px'></colgroup>\
         <col style='width:50px;position:relative;z-index:5'><tr><td id=a>a</td><td id=b>b</td></tr></table>",
        "body { margin: 0; font: 16px/20px Arial } td { padding: 0 }",
    );
    let top = |x, y| doc.layout.hit_test(x, y, (0.0, 0.0), false, |_| false);
    assert_eq!(top(10.0, 10.0), vec![doc.id("a")]);
    assert_eq!(top(120.0, 10.0), vec![doc.id("b")]);
}

/// A point in a table's border spacing puts the caret in the nearest cell, never in a
/// column (Chromium 159's `caretPositionFromPoint`).
#[test]
fn caret_from_point_in_a_table_skips_its_columns() {
    let mut doc = layout(
        "<table id=t style='border-spacing:10px'><col style='width:60px'><col style='width:60px'>\
         <tr><td id=a>aa</td><td id=b>bb</td></tr></table>",
        "body { margin: 0; font: 16px/20px Arial } td { padding: 0 }",
    );
    let a = doc.store.node(doc.id("a")).unwrap().first_child.unwrap();
    let mut caret = |x, y| {
        doc.layout
            .caret_from_point(&doc.store, &doc.styles, (x, y), (0.0, 0.0), false, |_| {
                false
            })
            .map(|(position, _)| position)
    };
    assert_eq!(caret(5.0, 15.0), Some((a, 0)));
    assert_eq!(caret(40.0, 5.0), Some((a, 0)));
}

#[test]
fn an_empty_editing_host_is_one_line_tall() {
    let doc = layout(
        "<div id=host contenteditable></div>\
         <div id=plain></div>\
         <div contenteditable><div id=nested></div></div>\
         <div id=off contenteditable=false></div>\
         <div id=full contenteditable>text</div>",
        "body { margin: 0; font: 16px/20px sans-serif } div { width: 100px }",
    );
    // Chromium: an editing host with no lines is one line tall; other empty
    // blocks, and empty blocks inside an editing host, stay 0 tall.
    assert_eq!(doc.rect("host").3, 20.0);
    assert_eq!(doc.rect("plain").3, 0.0);
    assert_eq!(doc.rect("nested").3, 0.0);
    assert_eq!(doc.rect("off").3, 0.0);
    assert_eq!(doc.rect("full").3, 20.0);
}

#[test]
fn hit_testing_skips_inert_subtrees() {
    let doc = layout(
        "<div id=under style='position:absolute; left:0; top:0; width:100px; height:100px'></div>\
         <div id=over inert style='position:absolute; left:0; top:0; width:100px; height:100px'>\
           <div id=inner style='width:50px; height:50px'></div>\
         </div>",
        "body { margin: 0 }",
    );
    let inert = |node| doc.store.in_inert_subtree(node);
    assert!(inert(doc.id("inner")));
    assert!(!inert(doc.id("under")));
    let top = |x, y| doc.layout.hit_test(x, y, (0.0, 0.0), false, inert);
    assert_eq!(top(10.0, 10.0), vec![doc.id("under")]);
    assert_eq!(top(70.0, 70.0), vec![doc.id("under")]);
    let all = doc.layout.hit_test(10.0, 10.0, (0.0, 0.0), true, inert);
    assert_eq!(all.first(), Some(&doc.id("under")));
    assert!(!all.contains(&doc.id("over")) && !all.contains(&doc.id("inner")));
}

#[test]
fn lays_out_the_flat_tree_through_shadow_roots_and_slots() {
    let mut store = parse_html_document("<div id=host><span id=light>light</span></div>").unwrap();
    let host = crate::query_selector(&store, store.document_node(), "#host")
        .unwrap()
        .unwrap();
    let light = crate::query_selector(&store, store.document_node(), "#light")
        .unwrap()
        .unwrap();
    let root = store.create_document_fragment();
    store.attach_shadow_root(host, root).unwrap();
    let wrapper = store.create_element("div");
    store
        .set_attribute(wrapper, "style", "display: flex; padding-left: 30px")
        .unwrap();
    let slot = store.create_element("slot");
    store.append_child(root, wrapper).unwrap();
    store.append_child(wrapper, slot).unwrap();
    let mut styles = StyleEngine::new(800, 600);
    styles.set_author_sheets(vec![
        "body { margin: 0 } #light { width: 40px; height: 9px; display: block }".to_owned(),
    ]);
    styles.flush(&mut store, 1.0);
    let mut layout = LayoutEngine::new();
    layout.update(&store, &styles, 1.0, (800, 600));
    let g = layout.geometry(light).expect("slotted box");
    assert_eq!((g.x, g.y, g.width, g.height), (30.0, 0.0, 40.0, 9.0));
    let w = layout.geometry(wrapper).expect("shadow box");
    assert_eq!(w.height, 9.0);
}

#[test]
fn root_overflow_applies_to_the_viewport_not_the_root_box() {
    // A scroll lock on the root element (overflow: hidden) must not clip fixed content
    // out of hit testing, although the root box itself is 0px tall.
    let doc = layout(
        "<div id=f style='position:fixed; left:10px; top:10px; width:50px; height:50px'></div>",
        "html { overflow: hidden } body { margin: 0 }",
    );
    assert_eq!(
        doc.layout
            .hit_test(20.0, 20.0, (0.0, 0.0), false, |_| false),
        vec![doc.id("f")]
    );
}

#[test]
fn a_sticky_root_element_lays_out_in_place() {
    // The root box has no parent box: placing it used to index the boxes with NONE.
    for root in ["html", "html, body"] {
        let doc = layout(
            "<div id=a style='height:10px'></div>",
            &format!("{root} {{ position: sticky; top: 5px; left: 3px }} body {{ margin: 0 }}"),
        );
        assert_eq!(doc.rect("a"), (0.0, 0.0, 800.0, 10.0), "{root}");
    }
}

#[test]
fn relayout_skips_attribute_writes_that_neither_styles_nor_layout_read() {
    let mut doc = layout(
        "<img id=img width=20 height=10><table><tr><td id=a colspan=1>x</td><td>y</td></tr>\
         <tr><td id=wide>w</td><td>z</td></tr></table><div id=box></div>",
        "body { margin: 0 }",
    );
    let relayout = |doc: &mut Doc, version: f64| {
        let before = doc.layout.stats.layouts;
        doc.styles.flush(&mut doc.store, version);
        doc.layout
            .update(&doc.store, &doc.styles, version, (800, 600));
        doc.layout.stats.layouts - before
    };
    let (img, a, boxed) = (doc.id("img"), doc.id("a"), doc.id("box"));

    // Unread attributes keep the layout; the style version is unchanged too.
    doc.store
        .set_attribute(boxed, "data-state", "open")
        .unwrap();
    doc.store.set_attribute(boxed, "aria-label", "x").unwrap();
    // Layout reads `label` only on options and optgroups.
    doc.store.set_attribute(boxed, "label", "x").unwrap();
    doc.store.remove_attribute(boxed, "data-state").unwrap();
    assert_eq!(relayout(&mut doc, 1.0), 0);

    // Attributes layout reads itself, and child changes, re-lay out at the same style version.
    doc.store.set_attribute(img, "width", "40").unwrap();
    assert_eq!(relayout(&mut doc, 1.0), 1);
    assert_eq!(doc.rect("img").2, 40.0);
    doc.store.set_attribute(a, "colspan", "2").unwrap();
    assert_eq!(relayout(&mut doc, 1.0), 1);
    let child = doc.store.create_element("div");
    doc.store.append_child(boxed, child).unwrap();
    assert_eq!(relayout(&mut doc, 1.0), 1);
}

#[test]
fn animation_ticks_re_lay_out_only_for_properties_that_move_boxes() {
    let mut doc = layout(
        "<div id=box style='width: 100px; height: 10px; color: red'></div>",
        "body { margin: 0 }",
    );
    let boxed = doc.id("box");
    let tick = |doc: &mut Doc, version: f64, time: Option<f64>| {
        if let Some(time) = time {
            doc.styles.set_time(time);
        }
        let before = doc.layout.stats.layouts;
        doc.styles.flush(&mut doc.store, version);
        doc.layout
            .update(&doc.store, &doc.styles, version, (800, 600));
        doc.layout.stats.layouts - before
    };

    doc.store
        .set_attribute(
            boxed,
            "style",
            "width: 100px; height: 10px; color: blue; transition: color 1s linear",
        )
        .unwrap();
    assert_eq!(tick(&mut doc, 2.0, None), 1);
    assert!(doc.styles.animating());
    assert_eq!(tick(&mut doc, 2.0, Some(0.5)), 0);

    doc.store
        .set_attribute(
            boxed,
            "style",
            "width: 200px; height: 10px; color: blue; transition: width 1s linear",
        )
        .unwrap();
    assert_eq!(tick(&mut doc, 3.0, None), 1);
    assert_eq!(tick(&mut doc, 3.0, Some(1.0)), 1);
    assert_eq!(doc.rect("box").2, 150.0);
}

#[test]
fn flex_and_grid_items_follow_order() {
    let doc = layout(
        "<div style='display:flex; width:300px'>\
           <div id=a style='width:100px; height:10px'></div>\
           <div id=b style='width:100px; height:10px; order:-1'></div>\
           <div id=c style='width:100px; height:10px; order:-1'></div>\
         </div>\
         <div style='display:grid; grid-template-columns:50px 50px'>\
           <div id=g1 style='height:10px; order:1'></div><div id=g2 style='height:10px'></div>\
         </div>\
         <div style='display:flex; width:100px'>\
           <div id=over style='width:50px; height:10px'></div>\
           <div id=under style='width:50px; height:10px; margin-right:-50px; order:-1'></div>\
         </div>",
        "body { margin: 0 }",
    );
    // Equal `order` keeps document order.
    assert_eq!(doc.rect("b"), (0.0, 0.0, 100.0, 10.0));
    assert_eq!(doc.rect("c"), (100.0, 0.0, 100.0, 10.0));
    assert_eq!(doc.rect("a"), (200.0, 0.0, 100.0, 10.0));
    assert_eq!(doc.rect("g2").0, 0.0);
    assert_eq!(doc.rect("g1").0, 50.0);
    // Items paint in order-modified document order: `over` comes later, so it is on top.
    assert_eq!(doc.rect("under"), (0.0, 20.0, 50.0, 10.0));
    assert_eq!(doc.rect("over"), (0.0, 20.0, 50.0, 10.0));
    let top = doc
        .layout
        .hit_test(10.0, 25.0, (0.0, 0.0), false, |_| false);
    assert_eq!(top, vec![doc.id("over")]);
}

/// A page with each kind of box the layout builds, for the incremental layout tests.
const MIXED: &str = "\
<div id=page style='position:relative'>\
  <div id=row style='display:flex; gap:4px'>\
    <div id=a style='width:40px; height:10px'></div><div id=b style='flex:1'>b text</div>\
  </div>\
  <div style='display:grid; grid-template-columns:1fr 2fr'><div id=g1>one</div><div>two</div></div>\
  <p id=para>Some <span id=s>inline <b>bold</b> text</span> and <span style='display:inline-block; width:30px; height:5px'></span> more.</p>\
  <div id=abs style='position:absolute; right:0; top:0; width:20px; height:20px'></div>\
  <div id=deep><div><div id=leaf style='height:7px'></div></div></div>\
  <div id=floats><div class=float></div><div id=beside>beside the float</div></div>\
  <table><tr><td id=cell>c</td><td colspan=2>d</td></tr></table>\
  <input id=field value=x><div id=sticky style='position:sticky; top:0'>s</div>\
  <div id=fixed style='position:fixed; bottom:0; left:0; width:10px; height:10px'></div>\
</div>\
<div id=tail>tail</div>";

impl Doc {
    /// Flushes and lays out at a new style version; debug builds check the incremental
    /// layout against a full one.
    fn relayout(&mut self, version: f64) {
        self.styles.flush(&mut self.store, version);
        self.layout
            .update(&self.store, &self.styles, version, (800, 600));
    }
}

#[test]
fn incremental_layout_matches_a_full_one_across_mutations() {
    let mut doc = layout(
        MIXED,
        "body { margin: 0 } .big { height: 50px } .float { float: left; width: 50px; height: 30px }",
    );
    assert!(doc.layout.verify, "tests check incremental layouts");
    let leaf = doc.id("leaf");
    let mut version = 1.0;
    let mut step = |doc: &mut Doc, f: &dyn Fn(&mut Doc)| {
        f(doc);
        version += 1.0;
        doc.relayout(version);
    };
    let reused = doc.layout.stats.reused_boxes;
    step(&mut doc, &|d| {
        d.store.set_attribute(leaf, "style", "height: 9px").unwrap();
    });
    assert!(
        doc.layout.stats.reused_boxes > reused,
        "unchanged subtrees are reused"
    );
    assert_eq!(doc.rect("leaf").3, 9.0);
    for (id, value) in [
        ("a", "width: 60px; height: 10px"),
        ("b", "flex: 2"),
        ("g1", "padding: 3px"),
        (
            "abs",
            "position:absolute; left:5px; top:5px; width:20px; height:20px",
        ),
        ("beside", "height: 40px"),
        ("cell", "width: 90px"),
        ("sticky", "position:sticky; top:4px"),
        (
            "fixed",
            "position:fixed; top:0; left:0; width:12px; height:12px",
        ),
    ] {
        let id = doc.id(id);
        step(&mut doc, &|d| {
            d.store.set_attribute(id, "style", value).unwrap()
        });
    }
    let s = doc.id("s");
    step(&mut doc, &|d| {
        d.store.set_attribute(s, "class", "big").unwrap()
    });
    step(&mut doc, &|d| {
        d.store.set_attribute(s, "style", "display:block").unwrap()
    });
    let para = doc.id("para");
    step(&mut doc, &|d| {
        let t = d.store.create_text("appended words");
        d.store.append_child(para, t).unwrap();
    });
    let deep = doc.id("deep");
    step(&mut doc, &|d| {
        let e = d.store.create_element("div");
        d.store.set_attribute(e, "style", "height: 3px").unwrap();
        d.store.append_child(deep, e).unwrap();
    });
    let floats = doc.id("floats");
    step(&mut doc, &|d| {
        let e = d.store.create_element("div");
        d.store
            .set_attribute(e, "style", "float:right; width:20px; height:20px")
            .unwrap();
        d.store.append_child(floats, e).unwrap();
    });
    let row = doc.id("row");
    let a = doc.id("a");
    step(&mut doc, &|d| {
        d.store.remove_child(row, a).unwrap();
    });
    let page = doc.id("page");
    step(&mut doc, &|d| {
        d.store.append_child(page, a).unwrap();
    });
    let field = doc.id("field");
    step(&mut doc, &|d| {
        d.store.set_attribute(field, "size", "40").unwrap()
    });
    let abs = doc.id("abs");
    step(&mut doc, &|d| {
        d.store.remove_child(page, abs).unwrap();
        d.store.append_child(deep, abs).unwrap();
    });
    step(&mut doc, &|d| {
        d.store
            .set_attribute(deep, "style", "position:relative")
            .unwrap()
    });
    let tail = doc.id("tail");
    step(&mut doc, &|d| {
        d.store
            .set_attribute(tail, "style", "display:none")
            .unwrap()
    });
    step(&mut doc, &|d| {
        d.store.set_attribute(tail, "style", "").unwrap()
    });
}

/// The build moves the boxes of unchanged subtrees from the previous tree. Each step
/// changes something the build reads; debug builds compare the box tree and its layout
/// with a full build's after each one.
#[test]
fn moved_box_runs_match_a_full_build() {
    let items: String = (0..20)
        .map(|i| format!("<div class=item id=i{i}>item <b>{i}</b></div>"))
        .collect();
    let html = format!(
        "<div id=list>{items}</div>\
         <p id=para>Some <span id=s>inline <b>bold</b> text</span> and \
         <span id=ib style='display:inline-block; width:30px; height:5px'>x</span> more.</p>\
         <div id=mixed>text before<div id=blk>block</div>text after</div>\
         <div id=host><span id=light slot=a>light</span><span id=other>other</span></div>\
         <div id=pseudo class=p>pseudo</div>\
         <div id=edit><div id=inner contenteditable></div></div>\
         <div id=abspar style='position:relative'><div id=wrap><div id=abs \
         style='position:absolute; top:0; width:5px; height:5px'></div>wrapped</div></div>\
         <div id=floats><div style='float:left; width:20px; height:20px'></div><div id=beside>beside</div></div>\
         <div id=tail>tail</div>"
    );
    let mut doc = layout(
        &html,
        "body { margin: 0 } .p::before { content: 'x' } .q::before { content: 'longer'; display: block }",
    );
    // A shadow tree with two slots.
    let host = doc.id("host");
    let root = doc.store.create_document_fragment();
    doc.store.attach_shadow_root(host, root).unwrap();
    let wrapper = doc.store.create_element("div");
    doc.store
        .set_attribute(wrapper, "style", "display: flex")
        .unwrap();
    doc.store.append_child(root, wrapper).unwrap();
    let named = doc.store.create_element("slot");
    doc.store.set_attribute(named, "name", "a").unwrap();
    doc.store.append_child(wrapper, named).unwrap();
    let default_slot = doc.store.create_element("slot");
    doc.store.append_child(wrapper, default_slot).unwrap();
    let mut version = 1.0;
    let mut step = |doc: &mut Doc, what: &str, f: &dyn Fn(&mut Doc)| {
        f(doc);
        version += 1.0;
        let moved = doc.layout.stats.moved_boxes;
        doc.relayout(version);
        assert!(
            doc.layout.stats.moved_boxes > moved,
            "{what}: unchanged subtrees move"
        );
    };
    step(&mut doc, "attaching a shadow root", &|_| {});
    let i3 = doc.id("i3");
    step(&mut doc, "a style change", &|d| {
        d.store.set_attribute(i3, "style", "height: 30px").unwrap();
    });
    // After one item's change, everything but its subtree and ancestors moves.
    let moved = doc.layout.stats.moved_boxes;
    let built = doc.layout.boxes.len() as u64;
    step(&mut doc, "another style change", &|d| {
        d.store.set_attribute(i3, "style", "height: 31px").unwrap();
    });
    assert!(doc.layout.stats.moved_boxes - moved > built - 10);
    assert_eq!(doc.rect("i3").3, 31.0);
    let list = doc.id("list");
    let i0 = doc.id("i0");
    step(&mut doc, "an insertion before every item", &|d| {
        let e = d.store.create_element("div");
        d.store.set_attribute(e, "style", "height: 3px").unwrap();
        d.store.insert_before(list, e, Some(i0)).unwrap();
    });
    let i5 = doc.id("i5");
    step(&mut doc, "a removal", &|d| {
        d.store.remove_child(list, i5).unwrap();
    });
    step(&mut doc, "moving an element", &|d| {
        d.store.append_child(list, i0).unwrap();
    });
    let i7 = doc.id("i7");
    for display in ["none", "inline", "contents", "flex", ""] {
        step(&mut doc, display, &|d| {
            d.store
                .set_attribute(i7, "style", &format!("display: {display}"))
                .unwrap();
        });
    }
    // Anonymous boxes: the block among text makes two, which go when it turns inline.
    let blk = doc.id("blk");
    for display in ["inline", "inline-block", "block"] {
        step(&mut doc, "an inline/block switch", &|d| {
            d.store
                .set_attribute(blk, "style", &format!("display: {display}"))
                .unwrap();
        });
    }
    let s = doc.id("s");
    for display in ["block", "inline"] {
        step(&mut doc, "block-in-inline", &|d| {
            d.store
                .set_attribute(s, "style", &format!("display: {display}"))
                .unwrap();
        });
    }
    let pseudo = doc.id("pseudo");
    step(&mut doc, "a pseudo-element's style", &|d| {
        d.store.set_attribute(pseudo, "class", "p q").unwrap();
    });
    let para = doc.id("para");
    let text = doc.store.node(para).unwrap().first_child.unwrap();
    step(&mut doc, "a text change", &|d| {
        d.store
            .set_node_value(text, "Some much longer words that wrap ")
            .unwrap();
    });
    let light = doc.id("light");
    step(&mut doc, "a slot reassignment", &|d| {
        d.store.set_attribute(light, "slot", "b").unwrap();
    });
    step(&mut doc, "a slotted insertion", &|d| {
        let e = d.store.create_element("span");
        d.store.set_attribute(e, "slot", "a").unwrap();
        d.store.append_child(host, e).unwrap();
    });
    step(&mut doc, "a shadow tree change", &|d| {
        let e = d.store.create_element("b");
        d.store.insert_before(wrapper, e, Some(named)).unwrap();
    });
    step(&mut doc, "a slotted text node", &|d| {
        let t = d.store.create_text("host text");
        d.store.append_child(host, t).unwrap();
    });
    let host_text = doc.store.node(host).unwrap().last_child.unwrap();
    step(&mut doc, "a slotted text node's data", &|d| {
        d.store
            .set_node_value(host_text, "host text, longer now")
            .unwrap();
    });
    let other = doc.id("other");
    let other_text = doc.store.node(other).unwrap().first_child.unwrap();
    step(&mut doc, "slotted text", &|d| {
        d.store.set_node_value(other_text, "other, longer").unwrap();
    });
    // An editing host reads its parent's editability, which no style here tests.
    let edit = doc.id("edit");
    step(&mut doc, "an ancestor's contenteditable", &|d| {
        d.store.set_attribute(edit, "contenteditable", "").unwrap();
    });
    // The absolute box's containing block is outside the moved run of #wrap, whose
    // cached layout names the box as an out-of-flow candidate.
    let abspar = doc.id("abspar");
    let wrap = doc.id("wrap");
    step(
        &mut doc,
        "a sibling before a run with an out-of-flow box",
        &|d| {
            let e = d.store.create_element("div");
            d.store.set_attribute(e, "style", "height: 4px").unwrap();
            d.store.insert_before(abspar, e, Some(wrap)).unwrap();
        },
    );
    assert_eq!(doc.rect("abs").1, doc.rect("abspar").1);
    let beside = doc.id("beside");
    step(&mut doc, "a float's neighbour", &|d| {
        d.store
            .set_attribute(beside, "style", "height: 9px")
            .unwrap();
    });
}

#[test]
fn layout_generation_stays_while_no_box_changes() {
    // No floats, so boxes outside the changed one's path are reused.
    let mut doc = layout(MIXED, "body { margin: 0 } [data-x] { color: red }");
    let start = doc.layout.generation();
    let leaf = doc.id("leaf");
    // A change that restyles nothing layout reads keeps every box.
    doc.store.set_attribute(leaf, "aria-label", "x").unwrap();
    doc.relayout(2.0);
    assert_eq!(doc.layout.generation(), start);
    let reused = doc.layout.stats.reused_boxes;
    doc.store
        .set_attribute(leaf, "style", "height: 8px")
        .unwrap();
    doc.relayout(3.0);
    assert_eq!(doc.layout.generation(), start + 1);
    // All but the leaf and its ancestors.
    assert!(doc.layout.stats.reused_boxes - reused > doc.layout.boxes.len() as u64 - 8);
    // A new viewport lays everything out again.
    doc.layout.update(&doc.store, &doc.styles, 3.0, (700, 600));
    assert_eq!(doc.layout.generation(), start + 2);
}

#[test]
fn reused_inline_blocks_keep_their_baselines() {
    // A line of inline-blocks in a column flex item: the flex container measures the item,
    // whose line height comes from the inline-blocks' baselines. Reused measurements must
    // carry those baselines (Taffy's own cache keeps only sizes).
    let mut doc = layout(
        "<main id=main style='display:flex; flex-direction:column; gap:20px; padding:20px'>\
           <div id=line><button id=a>trigger</button> <button id=b>close</button></div>\
           <div style='padding:20px'>after</div>\
         </main>",
        "body { margin: 0 }",
    );
    let height = doc.rect("line").3;
    let body = doc.store.body();
    let b = doc.id("b");
    doc.store
        .set_attribute(body, "style", "user-select: none")
        .unwrap();
    doc.store.set_attribute(b, "style", "color: red").unwrap();
    doc.relayout(2.0);
    assert_eq!(doc.rect("line").3, height);
}

#[test]
fn button_centers_the_line_group_after_height_constraints() {
    let doc = layout(
        "<button id=a style='height:36px'><span id=label>opt-10, opt-30</span></button>\
         <button id=b style='min-height:50px'><span id=min>label</span></button>\
         <button id=c style='height:10px'><span id=overflow>label</span></button>\
         <button id=d style='height:60px'><span id=lines>one<br>two</span></button>\
         <button id=e style='height:50px;border:0;padding:2px 0 10px'><span id=pad>label</span></button>\
         <button id=f style='height:36.015625px'><span id=odd>label</span></button>\
         <button id=g style='height:50px'><span id=atom></span></button>",
        "button { display:block; width:160px } #atom { display:inline-block; width:8px; height:20px; vertical-align:top }",
    );
    let top = |label, button| doc.rect(label).1 - doc.rect(button).1;
    assert_eq!(top("label", "a"), 10.5);
    assert_eq!(top("min", "b"), 17.5);
    assert_eq!(top("overflow", "c"), 3.0);
    assert_eq!(top("lines", "d"), 15.0);
    assert_eq!(top("pad", "e"), 13.5);
    assert_eq!(top("odd", "f"), 10.5);
    assert_eq!(top("atom", "g"), 15.0);
}

#[test]
fn button_label_baseline_and_static_positions_move_with_the_line() {
    let mut doc = layout(
        "<button id=b><span id=label>A<i id=nested></i></span><i id=direct></i><i id=inset></i></button>\
         <button><span id=peer>x</span></button>",
        "#b { height:36px; width:160px; position:relative } #label { position:relative }\
         i { position:absolute } #inset { top:1px }",
    );
    let label = doc.id("label");
    let text = doc.store.node(label).unwrap().first_child.unwrap();
    let caret = doc
        .layout
        .caret_line(&doc.store, &doc.styles, text, 0, false)
        .unwrap();
    assert_eq!(caret.x, doc.rect("label").0);
    for height in [36.0, 50.0] {
        let button = doc.id("b");
        doc.store
            .set_attribute(button, "style", &format!("height:{height}px"))
            .unwrap();
        doc.relayout(height as f64);
        let top = doc.rect("label").1;
        assert_eq!(top, doc.rect("peer").1);
        assert_eq!(top, doc.rect("nested").1);
        assert_eq!(top, doc.rect("direct").1);
        assert_eq!(doc.rect("inset").1 - doc.rect("b").1, 3.0);
    }
}

/// An input button lays out its label (its value, or the default label of a submit or
/// reset button), as Chromium does: 13.33px Arial, 6px + 2px of padding and border.
#[test]
fn input_buttons_lay_out_their_label() {
    let doc = layout(
        "<!doctype html><input id=go type=submit value=Go><input id=submit type=submit>\
         <input id=empty type=button><input id=wide type=submit value=Go style='width:100px'>",
        "",
    );
    let (_, _, go, go_height) = doc.rect("go");
    let (_, _, submit, _) = doc.rect("submit");
    assert!((go - 33.78).abs() < 0.1, "{go}");
    assert_eq!(go_height, 21.0);
    assert!((submit - 57.48).abs() < 0.1, "{submit}");
    assert_eq!(doc.rect("empty").2, 16.0);
    assert_eq!(doc.rect("wide").2, 100.0);
}

/// Chromium 158's sizes for the controls its html.css or layout code sizes (A17).
#[test]
fn form_controls_have_chromium_sizes() {
    let doc = layout(
        "<!doctype html><input id=file type=file><input id=big type=file style='font-size:20px'>\
         <input id=color type=color><progress id=progress></progress><meter id=meter></meter>\
         <select id=menu><option>Beta longer</option></select>\
         <select id=menu20 style='font-size:20px'><option>Beta longer</option></select>\
         <select id=list multiple><option>a</option></select>\
         <select id=list3 size=3><option>Beta longer</option></select>",
        "",
    );
    let size = |id: &str| {
        let (_, _, w, h) = doc.rect(id);
        (w, h)
    };
    assert_eq!(size("file"), (253.0, 21.0));
    assert_eq!(size("big"), (379.0, 29.0));
    assert_eq!(size("color"), (50.0, 27.0));
    let (w, h) = size("progress");
    assert!(
        (w - 160.0).abs() < 0.01 && (h - 16.0).abs() < 0.01,
        "{w}x{h}"
    );
    let (w, h) = size("meter");
    assert!(
        (w - 80.0).abs() < 0.01 && (h - 16.0).abs() < 0.01,
        "{w}x{h}"
    );
    assert_eq!(size("menu"), (91.0, 19.0));
    assert_eq!(size("menu20"), (125.0, 26.0));
    let (w, h) = size("list");
    assert!((w - 13.42).abs() < 0.05 && h == 70.0, "{w}x{h}");
    let (w, h) = size("list3");
    assert!((w - 74.17).abs() < 0.05 && h == 53.0, "{w}x{h}");
}

/// Chromium 158 gives each option and optgroup of a list box a row box, at the font's
/// 1.2em plus 1px of padding, and none to a drop-down select's options.
#[test]
fn list_box_options_are_rows() {
    let doc = layout(
        "<!doctype html><select id=list size=2>\
         <optgroup id=group label=Fruits><option id=apple>Apple</option></optgroup>\
         <option id=empty></option><option id=hidden hidden>Hidden</option>\
         <option id=last>Fig <b id=bold>b</b></option></select>\
         <select id=menu><option id=item>Apple</option></select>",
        "body { margin: 8px }",
    );
    let width = doc.rect("list").2 - 2.0;
    assert!((width - 56.09).abs() < 0.05, "{width}");
    assert_eq!(doc.rect("group"), (9.0, 9.0, width, 34.0));
    assert_eq!(doc.rect("apple"), (9.0, 26.0, width, 17.0));
    assert_eq!(doc.rect("empty"), (9.0, 43.0, width, 17.0));
    assert_eq!(doc.rect("last"), (9.0, 60.0, width, 17.0));
    // Chromium lays out an option's label, not its child nodes.
    for id in ["hidden", "bold", "item"] {
        assert!(doc.layout.geometry(doc.id(id)).is_none(), "{id}");
    }
    // A bold optgroup label wider than the options widens the list box; without
    // optgroups, nothing is indented.
    let doc2 = layout(
        "<!doctype html><select id=long size=3><optgroup label='A very long group label'>\
         <option>x</option></optgroup></select><select id=plain size=3><option>a</option></select>",
        "",
    );
    let (_, _, long, _) = doc2.rect("long");
    assert!((long - 153.63).abs() < 0.6, "{long}");
    let (_, _, plain, _) = doc2.rect("plain");
    assert!((plain - 13.42).abs() < 0.05, "{plain}");
    let top = |doc: &Doc, y| doc.layout.hit_test(12.0, y, (0.0, 0.0), false, |_| false);
    assert_eq!(top(&doc, 20.0), vec![doc.id("group")]);
    assert_eq!(top(&doc, 30.0), vec![doc.id("apple")]);
    // The rows scroll inside the select's 34px content box.
    let mut doc = doc;
    doc.layout.set_scroll(doc.id("list"), 0.0, 30.0);
    doc.relayout(1.0);
    let empty = doc.layout.geometry(doc.id("empty")).unwrap();
    assert_eq!(empty.transformed.top, 13.0);
    assert_eq!(top(&doc, 20.0), vec![doc.id("empty")]);
    assert_eq!(top(&doc, 40.0), vec![doc.id("last")]);
}

#[test]
fn hit_testing_honours_clip_path_shapes() {
    let doc = layout(
        "<div id=under style='position:absolute; left:0; top:0; width:400px; height:400px'></div>\
         <div id=circle style='position:absolute; left:0; top:0; width:100px; height:100px; clip-path:circle(50px)'></div>\
         <div id=inset style='position:absolute; left:100px; top:0; width:100px; height:100px; clip-path:inset(10px 20px round 30px)'></div>\
         <div id=ellipse style='position:absolute; left:200px; top:0; width:100px; height:50px; clip-path:ellipse(closest-side farthest-side at 50% 50%)'></div>\
         <div id=content style='position:absolute; left:300px; top:0; width:80px; height:80px; padding:10px; clip-path:content-box'></div>\
         <div id=path style='position:absolute; left:0; top:100px; width:100px; height:100px; clip-path:path(\"M0 0 L100 0 L0 100 Z\")'></div>\
         <div id=evenodd style='position:absolute; left:100px; top:100px; width:100px; height:100px; \
           clip-path:polygon(evenodd, 0 0, 100% 0, 100% 100%, 0 100%, 0 0, 25% 25%, 75% 25%, 75% 75%, 25% 75%, 25% 25%)'></div>\
         <div id=url style='position:absolute; left:200px; top:100px; width:100px; height:100px; clip-path:url(#missing)'></div>",
        "body { margin: 0 }",
    );
    let top = |x, y| doc.layout.hit_test(x, y, (0.0, 0.0), false, |_| false)[0];
    let (under, circle) = (doc.id("under"), doc.id("circle"));
    assert_eq!(top(50.0, 50.0), circle);
    assert_eq!(top(5.0, 5.0), under, "outside the circle");
    let inset = doc.id("inset");
    assert_eq!(top(150.0, 50.0), inset);
    assert_eq!(top(105.0, 50.0), under, "inside the left inset");
    assert_eq!(top(122.0, 12.0), under, "outside the rounded corner");
    let ellipse = doc.id("ellipse");
    assert_eq!(top(250.0, 25.0), ellipse);
    assert_eq!(top(202.0, 2.0), under);
    let content = doc.id("content");
    assert_eq!(top(350.0, 50.0), content);
    assert_eq!(top(305.0, 50.0), under, "padding is outside content-box");
    let path = doc.id("path");
    assert_eq!(top(10.0, 110.0), path);
    assert_eq!(top(90.0, 190.0), under, "below the diagonal");
    let evenodd = doc.id("evenodd");
    assert_eq!(top(110.0, 110.0), evenodd);
    assert_eq!(top(150.0, 150.0), under, "evenodd hole");
    // url() references aren't supported: they don't clip.
    assert_eq!(top(250.0, 150.0), doc.id("url"));
}

#[test]
fn hit_testing_clip_path_clips_descendants_and_follows_transforms() {
    // Base UI's InternalBackdrop: a full-page cover with a nonzero polygon cutout.
    let doc = layout(
        "<button id=trigger style='position:absolute; left:100px; top:100px; width:50px; height:20px'></button>\
         <div id=backdrop style='position:fixed; inset:0; \
           clip-path:polygon(0% 0%, 100% 0%, 100% 100%, 0% 100%, 0% 0%, 100px 100px, 100px 120px, 150px 120px, 150px 100px, 100px 100px)'></div>\
         <div id=parent style='position:absolute; left:0; top:300px; width:100px; height:100px; clip-path:inset(0 50px 0 0)'>\
           <div id=child style='position:absolute; left:0; top:0; width:100px; height:100px'></div></div>\
         <div id=moved style='position:absolute; left:200px; top:300px; width:100px; height:100px; \
           transform:translateX(100px); clip-path:inset(0 50px 0 0)'></div>",
        "body { margin: 0 }",
    );
    let top = |x, y| doc.layout.hit_test(x, y, (0.0, 0.0), false, |_| false)[0];
    assert_eq!(top(125.0, 110.0), doc.id("trigger"));
    assert_eq!(top(90.0, 110.0), doc.id("backdrop"));
    // The page scrolled by 50px: the fixed backdrop and its cutout stay put, the
    // trigger moves up out of the cutout.
    let scrolled = |x, y| doc.layout.hit_test(x, y, (0.0, 50.0), false, |_| false);
    assert_eq!(scrolled(125.0, 60.0), vec![doc.id("backdrop")]);
    assert!(!scrolled(125.0, 110.0).contains(&doc.id("backdrop")));
    assert_eq!(top(25.0, 350.0), doc.id("child"));
    assert_ne!(top(75.0, 350.0), doc.id("child"), "clipped by the parent");
    assert_eq!(top(325.0, 350.0), doc.id("moved"));
    assert_ne!(
        top(375.0, 350.0),
        doc.id("moved"),
        "clip follows the transform"
    );
}

#[test]
fn clip_path_creates_a_stacking_context() {
    // Without a stacking context, #inner (z-index 2) would paint above #over (z-index 1).
    let doc = layout(
        "<div id=outer style='position:relative; width:100px; height:100px; clip-path:inset(0)'>\
           <div id=inner style='position:absolute; inset:0; z-index:2'></div></div>\
         <div id=over style='position:absolute; left:0; top:0; width:100px; height:100px; z-index:1'></div>",
        "body { margin: 0 }",
    );
    let top = doc
        .layout
        .hit_test(50.0, 50.0, (0.0, 0.0), false, |_| false);
    assert_eq!(top, vec![doc.id("over")]);
}

/// CSS 2.1 Appendix E: a positioned box with `z-index: auto` paints as if it created a
/// stacking context, but its positioned descendants stay in the enclosing one. Results
/// match Chromium 158 (t253 probes stack-zauto-parent and hit-dropdown-pattern).
#[test]
fn positioned_boxes_without_z_index_leave_their_layers_to_the_enclosing_context() {
    let doc = layout(
        "<div style='position:relative'><div style='position:relative'>\
           <div id=a style='position:absolute; z-index:10; left:0; top:0; width:100px; height:100px'></div>\
         </div></div>\
         <div id=b style='position:absolute; z-index:5; left:0; top:0; width:100px; height:100px'></div>",
        "body { margin: 0 }",
    );
    let top = |x, y| doc.layout.hit_test(x, y, (0.0, 0.0), false, |_| false)[0];
    assert_eq!(top(50.0, 50.0), doc.id("a"));
    let doc = layout(
        "<div style='position:relative; height:30px'>\
           <button id=trigger>Open</button>\
           <ul id=menu style='position:absolute; z-index:1000; top:30px; left:0; width:200px; height:200px; margin:0; padding:0; list-style:none'>\
             <li id=item style='height:30px'>Item</li></ul></div>\
         <div style='position:relative; z-index:1; height:300px'><button id=other>Other</button></div>",
        "body { margin: 0 }",
    );
    let top = |x, y| doc.layout.hit_test(x, y, (0.0, 0.0), false, |_| false)[0];
    assert_eq!(top(20.0, 40.0), doc.id("item"));
    assert_eq!(top(20.0, 10.0), doc.id("trigger"));
    // Two positioned siblings with `z-index: auto` paint in tree order, each with its
    // in-flow content: the later one's child is above the earlier one.
    let doc = layout(
        "<div id=p1 style='position:relative; width:100px; height:100px'><div id=c1 style='height:100px'></div></div>\
         <div id=p2 style='position:relative; width:100px; height:100px; margin-top:-50px'><div id=c2 style='height:100px'></div></div>",
        "body { margin: 0 }",
    );
    let top = |x, y| doc.layout.hit_test(x, y, (0.0, 0.0), false, |_| false)[0];
    assert_eq!(top(50.0, 25.0), doc.id("c1"));
    assert_eq!(top(50.0, 75.0), doc.id("c2"));
}

/// The stacking-context triggers besides `z-index`, `opacity`, `transform` and
/// `clip-path`: inside each, #inner (z-index 10) stays below #over (z-index 5).
#[test]
fn stacking_context_triggers_contain_their_layers() {
    for trigger in [
        "will-change:transform",
        "will-change:opacity",
        "translate:0px",
        "rotate:0deg",
        "scale:1",
        "isolation:isolate",
        "filter:blur(0)",
        "backdrop-filter:blur(0)",
        "mix-blend-mode:multiply",
        "contain:paint",
        "contain:layout",
        "perspective:100px",
        "position:fixed; inset:0",
        "position:sticky",
    ] {
        let doc = layout(
            &format!(
                "<div style='{trigger}'>\
                   <div id=inner style='position:absolute; z-index:10; left:0; top:0; width:100px; height:100px'></div></div>\
                 <div id=over style='position:absolute; z-index:5; left:0; top:0; width:100px; height:100px'></div>"
            ),
            "body { margin: 0 }",
        );
        let top = doc
            .layout
            .hit_test(50.0, 50.0, (0.0, 0.0), false, |_| false);
        assert_eq!(top, vec![doc.id("over")], "{trigger}");
    }
    // A negative z-index child of an isolated box paints above the box's background.
    let doc = layout(
        "<div id=card style='isolation:isolate; width:100px; height:100px'>\
           <div id=bg style='position:absolute; z-index:-1; left:0; top:0; width:100px; height:100px'></div></div>",
        "body { margin: 0 }",
    );
    let top = doc
        .layout
        .hit_test(50.0, 50.0, (0.0, 0.0), false, |_| false);
    assert_eq!(top, vec![doc.id("bg")]);
}

/// Floats paint above in-flow blocks, and inline content above both, whatever the tree
/// order (CSS 2.1 Appendix E, steps 4, 5 and 7).
#[test]
fn floats_paint_above_blocks_and_inline_content_above_floats() {
    let doc = layout(
        "<div id=f style='float:left; width:100px; height:100px'></div>\
         <div id=blk style='width:200px; height:100px'></div>\
         <div id=a style='height:40px'><span id=s>text</span></div>\
         <div id=cover style='height:40px; margin-top:-40px'></div>",
        "body { margin: 0; font: 16px/20px Arial }",
    );
    let top = |x, y| doc.layout.hit_test(x, y, (0.0, 0.0), false, |_| false)[0];
    assert_eq!(top(50.0, 50.0), doc.id("f"));
    assert_eq!(top(150.0, 50.0), doc.id("blk"));
    // A later block's background doesn't cover an earlier block's span.
    assert_eq!(top(5.0, 110.0), doc.id("s"));
    assert_eq!(top(300.0, 110.0), doc.id("cover"));
}

/// A transformed box is hit inside its quad, a rounded one inside its rounded border,
/// and `overflow-x: clip` with `overflow-y: visible` clips the x axis only (t253 probes
/// hit-rotated, hit-border-radius, hit-overflow-clip-x).
#[test]
fn hit_testing_follows_rotated_rounded_and_one_axis_clipped_boxes() {
    let doc = layout(
        "<div id=r style='position:absolute; left:100px; top:100px; width:100px; height:100px; transform:rotate(45deg)'></div>\
         <div id=round style='position:absolute; left:300px; top:0; width:100px; height:100px; border-radius:50%'></div>\
         <div id=c style='position:absolute; left:500px; top:0; width:50px; height:50px; overflow-x:clip'>\
           <div id=k style='width:100px; height:100px'></div></div>\
         <div id=line style='position:absolute; left:0; top:300px'><span id=s style='display:inline-block; rotate:90deg; width:100px; height:10px'></span></div>",
        "body { margin: 0; height: 600px }",
    );
    let body = doc.store.body();
    let top = |x, y| doc.layout.hit_test(x, y, (0.0, 0.0), false, |_| false)[0];
    // Inside the rotated square's bounding box but outside the square.
    assert_eq!(top(85.0, 85.0), body);
    assert_eq!(top(150.0, 150.0), doc.id("r"));
    assert_eq!(top(150.0, 85.0), doc.id("r"));
    assert_eq!(top(303.0, 3.0), body);
    assert_eq!(top(350.0, 50.0), doc.id("round"));
    assert_eq!(top(398.0, 50.0), doc.id("round"));
    assert_eq!(top(525.0, 75.0), doc.id("k"));
    assert_eq!(top(575.0, 25.0), body);
    // The rotated inline-block is hit along its rotated quad, above its line.
    assert_eq!(top(50.0, 260.0), doc.id("s"));
    assert_eq!(top(5.0, 300.0), doc.id("line"));
}

/// Boxes in a fixed subtree, nested ones and spans included, stay put when the document
/// scrolls, for hit tests and geometry.
#[test]
fn fixed_subtrees_ignore_the_document_scroll() {
    let doc = layout(
        "<div id=fixed style='position:fixed; left:0; top:0; width:100px; height:100px'>\
           <div id=inner style='height:50px'><span id=s>x</span></div></div>\
         <div id=flow style='height:2000px'><div id=deep style='height:20px'></div></div>",
        "body { margin: 0; font: 16px/20px Arial }",
    );
    let top = |x, y| doc.layout.hit_test(x, y, (0.0, 500.0), false, |_| false)[0];
    assert_eq!(top(2.0, 5.0), doc.id("s"));
    assert_eq!(top(90.0, 40.0), doc.id("inner"));
    assert_eq!(top(200.0, 10.0), doc.id("flow"));
    for (id, fixed) in [
        ("fixed", true),
        ("inner", true),
        ("s", true),
        ("flow", false),
        ("deep", false),
    ] {
        assert_eq!(
            doc.layout.geometry(doc.id(id)).unwrap().position_fixed,
            fixed,
            "{id}"
        );
    }
}

/// getComputedStyle's insets are in the element's own CSS px (Chromium's
/// `ZoomAdjustedPixelValue`): a fixed length reports what was specified, and percentages
/// truncate to layout units in zoomed px before unzooming. Values from Chromium 158.
#[test]
fn insets_unzoom_and_keep_fixed_lengths() {
    let doc = layout(
        "<div id=f style='position:fixed; left:10.3px; top:7.77px; width:20px; height:20px'></div>\
         <div style='zoom:1.25'>\
           <div id=zf style='position:fixed; left:10.3px; top:7.77px; width:20px; height:20px'></div>\
           <div style='position:relative; width:1001px; height:333px'>\
             <div id=zp style='position:absolute; left:33.3%; width:20px; height:20px'></div></div>\
           <div style='width:301px'><div id=zr style='position:relative; right:13%; height:20px'></div></div>\
         </div>",
        "",
    );
    let insets = |id: &str| doc.layout.insets(doc.id(id)).unwrap();
    let near = |a: f32, b: f32| (a - b).abs() < 1e-4;
    for id in ["f", "zf"] {
        let [left, _, top, _] = insets(id);
        assert!(near(left, 10.3) && near(top, 7.77), "{id}: {left} {top}");
    }
    let [left, right, top, bottom] = insets("zp");
    assert_eq!((left, top), (333.325, 0.0));
    assert!(
        (right - 647.675).abs() < 1e-3 && (bottom - 313.0).abs() < 1e-3,
        "{right} {bottom}"
    );
    let [left, right, ..] = insets("zr");
    assert!(
        (left + 39.13).abs() < 1e-4 && right == 39.125,
        "{left} {right}"
    );
}

/// Geometry is in zoomed px and carries the effective zoom, which the CSSOM getters
/// (`currentCSSZoom`, clientWidth, ...) divide by.
#[test]
fn geometry_reports_effective_zoom() {
    let doc = layout(
        "<div id=z style='zoom:1.25'><div id=n style='zoom:2; width:10px; height:10px'></div>\
           <span id=s>x</span></div><div id=o style='width:10px; height:10px'></div>",
        "body { margin: 0 }",
    );
    let geometry = |id: &str| doc.layout.geometry(doc.id(id)).unwrap();
    assert_eq!(geometry("z").zoom, 1.25);
    assert_eq!(geometry("s").zoom, 1.25);
    let n = geometry("n");
    assert_eq!((n.zoom, n.width, n.height), (2.5, 25.0, 25.0));
    assert_eq!(geometry("o").zoom, 1.0);
}

/// A replaced element with `width` and `height` attributes keeps their ratio when CSS sets
/// one dimension or constrains it (Tailwind's preflight: `max-width: 100%; height: auto`).
/// Sizes from Chromium 158.
#[test]
fn replaced_elements_keep_their_ratio_under_css_sizes() {
    let doc = layout(
        "<div style='width:300px'><img id=a width=600 height=400>\
           <canvas id=c width=600 height=300></canvas><img id=s width=100 height=50>\
           <video id=v width=600 height=300></video></div>\
         <div style='width:100px'><img id=w width=200 height=100 class=free style='width:100px'>\
           <img id=mh width=200 height=100 class=free style='width:100px;max-height:20px'>\
           <img id=h width=200 height=100 class=free style='height:40px;width:auto'>\
           <img id=mn width=200 height=100 class=free style='max-width:100px;min-height:80px'>\
           <img id=bb width=200 height=100 class=free style='box-sizing:border-box;padding:10px;width:100px'>\
           <canvas id=cw width=600 height=300 style='width:100%;height:auto'></canvas></div>\
         <div style='display:grid;grid-template-columns:120px'><img id=g width=200 height=100 class=free style='max-width:100%'></div>",
        "body { margin: 0 } div > :is(img, canvas, video) { display: block } \
         .free { height: auto } \
         div:first-child > * { max-width: 100%; height: auto }",
    );
    assert_eq!(doc.rect("a"), (0.0, 0.0, 300.0, 200.0));
    assert_eq!(doc.rect("c"), (0.0, 200.0, 300.0, 150.0));
    assert_eq!(doc.rect("s"), (0.0, 350.0, 100.0, 50.0));
    assert_eq!(doc.rect("v").2..doc.rect("v").3, 300.0..150.0);
    let size = |id| {
        let (_, _, w, h) = doc.rect(id);
        (w, h)
    };
    assert_eq!(size("w"), (100.0, 50.0));
    assert_eq!(size("mh"), (100.0, 20.0));
    assert_eq!(size("h"), (80.0, 40.0));
    assert_eq!(size("mn"), (100.0, 80.0));
    assert_eq!(size("bb"), (100.0, 60.0));
    assert_eq!(size("cw"), (100.0, 50.0));
    assert_eq!(size("g"), (120.0, 60.0));
}

/// Taffy's flex layout would take a ratio-transferred height as definite: an image that
/// flex shrinks or grows keeps its ratio at its flexed width (Chromium 158).
#[test]
fn flexed_images_keep_their_ratio() {
    let doc = layout(
        "<div style='display:flex;width:300px;align-items:flex-start'>\
           <img id=s width=400 height=100 style='flex:1;min-width:0;height:auto'></div>\
         <div style='display:flex;width:300px;align-items:flex-start'>\
           <img id=g width=100 height=50 style='flex:1;height:auto'></div>",
        "body { margin: 0 }",
    );
    assert_eq!(doc.rect("s"), (0.0, 0.0, 300.0, 75.0));
    assert_eq!(doc.rect("g"), (0.0, 75.0, 300.0, 150.0));
}

/// The width and height attributes hint `aspect-ratio: auto w / h` on images, videos,
/// image inputs and canvases (Chromium 158), and no longer map to a canvas's CSS size.
#[test]
fn dimension_attributes_hint_an_aspect_ratio() {
    let doc = layout(
        "<img id=i width=200 height=100><img id=z width=200 height=0>\
         <img id=p width=50% height=100><img id=o width=200>\
         <video id=v width=200 height=100></video><input id=b type=image width=200 height=100>\
         <canvas id=c width=200 height=100></canvas><iframe id=f width=200 height=100></iframe>",
        "",
    );
    let ratio = |id| {
        doc.styles
            .value(&doc.store, doc.id(id), "aspect-ratio")
            .unwrap()
    };
    assert_eq!(ratio("i"), "auto 200 / 100");
    assert_eq!(ratio("z"), "auto 200 / 0");
    assert_eq!(ratio("p"), "auto");
    assert_eq!(ratio("o"), "auto");
    assert_eq!(ratio("v"), "auto 200 / 100");
    assert_eq!(ratio("b"), "auto 200 / 100");
    assert_eq!(ratio("c"), "auto 200 / 100");
    assert_eq!(ratio("f"), "auto");
    // The canvas's specified width stays `auto`: its natural size gives it 200px.
    let width = doc.styles.value(&doc.store, doc.id("c"), "width").unwrap();
    assert_eq!(width, "auto");
    assert_eq!(doc.rect("c").2, 200.0);
}

/// A video, iframe or object with one dimension attribute takes the default object size's
/// other dimension, not one scaled by the 2:1 default ratio (Chromium 159).
#[test]
fn embedded_content_with_one_dimension_keeps_the_default_other() {
    let doc = layout(
        "<video id=v width=100></video><video id=w height=50></video>\
         <object id=o width=100></object><object id=p height=50></object>\
         <iframe id=f height=50></iframe>",
        "body { margin: 0 } :is(video, object, iframe) { display: block }",
    );
    assert_eq!(doc.rect("v"), (0.0, 0.0, 100.0, 150.0));
    assert_eq!(doc.rect("w"), (0.0, 150.0, 300.0, 50.0));
    assert_eq!(doc.rect("o"), (0.0, 200.0, 100.0, 150.0));
    assert_eq!(doc.rect("p"), (0.0, 350.0, 300.0, 50.0));
    // The UA sheet's 2px inset border.
    assert_eq!(doc.rect("f"), (0.0, 400.0, 304.0, 54.0));
}

/// A textarea scrolls, so in a line its baseline is its bottom margin edge (Chromium 158:
/// the line is 41px tall with 16px/20px Arial around it).
#[test]
fn a_textarea_aligns_its_bottom_edge_with_the_baseline() {
    let doc = layout(
        "<div id=d><textarea id=t></textarea></div><div id=e>x<input id=i style='overflow:hidden'></div>",
        "body { margin: 0; font: 16px/20px Arial }",
    );
    assert_eq!(doc.rect("t").1, 0.0);
    assert_eq!(doc.rect("d").3, 41.0);
    // A text input's baseline stays its text's, whatever its overflow.
    assert_eq!(doc.rect("e").3, 21.0);
}

/// Date and time inputs have Chromium 158's sizes, in the monospace font its UA sheet gives
/// them.
#[test]
fn date_and_time_inputs_have_chromium_sizes() {
    let doc = layout(
        "<input id=d type=date><input id=t type=time><input id=l type=datetime-local>\
         <input id=m type=month><input id=w type=week>\
         <input id=a type=date style='font:16px Arial;padding:0;border:0'>",
        "body { margin: 0 }",
    );
    let size = |id| {
        let (_, _, w, h) = doc.rect(id);
        (w, h)
    };
    assert_eq!(size("d"), (125.328125, 21.328125));
    assert_eq!(size("t").0, 103.984375);
    assert_eq!(size("l"), (211.328125, 21.328125));
    assert_eq!(size("m"), (155.328125, 21.328125));
    assert_eq!(size("w"), (147.328125, 21.328125));
    assert_eq!(size("a"), (133.0, 20.0));
    let family = doc
        .styles
        .value(&doc.store, doc.id("d"), "font-family")
        .unwrap();
    assert_eq!(family, "monospace");
}

/// A fieldset's rendered legend shrink-wraps and sits in the block-start border; the
/// content starts below the taller of the two (Chromium 158).
#[test]
fn a_rendered_legend_sits_in_the_fieldset_border() {
    let doc = layout(
        "<fieldset id=f style='border:2px solid;padding:10px;margin:0'>\
           <legend id=l style='padding:0 4px'>Legend text</legend>\
           <div id=k style='width:20px;height:20px'></div></fieldset>\
         <fieldset id=g style='border:30px solid;padding:5px;margin:0'>\
           <legend id=m>Lg</legend><div id=n style='height:10px'></div></fieldset>\
         <fieldset id=h style='margin:0'>\
           <legend id=c align=center style='margin:4px 6px;padding:3px'>Center</legend></fieldset>",
        "body { margin: 0; font: 16px/20px Arial }",
    );
    assert_eq!(doc.rect("f"), (0.0, 0.0, 800.0, 62.0));
    assert_eq!(doc.rect("l"), (12.0, 0.0, 91.625, 20.0));
    assert_eq!(doc.rect("k"), (12.0, 30.0, 20.0, 20.0));
    // A legend shorter than the border is centred on it.
    let (_, gy, _, gh) = doc.rect("g");
    assert_eq!(doc.rect("m").1, gy + 5.0);
    assert_eq!(doc.rect("n").1, gy + 35.0);
    assert_eq!(gh, 80.0);
    // Its block-start margin is ignored; `align` centres it.
    let (cx, cy, cw, _) = doc.rect("c");
    let (_, hy, _, _) = doc.rect("h");
    assert_eq!(cy, hy);
    assert_eq!(cx, 14.0 + 6.0 + (772.0 - 12.0 - cw) / 2.0);
}

/// A scroll container's scrollable overflow reaches its last child's end margins
/// (Chromium 158).
#[test]
fn scrollable_overflow_includes_end_margins() {
    let doc = layout(
        "<div id=a style='height:100px;overflow:auto'><p style='margin:16px 0;height:300px'></p></div>\
         <div id=b style='width:100px;height:100px;overflow:auto;padding:10px'>\
           <div style='width:300px;height:300px;margin:5px'></div></div>",
        "body { margin: 0 }",
    );
    let scroll = |id| {
        let g = doc.layout.geometry(doc.id(id)).unwrap();
        (g.scroll_width, g.scroll_height)
    };
    assert_eq!(scroll("a").1, 332.0);
    assert_eq!(scroll("b"), (330.0, 330.0));
}

/// The document's scrollable overflow includes a body whose `overflow` applies to the
/// viewport, transformed boxes and absolutely positioned boxes of the initial containing
/// block (Chromium 158).
#[test]
fn the_document_scroll_size_reaches_all_its_overflow() {
    let size = |css: &str, html: &str| layout(html, css).layout.document_scroll_size();
    assert_eq!(
        size(
            "html, body { margin: 0; height: 100% } body { overflow: hidden }",
            "<div style='height:2000px'></div>"
        ),
        (800.0, 2000.0)
    );
    assert_eq!(
        size(
            "body { margin: 0 }",
            "<div style='width:100px;height:100px;transform:translateY(2000px)'></div>"
        ),
        (800.0, 2100.0)
    );
    assert_eq!(
        size(
            "body { margin: 0 }",
            "<div style='position:absolute;top:5000px;width:10px;height:10px'></div>\
             <div style='position:fixed;top:9000px;width:10px;height:10px'></div>"
        ),
        (800.0, 5010.0)
    );
}

/// `overflow: clip` clips a transformed descendant's overflow on its clipped axes, so it
/// doesn't reach the document's or a scroller's scroll size (Chromium 158).
#[test]
fn overflow_clip_contains_transformed_overflow() {
    let size = |html: &str| {
        layout(html, "body { margin: 0 }")
            .layout
            .document_scroll_size()
    };
    assert_eq!(
        size(
            "<div style='overflow:clip;height:100px'>\
               <div style='height:10px;transform:translateY(5000px)'></div></div>"
        ),
        (800.0, 600.0)
    );
    // Only the clipped axis: the vertical overflow still reaches the document.
    assert_eq!(
        size(
            "<div style='overflow-x:clip;height:100px'>\
               <div style='height:10px;transform:translate(5000px,1000px)'></div></div>"
        ),
        (800.0, 1010.0)
    );
    let mut doc = layout(
        "<div id=sc style='width:100px;height:100px;overflow:auto'>\
           <div style='overflow:clip;height:50px'>\
             <div style='height:50px;transform:translateY(500px)'></div></div>\
           <div id=k style='height:120px'></div></div>",
        "body { margin: 0 }",
    );
    doc.layout.set_scroll(doc.id("sc"), 0.0, 400.0);
    doc.relayout(1.0);
    // The scroller's range is its 170px of content, not the clipped box's 550px.
    assert_eq!(
        doc.layout.geometry(doc.id("k")).unwrap().transformed.top,
        -20.0
    );
}

/// A scroll offset clamps again when the transformed overflow that allowed it goes away.
#[test]
fn scroll_offsets_clamp_when_transformed_overflow_shrinks() {
    let mut doc = layout(
        "<div id=sc style='width:100px;height:100px;overflow:auto'>\
           <div id=t style='width:50px;height:50px;transform:translateY(500px)'></div>\
           <div id=k style='height:120px'></div></div>",
        "body { margin: 0 }",
    );
    doc.layout.set_scroll(doc.id("sc"), 0.0, 400.0);
    doc.relayout(1.0);
    let top = |doc: &Doc, id| doc.layout.geometry(doc.id(id)).unwrap().transformed.top;
    assert_eq!(top(&doc, "k"), -350.0);
    let t = doc.id("t");
    doc.store
        .set_attribute(t, "style", "width:50px;height:50px")
        .unwrap();
    doc.relayout(2.0);
    // Chromium 158 clamps to the 70px the content still reaches past the scrollport.
    assert_eq!(top(&doc, "k"), -20.0);
}

/// A sticky table cell sticks within its table, not its row (Chromium 158).
#[test]
fn a_sticky_table_cell_sticks_within_its_table() {
    let rows: String = (0..20)
        .map(|i| format!("<tr><td style='padding:0;height:20px'>r{i}</td></tr>"))
        .collect();
    let mut doc = layout(
        &format!(
            "<div id=sc style='height:100px;overflow:auto'><table style='border-spacing:0'>\
             <thead><tr><th id=th style='position:sticky;top:0;padding:0;height:20px'>H</th></tr></thead>\
             <tbody>{rows}</tbody></table></div>"
        ),
        "body { margin: 0 }",
    );
    doc.layout.set_scroll(doc.id("sc"), 0.0, 150.0);
    doc.relayout(1.0);
    assert_eq!(
        doc.layout.geometry(doc.id("th")).unwrap().transformed.top,
        0.0
    );
}

/// A scroll offset write places only the scroller's descendants again; they end up where
/// placing every box puts them.
#[test]
fn a_scroll_write_places_the_scrollers_subtree_as_a_full_placing_does() {
    let mut doc = layout(
        "<div id=out style='height:300px;overflow:auto'>\
           <div id=sc style='height:100px;overflow:auto;position:relative'>\
             <div id=a style='height:50px'></div>\
             <div id=st style='position:sticky;top:0;height:10px'></div>\
             <div id=ab style='position:absolute;top:200px;width:10px;height:10px'></div>\
             <div id=tr style='transform:translateX(5px);height:400px'>\
               <div id=in style='height:200px;overflow:hidden'><div id=deep style='height:900px'></div></div>\
             </div>\
             <div id=fx style='position:fixed;top:0;width:5px;height:5px'></div>\
           </div><div id=after style='height:1000px'></div></div>",
        "body { margin: 0 }",
    );
    let ids = ["sc", "a", "st", "ab", "tr", "in", "deep", "fx", "after"];
    let snapshot = |doc: &Doc| {
        ids.iter()
            .map(|id| {
                let g = doc.layout.geometry(doc.id(id)).unwrap();
                (g.x, g.y, g.transformed.top, g.transformed.left)
            })
            .collect::<Vec<_>>()
    };
    for (id, x, y) in [
        ("sc", 0.0, 120.0),
        ("in", 0.0, 30.0),
        ("out", 0.0, 40.0),
        ("sc", 0.0, 7.0),
    ] {
        doc.layout.set_scroll(doc.id(id), x, y);
        doc.relayout(1.0);
        assert!(doc.layout.scrolled.is_empty() && !doc.layout.origins_dirty);
        let partial = snapshot(&doc);
        let hits = doc.layout.hit_test(3.0, 60.0, (0.0, 0.0), false, |_| false);
        doc.layout.origins_dirty = true;
        doc.relayout(1.0);
        assert_eq!(partial, snapshot(&doc), "after scrolling {id}");
        assert_eq!(
            hits,
            doc.layout.hit_test(3.0, 60.0, (0.0, 0.0), false, |_| false)
        );
    }
}

/// A stretched flex item's height isn't definite in a wrapping row or in a row without a
/// definite height (CSS Flexbox 1 §9.8), so it doesn't size a canvas through its ratio;
/// in a single-line row with a definite height it does (Chromium 158).
#[test]
fn stretched_flex_items_take_a_definite_height_only_from_a_definite_line() {
    let doc = layout(
        "<div style='display:grid;width:300px'><div style='display:flex;flex-wrap:wrap'>\
           <div id=w style='display:flex;width:100%'><canvas id=c width=300 height=150></canvas></div>\
           <div style='width:300px;height:178px'></div></div></div>\
         <div style='display:flex;width:500px'><canvas id=a width=300 height=150></canvas>\
           <div style='height:200px;width:10px'></div></div>\
         <div style='display:flex;height:100px;width:500px'><canvas id=d width=300 height=150></canvas></div>",
        "body { margin: 0 }",
    );
    let size = |id| {
        let (_, _, w, h) = doc.rect(id);
        (w, h)
    };
    assert_eq!(size("c"), (300.0, 150.0));
    assert_eq!(size("w"), (300.0, 150.0));
    assert_eq!(size("a"), (300.0, 200.0));
    assert_eq!(size("d"), (200.0, 100.0));
}

/// Scrolling places the scrolled subtree again without a layout; the placing states it adds
/// stay bounded, and the geometry stays that of a full placing.
#[test]
fn repeated_scrolls_keep_the_placing_states_bounded() {
    let mut doc = layout(
        "<div id=sc style='width:100px;height:100px;overflow:auto'>\
           <div id=inner style='height:50px;overflow:hidden'><div id=k style='height:20px'></div></div>\
           <div style='height:500px'></div></div>",
        "body { margin: 0 }",
    );
    let top = |doc: &Doc| doc.layout.geometry(doc.id("k")).unwrap().transformed.top;
    for i in 0..500 {
        let y = (i % 300) as f32;
        doc.layout.set_scroll(doc.id("sc"), 0.0, y);
        doc.relayout(1.0);
        assert_eq!(top(&doc), -y);
        assert!(
            doc.layout.states.len() <= doc.layout.placed_states + doc.layout.boxes.len() + 64 + 8
        );
    }
}

/// The bytes a box costs the layout engine: an `LBox` and its side arrays (origin, placing
/// state, node index). Printed for the record (`--nocapture`); the bounds catch growth.
#[test]
fn box_sizes() {
    use std::mem::size_of;
    let lbox = size_of::<super::LBox>();
    let rare = size_of::<super::Rare>();
    let side = size_of::<taffy::Point<f32>>() + size_of::<u32>() + size_of::<u32>();
    println!("LBox {lbox} B, Rare {rare} B, side arrays {side} B per box");
    // A span is a whole LBox (t253 M3 would make it smaller).
    println!("per span: {} B", lbox + side);
    assert!(lbox <= 368, "LBox grew to {lbox} B");
    assert!(side <= 16, "side arrays grew to {side} B per box");
}

/// A box measured once or twice reserves room for just those measurements (t253 M1: a
/// first push reserved four 144 B entries).
#[test]
fn cached_measurements_reserve_room_for_one_then_two() {
    let rows: String = (0..20)
        .map(|_| {
            "<div style='display:flex'><div style='flex:1'>a</div><div style='flex:1'></div></div>"
        })
        .collect();
    let doc = layout(&rows, "body { margin: 0 }");
    let mut measured = 0;
    for b in &doc.layout.boxes {
        let (len, room) = b.cache.measurement_room();
        if len > 0 {
            measured += 1;
        }
        // `reserve_exact` may round up, but not to the four a first push reserved.
        if len <= 2 {
            assert!(room <= 2, "{len} measurements, room for {room}");
        }
    }
    assert!(measured >= 40, "{measured} boxes measured");
}

/// A font-family list resolves to its first generic or known family, also when the family
/// names come from the memo.
#[test]
fn font_family_lists_resolve_to_their_first_known_face() {
    let face = |family: &str| {
        let doc = layout("<p id=p>x</p>", &format!("p {{ font-family: {family} }}"));
        let style = doc.styles.computed_values(&doc.store, doc.id("p")).unwrap();
        super::text::FontMetrics::from_style(&style).face
    };
    use super::text::Face;
    for _ in 0..2 {
        assert_eq!(face("-apple-system, BlinkMacSystemFont, serif"), Face::Sans);
        assert_eq!(face("NoSuchFont, 'Courier New', sans-serif"), Face::Mono);
        assert_eq!(face("NoSuchFont, Georgia"), Face::Serif);
        assert_eq!(face("NoSuchFont, monospace"), Face::Mono);
        assert_eq!(face("NoSuchFont"), Face::Serif);
    }
}

#[test]
fn caret_queries_rebuild_the_atoms_layout_built() {
    // Anonymous runs between blocks (and a blank one), display: contents, spans, <br>,
    // <wbr>, atomic and out-of-flow inlines, preserved newlines and flex items.
    let mut doc = layout(
        "<div>one <b>two</b><p>block</p>  <p>x</p>three<span style=display:contents>four \
         <i>five</i></span><br>six<wbr>seven<img style=width:10px><span \
         style=position:absolute>abs</span></div><pre>a\nb  c</pre><div \
         style=display:flex>item<span>span</span>tail</div><p>caf\u{e9} \u{1f600} x</p>",
        "",
    );
    let roots: Vec<u32> = (0..doc.layout.boxes.len() as u32)
        .filter(|&b| doc.layout.boxes[b as usize].inline.is_some())
        .collect();
    assert!(roots.len() >= 7, "{roots:?}");
    for root in roots {
        let (atoms, sources) =
            super::build::inline_sources(&mut doc.layout, &doc.store, &doc.styles, root)
                .unwrap_or_else(|| panic!("root {root} rebuilt"));
        let built = &doc.layout.boxes[root as usize]
            .inline
            .as_ref()
            .unwrap()
            .atoms;
        assert_eq!(atoms.len(), built.len());
        for (a, b) in atoms.iter().zip(built) {
            assert_eq!(
                (a.kind, a.width, a.joins, a.break_after, a.target),
                (b.kind, b.width, b.joins, b.break_after, b.target)
            );
        }
        // Text atoms map back to text in their nodes.
        for (atom, source) in atoms.iter().zip(&sources) {
            let Some(source) = source else {
                continue;
            };
            let crate::NodeKind::Text(text) = &doc.store.node(source.node).unwrap().kind else {
                panic!("a text node");
            };
            let units = text.encode_utf16().count() as u32;
            assert!(source.start < source.end && source.end <= units, "{atom:?}");
        }
    }
}

#[test]
fn line_moves_keep_the_caret_x() {
    let mut doc = layout(
        r#"<div id=d style="width: 100px; font: 16px/20px 'Courier New'">one two three four five</div>"#,
        "body { margin: 8px }",
    );
    let text = doc.store.node(doc.id("d")).unwrap().first_child.unwrap();
    // "one two " / "three four " / "five": the caret 2 characters into each line.
    let caret = doc
        .layout
        .caret_line(&doc.store, &doc.styles, text, 2, false)
        .unwrap();
    // In 1/64 px layout units.
    assert!(
        (caret.x - (8.0 + 2.0 * 9.6)).abs() < 1.0 / 64.0,
        "{}",
        caret.x
    );
    assert!(!caret.line_start);
    let mut at = 2;
    for expected in [10, 21] {
        let (moved, x) = doc
            .layout
            .line_move(&doc.store, &doc.styles, text, at, true, None, false)
            .unwrap();
        assert_eq!(moved, super::LineMove::To(text, expected));
        assert_eq!(x, caret.x);
        at = expected;
    }
    // Past the last line: the end of the caret's own line.
    let (moved, _) = doc
        .layout
        .line_move(&doc.store, &doc.styles, text, at, true, None, false)
        .unwrap();
    assert_eq!(moved, super::LineMove::Edge(Some((text, 23))));
    // A range's start before the space that ends a line is on the next line.
    let start = doc
        .layout
        .caret_line(&doc.store, &doc.styles, text, 7, true)
        .unwrap();
    assert!(start.line_start);
}

/// Range geometry and caret hit testing against Chromium 158 (16px Arial).
#[test]
fn text_rects_and_carets_follow_chromium_lines() {
    let mut doc = layout(
        "<p id=p style='width: 60px'>aaa bbb ccc</p>",
        "body { margin: 8px; font: 16px Arial } p { margin: 16px 0 }",
    );
    let text = doc.store.node(doc.id("p")).unwrap().first_child.unwrap();
    let mut rects = |start, end| {
        let (rects, fixed) = doc
            .layout
            .text_rects(&doc.store, &doc.styles, text, start, end)
            .unwrap();
        assert!(!fixed);
        rects
            .iter()
            .map(|r| (r.left, r.top, r.right - r.left, r.bottom - r.top))
            .collect::<Vec<_>>()
    };
    // "aaa bbb " / "ccc": the space at the wrap hangs and belongs to neither rect; the
    // left snaps down and the right up to a layout unit.
    assert_eq!(
        rects(0, 11),
        [(8.0, 16.0, 57.84375, 17.0), (8.0, 34.0, 24.0, 17.0)]
    );
    // The hanging space alone touches both lines' text: two zero-width rects.
    assert_eq!(
        rects(7, 8),
        [(65.828125, 16.0, 0.0, 17.0), (8.0, 34.0, 0.0, 17.0)]
    );
    assert_eq!(rects(8, 11), [(8.0, 34.0, 24.0, 17.0)]);
    // A caret before the hanging space stays on its line.
    assert_eq!(rects(7, 7), [(65.828125, 16.0, 0.0, 17.0)]);

    let mut caret = |x, y| {
        doc.layout
            .caret_from_point(&doc.store, &doc.styles, (x, y), (0.0, 0.0), false, |_| {
                false
            })
            .map(|(position, _)| position)
    };
    // Above the first line, its start; below the last, its end; else the nearest offset.
    assert_eq!(caret(50.0, 5.0), Some((text, 0)));
    assert_eq!(caret(30.0, 40.0), Some((text, 11)));
    assert_eq!(caret(30.0, 20.0), Some((text, 2)));
    assert_eq!(caret(31.0, 20.0), Some((text, 3)));
    assert_eq!(caret(50.0, 300.0), Some((text, 11)));
}

/// Chromium 158 sizes a select by the labels in its list of options: a drop-down measures
/// every option, a list box only the ones with a box, and options inside other elements
/// count as the select's own.
#[test]
fn select_widths_follow_the_list_of_options() {
    let long = "a much much longer option";
    let mut doc = layout(
        &format!(
            "<select id=short><option>ab</option></select>\
             <select id=long><option>ab</option><option>{long}</option></select>\
             <select id=none><option>ab</option><option style='display:none'>{long}</option></select>\
             <select id=wrapped><option>ab</option></select>\
             <select id=wrapped-none><option>ab</option></select>\
             <select id=list-short multiple><option>ab</option></select>\
             <select id=list-long multiple><option>ab</option><option id=long-option>{long}</option></select>\
             <select id=list-none multiple><option>ab</option><option style='display:none'>{long}</option></select>\
             <select id=list-label multiple><option label='{long}'>ab</option></select>\
             <select id=list-group-none multiple><option>ab</option>\
               <optgroup label='{long}' style='display:none'><option>{long}</option></optgroup></select>\
             <select id=list-wrapped multiple><option>ab</option></select>\
             <select id=list-contents multiple><option>ab</option></select>\
             <select id=list-wrapped-none multiple><option>ab</option></select>\
             <select id=spaces><option>&nbsp;&nbsp;&nbsp;Child</option></select>\
             <select id=no-spaces><option> Child </option></select>\
             <select id=group-spaces size=2><optgroup label='  Group    A  '></optgroup></select>\
             <select id=group size=2><optgroup label='Group A'></optgroup></select>"
        ),
        "body { margin: 0; font: 16px sans-serif }",
    );
    // The parser keeps a `<div>` out of a select; script can put one there.
    for (id, wrapper) in [
        ("wrapped", "display:block"),
        ("wrapped-none", "display:none"),
        ("list-wrapped", "display:block"),
        ("list-contents", "display:contents"),
        ("list-wrapped-none", "display:none"),
    ] {
        let select = doc.id(id);
        let div = doc.store.create_element("div");
        doc.store.set_attribute(div, "style", wrapper).unwrap();
        let option = doc.store.create_element("option");
        let text = doc.store.create_text(long);
        doc.store.append_child(option, text).unwrap();
        doc.store.append_child(div, option).unwrap();
        doc.store.append_child(select, div).unwrap();
    }
    doc.relayout(2.0);
    let width = |id| doc.rect(id).2;
    // Chromium: 37 and 183 wide drop-downs, 20.83 and 166.78 wide list boxes.
    assert!(width("long") > width("short") + 100.0);
    for id in ["none", "wrapped", "wrapped-none"] {
        assert_eq!(width(id), width("long"), "{id}");
    }
    for id in ["list-label", "list-wrapped", "list-contents"] {
        assert_eq!(width(id), width("list-long"), "{id}");
    }
    for id in ["list-none", "list-group-none", "list-wrapped-none"] {
        assert_eq!(width(id), width("list-short"), "{id}");
    }
    // Labels collapse ASCII white space only (Chromium: 75 and 53 wide).
    assert!(width("spaces") > width("no-spaces") + 10.0);
    assert_eq!(width("group-spaces"), width("group"));
    // An option that stops having a box no longer widens a list box.
    let long_option = doc.id("long-option");
    doc.store
        .set_attribute(long_option, "style", "display:none")
        .unwrap();
    doc.relayout(3.0);
    assert_eq!(doc.rect("list-long").2, doc.rect("list-short").2);
}

/// Attributes layout reads itself re-lay out at the same style version, as the runtime
/// keeps it for attributes no selector reads (an optgroup's or option's `label`).
#[test]
fn relayout_follows_the_attributes_layout_reads() {
    let html = |placeholder: &str, label: &str, multiple: &str| {
        format!(
            "<input id=field placeholder='{placeholder}' style='field-sizing:content'>\
             <select id=list size=3><optgroup id=group label='{label}'><option id=option label='{label}'>a</option></optgroup></select>\
             <select id=menu {multiple}><option>ab</option></select>"
        )
    };
    let long = "a much longer label";
    let mut doc = layout(&html("ab", "x", ""), "body { margin: 0 }");
    let (field, group, option, menu) = (
        doc.id("field"),
        doc.id("group"),
        doc.id("option"),
        doc.id("menu"),
    );
    doc.store.set_attribute(field, "placeholder", long).unwrap();
    doc.store.set_attribute(group, "label", long).unwrap();
    doc.store.set_attribute(option, "label", long).unwrap();
    doc.store.set_attribute(menu, "multiple", "").unwrap();
    doc.relayout(1.0);
    let fresh = layout(&html(long, long, "multiple"), "body { margin: 0 }");
    for id in ["field", "list", "menu"] {
        assert_eq!(doc.rect(id), fresh.rect(id), "{id}");
    }
}

#[test]
fn a_space_before_an_out_of_flow_box_hangs_at_the_line_end() {
    // Chromium leaves the space out of the shrink-to-fit width and puts the absolutely
    // positioned box's static position before it (bits-ui's popover content, whose arrow
    // follows the close button and a space).
    let ib = "<span style='display:inline-block; width:40px; height:10px'></span>";
    let abs = "<span id=a style='position:absolute; width:5px; height:5px'></span>";
    let doc = layout(
        &format!("<div id=c style='position:absolute'>{ib} {abs}</div>"),
        "body { margin: 0 }",
    );
    assert_eq!(doc.rect("c").2, 40.0);
    assert_eq!(doc.rect("a").0, 40.0);
    let doc = layout(
        &format!("<div id=c style='width:200px; text-align:right'>{ib} {abs}</div>"),
        "body { margin: 0 }",
    );
    assert_eq!(doc.rect("a").0, 200.0);
}

#[test]
fn hit_geometry_changes_with_box_geometry_only() {
    let mut doc = layout(
        "<div id=a style='position:absolute; left:0; top:0; width:100px; height:100px'></div>",
        "body { margin: 0 }",
    );
    let start = doc.layout.hit_geometry();
    let a = doc.id("a");
    let base = "position:absolute; left:0; top:0; width:100px; height:100px";
    // Chromium 158 keeps the hover of a resting mouse after these.
    for (version, extra) in [
        (2.0, "pointer-events: none"),
        (3.0, "visibility: hidden"),
        (4.0, "background: blue"),
    ] {
        doc.store
            .set_attribute(a, "style", &format!("{base}; {extra}"))
            .unwrap();
        doc.relayout(version);
        assert_eq!(doc.layout.hit_geometry(), start, "{extra}");
    }
    // And hit-tests it again after these.
    for (version, extra) in [(5.0, "width: 10px"), (6.0, "transform: translateX(200px)")] {
        doc.store
            .set_attribute(a, "style", &format!("{base}; {extra}"))
            .unwrap();
        doc.relayout(version);
        assert_ne!(doc.layout.hit_geometry(), start, "{extra}");
    }
}

/// A table without rows holds its children in one anonymous cell (CSS 2.1 §17.2.1): as
/// wide as an automatic table of one column, a block container inside. Chromium 158.
// Expected rects: Chromium 158 (Playwright 1.66), the same markup and styles.
#[test]
fn captions_sit_above_and_below_the_grid_as_wide_as_the_table() {
    let doc = layout(
        "<table id=t1 style='border-spacing:0'><caption id=c1>Head cap</caption>\
         <tr><td id=d1>x</td></tr></table>\
         <table id=t2 style='border:2px solid;padding:3px;border-spacing:2px'>\
         <caption id=c2 style='caption-side:bottom;margin:4px 6px'>Bottom caption</caption>\
         <tr><td id=d2>wide cell text</td></tr></table>\
         <figure id=f3 style='display:table;margin:0'><table id=t3 style='border-spacing:0'>\
         <tr><td>abc</td></tr></table>\
         <figcaption id=c3 style='display:table-caption'>Caption</figcaption></figure>\
         <div id=o4 style='display:table;border-spacing:0'>\
         <div id=a4 style='display:table-caption'>one</div>\
         <div id=b4 style='display:table-caption;caption-side:bottom'>two</div>\
         <div id=e4 style='display:table-caption'>three</div>\
         <div style='display:table-row'><div id=g4 style='display:table-cell'>cell</div></div></div>",
        "body { margin: 0; font: 16px/20px Arial } td { padding: 1px }",
    );
    let expected = [
        // A caption's min-content width widens the grid.
        ("t1", (0.0, 0.0, 38.25, 62.0)),
        ("c1", (0.0, 0.0, 38.25, 40.0)),
        ("d1", (0.0, 40.0, 38.25, 22.0)),
        // A bottom caption sits below the table's border, inside its margins.
        ("t2", (0.0, 62.0, 107.59375, 84.0)),
        ("c2", (6.0, 102.0, 95.59375, 40.0)),
        ("d2", (7.0, 69.0, 93.59375, 22.0)),
        // CKEditor 5's <figure class="table">: a <table> in an anonymous cell, and a caption.
        ("f3", (0.0, 146.0, 55.15625, 42.0)),
        ("t3", (0.0, 166.0, 27.796875, 22.0)),
        ("c3", (0.0, 146.0, 55.15625, 20.0)),
        // Top captions in document order above the rows, bottom ones below.
        ("o4", (0.0, 188.0, 36.46875, 80.0)),
        ("a4", (0.0, 188.0, 36.46875, 20.0)),
        ("b4", (0.0, 248.0, 36.46875, 20.0)),
        ("e4", (0.0, 208.0, 36.46875, 20.0)),
        ("g4", (0.0, 228.0, 36.46875, 20.0)),
    ];
    for (id, rect) in expected {
        assert_eq!(doc.rect(id), rect, "{id}");
    }
}

#[test]
fn a_table_without_rows_wraps_its_children_in_an_anonymous_cell() {
    let doc = layout(
        "<figure id=f1 style='display:table;margin:0'><table id=t1 style='border-spacing:0'>\
         <tr><td>abc</td><td>de</td></tr></table></figure>\
         <div id=o2 style='display:table'><div id=i2 style='display:table'>\
         <div style='display:table-row'><div style='display:table-cell'>abc</div></div></div></div>\
         <div id=o3 style='display:table'><div id=d3>x</div>\
         <table id=t3 style='border-spacing:0'><tr><td>abcdef</td></tr></table></div>\
         <div id=o4 style='display:table;width:200px;padding:3px;border:2px solid'>\
         <div id=d4 style='margin:5px 10px'>x</div></div>\
         <div id=o5 style='display:table;position:relative'><div id=a5 \
         style='position:absolute;left:0;top:0;width:4px;height:4px'></div>\
         <p id=p5 style='margin:6px 0'>long words here</p></div>",
        "body { margin: 0; font: 16px/20px Arial } td { padding: 1px }",
    );
    let expected = [
        ("f1", (0.0, 0.0, 47.59375, 22.0)),
        ("t1", (0.0, 0.0, 47.59375, 22.0)),
        ("o2", (0.0, 22.0, 25.796875, 20.0)),
        ("i2", (0.0, 22.0, 25.796875, 20.0)),
        ("o3", (0.0, 42.0, 50.046875, 42.0)),
        ("d3", (0.0, 42.0, 50.046875, 20.0)),
        ("t3", (0.0, 62.0, 50.046875, 22.0)),
        ("o4", (0.0, 84.0, 210.0, 40.0)),
        ("d4", (15.0, 94.0, 180.0, 20.0)),
        ("o5", (0.0, 124.0, 113.84375, 32.0)),
        ("a5", (0.0, 124.0, 4.0, 4.0)),
        ("p5", (0.0, 130.0, 113.84375, 20.0)),
    ];
    for (id, rect) in expected {
        assert_eq!(doc.rect(id), rect, "{id}");
    }
}

const TABLE_COLUMNS_CSS: &str =
    "body { margin: 0; font: 16px/20px Arial } table { border-spacing: 0 } td { padding: 0 } .b { display: inline-block; height: 4px }";

/// `<col>` and `<colgroup>` widths: fixed ones make their columns constrained, percentages
/// resolve against the table, `span` repeats a column, a `<col>` without a width takes its
/// group's, and a width past the last cell adds a column.
// Expected rects: Chromium 159 (Playwright), the same markup and styles with a doctype.
#[test]
fn col_and_colgroup_widths_size_the_columns() {
    let cases: &[(&str, &[(&str, (f32, f32, f32, f32))])] = &[
        // fixed400
        (
            "<table id=t style='width:400px'><colgroup><col style='width:100px'><col style='width:300px'></colgroup><tr><td id=a>a</td><td id=b>b</td></tr></table>",
            &[
                ("t", (0.0, 0.0, 400.0, 20.0)),
                ("a", (0.0, 0.0, 100.0, 20.0)),
                ("b", (100.0, 0.0, 300.0, 20.0)),
            ],
        ),
        // auto150_50
        (
            "<table id=t><colgroup><col style='width:150px'><col style='width:50px'></colgroup><tr><td id=a>x</td><td id=b><i class=b style='width:70px'></i> <i class=b style='width:80px'></i></td></tr></table>",
            &[
                ("t", (0.0, 0.0, 230.0, 40.0)),
                ("a", (0.0, 0.0, 150.0, 40.0)),
                ("b", (150.0, 0.0, 80.0, 40.0)),
            ],
        ),
        // pct25
        (
            "<table id=t style='width:400px'><col style='width:25%'><col><tr><td id=a>a</td><td id=b>b</td></tr></table>",
            &[
                ("t", (0.0, 0.0, 400.0, 20.0)),
                ("a", (0.0, 0.0, 100.0, 20.0)),
                ("b", (100.0, 0.0, 300.0, 20.0)),
            ],
        ),
        // auto_pct
        (
            "<table id=t><col style='width:25%'><col><tr><td id=a><i class=b style='width:30px'></i></td><td id=b><i class=b style='width:60px'></i> <i class=b style='width:60px'></i></td></tr></table>",
            &[
                ("t", (0.0, 0.0, 165.9375, 20.0)),
                ("a", (0.0, 0.0, 41.484375, 20.0)),
                ("b", (41.484375, 0.0, 124.453125, 20.0)),
            ],
        ),
        // span
        (
            "<table id=t style='border-spacing:2px'><col span=2 style='width:80px'><col><tr><td id=a>a</td><td id=b>b</td><td id=c><i class=b style='width:50px'></i></td></tr></table>",
            &[
                ("t", (0.0, 0.0, 218.0, 24.0)),
                ("a", (2.0, 2.0, 80.0, 20.0)),
                ("b", (84.0, 2.0, 80.0, 20.0)),
                ("c", (166.0, 2.0, 50.0, 20.0)),
            ],
        ),
        // colgroup_only
        (
            "<table id=t><colgroup span=2 style='width:70px'></colgroup><tr><td id=a>a</td><td id=b>b</td><td id=c>c</td></tr></table>",
            &[
                ("t", (0.0, 0.0, 148.0, 20.0)),
                ("a", (0.0, 0.0, 70.0, 20.0)),
                ("b", (70.0, 0.0, 70.0, 20.0)),
                ("c", (140.0, 0.0, 8.0, 20.0)),
            ],
        ),
        // colgroup_children
        (
            "<table id=t><colgroup style='width:90px'><col><col style='width:40px'></colgroup><tr><td id=a>a</td><td id=b>b</td><td id=c>c</td></tr></table>",
            &[
                ("t", (0.0, 0.0, 138.0, 20.0)),
                ("a", (0.0, 0.0, 90.0, 20.0)),
                ("b", (90.0, 0.0, 40.0, 20.0)),
                ("c", (130.0, 0.0, 8.0, 20.0)),
            ],
        ),
        // extra_cols
        (
            "<table id=t><col style='width:60px'><col style='width:70px'><col style='width:80px'><col><tr><td id=a>a</td></tr></table>",
            &[
                ("t", (0.0, 0.0, 210.0, 20.0)),
                ("a", (0.0, 0.0, 60.0, 20.0)),
            ],
        ),
        // col_attr
        (
            "<table id=t style='border-spacing:2px'><colgroup span=2 width=40></colgroup><col width=90><tr><td id=a>a</td><td id=b>b</td><td id=c>c</td><td id=d>d</td></tr></table>",
            &[
                ("t", (0.0, 0.0, 188.90625, 24.0)),
                ("a", (2.0, 2.0, 40.0, 20.0)),
                ("b", (44.0, 2.0, 40.0, 20.0)),
                ("c", (86.0, 2.0, 90.0, 20.0)),
                ("d", (178.0, 2.0, 8.90625, 20.0)),
            ],
        ),
        // pct_total_over
        (
            "<table id=t style='width:300px'><col style='width:60%'><col style='width:60%'><col><tr><td id=a>a</td><td id=b>b</td><td id=c>c</td></tr></table>",
            &[
                ("t", (0.0, 0.0, 300.0, 20.0)),
                ("a", (0.0, 0.0, 175.140625, 20.0)),
                ("b", (175.140625, 0.0, 116.859375, 20.0)),
                ("c", (292.0, 0.0, 8.0, 20.0)),
            ],
        ),
        // thead_tbody
        (
            "<table id=t style='width:300px'><col style='width:50px'><thead><tr><th id=a>a</th><th id=b>b</th></tr></thead><tbody><tr><td id=c>c</td><td id=d><i class=b style='width:100px'></i></td></tr></tbody></table>",
            &[
                ("t", (0.0, 0.0, 300.0, 42.0)),
                ("a", (0.0, 0.0, 50.0, 22.0)),
                ("b", (50.0, 0.0, 250.0, 22.0)),
                ("c", (0.0, 22.0, 50.0, 20.0)),
                ("d", (50.0, 22.0, 250.0, 20.0)),
            ],
        ),
        // ck_resize
        (
            "<figure style='display:table;margin:0;width:500px'><table id=t style='width:100%;height:100%;border-collapse:collapse'><colgroup><col style='width:33.33%'><col style='width:22.21%'><col style='width:44.46%'></colgroup><tbody><tr><td id=a>one</td><td id=b>two</td><td id=c>three</td></tr></tbody></table></figure>",
            &[
                ("t", (0.0, 0.0, 500.0, 20.0)),
                ("a", (0.0, 0.0, 166.640625, 20.0)),
                ("b", (166.640625, 0.0, 111.046875, 20.0)),
                ("c", (277.6875, 0.0, 222.3125, 20.0)),
            ],
        ),
    ];
    for (html, expected) in cases {
        let doc = layout(&format!("<!DOCTYPE html>{html}"), TABLE_COLUMNS_CSS);
        for &(id, rect) in *expected {
            assert_eq!(doc.rect(id), rect, "{id} in {html}");
        }
    }
}

/// Cell widths: a fixed width caps a column's max-content width (wider content still wins),
/// a percentage resolves against the table, and spanning cells spread theirs over the
/// columns they span; a column only spanning cells start in takes no space.
// Expected rects: Chromium 159 (Playwright), the same markup and styles with a doctype.
#[test]
fn cell_widths_constrain_their_columns() {
    let cases: &[(&str, &[(&str, (f32, f32, f32, f32))])] = &[
        // cell_widths
        (
            "<table id=t style='width:500px'><tr><td id=a style='width:100px'>a</td><td id=b><i class=b style='width:40px'></i></td><td id=c style='width:20%'>c</td></tr></table>",
            &[
                ("t", (0.0, 0.0, 500.0, 20.0)),
                ("a", (0.0, 0.0, 100.0, 20.0)),
                ("b", (100.0, 0.0, 300.0, 20.0)),
                ("c", (400.0, 0.0, 100.0, 20.0)),
            ],
        ),
        // cell_widths_auto
        (
            "<table id=t><tr><td id=a style='width:100px;padding:3px'>a</td><td id=b><i class=b style='width:40px'></i> <i class=b style='width:40px'></i></td></tr><tr><td id=c><i class=b style='width:150px'></i></td><td id=d style='width:30px'>d</td></tr></table>",
            &[
                ("t", (0.0, 0.0, 190.0, 60.0)),
                ("a", (0.0, 0.0, 150.0, 40.0)),
                ("b", (150.0, 0.0, 40.0, 40.0)),
                ("c", (0.0, 40.0, 150.0, 20.0)),
                ("d", (150.0, 40.0, 40.0, 20.0)),
            ],
        ),
        // narrow_avail
        (
            "<div style='width:200px'><table id=t><col style='width:150px'><col style='width:150px'><tr><td id=a>a</td><td id=b>b</td></tr></table></div>",
            &[
                ("t", (0.0, 0.0, 200.0, 20.0)),
                ("a", (0.0, 0.0, 100.0, 20.0)),
                ("b", (100.0, 0.0, 100.0, 20.0)),
            ],
        ),
        // min_content
        (
            "<table id=t style='width:100px'><col style='width:80px'><col style='width:80px'><tr><td id=a><i class=b style='width:60px'></i></td><td id=b><i class=b style='width:30px'></i></td></tr></table>",
            &[
                ("t", (0.0, 0.0, 100.0, 20.0)),
                ("a", (0.0, 0.0, 62.84375, 20.0)),
                ("b", (62.84375, 0.0, 37.15625, 20.0)),
            ],
        ),
        // borderbox_cell
        (
            "<table id=t><tr><td id=a style='width:100px;padding:10px;box-sizing:border-box'>a</td><td id=b style='width:100px;padding:10px'>b</td></tr></table>",
            &[
                ("t", (0.0, 0.0, 220.0, 40.0)),
                ("a", (0.0, 0.0, 100.0, 40.0)),
                ("b", (100.0, 0.0, 120.0, 40.0)),
            ],
        ),
        // colspan_pct
        (
            "<table id=t style='width:400px'><tr><td id=a colspan=2 style='width:50%'>a</td><td id=b>b</td></tr><tr><td id=c><i class=b style='width:30px'></i></td><td id=d><i class=b style='width:90px'></i></td><td id=e>e</td></tr></table>",
            &[
                ("t", (0.0, 0.0, 400.0, 40.0)),
                ("a", (0.0, 0.0, 200.0, 20.0)),
                ("b", (200.0, 0.0, 200.0, 20.0)),
                ("c", (0.0, 20.0, 50.0, 20.0)),
                ("d", (50.0, 20.0, 150.0, 20.0)),
                ("e", (200.0, 20.0, 200.0, 20.0)),
            ],
        ),
        // colspan_constrained
        (
            "<table id=t style='border-spacing:3px'><tr><td id=a colspan=2 style='width:200px'>a</td></tr><tr><td id=c><i class=b style='width:30px'></i></td><td id=d style='width:50px'>d</td></tr></table>",
            &[
                ("t", (0.0, 0.0, 206.0, 49.0)),
                ("a", (3.0, 3.0, 200.0, 20.0)),
                ("c", (3.0, 26.0, 147.0, 20.0)),
                ("d", (153.0, 26.0, 50.0, 20.0)),
            ],
        ),
        // colspan_fixed_cols
        (
            "<table id=t><col style='width:50px'><col style='width:100px'><tr><td id=a colspan=2><i class=b style='width:300px'></i></td></tr><tr><td id=b>b</td><td id=c>c</td></tr></table>",
            &[
                ("t", (0.0, 0.0, 300.0, 40.0)),
                ("a", (0.0, 0.0, 300.0, 20.0)),
                ("b", (0.0, 20.0, 100.0, 20.0)),
                ("c", (100.0, 20.0, 200.0, 20.0)),
            ],
        ),
        // all_colspan
        (
            "<table id=t style='border-spacing:5px'><tr><td id=a colspan=2><i class=b style='width:40px'></i></td></tr><tr><td id=b colspan=2><i class=b style='width:60px'></i></td></tr></table>",
            &[
                ("t", (0.0, 0.0, 70.0, 55.0)),
                ("a", (5.0, 5.0, 60.0, 20.0)),
                ("b", (5.0, 30.0, 60.0, 20.0)),
            ],
        ),
        // colspan_trailing
        (
            "<table id=t style='border-spacing:5px'><tr><td id=a><i class=b style='width:40px'></i></td><td id=b colspan=3><i class=b style='width:60px'></i></td></tr><tr><td id=c>c</td></tr></table>",
            &[
                ("t", (0.0, 0.0, 115.0, 55.0)),
                ("a", (5.0, 5.0, 40.0, 20.0)),
                ("b", (50.0, 5.0, 60.0, 20.0)),
                ("c", (5.0, 30.0, 40.0, 20.0)),
            ],
        ),
        // no_widths
        (
            "<table id=t style='width:300px'><col><col><tr><td id=a><i class=b style='width:20px'></i></td><td id=b><i class=b style='width:60px'></i></td></tr></table>",
            &[
                ("t", (0.0, 0.0, 300.0, 20.0)),
                ("a", (0.0, 0.0, 75.0, 20.0)),
                ("b", (75.0, 0.0, 225.0, 20.0)),
            ],
        ),
    ];
    for (html, expected) in cases {
        let doc = layout(&format!("<!DOCTYPE html>{html}"), TABLE_COLUMNS_CSS);
        for &(id, rect) in *expected {
            assert_eq!(doc.rect(id), rect, "{id} in {html}");
        }
    }
}

/// `table-layout: fixed` with a width: column elements, then the first row's cells, size
/// the columns; the rest share what is left. Without a width the table lays out
/// automatically.
// Expected rects: Chromium 159 (Playwright), the same markup and styles with a doctype.
#[test]
fn fixed_table_layout_sizes_columns_from_the_first_row() {
    let cases: &[(&str, &[(&str, (f32, f32, f32, f32))])] = &[
        // fixed_layout
        (
            "<table id=t style='table-layout:fixed;width:400px'><col style='width:100px'><col><col style='width:25%'><tr><td id=a><i class=b style='width:200px'></i></td><td id=b>b</td><td id=c>c</td></tr></table>",
            &[
                ("t", (0.0, 0.0, 400.0, 20.0)),
                ("a", (0.0, 0.0, 100.0, 20.0)),
                ("b", (100.0, 0.0, 200.0, 20.0)),
                ("c", (300.0, 0.0, 100.0, 20.0)),
            ],
        ),
        // fixed_layout_cells
        (
            "<table id=t style='table-layout:fixed;width:300px;border-spacing:4px'><tr><td id=a style='width:50px;padding:2px'>a</td><td id=b>b</td><td id=c colspan=2 style='width:100px'>c</td></tr><tr><td id=d style='width:200px'>d</td></tr></table>",
            &[
                ("t", (0.0, 0.0, 300.0, 56.0)),
                ("a", (4.0, 4.0, 54.0, 24.0)),
                ("b", (62.0, 4.0, 130.0, 24.0)),
                ("c", (196.0, 4.0, 100.0, 24.0)),
                ("d", (4.0, 32.0, 54.0, 20.0)),
            ],
        ),
        // fixed_layout_auto_width
        (
            "<table id=t style='table-layout:fixed'><col style='width:120px'><col style='width:30px'><tr><td id=a>a</td><td id=b><i class=b style='width:80px'></i></td></tr></table>",
            &[
                ("t", (0.0, 0.0, 200.0, 20.0)),
                ("a", (0.0, 0.0, 120.0, 20.0)),
                ("b", (120.0, 0.0, 80.0, 20.0)),
            ],
        ),
        // fixed_pct_over
        (
            "<table id=t style='table-layout:fixed;width:300px'><col style='width:80%'><col style='width:40%'><tr><td id=a>a</td><td id=b>b</td></tr></table>",
            &[
                ("t", (0.0, 0.0, 300.0, 20.0)),
                ("a", (0.0, 0.0, 200.0, 20.0)),
                ("b", (200.0, 0.0, 100.0, 20.0)),
            ],
        ),
        // fixed_scale_down
        (
            "<table id=t style='table-layout:fixed;width:100px'><col style='width:100px'><col style='width:50px'><col><tr><td id=a><i class=b style='width:70px'></i></td><td id=b>b</td><td id=c>c</td></tr></table>",
            &[
                ("t", (0.0, 0.0, 150.0, 20.0)),
                ("a", (0.0, 0.0, 100.0, 20.0)),
                ("b", (100.0, 0.0, 50.0, 20.0)),
                ("c", (150.0, 0.0, 0.0, 20.0)),
            ],
        ),
        // fixed_colgroup
        (
            "<table id=t style='table-layout:fixed;width:300px'><colgroup style='width:50px'><col><col></colgroup><tr><td id=a>a</td><td id=b>b</td><td id=c>c</td></tr></table>",
            &[
                ("t", (0.0, 0.0, 300.0, 20.0)),
                ("a", (0.0, 0.0, 100.0, 20.0)),
                ("b", (100.0, 0.0, 100.0, 20.0)),
                ("c", (200.0, 0.0, 100.0, 20.0)),
            ],
        ),
        // fixed_zero
        (
            "<table id=t style='table-layout:fixed;width:300px'><col style='width:0'><col style='width:0'><tr><td id=a>a</td><td id=b>b</td></tr></table>",
            &[
                ("t", (0.0, 0.0, 300.0, 20.0)),
                ("a", (0.0, 0.0, 150.0, 20.0)),
                ("b", (150.0, 0.0, 150.0, 20.0)),
            ],
        ),
        // flexcol_fixed100
        (
            "<div style='display:flex;flex-direction:column;width:366px'><table id=t style='table-layout:fixed;width:100%;margin-right:64px'><col style='width:223px'><col style='width:146px'><tr><td id=a>a</td><td id=b>b</td></tr></table></div>",
            &[
                ("t", (0.0, 0.0, 369.0, 20.0)),
                ("a", (0.0, 0.0, 223.0, 20.0)),
                ("b", (223.0, 0.0, 146.0, 20.0)),
            ],
        ),
        // fixed_thead_after_tbody
        (
            "<table style='table-layout:fixed;width:400px'><tbody><tr><td id=b1 style='height:10px'></td><td id=b2 style='height:10px'></td></tr></tbody><thead><tr><td id=h1 style='height:10px;width:100px'></td><td id=h2 style='height:10px'></td></tr></thead></table>",
            &[
                ("b1", (0.0, 10.0, 100.0, 10.0)),
                ("b2", (100.0, 10.0, 300.0, 10.0)),
                ("h1", (0.0, 0.0, 100.0, 10.0)),
                ("h2", (100.0, 0.0, 300.0, 10.0)),
            ],
        ),
        // fixed_tfoot_first
        (
            "<table style='table-layout:fixed;width:400px'><tfoot><tr><td id=f1 style='height:10px;width:50px'></td><td id=f2 style='height:10px'></td></tr></tfoot><tbody><tr><td id=b1 style='height:10px;width:100px'></td><td id=b2 style='height:10px'></td></tr></tbody></table>",
            &[
                ("f1", (0.0, 10.0, 100.0, 10.0)),
                ("f2", (100.0, 10.0, 300.0, 10.0)),
                ("b1", (0.0, 0.0, 100.0, 10.0)),
                ("b2", (100.0, 0.0, 300.0, 10.0)),
            ],
        ),
        // fixed_empty_thead
        (
            "<table style='table-layout:fixed;width:400px'><thead></thead><tbody><tr><td id=b1 style='height:10px;width:100px'></td><td id=b2 style='height:10px'></td></tr></tbody></table>",
            &[
                ("b1", (0.0, 0.0, 100.0, 10.0)),
                ("b2", (100.0, 0.0, 300.0, 10.0)),
            ],
        ),
        // fixed_only_tfoot_rows
        (
            "<table style='table-layout:fixed;width:400px'><tfoot><tr><td id=f1 style='height:10px;width:50px'></td><td id=f2 style='height:10px'></td></tr></tfoot></table>",
            &[
                ("f1", (0.0, 0.0, 50.0, 10.0)),
                ("f2", (50.0, 0.0, 350.0, 10.0)),
            ],
        ),
    ];
    for (html, expected) in cases {
        let doc = layout(&format!("<!DOCTYPE html>{html}"), TABLE_COLUMNS_CSS);
        for &(id, rect) in *expected {
            assert_eq!(doc.rect(id), rect, "{id} in {html}");
        }
    }
}

/// A cell is as wide as its columns and as tall as its row: its own `min-width`,
/// `max-width`, `min-height` and `max-height` don't apply, and a content-box `height`
/// excludes its padding, except in quirks mode.
// Expected rects: Chromium 159 (Playwright), the same markup and styles with a doctype.
#[test]
fn cells_take_the_size_the_table_gives_them() {
    let cases: &[(&str, &[(&str, (f32, f32, f32, f32))])] = &[
        // cell_min_max
        (
            "<table id=t style='width:400px'><tr><td id=a style='min-width:150px'>a</td><td id=b style='max-width:20px'><i class=b style='width:60px'></i></td><td id=c>c</td></tr></table>",
            &[
                ("t", (0.0, 0.0, 400.0, 20.0)),
                ("a", (0.0, 0.0, 337.078125, 20.0)),
                ("b", (337.078125, 0.0, 44.9375, 20.0)),
                ("c", (382.015625, 0.0, 17.984375, 20.0)),
            ],
        ),
        // cell_minh
        (
            "<table id=t><tr><td id=a style='min-height:50px'>a</td><td id=b>b</td></tr></table>",
            &[
                ("t", (0.0, 0.0, 17.8125, 20.0)),
                ("a", (0.0, 0.0, 8.90625, 20.0)),
                ("b", (8.90625, 0.0, 8.90625, 20.0)),
            ],
        ),
        // cell_maxh
        (
            "<table id=t><tr><td id=a style='max-height:5px'>a</td><td id=b>b</td></tr></table>",
            &[
                ("t", (0.0, 0.0, 17.8125, 20.0)),
                ("a", (0.0, 0.0, 8.90625, 20.0)),
                ("b", (8.90625, 0.0, 8.90625, 20.0)),
            ],
        ),
        // cell_h
        (
            "<table id=t><tr><td id=a style='height:50px;padding:2px'>a</td><td id=b>b</td></tr></table>",
            &[
                ("t", (0.0, 0.0, 21.8125, 54.0)),
                ("a", (0.0, 0.0, 12.90625, 54.0)),
                ("b", (12.90625, 0.0, 8.90625, 54.0)),
            ],
        ),
        // cell_h_bb
        (
            "<table id=t><tr><td id=a style='height:50px;padding:5px;box-sizing:border-box'>a</td><td id=b>b</td></tr></table>",
            &[
                ("t", (0.0, 0.0, 27.8125, 50.0)),
                ("a", (0.0, 0.0, 18.90625, 50.0)),
                ("b", (18.90625, 0.0, 8.90625, 50.0)),
            ],
        ),
        // cell_minw_fixed
        (
            "<table id=t style='table-layout:fixed;width:220px'><col style='width:20px'><col style='width:200px'><tr><td id=a style='min-width:32px;padding:6px'>a</td><td id=b>b</td></tr></table>",
            &[
                ("t", (0.0, 0.0, 220.0, 32.0)),
                ("a", (0.0, 0.0, 20.0, 32.0)),
                ("b", (20.0, 0.0, 200.0, 32.0)),
            ],
        ),
        // cell_minw_block
        (
            "<table id=t style='table-layout:fixed;width:220px'><col style='width:20px'><col style='width:200px'><tr><td id=a style='min-width:32px'><div id=d>a</div></td><td id=b>b</td></tr></table>",
            &[
                ("t", (0.0, 0.0, 220.0, 20.0)),
                ("a", (0.0, 0.0, 20.0, 20.0)),
                ("d", (0.0, 0.0, 20.0, 20.0)),
                ("b", (20.0, 0.0, 200.0, 20.0)),
            ],
        ),
        // cell_maxw_block
        (
            "<table id=t style='width:400px'><tr><td id=a style='max-width:20px'><div id=d><i class=b style='width:60px'></i></div></td><td id=b>b</td></tr></table>",
            &[
                ("t", (0.0, 0.0, 400.0, 20.0)),
                ("a", (0.0, 0.0, 276.75, 20.0)),
                ("d", (0.0, 0.0, 276.75, 20.0)),
                ("b", (276.75, 0.0, 123.25, 20.0)),
            ],
        ),
    ];
    for (html, expected) in cases {
        let doc = layout(&format!("<!DOCTYPE html>{html}"), TABLE_COLUMNS_CSS);
        for &(id, rect) in *expected {
            assert_eq!(doc.rect(id), rect, "{id} in {html}");
        }
    }
    // In quirks mode the height includes the padding.
    let doc = layout(
        "<table id=t><tr><td id=a style='height:50px;padding:2px'>a</td></tr></table>",
        TABLE_COLUMNS_CSS,
    );
    assert_eq!(doc.rect("a"), (0.0, 0.0, 12.90625, 50.0));
}

/// A `<col>` or `<colgroup>` box covers its columns from the first row's top to the last
/// row's bottom, from the right in a right-to-left table.
// Expected rects: Chromium 159 (Playwright), the same markup and styles with a doctype.
#[test]
fn column_elements_cover_their_columns() {
    let cases: &[(&str, &[(&str, (f32, f32, f32, f32))])] = &[
        // col_rects
        (
            "<table id=t style='border:3px solid;padding:4px;border-spacing:5px 7px'><caption id=cap>cap</caption><colgroup id=g1><col id=c1 style='width:50px'><col id=c2 span=2 style='width:30px'></colgroup><colgroup id=g2 span=2></colgroup><col id=c4><tr><td id=a>a</td><td id=b>b</td><td>c</td><td>d</td><td>e</td><td>f</td></tr><tr><td>g</td></tr></table>",
            &[
                ("t", (0.0, 0.0, 181.265625, 95.0)),
                ("cap", (0.0, 0.0, 181.265625, 20.0)),
                ("g1", (12.0, 34.0, 120.0, 47.0)),
                ("c1", (12.0, 34.0, 50.0, 47.0)),
                ("c2", (67.0, 34.0, 65.0, 47.0)),
                ("g2", (137.0, 34.0, 22.8125, 47.0)),
                ("c4", (164.8125, 34.0, 4.453125, 47.0)),
                ("a", (12.0, 34.0, 50.0, 20.0)),
                ("b", (67.0, 34.0, 30.0, 20.0)),
            ],
        ),
        // col_rtl
        (
            "<table id=t dir=rtl style='border-spacing:5px'><colgroup id=g1><col id=c1 style='width:50px'><col id=c2 style='width:30px'></colgroup><tr><td id=a>a</td><td id=b>b</td></tr></table>",
            &[
                ("t", (0.0, 0.0, 95.0, 30.0)),
                ("g1", (5.0, 5.0, 85.0, 20.0)),
                ("c1", (40.0, 5.0, 50.0, 20.0)),
                ("c2", (5.0, 5.0, 30.0, 20.0)),
                ("a", (40.0, 5.0, 50.0, 20.0)),
                ("b", (5.0, 5.0, 30.0, 20.0)),
            ],
        ),
    ];
    for (html, expected) in cases {
        let doc = layout(&format!("<!DOCTYPE html>{html}"), TABLE_COLUMNS_CSS);
        for &(id, rect) in *expected {
            assert_eq!(doc.rect(id), rect, "{id} in {html}");
        }
    }
}

/// Percentage columns widen an automatic table so each gets its share, except while a
/// flex container or a table cell measures the table, and columns run from the right in a
/// right-to-left table.
// Expected rects: Chromium 159 (Playwright), the same markup and styles with a doctype.
#[test]
fn percentage_columns_widen_an_automatic_table() {
    let cases: &[(&str, &[(&str, (f32, f32, f32, f32))])] = &[
        // flex_pct
        (
            "<div style='display:flex'><table id=t><col style='width:25%'><col><tr><td id=a><i class=b style='width:30px'></i></td><td id=b><i class=b style='width:60px'></i></td></tr></table><div id=s style='flex:1;height:5px'></div></div>",
            &[
                ("t", (0.0, 0.0, 90.0, 20.0)),
                ("a", (0.0, 0.0, 30.0, 20.0)),
                ("b", (30.0, 0.0, 60.0, 20.0)),
                ("s", (90.0, 0.0, 710.0, 5.0)),
            ],
        ),
        // inline_block_pct
        (
            "<div style='display:inline-block'><table id=t><col style='width:25%'><col><tr><td id=a><i class=b style='width:30px'></i></td><td id=b><i class=b style='width:60px'></i></td></tr></table></div>",
            &[
                ("t", (0.0, 0.0, 120.0, 20.0)),
                ("a", (0.0, 0.0, 30.0, 20.0)),
                ("b", (30.0, 0.0, 90.0, 20.0)),
            ],
        ),
        // nested_cell_pct
        (
            "<table id=o><tr><td id=oc><table id=t><col style='width:25%'><col><tr><td id=a><i class=b style='width:30px'></i></td><td id=b><i class=b style='width:60px'></i></td></tr></table></td></tr></table>",
            &[
                ("o", (0.0, 0.0, 90.0, 20.0)),
                ("oc", (0.0, 0.0, 90.0, 20.0)),
                ("t", (0.0, 0.0, 90.0, 20.0)),
                ("a", (0.0, 0.0, 30.0, 20.0)),
                ("b", (30.0, 0.0, 60.0, 20.0)),
            ],
        ),
        // pct_auto_wide
        (
            "<div style='width:600px'><table id=t><col style='width:50%'><col style='width:10%'><col><tr><td id=a><i class=b style='width:30px'></i></td><td id=b><i class=b style='width:20px'></i></td><td id=c><i class=b style='width:40px'></i></td></tr></table></div>",
            &[
                ("t", (0.0, 0.0, 200.0, 20.0)),
                ("a", (0.0, 0.0, 100.0, 20.0)),
                ("b", (100.0, 0.0, 20.0, 20.0)),
                ("c", (120.0, 0.0, 80.0, 20.0)),
            ],
        ),
        // rtl
        (
            "<table id=t dir=rtl style='width:400px'><col style='width:100px'><col style='width:300px'><tr><td id=a>a</td><td id=b>b</td></tr></table>",
            &[
                ("t", (0.0, 0.0, 400.0, 20.0)),
                ("a", (300.0, 0.0, 100.0, 20.0)),
                ("b", (0.0, 0.0, 300.0, 20.0)),
            ],
        ),
    ];
    for (html, expected) in cases {
        let doc = layout(&format!("<!DOCTYPE html>{html}"), TABLE_COLUMNS_CSS);
        for &(id, rect) in *expected {
            assert_eq!(doc.rect(id), rect, "{id} in {html}");
        }
    }
}

/// An inline `<svg>`'s width and height attributes are CSS sizes (presentational hints) and
/// its viewBox a natural ratio, with no natural size: an `auto` dimension without the ratio
/// is the default object size's (300x150), and `max-width` leaves a height the attribute
/// set (Chromium 159, in a 400px wide block).
#[test]
fn an_inline_svg_has_a_natural_ratio_but_no_natural_size() {
    let cases = [
        ("vb", "viewBox='0 0 20 10'", (400.0, 200.0)),
        ("w", "width=50", (50.0, 150.0)),
        ("h", "height=40", (300.0, 40.0)),
        ("wh", "width=50 height=40", (50.0, 40.0)),
        ("none", "", (300.0, 150.0)),
        ("wvb", "width=50 viewBox='0 0 20 10'", (50.0, 25.0)),
        ("hvb", "height=40 viewBox='0 0 20 10'", (80.0, 40.0)),
        (
            "whvb",
            "width=50 height=40 viewBox='0 0 20 10'",
            (50.0, 40.0),
        ),
        ("cw", "style='width:80px'", (80.0, 150.0)),
        ("ch", "style='height:80px'", (300.0, 80.0)),
        (
            "cwvb",
            "style='width:80px' viewBox='0 0 20 10'",
            (80.0, 40.0),
        ),
        (
            "chvb",
            "style='height:80px' viewBox='0 0 20 10'",
            (160.0, 80.0),
        ),
        ("pw", "width='50%'", (200.0, 150.0)),
        ("ph", "height='50%'", (300.0, 150.0)),
        ("pwvb", "width='50%' viewBox='0 0 20 10'", (200.0, 100.0)),
        ("em", "width=10em", (160.0, 150.0)),
        (
            "mvb",
            "style='max-width:100px' viewBox='0 0 20 10'",
            (100.0, 50.0),
        ),
        (
            "mwvb",
            "style='max-width:100px' width=200 viewBox='0 0 20 10'",
            (100.0, 50.0),
        ),
        ("mw", "style='max-width:100%' width=500", (400.0, 150.0)),
        (
            "mwh",
            "style='max-width:100%' width=500 height=100",
            (400.0, 100.0),
        ),
        (
            "mwhvb",
            "style='max-width:100%' width=500 height=100 viewBox='0 0 50 10'",
            (400.0, 100.0),
        ),
        (
            "minvb",
            "style='min-width:500px' viewBox='0 0 20 10'",
            (500.0, 250.0),
        ),
        (
            "maxhvb",
            "style='max-height:50px' viewBox='0 0 20 10'",
            (100.0, 50.0),
        ),
        (
            "pad",
            "style='padding:5px;border:2px solid' viewBox='0 0 20 10'",
            (400.0, 207.0),
        ),
    ];
    let html: String = cases
        .iter()
        .map(|(id, attrs, _)| format!("<div><svg id={id} {attrs}></svg></div>"))
        .collect();
    let doc = layout(
        &html,
        "body { margin: 0; font: 16px Arial } div { width: 400px }",
    );
    for (id, _, (width, height)) in cases {
        let (.., w, h) = doc.rect(id);
        assert_eq!((w, h), (width, height), "{id}");
    }
}

/// An `<img>` or `<input type=image>` with an SVG image lays out at the SVG's natural size,
/// which may lack a width or a height and have a ratio without either; a missing one is
/// the default object size's (Chromium 159, in a 400px wide block).
#[test]
fn an_svg_image_lays_out_at_the_natural_size_it_has() {
    use crate::document::NaturalSize;
    let natural = |width, height, ratio| NaturalSize {
        width,
        height,
        ratio,
    };
    let sizes = [
        ("vb", natural(None, None, Some(2.0))),
        ("w", natural(Some(50.0), None, None)),
        ("h", natural(None, Some(40.0), None)),
        ("wh", natural(Some(50.0), Some(40.0), None)),
        ("none", natural(None, None, None)),
        // A width and the viewBox's ratio: the runtime passes the height they give.
        ("wvb", natural(Some(50.0), Some(25.0), Some(2.0))),
    ];
    // The element's style, then the expected size for each natural size above.
    let cases: [(&str, &str, [(f32, f32); 6]); 6] = [
        (
            "",
            "",
            [
                (400.0, 200.0),
                (50.0, 150.0),
                (300.0, 40.0),
                (50.0, 40.0),
                (300.0, 150.0),
                (50.0, 25.0),
            ],
        ),
        (
            "cw",
            "width:80px",
            [
                (80.0, 40.0),
                (80.0, 150.0),
                (80.0, 40.0),
                (80.0, 64.0),
                (80.0, 150.0),
                (80.0, 40.0),
            ],
        ),
        (
            "ch",
            "height:80px",
            [
                (160.0, 80.0),
                (50.0, 80.0),
                (300.0, 80.0),
                (100.0, 80.0),
                (300.0, 80.0),
                (160.0, 80.0),
            ],
        ),
        (
            "cpw",
            "width:50%",
            [
                (200.0, 100.0),
                (200.0, 150.0),
                (200.0, 40.0),
                (200.0, 160.0),
                (200.0, 150.0),
                (200.0, 100.0),
            ],
        ),
        (
            "maxw",
            "max-width:100px",
            [
                (100.0, 50.0),
                (50.0, 150.0),
                (100.0, 40.0),
                (50.0, 40.0),
                (100.0, 150.0),
                (50.0, 25.0),
            ],
        ),
        (
            "block",
            "display:block",
            [
                (400.0, 200.0),
                (50.0, 150.0),
                (300.0, 40.0),
                (50.0, 40.0),
                (300.0, 150.0),
                (50.0, 25.0),
            ],
        ),
    ];
    let mut html = String::new();
    for (tag, extra) in [("img", ""), ("input", " type=image")] {
        for (suffix, style, _) in &cases {
            for (natural, _) in &sizes {
                html.push_str(&format!(
                    "<div><{tag}{extra} id={tag}-{natural}-{suffix} style='{style}'></div>"
                ));
            }
        }
    }
    let mut doc = layout(
        &html,
        "body { margin: 0; font: 16px Arial } div { width: 400px }",
    );
    for tag in ["img", "input"] {
        for (suffix, ..) in &cases {
            for (name, size) in &sizes {
                let id = doc.id(&format!("{tag}-{name}-{suffix}"));
                doc.store.set_image_natural_size(id, Some(*size)).unwrap();
            }
        }
    }
    doc.styles.flush(&mut doc.store, 1.0);
    doc.layout.update(&doc.store, &doc.styles, 1.0, (800, 600));
    for tag in ["img", "input"] {
        for (suffix, _, expected) in &cases {
            for ((name, _), (width, height)) in sizes.iter().zip(expected) {
                let id = format!("{tag}-{name}-{suffix}");
                let (.., w, h) = doc.rect(&id);
                assert_eq!((w, h), (*width, *height), "{id}");
            }
        }
    }
}

/// An SVG image with a zero width has no natural ratio: stretched across a 200px flex
/// column it keeps its 10px height rather than an infinite one (Chromium 159).
#[test]
fn an_svg_image_with_a_zero_width_has_no_ratio() {
    use crate::document::NaturalSize;
    let mut doc = layout(
        "<div id=d><img id=i></div>",
        "body { margin: 0 } #d { display: flex; flex-direction: column; width: 200px }",
    );
    let size = NaturalSize {
        width: Some(0.0),
        height: Some(10.0),
        ratio: None,
    };
    let id = doc.id("i");
    doc.store.set_image_natural_size(id, Some(size)).unwrap();
    doc.styles.flush(&mut doc.store, 1.0);
    doc.layout.update(&doc.store, &doc.styles, 1.0, (800, 600));
    assert_eq!(doc.rect("i"), (0.0, 0.0, 200.0, 10.0));
    assert_eq!(doc.rect("d"), (0.0, 0.0, 200.0, 10.0));
}

/// An `<input type=image>` without an available image shows its alt text (else its title,
/// else its value, else "Submit") after a 16px icon, as Chromium 159 lays out its fallback
/// content; an empty one shows nothing. Sizes in Chromium for 13.333px Arial, rounded to 1/4 px.
#[test]
fn an_image_input_without_an_image_shows_its_alt_text() {
    let doc = layout(
        "<div><input id=none type=image></div><div><input id=alt type=image alt=Go></div>\
         <div><input id=value type=image value=Go></div><div><input id=empty type=image alt=''></div>\
         <div><input id=title type=image title=Search value=Go></div>\
         <div><input id=spaces type=image alt='  Go  '></div>\
         <div><input id=big type=image alt=Go style='font-size:30px'></div>\
         <div><input id=w type=image alt=Go width=100></div>\
         <div><input id=wh type=image alt=Go width=100 height=50></div>\
         <div><input id=cw type=image style='width:80px'></div>\
         <div><input id=pad type=image alt=Go style='padding:5px;border:3px solid'></div>\
         <div><input id=block type=image alt=Go style='display:block'></div>\
         <div id=line>x<input id=inline type=image alt=Go></div>\
         <div><input id=blank type=image alt='   '></div>\
         <div><input id=pre type=image alt='Go   now' style='white-space:pre'></div>\
         <div><input id=spaced type=image alt='Go   now'></div>",
        "body { margin: 0; font: 16px/20px Arial }",
    );
    let size = |id| {
        let (.., w, h) = doc.rect(id);
        ((w * 4.0).round() / 4.0, h)
    };
    assert_eq!(size("none"), (57.5, 16.0));
    assert_eq!(size("alt"), (33.75, 16.0));
    assert_eq!(size("value"), size("alt"));
    assert_eq!(size("empty"), (0.0, 0.0));
    assert_eq!(size("title"), (58.25, 16.0));
    assert_eq!(size("spaces"), size("alt"));
    assert_eq!(size("big"), (56.0, 34.0));
    assert_eq!(size("w"), (100.0, 16.0));
    assert_eq!(size("wh"), (100.0, 50.0));
    assert_eq!(size("cw"), (80.0, 16.0));
    assert_eq!(size("pad"), (49.75, 32.0));
    assert_eq!(size("block"), (33.75, 16.0));
    // On the line's baseline by its text, inside the 20px line (Chromium 159).
    assert_eq!(doc.rect("line").3, 20.0);
    // White space alone shows the icon; `white-space: pre` keeps the spaces, which are
    // 3.7px wide each.
    assert_eq!(size("blank"), (16.0, 16.0));
    assert_eq!(size("spaced"), (62.0, 16.0));
    assert_eq!(size("pre"), (69.25, 16.0));

    // A new alt text or title lays the input out again.
    let mut doc = doc;
    let (alt, title) = (doc.id("alt"), doc.id("title"));
    doc.store.set_attribute(alt, "alt", "").unwrap();
    doc.store.set_attribute(title, "title", "").unwrap();
    doc.styles.flush(&mut doc.store, 1.0);
    doc.layout.update(&doc.store, &doc.styles, 1.0, (800, 600));
    assert_eq!(doc.rect("alt").2, 0.0);
    assert_eq!(doc.rect("title").2, 0.0);
}

/// An image input's alt fallback isn't a replaced box: grid alignment, a flex column and
/// abspos insets stretch it, while an empty alt text still lays out at 0x0. Expected rects:
/// Chromium 159 (Playwright), the same markup and styles with a doctype, rounded to 1/4 px.
#[test]
fn an_image_input_alt_fallback_stretches() {
    let rel = "position:relative;width:400px;height:100px";
    let cases: &[(String, (f32, f32, f32, f32))] = &[
        (
            "<div style='display:grid;width:400px'><input id=i type=image alt=Go></div>".into(),
            (0.0, 0.0, 400.0, 16.0),
        ),
        (
            "<div style='display:grid;width:400px;height:100px'><input id=i type=image alt=Go></div>".into(),
            (0.0, 0.0, 400.0, 100.0),
        ),
        (
            "<div style='display:grid;width:400px'><input id=i type=image alt=' '></div>".into(),
            (0.0, 0.0, 400.0, 16.0),
        ),
        (
            "<div style='display:grid;width:400px'><input id=i type=image></div>".into(),
            (0.0, 0.0, 400.0, 16.0),
        ),
        (
            "<div style='display:grid;width:400px'><input id=i type=image alt=''></div>".into(),
            (0.0, 0.0, 0.0, 0.0),
        ),
        (
            "<div style='display:grid;width:400px;justify-items:start'><input id=i type=image alt=Go></div>".into(),
            (0.0, 0.0, 33.75, 16.0),
        ),
        (
            "<div style='display:grid;width:400px'><input id=i type=image alt=Go width=100></div>".into(),
            (0.0, 0.0, 100.0, 16.0),
        ),
        (
            format!("<div style='{rel}'><input id=i type=image alt=Go style='position:absolute;left:0;right:0'></div>"),
            (0.0, 0.0, 400.0, 16.0),
        ),
        (
            format!("<div style='{rel}'><input id=i type=image alt=Go style='position:absolute;top:0;bottom:0'></div>"),
            (0.0, 0.0, 33.75, 100.0),
        ),
        (
            format!("<div style='{rel}'><input id=i type=image alt='' style='position:absolute;left:0;right:0'></div>"),
            (0.0, 0.0, 0.0, 0.0),
        ),
        (
            "<div style='display:flex;width:400px;height:100px'><input id=i type=image alt=Go></div>".into(),
            (0.0, 0.0, 33.75, 100.0),
        ),
        (
            "<div style='display:flex;flex-direction:column;width:400px'><input id=i type=image alt=Go></div>".into(),
            (0.0, 0.0, 400.0, 16.0),
        ),
        // A block-level one still shrinks to fit.
        (
            "<div style='width:400px'><input id=i type=image alt=Go style='display:block;margin:0 auto'></div>".into(),
            (183.0, 0.0, 33.75, 16.0),
        ),
    ];
    for (html, expected) in cases {
        let doc = layout(html, "body { margin: 0; font: 16px/20px Arial }");
        let q = |v: f32| (v * 4.0).round() / 4.0;
        let (x, y, w, h) = doc.rect("i");
        assert_eq!((q(x), q(y), q(w), q(h)), *expected, "{html}");
    }

    // A grid container that becomes a block container shrinks its block-level input to fit.
    let mut doc = layout(
        "<div id=g style='display:grid;width:400px'><input id=i type=image alt=Go style='display:block'></div>",
        "body { margin: 0; font: 16px/20px Arial }",
    );
    assert_eq!(doc.rect("i").2, 400.0);
    let g = doc.id("g");
    doc.store.set_attribute(g, "style", "width:400px").unwrap();
    doc.styles.flush(&mut doc.store, 2.0);
    doc.layout.update(&doc.store, &doc.styles, 2.0, (800, 600));
    assert_eq!((doc.rect("i").2 * 4.0).round() / 4.0, 33.75);

    // A caret over the stretched fallback goes beside the input, not into it (Chromium 159
    // gives (g, 0) at any x; the right half here gives (g, 1), as for other replaced boxes).
    let mut doc = layout(
        "<div id=g style='display:grid;width:400px'><input id=i type=image alt=Go></div>",
        "body { margin: 0; font: 16px/20px Arial }",
    );
    let g = doc.id("g");
    let caret = doc
        .layout
        .caret_from_point(
            &doc.store,
            &doc.styles,
            (5.0, 8.0),
            (0.0, 0.0),
            false,
            |_| false,
        )
        .map(|(position, _)| position);
    assert_eq!(caret, Some((g, 0)));
}

// Expected rects: Chromium 159 (Playwright), the same markup and styles with a doctype.
#[test]
fn cell_height_adds_percentage_padding_of_the_table_width() {
    let doc = layout(
        "<!DOCTYPE html><table id=t style='width:400px;border-spacing:3px'><tr><td id=a style='height:50px;padding:10%'><i class=b style='width:5px'></i></td><td id=b><i class=b style='width:5px'></i></td></tr></table>",
        TABLE_COLUMNS_CSS,
    );
    assert_eq!(doc.rect("t"), (0.0, 0.0, 400.0, 136.0));
    assert_eq!(doc.rect("a"), (3.0, 3.0, 195.5, 130.0));
    assert_eq!(doc.rect("b"), (201.5, 3.0, 195.5, 130.0));
}

// Expected rects: Chromium 159 (Playwright), the same markup and styles with a doctype.
#[test]
fn shrink_to_fit_tables_with_percentages() {
    let cases: &[(&str, &[(&str, (f32, f32, f32, f32))])] = &[
        // A fixed table with a percentage width fills a shrink-to-fit container.
        (
            "<div id=w style='display:inline-block'><table id=t style='table-layout:fixed;width:50%'><col style='width:80px'><tr><td id=a><i class=b style='width:10px'></i></td><td id=b><i class=b style='width:10px'></i></td></tr></table></div>",
            &[
                ("w", (0.0, 0.0, 800.0, 20.0)),
                ("t", (0.0, 0.0, 400.0, 20.0)),
                ("a", (0.0, 0.0, 80.0, 20.0)),
                ("b", (80.0, 0.0, 320.0, 20.0)),
            ],
        ),
        // CKEditor 5's figure: the table sits in an anonymous cell, where percentage
        // columns don't widen it.
        (
            "<figure id=f style='display:table;margin:0'><table id=t style='width:100%'><colgroup><col style='width:33.33%'><col style='width:66.67%'></colgroup><tr><td id=a><i class=b style='width:20px'></i></td><td id=b><i class=b style='width:20px'></i></td></tr></table></figure>",
            &[
                ("f", (0.0, 0.0, 40.0, 20.0)),
                ("t", (0.0, 0.0, 40.0, 20.0)),
                ("a", (0.0, 0.0, 20.0, 20.0)),
                ("b", (20.0, 0.0, 20.0, 20.0)),
            ],
        ),
        // A caption isn't a cell: percentages widen a table in it.
        (
            "<div id=f style='display:table'><div id=c style='display:table-caption'><table id=t style='width:100%'><col style='width:25%'><col><tr><td id=a><i class=b style='width:30px'></i></td><td id=b><i class=b style='width:60px'></i></td></tr></table></div></div>",
            &[
                ("f", (0.0, 0.0, 90.0, 20.0)),
                ("c", (0.0, 0.0, 90.0, 20.0)),
                ("t", (0.0, 0.0, 90.0, 20.0)),
                ("a", (0.0, 0.0, 30.0, 20.0)),
                ("b", (30.0, 0.0, 60.0, 20.0)),
            ],
        ),
    ];
    for (html, expected) in cases {
        let doc = layout(&format!("<!DOCTYPE html>{html}"), TABLE_COLUMNS_CSS);
        for &(id, rect) in *expected {
            assert_eq!(doc.rect(id), rect, "{id} in {html}");
        }
    }
}

/// Zero-width characters have no advance and take no letter spacing in any face (Chromium
/// 159): CKEditor's inline filler, seven U+2060, took 67.22px in monospace.
#[test]
fn zero_width_characters_have_no_advance_in_monospace() {
    let filler = "\u{2060}".repeat(7);
    let doc = layout(
        &format!(
            "<!DOCTYPE html><span id=a>{filler}</span><br><span id=b>\u{200b}\u{200b}\u{200b}</span><br>\
             <span id=c>\u{feff}x</span><br><span id=d style='letter-spacing:5px'>{filler}</span><br>\
             <span id=e style='letter-spacing:5px'>a{filler}b</span><br>\
             <span id=f style='font-family:Arial;letter-spacing:5px'>a{filler}b</span>"
        ),
        "body { margin: 0; font: 16px monospace }",
    );
    for (id, width) in [
        ("a", 0.0),
        ("b", 0.0),
        ("c", 9.6),
        ("d", 0.0),
        ("e", 29.2),
        ("f", 27.8),
    ] {
        let w = doc.rect(id).2;
        assert!((w - width).abs() < 0.1, "{id}: {w}, Chromium {width}");
    }
}

/// The spans that close right after a line break's space end on that line, padding and
/// all, with no empty fragment on the next line (Chromium 159; CKEditor's wrapped inline
/// widgets counted one line too many).
#[test]
fn spans_closing_at_a_break_end_on_its_line() {
    let words = "lorem ".repeat(14);
    let doc = layout(
        &format!(
            "<!DOCTYPE html><div>ab&nbsp;<span id=c><span id=l>{words}</span></span>cd</div>\
             <div>ab&nbsp;<span id=p style='padding-right:5px'>{words}</span>cd</div>"
        ),
        "body { margin: 0 } div { width: 288px; font: 16px/20px monospace }",
    );
    for id in ["c", "l", "p"] {
        let fragments = doc.layout.fragments(doc.id(id)).unwrap();
        assert_eq!(fragments.len(), 3, "{id}: {fragments:?}");
    }
    let last = *doc.layout.fragments(doc.id("p")).unwrap().last().unwrap();
    let width = last.right - last.left;
    assert!((width - 283.45).abs() < 0.1, "{last:?}");
}

/// Asserts a box's size against Chromium's, to 0.1px (the font model has no kerning).
#[track_caller]
fn assert_size(doc: &Doc, id: &str, (width, height): (f32, f32), case: &str) {
    let (_, _, w, h) = doc.rect(id);
    assert!(
        (w - width).abs() < 0.1 && (h - height).abs() < 0.1,
        "{id} in {case}: {w}x{h}, Chromium {width}x{height}"
    );
}

/// An `<svg>` with only a viewBox has a natural ratio and no natural size: it fills the
/// width it is laid out in and adds nothing to its container's min- and max-content
/// widths. Sizes from Chromium 159 (CKEditor's icon buttons and drag handle).
#[test]
fn ratio_only_svg_fills_its_width_and_has_no_content_width() {
    let svg = |id: &str, ratio: &str| format!("<svg id={id} viewBox='0 0 {ratio}'></svg>");
    let square = svg("s", "20 20");
    let wide = svg("s", "20 10");
    let cases: Vec<(String, Vec<(&str, (f32, f32))>)> = vec![
        (
            format!("<div id=d style='position:absolute'><button id=b>{square}<span>Label text</span></button></div>"),
            vec![("d", (73.8, 81.8)), ("s", (57.8, 57.8))],
        ),
        (
            format!("<div id=d style='position:absolute'><button id=b>{square}</button></div>"),
            vec![("d", (16.0, 21.0)), ("s", (0.0, 0.0))],
        ),
        (
            format!("<div style='width:400px'><span id=sp style='display:inline-block'>{square}</span></div>"),
            vec![("sp", (0.0, 18.0)), ("s", (0.0, 0.0))],
        ),
        (
            format!("<div style='width:400px'><span id=sp style='display:inline-block'>{square}Label text</span></div>"),
            vec![("sp", (69.39, 91.39)), ("s", (69.39, 69.39))],
        ),
        (
            format!("<div style='width:400px'><span id=sp style='display:inline-block'><svg id=s style='min-width:30px' viewBox='0 0 20 10'></svg></span></div>"),
            vec![("sp", (30.0, 19.0)), ("s", (30.0, 15.0))],
        ),
        (
            format!("<div style='width:400px'><div id=fl style='float:left'>{square}</div></div>"),
            vec![("fl", (0.0, 18.0)), ("s", (0.0, 0.0))],
        ),
        (
            format!("<div style='width:400px'><div id=fl style='float:left'><svg id=s style='display:block' viewBox='0 0 20 20'></svg><span>Label</span></div></div>"),
            vec![("fl", (39.16, 57.16)), ("s", (39.16, 39.16))],
        ),
        (
            format!("<div style='width:400px'><div id=fl style='display:inline-flex'>{square}</div></div>"),
            vec![("fl", (0.0, 0.0)), ("s", (0.0, 0.0))],
        ),
        (
            format!("<div style='width:400px'><div id=fl style='display:inline-grid'>{square}</div></div>"),
            vec![("fl", (0.0, 0.0)), ("s", (0.0, 0.0))],
        ),
        (
            format!("<div id=f style='display:flex;width:400px'>{square}</div>"),
            vec![("f", (400.0, 400.0)), ("s", (400.0, 400.0))],
        ),
        (
            format!("<div id=f style='display:flex;width:400px'>{square}<span id=t>hello world text</span></div>"),
            vec![("s", (315.75, 315.75)), ("t", (84.25, 315.75))],
        ),
        (
            format!("<div style='display:flex;width:400px'>{square}{}</div>", svg("s2", "20 10")),
            vec![("s", (200.0, 200.0)), ("s2", (200.0, 200.0))],
        ),
        (
            format!("<div style='display:grid;width:400px;grid-template-columns:auto auto'>{wide}<span>hi</span></div>"),
            vec![("s", (193.75, 96.88))],
        ),
        (
            format!("<table><tr><td id=c>{wide}</td><td>hi</td></tr></table>"),
            vec![("c", (2.0, 20.0)), ("s", (0.0, 0.0))],
        ),
        (
            format!("<div id=d style='width:max-content'>{wide}abc</div>"),
            vec![("d", (25.8, 36.0)), ("s", (25.78, 12.89))],
        ),
        (
            "<svg id=s style='position:absolute' viewBox='0 0 20 10'></svg>".to_owned(),
            vec![("s", (800.0, 400.0))],
        ),
    ];
    for (html, expected) in cases {
        let doc = layout(
            &format!("<!DOCTYPE html>{html}"),
            "body { margin: 0; font-family: Arial }",
        );
        for (id, size) in expected {
            assert_size(&doc, id, size, &html);
        }
    }
}

/// A flex row fills a viewBox-only `<svg>` to its width clamped by `min-width` and
/// `max-width` (Chromium 159).
#[test]
fn ratio_only_svg_fills_a_flex_row_within_its_min_and_max_width() {
    let cases = [
        (
            "<div style='display:flex;width:500px;max-width:300px'><svg id=s viewBox='0 0 2 1'></svg></div>",
            "s",
            (300.0, 150.0),
        ),
        (
            "<div style='width:200px'><div style='display:flex;width:100px;min-width:300px'><svg id=s viewBox='0 0 2 1'></svg></div></div>",
            "s",
            (300.0, 150.0),
        ),
    ];
    for (html, id, size) in cases {
        let doc = layout(&format!("<!DOCTYPE html>{html}"), "body { margin: 0 }");
        assert_size(&doc, id, size, html);
    }
}

/// A ratio-only `<svg>`'s flex basis is its row's inner width, so it follows a width
/// change of the row's container in an incremental layout, also through a percentage
/// padding, and when it gets its viewBox after the first layout (Chromium 159). Debug
/// builds check each step against a full layout.
#[test]
fn ratio_only_svg_follows_its_flex_rows_width() {
    let item = "<div style='width:100px;min-width:0'></div>";
    let sizes = [
        (320.0, 160.0),
        (187.78, 93.89),
        (416.67, 208.33),
        (187.78, 93.89),
    ];
    let cases = [
        (
            format!("<div style='display:flex'>{item}<svg id=s viewBox='0 0 40 20'></svg></div>"),
            sizes,
        ),
        (
            format!("<div style='display:flex;padding:0 10%'>{item}<svg id=s viewBox='0 0 40 20'></svg></div>"),
            [(243.81, 121.91), (140.47, 70.23), (320.0, 160.0), (140.47, 70.23)],
        ),
        // No ratio-only box at the first layout.
        (
            format!("<div style='display:flex'>{item}<svg id=s></svg></div>"),
            sizes,
        ),
    ];
    for (html, sizes) in &cases {
        let mut doc = layout(
            &format!("<!DOCTYPE html><div id=wrap style='width:400px'>{html}</div>"),
            "body { margin: 0 }",
        );
        let (wrap, svg) = (doc.id("wrap"), doc.id("s"));
        doc.store
            .set_attribute(svg, "viewBox", "0 0 40 20")
            .unwrap();
        doc.relayout(2.0);
        for (step, (width, size)) in [400, 260, 500, 260].into_iter().zip(sizes).enumerate() {
            if step > 0 {
                doc.store
                    .set_attribute(wrap, "style", &format!("width:{width}px"))
                    .unwrap();
                doc.relayout(step as f64 + 2.0);
            }
            assert_size(&doc, "s", *size, &format!("{html} at {width}px"));
        }
    }
}

/// A `min-height: min-content` flex item is at least as tall as its content, also as a
/// scroll container (CKEditor's math form fields, `flex: 1 0 60px`), and its container
/// grows with it, but not its scrollable overflow (Chromium 159).
#[test]
fn content_min_height_holds_a_scrolling_flex_item() {
    let doc = layout(
        "<!DOCTYPE html><div id=f style='display:flex;flex-direction:column;max-height:300px'>\
         <div id=i style='flex:1 0 60px;min-height:min-content;overflow:auto'><div style='height:100px'></div></div>\
         <div id=j style='flex:1 0 60px;min-height:min-content;overflow:auto'><div style='height:20px'></div></div></div>\
         <div id=g style='display:flex;width:300px'><div id=k style='flex:0 1 60px;min-width:min-content;overflow:auto'>\
         <div style='width:100px;height:10px'></div></div><div style='flex:1 0 300px'></div></div>\
         <div id=s style='display:flex;flex-direction:column;width:200px;height:300px;overflow:auto'>\
         <div style='min-height:min-content;overflow:auto'><div style='width:500px;height:100px'></div></div></div>",
        "body { margin: 0 }",
    );
    assert_size(&doc, "f", (800.0, 160.0), "column");
    assert_size(&doc, "i", (800.0, 100.0), "column");
    assert_size(&doc, "j", (800.0, 60.0), "column");
    assert_eq!(doc.rect("k").2, 100.0);
    // The scrolling item's content stays out of its container's scrollable overflow.
    let g = doc.layout.geometry(doc.id("s")).unwrap();
    assert_eq!((g.scroll_width, g.scroll_height), (200.0, 300.0));
}

/// A row flex container without a definite width lays a ratio-only `<svg>` out again in
/// the width it took from its other items and its `min-width`, where the `<svg>`'s flex
/// basis is that width (Chromium 159).
#[test]
fn ratio_only_svg_fills_a_shrink_to_fit_flex_row() {
    let square = "<svg id=s viewBox='0 0 10 10'></svg>";
    let cases: Vec<(String, Vec<(&str, (f32, f32))>)> = vec![
        (
            format!("<span id=f style='display:inline-flex;min-width:300px'>{square}</span>"),
            vec![("f", (300.0, 300.0)), ("s", (300.0, 300.0))],
        ),
        (
            format!("<span id=f style='display:inline-flex;min-width:300px'>{square}<i id=i style='width:100px;height:10px'></i></span>"),
            vec![("f", (300.0, 225.0)), ("s", (225.0, 225.0)), ("i", (75.0, 10.0))],
        ),
        (
            format!("<div id=f style='display:inline-flex'>{square}<i id=i style='width:100px;min-width:0;height:10px'></i></div>"),
            vec![("f", (100.0, 50.0)), ("s", (50.0, 50.0)), ("i", (50.0, 10.0))],
        ),
        (
            format!("<div id=f style='display:inline-flex;padding:0 10px;border:5px solid;min-width:100px'><svg id=s style='margin:0 5px' viewBox='0 0 10 10'></svg></div>"),
            vec![("f", (130.0, 100.0)), ("s", (90.0, 90.0))],
        ),
        (
            "<div style='position:relative'><div id=f style='display:flex;position:absolute;min-width:120px;max-width:80px'><svg id=s viewBox='0 0 20 10'></svg></div></div>".to_owned(),
            vec![("f", (120.0, 60.0)), ("s", (120.0, 60.0))],
        ),
    ];
    for (html, sizes) in &cases {
        let doc = layout(
            &format!("<!DOCTYPE html><div style='width:500px'>{html}</div>"),
            "body { margin: 0 }",
        );
        for &(id, size) in sizes {
            assert_size(&doc, id, size, html);
        }
    }
}
const TABLE_WIDTH_CSS: &str =
    "body { margin: 0; font: 16px/1 monospace } td { padding: 0; font-size: 0 } caption { font-size: 0 } i, u, b { display: inline-block; height: 10px } i { width: 30px } u { width: 100px } b { width: 400px }";

/// `width: min-content`, `max-content` and `stretch` size a table from its min- and
/// max-content widths and the available width (Chromium's
/// `ComputeUsedInlineSizeForTableFragment`); `table-layout: fixed` applies to `min-content`
/// and `stretch` but not `max-content`. `stretch` is `auto` in a shrink-to-fit container, and a
/// flex item shrinks to its content minimum.
// Expected rects: Chromium 159 (Playwright, 800x600), the same markup and styles with a doctype.
#[test]
fn table_width_keywords_size_the_table() {
    let cases: &[(&str, &[(&str, (f32, f32, f32, f32))])] = &[
        (
            "<table id=t style='width:min-content'><tr><td id=a><i></i> <i></i></td><td><i></i> <i></i> <i></i></td></tr></table>",
            &[
                ("t", (0.0, 0.0, 66.0, 34.0)),
                ("a", (2.0, 2.0, 30.0, 30.0)),
            ],
        ),
        (
            "<table id=t style='width:min-content;border:3px solid;padding:4px;border-spacing:5px'><tr><td id=a><i></i> <i></i></td><td id=b style='width:50px'><i></i></td></tr></table>",
            &[
                ("t", (0.0, 0.0, 89.0, 44.0)),
                ("a", (12.0, 12.0, 30.0, 20.0)),
                ("b", (47.0, 12.0, 30.0, 20.0)),
            ],
        ),
        (
            "<table id=t style='width:min-content;box-sizing:border-box;border:3px solid;padding:4px'><tr><td id=a style='width:50%'><i></i> <i></i></td><td><i></i></td></tr></table>",
            &[
                ("t", (0.0, 0.0, 80.0, 38.0)),
                ("a", (9.0, 9.0, 30.0, 20.0)),
            ],
        ),
        (
            "<table id=t style='width:min-content;table-layout:fixed'><tr><td id=a style='width:40px'><i></i> <i></i></td><td id=b><u></u></td></tr></table>",
            &[
                ("t", (0.0, 0.0, 46.0, 24.0)),
                ("a", (2.0, 2.0, 40.0, 20.0)),
                ("b", (44.0, 2.0, 0.0, 20.0)),
            ],
        ),
        (
            "<table id=t style='width:min-content;table-layout:fixed;border:3px solid;padding:4px;border-spacing:5px'><tr><td id=a><i></i></td><td id=b style='width:50px'><i></i></td></tr></table>",
            &[
                ("t", (0.0, 0.0, 79.0, 34.0)),
                ("a", (12.0, 12.0, 0.0, 10.0)),
                ("b", (17.0, 12.0, 50.0, 10.0)),
            ],
        ),
        (
            "<table id=t style='width:max-content'><tr><td id=a><i></i></td><td><b></b> <b></b></td></tr></table>",
            &[
                ("t", (0.0, 0.0, 836.0, 14.0)),
                ("a", (2.0, 2.0, 30.0, 10.0)),
            ],
        ),
        (
            "<table id=t style='width:max-content;table-layout:fixed'><tr><td id=a style='width:40px'><i></i> <i></i></td><td id=b><u></u></td></tr></table>",
            &[
                ("t", (0.0, 0.0, 146.0, 24.0)),
                ("a", (2.0, 2.0, 40.0, 20.0)),
                ("b", (44.0, 2.0, 100.0, 20.0)),
            ],
        ),
        (
            "<div style='width:400px'><figure id=f style='display:table;width:max-content;margin:0'><table id=t style='width:100%'><tr><td id=a><i></i></td><td><b></b> <b></b></td></tr></table></figure></div>",
            &[
                ("f", (0.0, 0.0, 836.0, 14.0)),
                ("t", (0.0, 0.0, 836.0, 14.0)),
                ("a", (2.0, 2.0, 30.0, 10.0)),
            ],
        ),
        (
            "<div style='width:300px'><figure id=f style='display:table;width:stretch;margin:0 auto'><table id=t><tr><td id=a><i></i></td><td><i></i></td></tr></table></figure></div>",
            &[
                ("f", (0.0, 0.0, 300.0, 14.0)),
                ("t", (0.0, 0.0, 66.0, 14.0)),
                ("a", (2.0, 2.0, 30.0, 10.0)),
            ],
        ),
        (
            "<div style='width:300px'><table id=t style='width:stretch;margin:0 10px;border:2px solid'><tr><td id=a><i></i></td><td><u></u></td></tr></table></div>",
            &[
                ("t", (10.0, 0.0, 280.0, 18.0)),
                ("a", (14.0, 4.0, 62.296875, 10.0)),
            ],
        ),
        (
            "<div style='width:300px'><table id=t style='width:-webkit-fill-available;table-layout:fixed'><tr><td id=a><i></i></td><td id=b><u></u></td></tr></table></div>",
            &[
                ("t", (0.0, 0.0, 300.0, 14.0)),
                ("a", (2.0, 2.0, 147.0, 10.0)),
                ("b", (151.0, 2.0, 147.0, 10.0)),
            ],
        ),
        (
            "<div id=w style='display:inline-block'><table id=t style='width:stretch'><tr><td id=a><i></i></td><td><i></i></td></tr></table></div>",
            &[
                ("w", (0.0, 0.0, 66.0, 14.0)),
                ("t", (0.0, 0.0, 66.0, 14.0)),
                ("a", (2.0, 2.0, 30.0, 10.0)),
            ],
        ),
        (
            "<div style='display:flex;width:300px'><table id=t style='width:max-content'><tr><td id=a><b></b> <b></b></td></tr></table></div>",
            &[
                ("t", (0.0, 0.0, 404.0, 24.0)),
                ("a", (2.0, 2.0, 400.0, 20.0)),
            ],
        ),
        (
            "<div style='display:flex;width:300px'><table id=t style='width:min-content'><tr><td id=a><i></i> <i></i></td></tr></table></div>",
            &[
                ("t", (0.0, 0.0, 34.0, 24.0)),
                ("a", (2.0, 2.0, 30.0, 20.0)),
            ],
        ),
        (
            "<div style='width:300px'><div id=f style='display:table;width:min-content;font-size:0;padding:5px;border:2px solid'><u></u> <u></u></div></div>",
            &[
                ("f", (0.0, 0.0, 114.0, 34.0)),
            ],
        ),
        (
            "<div style='width:300px'><div id=f style='display:table;width:stretch;font-size:0;margin:0 7px'><u></u></div></div>",
            &[
                ("f", (7.0, 0.0, 286.0, 10.0)),
            ],
        ),
    ];
    for (html, expected) in cases {
        let doc = layout(&format!("<!DOCTYPE html>{html}"), TABLE_WIDTH_CSS);
        for &(id, rect) in *expected {
            assert_eq!(doc.rect(id), rect, "{id} in {html}");
        }
    }
}

/// `min-width` and `max-width` clamp a table's width, never below its columns' minimum, also
/// one with inline content and a width keyword.
// Expected rects: Chromium 159 (Playwright, 800x600), the same markup and styles with a doctype.
#[test]
fn min_and_max_width_clamp_a_table() {
    let cases: &[(&str, &[(&str, (f32, f32, f32, f32))])] = &[
        (
            "<table id=t style='min-width:200px;border:2px solid;padding:3px'><tr><td id=a><i></i></td><td id=b><i></i></td></tr></table>",
            &[
                ("t", (0.0, 0.0, 200.0, 24.0)),
                ("a", (7.0, 7.0, 92.0, 10.0)),
                ("b", (101.0, 7.0, 92.0, 10.0)),
            ],
        ),
        (
            "<table id=t style='min-width:200px;border:2px solid;padding:3px;box-sizing:border-box'><tr><td id=a><i></i></td></tr></table>",
            &[
                ("t", (0.0, 0.0, 200.0, 24.0)),
                ("a", (7.0, 7.0, 186.0, 10.0)),
            ],
        ),
        (
            "<div style='width:300px'><table id=t style='min-width:50%'><tr><td id=a><i></i></td></tr></table></div>",
            &[
                ("t", (0.0, 0.0, 150.0, 14.0)),
                ("a", (2.0, 2.0, 146.0, 10.0)),
            ],
        ),
        (
            "<table id=t style='max-width:100px'><tr><td id=a><u></u> <u></u></td></tr></table>",
            &[
                ("t", (0.0, 0.0, 104.0, 24.0)),
                ("a", (2.0, 2.0, 100.0, 20.0)),
            ],
        ),
        (
            "<table id=t style='max-width:50px'><tr><td id=a><u></u> <u></u></td></tr></table>",
            &[
                ("t", (0.0, 0.0, 104.0, 24.0)),
                ("a", (2.0, 2.0, 100.0, 20.0)),
            ],
        ),
        (
            "<table id=t style='width:250px;max-width:120px'><tr><td id=a><u></u> <u></u></td></tr></table>",
            &[
                ("t", (0.0, 0.0, 120.0, 24.0)),
                ("a", (2.0, 2.0, 116.0, 20.0)),
            ],
        ),
        (
            "<table id=t style='table-layout:fixed;width:100px;min-width:150px'><tr><td id=a><i></i></td><td id=b><i></i></td></tr></table>",
            &[
                ("t", (0.0, 0.0, 150.0, 14.0)),
                ("a", (2.0, 2.0, 72.0, 10.0)),
                ("b", (76.0, 2.0, 72.0, 10.0)),
            ],
        ),
        (
            "<div style='width:300px'><table id=t style='width:100%;max-width:200px'><tr><td id=a><i></i></td></tr></table></div>",
            &[
                ("t", (0.0, 0.0, 200.0, 14.0)),
                ("a", (2.0, 2.0, 196.0, 10.0)),
            ],
        ),
        (
            "<div id=w style='display:inline-block'><table id=t style='min-width:250px'><tr><td id=a><i></i></td></tr></table></div>",
            &[
                ("w", (0.0, 0.0, 250.0, 14.0)),
                ("t", (0.0, 0.0, 250.0, 14.0)),
                ("a", (2.0, 2.0, 246.0, 10.0)),
            ],
        ),
        (
            "<div style='width:300px'><table id=t style='width:stretch;max-width:100px'><tr><td id=a><i></i></td></tr></table></div>",
            &[
                ("t", (0.0, 0.0, 100.0, 14.0)),
                ("a", (2.0, 2.0, 96.0, 10.0)),
            ],
        ),
        (
            "<div style='width:300px'><div id=f style='display:table;max-width:150px'><div id=a style='font-size:0'><u></u> <u></u></div></div></div>",
            &[
                ("f", (0.0, 0.0, 150.0, 20.0)),
                ("a", (0.0, 0.0, 150.0, 20.0)),
            ],
        ),
        (
            "<div style='width:300px'><div id=f style='display:table;width:max-content;max-width:150px;font-size:0;padding:5px;box-sizing:border-box'><u></u> <u></u> <u></u></div></div>",
            &[
                ("f", (0.0, 0.0, 150.0, 40.0)),
            ],
        ),
        (
            "<div style='width:300px'><div id=f style='display:table;width:min-content;min-width:150px;font-size:0;border:2px solid'><u></u> <u></u></div></div>",
            &[
                ("f", (0.0, 0.0, 154.0, 24.0)),
            ],
        ),
    ];
    for (html, expected) in cases {
        let doc = layout(&format!("<!DOCTYPE html>{html}"), TABLE_WIDTH_CSS);
        for &(id, rect) in *expected {
            assert_eq!(doc.rect(id), rect, "{id} in {html}");
        }
    }
}

/// A table without columns has no border spacing: one with a width and only a caption, or an
/// empty row group, is as wide as its width (it was one spacing short).
// Expected rects: Chromium 159 (Playwright, 800x600), the same markup and styles with a doctype.
#[test]
fn a_table_without_columns_has_no_border_spacing() {
    let cases: &[(&str, &[(&str, (f32, f32, f32, f32))])] = &[
        (
            "<table id=t style='width:200px;border-spacing:2px'><caption id=c><i></i></caption></table>",
            &[
                ("t", (0.0, 0.0, 200.0, 10.0)),
                ("c", (0.0, 0.0, 200.0, 10.0)),
            ],
        ),
        (
            "<table id=t style='width:200px;border-spacing:5px;border:1px solid;table-layout:fixed'><caption id=c><i></i></caption></table>",
            &[
                ("t", (0.0, 0.0, 200.0, 12.0)),
                ("c", (0.0, 0.0, 200.0, 10.0)),
            ],
        ),
        (
            "<table id=t style='width:100px;border-spacing:5px;border:2px solid'><tbody></tbody></table>",
            &[
                ("t", (0.0, 0.0, 100.0, 4.0)),
            ],
        ),
        (
            "<table id=t style='border-spacing:5px'><caption id=c><i></i></caption></table>",
            &[
                ("t", (0.0, 0.0, 30.0, 10.0)),
                ("c", (0.0, 0.0, 30.0, 10.0)),
            ],
        ),
    ];
    for (html, expected) in cases {
        let doc = layout(&format!("<!DOCTYPE html>{html}"), TABLE_WIDTH_CSS);
        for &(id, rect) in *expected {
            assert_eq!(doc.rect(id), rect, "{id} in {html}");
        }
    }
}

/// Absolutely positioned boxes in cells and captions reach their containing block through the
/// table (they were 0x0): a positioned row or row group, or the table, which contains them in
/// its border box less its borders, captions included.
// Expected rects: Chromium 159 (Playwright, 800x600), the same markup and styles with a doctype.
#[test]
fn absolutely_positioned_boxes_in_table_cells_and_captions() {
    let cases: &[(&str, &[(&str, (f32, f32, f32, f32))])] = &[
        (
            "<table id=t><tr><td id=a><i></i><table id=x style='position:absolute'><tr><td><i></i> <i></i></td></tr></table></td></tr></table>",
            &[
                ("t", (0.0, 0.0, 34.0, 14.0)),
                ("a", (2.0, 2.0, 30.0, 10.0)),
                ("x", (2.0, 12.0, 64.0, 14.0)),
            ],
        ),
        (
            "<div style='position:relative'><table id=t><tr><td id=a><i></i><div id=x style='position:absolute;top:0;left:50px;font-size:0'><i></i> <i></i></div></td></tr></table></div>",
            &[
                ("t", (0.0, 0.0, 34.0, 14.0)),
                ("a", (2.0, 2.0, 30.0, 10.0)),
                ("x", (50.0, 0.0, 60.0, 10.0)),
            ],
        ),
        (
            "<table id=t><tr><td id=a><i></i><div id=x style='position:fixed;top:0;right:0;font-size:0'><i></i></div></td></tr></table>",
            &[
                ("t", (0.0, 0.0, 34.0, 14.0)),
                ("a", (2.0, 2.0, 30.0, 10.0)),
                ("x", (770.0, 0.0, 30.0, 10.0)),
            ],
        ),
        (
            "<div style='position:relative;width:300px'><table id=t style='position:relative;margin-left:20px;border:3px solid;border-spacing:4px'><caption id=c><i></i><div id=x style='position:absolute'><i></i></div></caption><tr><td id=a style='padding:2px'><i></i><div id=y style='position:absolute;right:0;font-size:0'><i></i></div><div id=z style='position:absolute;font-size:0'><i></i></div></td><td><i></i></td></tr></table></div>",
            &[
                ("t", (20.0, 0.0, 82.0, 38.0)),
                ("c", (20.0, 0.0, 82.0, 10.0)),
                ("x", (20.0, 10.0, 30.0, 10.0)),
                ("a", (27.0, 17.0, 34.0, 14.0)),
                ("y", (69.0, 29.0, 30.0, 10.0)),
                ("z", (29.0, 29.0, 30.0, 10.0)),
            ],
        ),
        (
            "<div style='height:5px'></div><table id=t style='position:relative;border:3px solid;padding:4px;border-spacing:2px;margin-left:10px'><caption><i></i></caption><tr><td><i></i><div id=x style='position:absolute;top:0;left:0'><i></i></div><div id=y style='position:absolute;bottom:0;right:0'><i></i></div></td></tr><caption style='caption-side:bottom'><i></i><div id=z style='position:absolute;top:0'><i></i></div></caption></table>",
            &[
                ("t", (10.0, 5.0, 48.0, 48.0)),
                ("x", (13.0, 8.0, 30.0, 10.0)),
                ("y", (25.0, 40.0, 30.0, 10.0)),
                ("z", (10.0, 8.0, 30.0, 10.0)),
            ],
        ),
        (
            "<div id=t style='display:table;position:relative;border:3px solid;padding:4px;font-size:0'><div style='display:table-caption'><i></i></div><div><i></i></div><div id=x style='position:absolute;top:0;right:0'><i></i></div><div id=y style='position:absolute'><i></i></div></div>",
            &[
                ("t", (0.0, 0.0, 44.0, 34.0)),
                ("x", (11.0, 3.0, 30.0, 10.0)),
                ("y", (7.0, 27.0, 30.0, 10.0)),
            ],
        ),
        (
            "<div style='position:relative'><table id=t style='border-spacing:4px'><thead><tr><td><i></i></td></tr></thead><tbody><tr><td><i></i></td><td id=a><i></i><div id=x style='position:absolute;font-size:0'><i></i></div></td></tr></tbody></table></div>",
            &[
                ("t", (0.0, 0.0, 72.0, 32.0)),
                ("a", (38.0, 18.0, 30.0, 10.0)),
                ("x", (38.0, 28.0, 30.0, 10.0)),
            ],
        ),
        (
            "<table id=t dir=rtl style='border-spacing:4px'><tr><td><i></i></td><td id=a><div><u></u></div><div id=x style='position:absolute;font-size:0'><i></i></div></td></tr></table>",
            &[
                ("t", (0.0, 0.0, 142.0, 18.0)),
                ("a", (4.0, 4.0, 100.0, 10.0)),
                ("x", (74.0, 14.0, 30.0, 10.0)),
            ],
        ),
        (
            "<div style='position:relative;height:5px'></div><div style='position:relative'><table id=t style='border-spacing:4px'><tr><td><i></i></td></tr><tr id=r style='position:relative'><td><i></i></td><td><i></i><div id=x style='position:absolute;top:0;left:0'><i></i></div><div id=y style='position:absolute;bottom:0;right:0'><i></i></div></td></tr></table></div>",
            &[
                ("t", (0.0, 5.0, 72.0, 32.0)),
                ("r", (4.0, 23.0, 64.0, 10.0)),
                ("x", (4.0, 23.0, 30.0, 10.0)),
                ("y", (38.0, 23.0, 30.0, 10.0)),
            ],
        ),
        (
            "<div style='position:relative'><table id=t style='border-spacing:4px'><tr><td><i></i></td></tr><tbody id=g style='position:relative'><tr><td><i></i></td></tr><tr><td><i></i></td><td><i></i><div id=x style='position:absolute;top:0;left:0'><i></i></div></td></tr></tbody></table></div>",
            &[
                ("t", (0.0, 0.0, 72.0, 46.0)),
                ("g", (4.0, 18.0, 64.0, 24.0)),
                ("x", (4.0, 18.0, 30.0, 10.0)),
            ],
        ),
        (
            "<div style='position:relative'><table id=t style='border-spacing:4px'><tbody style='transform:translateX(0)'><tr><td><i></i></td><td><i></i><div id=x style='position:absolute;top:0;right:0'><i></i></div></td></tr></tbody></table></div>",
            &[
                ("t", (0.0, 0.0, 72.0, 18.0)),
                ("x", (38.0, 4.0, 30.0, 10.0)),
            ],
        ),
    ];
    for (html, expected) in cases {
        let doc = layout(&format!("<!DOCTYPE html>{html}"), TABLE_WIDTH_CSS);
        for &(id, rect) in *expected {
            assert_eq!(doc.rect(id), rect, "{id} in {html}");
        }
    }
}

/// A box that a positioned row contains reaches the scrollable overflow of the table's
/// scroll container (Chromium 159: 259x326).
#[test]
fn a_box_a_positioned_row_contains_reaches_the_scrollable_overflow() {
    let doc = layout(
        "<!DOCTYPE html><div id=s style='overflow:auto;height:50px;width:200px;position:relative'>\
         <table style='border-spacing:4px;border:3px solid'><tr><td><i></i></td></tr>\
         <tr style='position:relative'><td><i></i><div style='position:absolute;top:5px;left:2px;height:300px;width:250px'></div></td></tr></table></div>",
        TABLE_WIDTH_CSS,
    );
    let g = doc.layout.geometry(doc.id("s")).unwrap();
    assert_eq!((g.scroll_width, g.scroll_height), (259.0, 326.0));
}

/// Asserts the border boxes of the elements with the given ids, to 1/100 px (the probes
/// that measured them in Chromium rounded to that).
fn assert_rects(doc: &Doc, expected: &[(&str, f32, f32, f32, f32)]) {
    let wrong: Vec<String> = expected
        .iter()
        .filter_map(|&(id, x, y, w, h)| {
            let r = doc.rect(id);
            let close = |a: f32, b: f32| (a - b).abs() < 0.006;
            (!(close(r.0, x) && close(r.1, y) && close(r.2, w) && close(r.3, h)))
                .then(|| format!("{id}: {r:?}, expected {:?}", (x, y, w, h)))
        })
        .collect();
    assert!(wrong.is_empty(), "{}", wrong.join("\n"));
}

/// A box that avoids floats moves below a float when its used width doesn't fit beside
/// it, and an intrinsic `min-width` keyword applies, as Chromium 159 lays these out
/// (trilium-ckeditor5: a flow-root `<h2>` with `min-width: min-content` after a 250px
/// right float in a 300px box).
#[test]
fn boxes_that_avoid_floats_move_below_floats_they_do_not_fit_beside() {
    const CSS: &str = "body { margin: 0; font: 16px sans-serif } \
        .c { display: flow-root; width: 300px } \
        .f { float: right; width: 250px; height: 100px } \
        .t { margin: 0 }";
    let doc = layout(
        "<div class=c><div class=f></div>\
           <h2 id=h class=t style='display:flow-root; min-width:min-content; font:16px sans-serif'>Unbreakable</h2>\
           <div class=f style='clear:both'></div>\
           <div id=control style='display:flow-root; width:100px; height:10px'></div></div>",
        CSS,
    );
    assert_rects(
        &doc,
        &[
            ("h", 0.0, 100.0, 300.0, 18.0),
            ("control", 0.0, 218.0, 100.0, 10.0),
        ],
    );
    // Each case in its own 300px box with the float, so each box's top is 100 when it
    // moved below the float.
    let cases = [
        // Without a minimum an `auto` width narrows into the space beside the float.
        ("display:flow-root", "Unbreakable", (0.0, 50.0, 18.0)),
        (
            "overflow:hidden; min-width:min-content",
            "Unbreakable",
            (100.0, 300.0, 18.0),
        ),
        (
            "display:flex; min-width:min-content",
            "Unbreakable",
            (100.0, 300.0, 18.0),
        ),
        (
            "display:grid; min-width:min-content",
            "Unbreakable",
            (100.0, 300.0, 18.0),
        ),
        (
            "display:flow-root; min-width:max-content",
            "Unbreakable",
            (100.0, 300.0, 18.0),
        ),
        (
            "display:flow-root; min-width:min-content",
            "a b",
            (0.0, 50.0, 18.0),
        ),
        (
            "display:flow-root; width:min-content",
            "Unbreakable",
            (100.0, 90.73, 18.0),
        ),
        (
            "display:flow-root; width:fit-content",
            "Unbreakable",
            (100.0, 90.73, 18.0),
        ),
        // `max-width` caps the keyword width, which then fits.
        (
            "display:flow-root; width:max-content; max-width:40px",
            "Unbreakable",
            (0.0, 40.0, 18.0),
        ),
        ("display:table", "Unbreakable", (100.0, 90.73, 18.0)),
        ("display:table", "a", (0.0, 8.91, 18.0)),
    ];
    for (style, text, (y, w, h)) in cases {
        let doc = layout(
            &format!("<div class=c><div class=f></div><div id=t class=t style='{style}'>{text}</div></div>"),
            CSS,
        );
        let r = doc.rect("t");
        let close = |a: f32, b: f32| (a - b).abs() < 0.006;
        assert!(
            close(r.0, 0.0) && close(r.1, y) && close(r.2, w) && close(r.3, h),
            "{style}: {r:?}, expected (0, {y}, {w}, {h})"
        );
    }
    // A table is never narrower than its min-content width, whatever its `width` and
    // `max-width`; a block-level replaced box keeps its natural or styled width.
    let doc = layout(
        "<div class=c><div class=f></div><table id=a class=t><tr><td>Unbreakable</td></tr></table></div>\
         <div class=c><div class=f></div><table id=b class=t style='width:30px; max-width:40px'><tr><td>Unbreakable</td></tr></table></div>\
         <div class=c><div class=f></div><table id=c class=t><tr><td>a</td></tr></table></div>\
         <div class=c><div class=f></div><canvas id=d class=t width=100 height=10 style='display:block'></canvas></div>\
         <div class=c><div class=f></div><canvas id=e class=t height=10 style='display:block; width:100px'></canvas></div>",
        CSS,
    );
    assert_rects(
        &doc,
        &[
            ("a", 0.0, 100.0, 96.73, 24.0),
            ("b", 0.0, 224.0, 96.73, 24.0),
            ("c", 0.0, 248.0, 14.91, 24.0),
            ("d", 0.0, 448.0, 100.0, 10.0),
            ("e", 0.0, 558.0, 100.0, 3.33),
        ],
    );
    // A percentage height gives a replaced box a narrower width through its ratio, which
    // fits beside the float.
    let doc = layout(
        "<div class=c style='height:200px'><div class=f></div>\
           <canvas id=p width=200 height=100 style='display:block; height:10%'></canvas></div>",
        CSS,
    );
    assert_rects(&doc, &[("p", 0.0, 0.0, 40.0, 20.0)]);
}

/// An intrinsic `min-width` keyword applies without floats too, in the box's
/// `box-sizing` box (Chromium 159).
#[test]
fn intrinsic_min_width_keywords_widen_blocks() {
    let doc = layout(
        "<div style='width:50px'>\
           <div id=a style='min-width:min-content'>Unbreakable</div>\
           <div id=b style='min-width:min-content; padding:0 5px; border-left:3px solid'>Unbreakable</div>\
           <div id=c style='min-width:min-content; box-sizing:border-box; padding:0 5px'>Unbreakable</div>\
           <div id=d style='min-width:max-content'>Unbreak able</div>\
           <fieldset style='width:50px; margin:0; padding:0; border:0'>\
             <div id=e style='min-width:min-content'>Unbreakable</div></fieldset></div>",
        "body { margin: 0; font: 16px sans-serif }",
    );
    assert_rects(
        &doc,
        &[
            ("a", 0.0, 0.0, 90.73, 18.0),
            ("b", 0.0, 18.0, 103.73, 18.0),
            ("c", 0.0, 36.0, 100.73, 18.0),
            ("d", 0.0, 54.0, 95.17, 18.0),
            ("e", 0.0, 72.0, 90.73, 18.0),
        ],
    );
}

/// A float added before a box with `min-width: min-content` moves it below the float,
/// and removing the float moves it back, in incremental layouts.
#[test]
fn a_box_moves_below_a_float_added_before_it() {
    let mut doc = layout(
        "<div id=c style='display:flow-root; width:300px'>\
           <div id=t style='display:flow-root; min-width:min-content'>Unbreakable</div></div>",
        "body { margin: 0; font: 16px sans-serif }",
    );
    assert_eq!(doc.rect("t"), (0.0, 0.0, 300.0, 18.0));
    let (c, t) = (doc.id("c"), doc.id("t"));
    let f = doc.store.create_element("div");
    doc.store
        .set_attribute(f, "style", "float:right; width:250px; height:100px")
        .unwrap();
    doc.store.insert_before(c, f, Some(t)).unwrap();
    doc.relayout(2.0);
    assert_eq!(doc.rect("t"), (0.0, 100.0, 300.0, 18.0));
    doc.store
        .set_attribute(f, "style", "float:right; width:150px; height:100px")
        .unwrap();
    doc.relayout(3.0);
    assert_eq!(doc.rect("t"), (0.0, 0.0, 150.0, 18.0));
    doc.store.remove_child(c, f).unwrap();
    doc.relayout(4.0);
    assert_eq!(doc.rect("t"), (0.0, 0.0, 300.0, 18.0));
}

/// Block layouts read their children's `min-width` through `item_min_width`, and lay
/// block-level replaced boxes out beside floats, only where the per-box flags set after
/// each build say a child needs it. The flags follow boxes moved to another parent, style
/// changes and floats coming and going, in incremental layouts.
#[test]
fn block_item_flags_follow_moves_and_style_changes() {
    let mut doc = layout(
        "<div id=a style='width:50px'><div id=t style='min-width:min-content'>Unbreakable</div></div>\
         <div id=b style='width:50px'><div id=u>Unbreakable</div></div>\
         <div id=c style='display:flow-root; width:300px'>\
           <div id=f style='float:right; width:250px; height:100px'></div>\
           <canvas id=r width=100 height=10 style='display:block'></canvas></div>\
         <div id=d style='display:flow-root; width:300px'>\
           <div id=w style='display:flow-root; width:min-content'>Unbreakable</div></div>",
        "body { margin: 0; font: 16px sans-serif }",
    );
    // Each box's offset from its container and its size.
    let at = |doc: &Doc, id: &str, container: &str| {
        let (r, c) = (doc.rect(id), doc.rect(container));
        (r.0 - c.0, r.1 - c.1, r.2, r.3)
    };
    let close = |a: (f32, f32, f32, f32), b: (f32, f32, f32, f32)| {
        (a.0 - b.0).abs() < 0.006
            && (a.1 - b.1).abs() < 0.006
            && (a.2 - b.2).abs() < 0.006
            && (a.3 - b.3).abs() < 0.006
    };
    let check = |doc: &Doc, step: &str, expected: &[(&str, &str, (f32, f32, f32, f32))]| {
        for &(id, container, rect) in expected {
            let got = at(doc, id, container);
            assert!(close(got, rect), "{step}: {id} {got:?}, expected {rect:?}");
        }
    };
    check(
        &doc,
        "initial",
        &[
            ("t", "a", (0.0, 0.0, 90.73, 18.0)),
            ("u", "b", (0.0, 0.0, 50.0, 18.0)),
            ("r", "c", (0.0, 100.0, 100.0, 10.0)),
            ("w", "d", (0.0, 0.0, 90.73, 18.0)),
        ],
    );
    let (a, b, c, d) = (doc.id("a"), doc.id("b"), doc.id("c"), doc.id("d"));
    let (t, u, f, r, w) = (
        doc.id("t"),
        doc.id("u"),
        doc.id("f"),
        doc.id("r"),
        doc.id("w"),
    );
    // A box with an intrinsic `min-width` keyword moved to a parent that had none.
    doc.store.append_child(b, t).unwrap();
    doc.relayout(2.0);
    check(
        &doc,
        "moved",
        &[
            ("u", "b", (0.0, 0.0, 50.0, 18.0)),
            ("t", "b", (0.0, 18.0, 90.73, 18.0)),
        ],
    );
    // The keyword removed from one box and given to another.
    doc.store.set_attribute(t, "style", "").unwrap();
    doc.store
        .set_attribute(u, "style", "min-width:min-content")
        .unwrap();
    doc.relayout(3.0);
    check(
        &doc,
        "restyled",
        &[
            ("u", "b", (0.0, 0.0, 90.73, 18.0)),
            ("t", "b", (0.0, 18.0, 50.0, 18.0)),
        ],
    );
    // A replaced box and a box sized by a width keyword moved between a context with a
    // float and one without.
    doc.store.append_child(a, r).unwrap();
    doc.store.append_child(c, w).unwrap();
    doc.relayout(4.0);
    check(
        &doc,
        "swapped",
        &[
            ("r", "a", (0.0, 0.0, 100.0, 10.0)),
            ("w", "c", (0.0, 100.0, 90.73, 18.0)),
        ],
    );
    doc.store.append_child(c, r).unwrap();
    doc.store.append_child(d, w).unwrap();
    doc.relayout(5.0);
    check(
        &doc,
        "swapped back",
        &[
            ("r", "c", (0.0, 100.0, 100.0, 10.0)),
            ("w", "d", (0.0, 0.0, 90.73, 18.0)),
        ],
    );
    // The float stops floating, then floats again.
    doc.store
        .set_attribute(f, "style", "width:250px; height:100px")
        .unwrap();
    doc.relayout(6.0);
    check(&doc, "unfloated", &[("r", "c", (0.0, 100.0, 100.0, 10.0))]);
    doc.store
        .set_attribute(f, "style", "float:right; width:150px; height:100px")
        .unwrap();
    doc.relayout(7.0);
    check(&doc, "refloated", &[("r", "c", (0.0, 0.0, 100.0, 10.0))]);
    doc.store
        .set_attribute(f, "style", "float:right; width:250px; height:100px")
        .unwrap();
    doc.relayout(8.0);
    check(&doc, "widened", &[("r", "c", (0.0, 100.0, 100.0, 10.0))]);
}

/// A table without rows lays its children out in an anonymous cell, a block formatting
/// context where they sit beside floats: a float there appearing, going or changing width
/// lays out its siblings again (`reuse::float_hazard`), and the boxes that avoid floats
/// move below it when they don't fit beside it. Before, their layouts were reused: a
/// fixed-width flow root stayed where the float had been. Expected values from Chromium 159;
/// debug builds also check each relayout against a full layout.
#[test]
fn floats_in_a_tables_anonymous_cell_lay_out_their_siblings_again() {
    let mut doc = layout(
        "<div id=a style='display:table; width:200px'>\
           <div id=f1 style='float:right; width:170px; height:20px'></div>\
           <div id=g style='display:flow-root; width:50px; height:6px'></div></div>\
         <div id=b style='display:table; width:200px'>\
           <div id=f2 style='float:right; width:170px; height:20px'></div>\
           <canvas id=r width=40 height=10 style='display:block'></canvas></div>\
         <div id=c style='display:table'>\
           <div id=f3 style='float:right; width:170px; height:20px'></div>\
           <div><table id=t style='min-width:min-content'><tr><td></td></tr></table></div></div>",
        "body { margin: 0; font: 16px/1 Arial }",
    );
    // Each box's offset from its table and its size, and the table's height.
    let check = |doc: &Doc, step: &str, expected: [(&str, &str, (f32, f32, f32, f32), f32); 3]| {
        for (id, table, rect, height) in expected {
            let (r, c) = (doc.rect(id), doc.rect(table));
            let got = (r.0 - c.0, r.1 - c.1, r.2, r.3);
            assert_eq!((got, c.3), (rect, height), "{step}: {id} in {table}");
        }
    };
    let below = [
        ("g", "a", (0.0, 20.0, 50.0, 6.0), 26.0),
        ("r", "b", (0.0, 20.0, 40.0, 10.0), 30.0),
        ("t", "c", (0.0, 20.0, 6.0, 6.0), 26.0),
    ];
    check(&doc, "initial", below);
    let floats = ["f1", "f2", "f3"].map(|id| doc.id(id));
    let mut version = 1.0;
    let mut restyle = |doc: &mut Doc, style: &str| {
        for f in floats {
            doc.store.set_attribute(f, "style", style).unwrap();
        }
        version += 1.0;
        doc.relayout(version);
    };
    restyle(&mut doc, "width:170px");
    check(
        &doc,
        "floats removed",
        [
            ("g", "a", (0.0, 0.0, 50.0, 6.0), 6.0),
            ("r", "b", (0.0, 0.0, 40.0, 10.0), 10.0),
            ("t", "c", (0.0, 0.0, 6.0, 6.0), 6.0),
        ],
    );
    restyle(&mut doc, "float:right; width:170px; height:20px");
    check(&doc, "floats back", below);
    // Narrower floats leave room beside them in the fixed-width tables.
    restyle(&mut doc, "float:right; width:100px; height:20px");
    check(
        &doc,
        "floats narrowed",
        [
            ("g", "a", (0.0, 0.0, 50.0, 6.0), 20.0),
            ("r", "b", (0.0, 0.0, 40.0, 10.0), 20.0),
            ("t", "c", (0.0, 20.0, 6.0, 6.0), 26.0),
        ],
    );
}

/// Where Taffy overstates a box's min-content width, an intrinsic `min-width` keyword or a
/// table's minimum beside floats leaves that measurement out (`min_content_overstated`),
/// and `min-width` on an inline box isn't measured. Expected values from Chromium 159.
#[test]
fn measured_minimums_leave_out_what_taffy_overstates() {
    let doc = layout(
        "<div style='width:130px'><div id=a style='display:inline; min-width:max-content'>\
           <canvas style='display:block; margin:0 16px' width=100 height=10></canvas></div></div>\
         <div style='width:80px'><div id=b style='min-width:min-content'>\
           <img style='display:block; max-width:100%' width=170 height=10><i></i></div></div>\
         <div style='width:80px'><div id=c style='min-width:min-content'>\
           <span><canvas style='max-width:100%' height=10></canvas></span> <i></i></div></div>\
         <div style='width:80px'><div id=d style='display:grid; min-width:min-content'>\
           <div style='min-width:0; margin:4px'><i style='width:90px'></i></div></div></div>\
         <div style='width:300px'><div id=f style='float:right; width:250px; height:20px'></div>\
           <table id=e style='min-width:max-content'><tr><td>\
           <img style='max-width:100%' width=90 height=10></td></tr></table></div>",
        "body { margin: 0; font: 16px/1 Arial } i { display: inline-block; width: 60px; height: 10px }",
    );
    // An inline box's `min-width` doesn't apply.
    assert_eq!(doc.rect("a").2, 130.0);
    // A compressible replaced box contributes no min-content width.
    assert_eq!(doc.rect("b").2, 80.0);
    assert_eq!(doc.rect("c").2, 80.0);
    // Nor does a grid item's content where its `min-width` isn't `auto`.
    assert_eq!(doc.rect("d").2, 80.0);
    // A table's `min-width: max-content` is still measured: it doesn't fit beside the float.
    let (table, float) = (doc.rect("e"), doc.rect("f"));
    assert_eq!((table.1 - float.1, table.2), (20.0, 96.0));
}

const TABLE_CSS: &str = "body { margin: 0; font: 16px/20px Arial }";

#[test]
fn rowspan_cells_cover_the_rows_they_span() {
    // Measured in Chromium 159.
    let doc = layout(
        "<!DOCTYPE html><table id=t><tr><td id=a rowspan=2>a<td id=b>b</tr>\
         <tr><td id=c>c<td id=d>d</tr></table>",
        TABLE_CSS,
    );
    assert_rects(
        &doc,
        &[
            ("t", 0.0, 0.0, 40.72, 50.0),
            ("a", 2.0, 2.0, 10.91, 46.0),
            ("b", 14.91, 2.0, 10.91, 22.0),
            ("c", 14.91, 26.0, 10.91, 22.0),
            ("d", 27.81, 26.0, 10.91, 22.0),
        ],
    );
    // A spanning cell taller than its rows grows the unconstrained ones in proportion.
    let doc = layout(
        "<!DOCTYPE html><table id=t><tr><td id=a rowspan=2><div style='height:100px'></div>\
         <td id=b>b</tr><tr><td id=c>c</tr></table>",
        TABLE_CSS,
    );
    assert_rects(
        &doc,
        &[
            ("t", 0.0, 0.0, 18.91, 106.0),
            ("a", 2.0, 2.0, 2.0, 102.0),
            ("b", 6.0, 2.0, 10.91, 50.0),
            ("c", 6.0, 54.0, 10.91, 50.0),
        ],
    );
    // `rowspan=0` spans the rest of the row group; a span past its group stops there.
    let doc = layout(
        "<!DOCTYPE html><table id=t><tr><td id=a rowspan=0>a<td id=b>b</tr>\
         <tr><td id=c>c</tr><tr><td id=d>d</tr></table>",
        TABLE_CSS,
    );
    assert_rects(
        &doc,
        &[
            ("a", 2.0, 2.0, 10.91, 70.0),
            ("d", 14.91, 50.0, 10.91, 22.0),
        ],
    );
    let mut doc = layout(
        "<!DOCTYPE html><table id=t><tbody><tr><td id=a rowspan=5>a<td id=b>b</tr>\
         <tr><td id=c>c</tr></tbody><tbody><tr><td id=d>d<td id=e>e</tr></tbody></table>",
        TABLE_CSS,
    );
    assert_rects(
        &doc,
        &[
            ("a", 2.0, 2.0, 10.91, 46.0),
            ("c", 14.91, 26.0, 10.91, 22.0),
            ("d", 2.0, 50.0, 10.91, 22.0),
            ("e", 14.91, 50.0, 10.91, 22.0),
        ],
    );
    // Changing `rowspan` lays the table out again.
    let a = doc.id("a");
    doc.store.set_attribute(a, "rowspan", "1").unwrap();
    doc.styles.flush(&mut doc.store, 2.0);
    doc.layout.update(&doc.store, &doc.styles, 2.0, (800, 600));
    assert_rects(
        &doc,
        &[("a", 2.0, 2.0, 10.91, 22.0), ("c", 2.0, 26.0, 10.91, 22.0)],
    );
}

#[test]
fn collapsed_borders_split_between_cells_and_table() {
    // Measured in Chromium 159. Each cell and the table lay out with half of each edge's
    // widest border; the table drops its padding.
    let doc = layout(
        "<!DOCTYPE html><table id=t style='border-collapse:collapse;width:200px'><tr>\
         <td id=a style='border:1px solid;padding:0'>a\
         <td id=b style='border:1px solid;padding:0'>b</tr></table>",
        TABLE_CSS,
    );
    assert_rects(
        &doc,
        &[
            ("t", 0.0, 0.0, 200.0, 22.0),
            ("a", 0.5, 0.5, 99.5, 21.0),
            ("b", 100.0, 0.5, 99.5, 21.0),
        ],
    );
    // `hidden` wins over every border; a row's border joins its cells'.
    let doc = layout(
        "<!DOCTYPE html><table id=t style='border-collapse:collapse;border:6px solid;\
         padding:9px'><tr><td id=a style='border:2px solid'>a\
         <td id=b style='border:3px hidden'>b</tr><tr style='border-bottom:4px solid'>\
         <td id=c>c<td id=d>d</tr></table>",
        TABLE_CSS,
    );
    assert_rects(
        &doc,
        &[
            ("t", 0.0, 0.0, 33.81, 58.0),
            ("a", 3.0, 3.0, 13.91, 26.0),
            ("b", 16.91, 3.0, 13.91, 26.0),
            ("d", 16.91, 29.0, 13.91, 26.0),
        ],
    );
    // A `<col>`'s border beats its `<colgroup>`'s.
    let doc = layout(
        "<!DOCTYPE html><table id=t style='border-collapse:collapse;width:200px'>\
         <colgroup style='border:7px solid'><col></colgroup><col style='border:5px double'>\
         <tr><td id=a>a<td id=b>b<td id=c>c</tr></table>",
        TABLE_CSS,
    );
    assert_rects(
        &doc,
        &[
            ("t", 0.0, 0.0, 200.0, 36.0),
            ("a", 3.5, 3.5, 74.36, 29.0),
            ("b", 77.86, 3.5, 70.2, 29.0),
            ("c", 148.06, 3.5, 51.94, 29.0),
        ],
    );
    // Content in an anonymous cell keeps the table's border, half of it the cell's.
    let doc = layout(
        "<!DOCTYPE html><div id=t style='display:table;border-collapse:collapse;\
         border:4px solid;padding:5px'><div id=a>text</div></div>",
        TABLE_CSS,
    );
    assert_rects(
        &doc,
        &[("t", 0.0, 0.0, 33.8, 28.0), ("a", 4.0, 4.0, 25.8, 20.0)],
    );
    // Chromium's edge grid only reaches the columns with borders, and the table's end
    // border reads the next row's start edge: here `c`'s left border.
    let mut doc = layout(
        "<!DOCTYPE html><table id=t style='border-collapse:collapse'><tr>\
         <td id=a style='padding:0'>a<td id=b>b</tr><tr>\
         <td id=c style='border:1px solid'>c<td id=d>d</tr></table>",
        TABLE_CSS,
    );
    assert_rects(
        &doc,
        &[
            ("t", 0.0, 0.0, 23.41, 45.5),
            ("a", 0.5, 0.0, 11.0, 22.0),
            ("c", 0.5, 22.0, 11.0, 23.0),
            ("d", 11.5, 22.0, 11.41, 23.0),
        ],
    );
    // A border change reaches the cells of the rows that didn't change.
    let a = doc.id("a");
    doc.store
        .set_attribute(a, "style", "padding:0;border-bottom:8px solid")
        .unwrap();
    doc.styles.flush(&mut doc.store, 2.0);
    doc.layout.update(&doc.store, &doc.styles, 2.0, (800, 600));
    assert_rects(
        &doc,
        &[
            ("t", 0.0, 0.0, 23.41, 51.0),
            ("a", 0.5, 0.0, 11.0, 24.0),
            ("b", 11.5, 0.0, 11.41, 24.0),
            ("c", 0.5, 24.0, 11.0, 26.5),
            ("d", 11.5, 24.0, 11.41, 26.5),
        ],
    );
}

#[test]
fn cells_drop_collapsed_borders_and_alignment_outside_their_table() {
    // A row's child that isn't a cell keeps its own border: Chromium 159 puts it in an
    // anonymous cell, 34px wide with its 1px padding.
    let doc = layout(
        "<!DOCTYPE html><table style='border-collapse:collapse'><tr>\
         <td style='border:4px solid'>a<td id=x style='display:block;width:20px;\
         border:6px solid'>d</tr></table>",
        TABLE_CSS,
    );
    assert_eq!(doc.rect("x").2, 34.0);
    // Moved cells lose the collapsed borders and the vertical alignment of a table that
    // stopped collapsing or being a table, and get them back when it is one again. Debug
    // builds check each incremental layout against a full one.
    let cells = "<tbody style='border-collapse:collapse'><tr style='border-collapse:collapse'>\
         <td id=a style='width:20px;border:8px solid;border-collapse:collapse;\
         vertical-align:middle'>a</td><td id=b style='border:2px solid'><div \
         style='height:40px'></div></td></tr></tbody>";
    for (first, then) in [
        ("border-collapse:collapse", "border-collapse:separate"),
        ("border-collapse:collapse", "display:block"),
        (
            "border-collapse:collapse",
            "display:flex;border-collapse:collapse",
        ),
        ("", "display:block"),
    ] {
        let html =
            |style: &str| format!("<!DOCTYPE html><table id=t style='{style}'>{cells}</table>");
        let mut doc = layout(&html(first), TABLE_CSS);
        let t = doc.id("t");
        doc.store.set_attribute(t, "style", then).unwrap();
        doc.relayout(2.0);
        let fresh = layout(&html(then), TABLE_CSS);
        assert_eq!(doc.rect("a"), fresh.rect("a"), "{first} to {then}");
        doc.store.set_attribute(t, "style", first).unwrap();
        doc.relayout(3.0);
        let fresh = layout(&html(first), TABLE_CSS);
        assert_eq!(doc.rect("a"), fresh.rect("a"), "{then} to {first}");
    }
}

#[test]
fn cells_leaving_and_entering_a_table_match_a_full_layout() {
    // Every way a cell or row can leave its table and come back, with the cell moved
    // unchanged, rebuilt but clean (an attribute layout reads, on its content) or changed,
    // in the same relayout as the move or in the one before. Each layout is compared with
    // a full one (debug builds also check each incremental layout themselves). Cell `a`'s
    // inline content and cell `c`'s baseline are moved by their table's alignment.
    let css = "body { margin: 0; font: 16px/1 monospace } td { padding: 0 } \
               u { display: inline-block; width: 10px; height: 40px; vertical-align: top }";
    let html = "<!DOCTYPE html><div id=w><table id=t style='border-collapse:collapse'>\
                <tbody id=g><tr id=r><td id=a style='vertical-align:middle;border:3px solid'>\
                <span id=s>x</span></td><td id=c style='vertical-align:baseline'><div id=e>\
                y</div></td><td id=b style='border:1px solid'><u></u></td></tr></tbody></table>\
                </div><div id=d></div><table id=t2><tbody id=g2><tr id=r2><td id=f>\
                <u></u></td></tr></tbody></table>";
    // Leaving, then entering again: a node and its new parent (`>`) or its new style. A
    // cell or row moved to table `t2` leaves its table for another one.
    let moves: &[[(&str, &str); 2]] = &[
        [("d", ">a"), ("r", ">a")],
        [("d", ">c"), ("r", ">c")],
        [("d", ">r"), ("g", ">r")],
        [("d", ">g"), ("t", ">g")],
        [("d", ">t"), ("w", ">t")],
        [("r2", ">a"), ("r", ">a")],
        [("g2", ">r"), ("g", ">r")],
        [("t", "display:block"), ("t", "border-collapse:collapse")],
        [("t", "display:flex"), ("t", "border-collapse:collapse")],
        [
            ("t", "border-collapse:separate"),
            ("t", "border-collapse:collapse"),
        ],
        [("g", "display:block"), ("g", "")],
        [("r", "display:block"), ("r", "")],
        [
            ("a", "display:block"),
            ("a", "vertical-align:middle;border:3px solid"),
        ],
        [("c", "display:block"), ("c", "vertical-align:baseline")],
        [("w", "display:none"), ("w", "")],
        [("g", "display:none"), ("g", "")],
    ];
    let apply = |doc: &mut Doc, (id, op): (&str, &str)| {
        let node = doc.id(id);
        match op.strip_prefix('>') {
            Some(child) => {
                let child = doc.id(child);
                doc.store.append_child(node, child).unwrap();
            }
            None => doc.store.set_attribute(node, "style", op).unwrap(),
        }
    };
    let check = |doc: &mut Doc, version: f64, case: &str| {
        doc.relayout(version);
        let mut fresh = LayoutEngine::new();
        fresh.update(&doc.store, &doc.styles, version, (800, 600));
        for id in [
            "w", "t", "g", "r", "a", "s", "c", "e", "b", "d", "t2", "r2", "f",
        ] {
            let node = doc.id(id);
            let rect = |layout: &LayoutEngine| {
                layout.geometry(node).map(|g| (g.x, g.y, g.width, g.height))
            };
            assert_eq!(rect(&doc.layout), rect(&fresh), "#{id} after {case}");
        }
    };
    for (n, &[leave, enter]) in moves.iter().enumerate() {
        // The cells' content: unchanged, an attribute of `s` and `e`, or their style.
        for content in 0..3 {
            for same_relayout in [false, true] {
                if content == 0 && same_relayout {
                    continue;
                }
                let mut doc = layout(html, css);
                let mut version = 2.0;
                for (step, edit) in [leave, enter].into_iter().enumerate() {
                    let case = format!("{edit:?} (move {n}, content {content}, step {step})");
                    for id in ["s", "e"] {
                        let node = doc.id(id);
                        match content {
                            1 => doc
                                .store
                                .set_attribute(node, "name", &format!("q{step}"))
                                .unwrap(),
                            2 => doc
                                .store
                                .set_attribute(node, "style", &format!("font-size:{}px", 20 - step))
                                .unwrap(),
                            _ => {}
                        }
                    }
                    if content != 0 && !same_relayout {
                        check(&mut doc, version, &case);
                        version += 1.0;
                    }
                    apply(&mut doc, edit);
                    check(&mut doc, version, &case);
                    version += 1.0;
                }
            }
        }
    }
}

#[test]
fn cells_of_a_block_row_in_a_row_group_keep_collapsed_borders() {
    // A row group's child is a row whatever its display, so the cells of a display:block
    // row take part in their table's collapsed borders: Chromium 159 gives cell `a` (3,3)
    // 17.64x24 and the table a height of 30. Later relayouts, in the same batch or after
    // it, keep them as a full layout does.
    let css = "body { margin: 0; font: 16px/1 monospace } td { padding: 1px }";
    let html = "<!DOCTYPE html><table id=t style='border-collapse:collapse'><tbody id=g>\
                <tr id=r><td id=a style='border:6px solid'><span id=s>x</span></td>\
                <td id=b style='border:2px solid'>y</td></tr></tbody></table><div id=d></div>\
                <table><tbody id=g2></tbody></table>";
    for (later, batched) in [
        (("d", "width:5px"), false),
        (("d", "color:red"), false),
        (("d", "width:5px"), true),
        (("g2", "display:block"), false),
        (("s", "color:red"), false),
    ] {
        let mut doc = layout(html, css);
        let mut version = 2.0;
        let mut edits = vec![vec![("r", "display:block")], vec![later]];
        if batched {
            edits = vec![vec![("r", "display:block"), later]];
        }
        for edit in edits {
            for (id, style) in edit {
                let node = doc.id(id);
                doc.store.set_attribute(node, "style", style).unwrap();
            }
            doc.relayout(version);
            let mut fresh = LayoutEngine::new();
            fresh.update(&doc.store, &doc.styles, version, (800, 600));
            version += 1.0;
            for id in ["t", "g", "r", "a", "s", "b", "d", "g2"] {
                let node = doc.id(id);
                let rect = |layout: &LayoutEngine| {
                    layout.geometry(node).map(|g| (g.x, g.y, g.width, g.height))
                };
                assert_eq!(rect(&doc.layout), rect(&fresh), "#{id} after {later:?}");
            }
            let (x, y, _, height) = doc.rect("a");
            assert_eq!((x, y, height), (3.0, 3.0, 24.0), "after {later:?}");
            assert_eq!(doc.rect("t").3, 30.0, "after {later:?}");
        }
    }
}

#[test]
fn table_columns_and_row_groups_without_rows() {
    // Measured in Chromium 159. A fixed table's cell keeps its column's width below its
    // padding and borders, in either direction.
    for (rtl, b) in [("", 26.0), (";direction:rtl", 0.0)] {
        let doc = layout(
            &format!(
                "<!DOCTYPE html><table id=t style='table-layout:fixed;width:20px;\
                 border-spacing:0{rtl}'><tr><td id=a style='width:10px;padding:8px'>a\
                 <td id=b>b</tr></table>"
            ),
            TABLE_CSS,
        );
        assert_rects(
            &doc,
            &[("t", 0.0, 0.0, 26.0, 36.0), ("b", b, 0.0, 0.0, 36.0)],
        );
    }
    // Columns without rows sit at the table's top; one past the last column is empty.
    let doc = layout(
        "<!DOCTYPE html><table id=t style='border:3px solid;padding:4px'>\
         <colgroup id=g><col id=c style='width:50px'><col id=d style='width:30px'></colgroup>\
         </table>",
        TABLE_CSS,
    );
    assert_rects(
        &doc,
        &[
            ("t", 0.0, 0.0, 100.0, 14.0),
            ("g", 9.0, 0.0, 82.0, 0.0),
            ("d", 61.0, 0.0, 30.0, 0.0),
        ],
    );
    let doc = layout(
        "<!DOCTYPE html><table id=t style='border:3px solid;padding:4px;width:200px'>\
         <col id=c style='width:30px'><col id=d><col id=e><tr><td id=a>a<td>b</tr></table>",
        TABLE_CSS,
    );
    assert_rects(
        &doc,
        &[
            ("c", 9.0, 9.0, 30.0, 22.0),
            ("d", 41.0, 9.0, 150.0, 22.0),
            ("e", 9.0, 9.0, 0.0, 0.0),
        ],
    );
    // An empty row group sits where the rows before it end, as wide as the rows.
    let doc = layout(
        "<!DOCTYPE html><table id=t style='width:200px;padding:5px;border:2px solid'>\
         <tbody id=f></tbody><tbody><tr><td id=a>a</tr></tbody><tbody id=g></tbody>\
         <tbody><tr><td id=b>b</tr></tbody></table>",
        TABLE_CSS,
    );
    assert_rects(
        &doc,
        &[
            ("f", 9.0, 7.0, 182.0, 0.0),
            ("g", 9.0, 31.0, 182.0, 0.0),
            ("b", 9.0, 33.0, 182.0, 22.0),
        ],
    );
    let doc = layout(
        "<!DOCTYPE html><table id=t style='width:200px'><tbody id=g></tbody></table>",
        TABLE_CSS,
    );
    assert_rects(&doc, &[("g", 0.0, 0.0, 200.0, 0.0)]);
}

#[test]
fn col_span_change_lays_the_table_out_again() {
    // Measured in Chromium 159.
    let mut doc = layout(
        "<!DOCTYPE html><table id=t style='border-spacing:0'><col id=c style='width:90px'>\
         <col style='width:80px'><tr><td>a<td>b<td id=d>d</tr></table>",
        TABLE_CSS,
    );
    assert_rects(&doc, &[("t", 0.0, 0.0, 180.91, 22.0)]);
    let c = doc.id("c");
    doc.store.set_attribute(c, "span", "2").unwrap();
    doc.styles.flush(&mut doc.store, 2.0);
    doc.layout.update(&doc.store, &doc.styles, 2.0, (800, 600));
    assert_rects(
        &doc,
        &[
            ("t", 0.0, 0.0, 260.0, 22.0),
            ("c", 0.0, 0.0, 180.0, 22.0),
            ("d", 180.0, 0.0, 80.0, 22.0),
        ],
    );
}

#[test]
fn tables_are_never_narrower_than_their_content() {
    // Measured in Chromium 159: `max-width` and the width a grid or absolute layout gives
    // don't make a table narrower than its min-content width.
    let inline_blocks = "<u style='display:inline-block;width:100px;height:10px'></u> \
                         <u style='display:inline-block;width:100px;height:10px'></u>";
    for width in ["width:max-content;", ""] {
        let doc = layout(
            &format!(
                "<!DOCTYPE html><div style='width:300px'><div id=t style='display:table;\
                 {width}max-width:50px;font-size:0'>{inline_blocks}</div></div>"
            ),
            TABLE_CSS,
        );
        assert_rects(&doc, &[("t", 0.0, 0.0, 100.0, 40.0)]);
    }
    let cell = "<tr><td id=a><div style='width:100px;height:10px'></div></tr>";
    for html in [
        format!(
            "<div style='display:grid'><table id=t style='max-width:100px'>{cell}</table></div>"
        ),
        format!(
            "<div style='position:relative'><table id=t style='position:absolute;\
             width:max-content;max-width:100px'>{cell}</table></div>"
        ),
        format!(
            "<div style='display:grid;grid-template-columns:50px'><table id=t>{cell}</table></div>"
        ),
    ] {
        let doc = layout(&format!("<!DOCTYPE html>{html}"), TABLE_CSS);
        assert_rects(
            &doc,
            &[("t", 0.0, 0.0, 106.0, 16.0), ("a", 2.0, 2.0, 102.0, 12.0)],
        );
    }
}

#[test]
fn a_cell_aligns_on_a_first_line_that_overflows_its_block() {
    // Measured in Chromium 159: a cell aligns on its first line even when the line
    // overflows a block of a fixed height, in a block or not, so the cell keeps its content
    // at its top and the other cell's span moves down as when the block fits its line. A
    // scroll container clips its baseline to its height, a flex or grid container without
    // lines gives its item's end, and a block without either gives none. Relayouts keep it.
    let line = |x: &str| format!("<div id=x style='font-size:30px;{x}'>A</div>");
    let item = |display: &str| {
        format!(
            "<div style='height:10px'><div id=x style='display:{display}'>\
             <div style='width:20px;height:50px'></div></div></div>"
        )
    };
    for (content, rects) in [
        (line(""), [3.0, 14.0, 53.0]),
        (line("height:10px"), [3.0, 14.0, 53.0]),
        (
            format!("<div style='height:5px'>{}</div>", line("height:10px")),
            [3.0, 14.0, 53.0],
        ),
        (line("height:0"), [3.0, 14.0, 53.0]),
        (line("height:10px;overflow:hidden"), [8.0, 9.0, 48.0]),
        (item("flex"), [3.0, 44.0, 83.0]),
        (item("grid"), [3.0, 44.0, 83.0]),
        (
            "<div style='height:10px'><div id=x style='height:30px'></div></div>".to_owned(),
            [8.0, 9.0, 48.0],
        ),
    ] {
        let mut doc = layout(
            &format!(
                "<!DOCTYPE html><table><tr style='vertical-align:baseline'><td id=a rowspan=2>\
                 {content}<td><span id=y style='font-size:10px'>b</span></tr><tr><td>c</tr>\
                 </table>"
            ),
            TABLE_CSS,
        );
        let rects_of = |doc: &Doc| [doc.rect("x").1, doc.rect("y").1, doc.rect("a").3];
        assert_eq!(rects_of(&doc), rects, "{content}");
        let a = doc.id("a");
        doc.store
            .set_attribute(a, "style", "vertical-align:middle")
            .unwrap();
        doc.relayout(2.0);
        doc.store.set_attribute(a, "style", "").unwrap();
        doc.relayout(3.0);
        assert_eq!(rects_of(&doc), rects, "{content} after relayouts");
    }
}

#[test]
fn cells_align_their_content_vertically() {
    // Measured in Chromium 159. Cells are `vertical-align: middle` by default (the UA
    // sheet's `tr`), and taller cells center a line.
    let doc = layout(
        "<!DOCTYPE html><table style='border-spacing:0'><tr><td style='padding:0'>\
         <span id=s>a</span><td style='padding:0;padding-top:10px'><span id=u>b</span></tr></table>",
        TABLE_CSS,
    );
    assert_rects(
        &doc,
        &[("s", 0.0, 6.0, 8.91, 17.0), ("u", 8.91, 11.0, 8.91, 17.0)],
    );
    // Baseline-aligned cells share their row's baseline.
    let doc = layout(
        "<!DOCTYPE html><table id=t><tr style='vertical-align:baseline'>\
         <td id=a style='font-size:30px;line-height:30px'><span id=s>a</span>\
         <td id=b><span id=u>b</span></tr></table>",
        TABLE_CSS,
    );
    assert_rects(
        &doc,
        &[
            ("t", 0.0, 0.0, 35.59, 36.0),
            ("s", 3.0, 1.0, 16.69, 33.0),
            ("b", 22.69, 2.0, 10.91, 32.0),
            ("u", 23.69, 14.0, 8.91, 17.0),
        ],
    );
    // Without content a cell has no baseline: the row's is its height less the cell's
    // bottom padding.
    let doc = layout(
        "<!DOCTYPE html><table><tr style='vertical-align:baseline'><td id=a></td>\
         <td id=b style='padding-bottom:9px'><span id=u>b</span></tr></table>",
        TABLE_CSS,
    );
    assert_rects(
        &doc,
        &[("a", 2.0, 2.0, 2.0, 30.0), ("u", 7.0, 4.0, 8.91, 17.0)],
    );
    // `middle` and `bottom` over the rows a cell spans, with block content too.
    let doc = layout(
        "<!DOCTYPE html><table id=t><tr><td id=a rowspan=2 style='vertical-align:middle'>\
         <span id=s>a</span><td id=b><div style='height:50px'></div></tr>\
         <tr><td id=c style='vertical-align:bottom'><div style='height:50px'></div>\
         <span id=w>c</span></tr></table>",
        TABLE_CSS,
    );
    assert_rects(
        &doc,
        &[
            ("t", 0.0, 0.0, 26.91, 130.0),
            ("a", 2.0, 2.0, 10.91, 126.0),
            ("s", 3.0, 56.0, 8.91, 17.0),
            ("c", 14.91, 56.0, 10.0, 72.0),
            ("w", 15.91, 108.0, 8.0, 17.0),
        ],
    );
}

#[test]
fn a_collapsing_table_taken_as_a_cell_keeps_its_collapsed_border() {
    // A collapsing table moved into another collapsing table's row (or row group) is a box
    // of the outer table's grid that isn't a cell, and its own table pass gives it its
    // collapsed border. A later relayout that runs the outer table's pass but keeps the
    // inner table's layout keeps that border, as a full layout does.
    let css = "body { margin: 0; font: 16px/1 monospace } td, th { padding: 1px }";
    let html = |outer: &str, cell: &str| {
        format!(
            "<!DOCTYPE html><table id=t style='{outer}'><tbody id=g><tr id=r>\
             <{cell} id=c><span id=s>n</span></{cell}></tr></tbody></table>\
             <div id=d><table id=i style='border-collapse:collapse'><tbody id=ig><tr id=ir>\
             <td id=ic style='border:1px solid'></td></tr></tbody></table></div>"
        )
    };
    for (outer, cell, into, later) in [
        ("border-collapse:collapse", "td", "r", ("s", None)),
        ("border-collapse:collapse", "td", "g", ("s", None)),
        ("border-collapse:collapse", "th", "r", ("s", None)),
        (
            "border-collapse:collapse",
            "td",
            "r",
            ("c", Some("width:30px")),
        ),
        ("", "td", "r", ("s", None)),
    ] {
        let mut doc = layout(&html(outer, cell), css);
        let mut version = 2.0;
        for step in 0..2 {
            if step == 0 {
                let (parent, child) = (doc.id(into), doc.id("i"));
                doc.store.append_child(parent, child).unwrap();
            } else {
                let node = doc.id(later.0);
                match later.1 {
                    Some(style) => doc.store.set_attribute(node, "style", style).unwrap(),
                    None => doc.store.set_text_content(node, "").unwrap(),
                }
            }
            doc.relayout(version);
            let mut fresh = LayoutEngine::new();
            fresh.update(&doc.store, &doc.styles, version, (800, 600));
            version += 1.0;
            for id in ["t", "g", "r", "c", "s", "d", "i", "ig", "ir", "ic"] {
                let node = doc.id(id);
                let rect = |layout: &LayoutEngine| {
                    layout.geometry(node).map(|g| (g.x, g.y, g.width, g.height))
                };
                assert_eq!(
                    rect(&doc.layout),
                    rect(&fresh),
                    "#{id} after step {step} ({outer:?} {cell} into #{into}, then {later:?})"
                );
            }
        }
    }
}

#[test]
fn a_baseline_cell_without_in_flow_content_keeps_its_out_of_flow_static_position() {
    // Measured in Chromium 159: a baseline-aligned cell without in-flow content is shifted
    // to the row's baseline for the row's height (51), but its out-of-flow boxes keep their
    // static position at the cell's top. Any in-flow content, an empty block or an empty
    // line included, moves them with the shift, as a middle or bottom alignment does.
    let css = "body { margin: 0; font: 16px/1 monospace } td, th { padding: 1px }";
    let abs = "<div id=ab style='position:absolute'>x</div>";
    let span = "<span id=ab style='position:absolute'>x</span>";
    let cases: &[(&str, String, f32, Option<f32>)] = &[
        ("baseline", abs.to_owned(), 3.0, None),
        ("baseline", span.to_owned(), 3.0, None),
        ("baseline", format!(" {abs} "), 3.0, None),
        (
            "baseline",
            "<div id=ab style='position:fixed'>x</div>".to_owned(),
            3.0,
            None,
        ),
        (
            "baseline",
            format!("<div id=in style='height:10px'></div>{abs}"),
            23.0,
            Some(13.0),
        ),
        (
            "baseline",
            format!("{abs}<div id=in style='height:10px'></div>"),
            13.0,
            Some(13.0),
        ),
        (
            "baseline",
            format!("<div id=in></div>{abs}"),
            23.0,
            Some(23.0),
        ),
        (
            "baseline",
            format!("<div id=in>{abs}</div>"),
            23.0,
            Some(23.0),
        ),
        (
            "baseline",
            format!("<div id=in style='display:flex'>{abs}</div>"),
            23.0,
            Some(23.0),
        ),
        (
            "baseline",
            format!("<span id=in></span>{span}"),
            23.0,
            Some(23.0),
        ),
        ("middle", abs.to_owned(), 27.5, None),
        ("middle", span.to_owned(), 27.5, None),
        ("bottom", abs.to_owned(), 52.0, None),
    ];
    for (align, content, ab, inner) in cases {
        let doc = layout(
            &format!(
                "<!DOCTYPE html><table><tbody><tr style='vertical-align:{align}'>\
                 <td id=c1>{content}</td><td style='padding-bottom:30px'><div style='height:20px'></div></td></tr>\
                 </tbody></table>"
            ),
            css,
        );
        assert_eq!(doc.rect("c1").3, 51.0, "{align} {content}");
        assert_eq!(doc.rect("ab").1, *ab, "{align} {content}");
        if let Some(y) = inner {
            assert_eq!(doc.rect("in").1, *y, "{align} {content}");
        }
    }
}

#[test]
fn a_block_level_out_of_flow_box_sits_below_its_line_only_after_content() {
    // Measured in Chromium 159: a block-level absolutely positioned box's static position
    // is its line's top unless text, an atomic inline or a span's end comes before it on
    // the line; collapsible spaces, out-of-flow boxes and span starts don't count.
    let abs = "<div id=ab style='position:absolute'>x</div>";
    for (content, y) in [
        (format!("{abs}y"), 0.0),
        (format!("y{abs}"), 16.0),
        (format!(" {abs} y"), 0.0),
        (format!("<span></span>{abs}y"), 16.0),
        (
            format!("<b style='display:inline-block;width:4px;height:4px'></b>{abs}y"),
            16.0,
        ),
        (format!("y<br>{abs}z"), 16.0),
        (
            format!("<span style='position:absolute'>q</span>{abs}y"),
            0.0,
        ),
        (format!("<span>{abs}</span>y"), 0.0),
    ] {
        let doc = layout(
            &format!("<!DOCTYPE html><div>{content}</div>"),
            "body { margin: 0; font: 16px/1 monospace }",
        );
        assert_eq!(doc.rect("ab").1, y, "{content}");
    }
    // In a middle-aligned cell, the box moves with the cell's lines.
    let doc = layout(
        &format!(
            "<!DOCTYPE html><table><tr><td>{abs}y</td>\
             <td style='padding-bottom:30px'><div style='height:20px'></div></td></tr></table>"
        ),
        "body { margin: 0; font: 16px/1 monospace } td { padding: 1px }",
    );
    assert_eq!(doc.rect("ab").1, 3.0 + (49.0 - 16.0) / 2.0);
}

#[test]
fn a_table_taking_a_cells_place_moves_only_the_parts_it_places() {
    // A table moved into another table's row takes a cell's place there and is aligned as
    // one, which moves the rows, row groups, captions and columns its own pass places. A
    // child it doesn't place (a display:block caption, a display:flex row group) keeps
    // its position, which a later layout must not move once more.
    let css = "body { margin: 0; font: 16px/1 monospace } td, th { padding: 1px }";
    for (html, steps, ids) in [
        (
            "<table><tfoot><tr><td></td></tr><tr id=r><td id=c style='vertical-align:super'>\
             word</td></tr></tfoot></table><div><table id=i><caption id=cap \
             style='display:block'></caption><tbody id=g></tbody></table></div>",
            vec![
                vec![("ib", "r", "i", Some("c"))],
                vec![("ap", "r", "i", None)],
            ],
            &["r", "c", "i", "cap", "g"][..],
        ),
        (
            "<div><table id=i><colgroup id=cg></colgroup><tbody id=g></tbody></table></div>\
             <table><tbody><tr><td><canvas id=v></canvas></td></tr><tr id=r>\
             <td id=c style='vertical-align:baseline'>a b c</td></tr></tbody></table>",
            vec![
                vec![
                    ("s", "g", "vertical-align:-3px;display:flex", None),
                    ("ap", "r", "i", None),
                ],
                vec![("s", "v", "float:left;display:flex", None)],
            ],
            &["r", "c", "i", "cg", "g", "v"][..],
        ),
    ] {
        let mut doc = layout(&format!("<!DOCTYPE html>{html}"), css);
        let mut version = 2.0;
        for step in steps {
            for (op, a, b, c) in step {
                let node = doc.id(a);
                if op == "s" {
                    doc.store.set_attribute(node, "style", b).unwrap();
                } else {
                    let child = doc.id(b);
                    let before = c.map(|c| doc.id(c));
                    doc.store.insert_before(node, child, before).unwrap();
                }
            }
            doc.relayout(version);
            let mut fresh = LayoutEngine::new();
            fresh.update(&doc.store, &doc.styles, version, (800, 600));
            for id in ids {
                let node = doc.id(id);
                let rect = |layout: &LayoutEngine| {
                    layout.geometry(node).map(|g| (g.x, g.y, g.width, g.height))
                };
                assert_eq!(
                    rect(&doc.layout),
                    rect(&fresh),
                    "#{id} at {version} in {html}"
                );
            }
            version += 1.0;
        }
    }
}
