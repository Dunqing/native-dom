import sys,re
root=sys.argv[1]
p=root+'/packages/native-core/src/layout/tree.rs'
s=open(p).read()
s=s.replace("compute_cached_layout(self, node, inputs, |tree, node, inputs| {","compute_cached_layout(self, node, inputs, |tree, node, inputs| {\n            T958_COMPUTES.fetch_add(1, std::sync::atomic::Ordering::Relaxed);")
s+="\npub static T958_COMPUTES: std::sync::atomic::AtomicUsize = std::sync::atomic::AtomicUsize::new(0);\n"
open(p,'w').write(s)
t=root+'/packages/native-core/src/layout/tests.rs'
open(t,'a').write(r'''
#[test]
fn t958_depth_counts() {
    use std::sync::atomic::Ordering::Relaxed;
    let svg = "<svg viewBox='0 0 40 20'></svg>";
    let leaf = format!("<div style='width:30px;min-width:0'></div>{svg}");
    for (name, wrapper) in [
        ("inner", "<div style='display:flex;flex:1;min-width:0'><div style='width:10px;min-width:0'></div>{}</div>"),
        ("every", "<div style='display:flex;flex:1;min-width:0'>SVG{}</div>"),
        ("inline", "<div style='display:inline-flex'>SVG{}</div>"),
        ("none", "<div style='display:flex;flex:1;min-width:0'><div style='width:10px;min-width:0'></div>{}</div>"),
    ] {
        let mut counts = vec![];
        for d in 1..=12 {
            let mut h = if name == "none" { "<div style='width:30px;min-width:0'></div><div></div>".to_string() } else { leaf.clone() };
            for _ in 0..d { h = wrapper.replace("SVG", svg).replace("{}", &h); }
            let mut doc = layout(&format!("<!DOCTYPE html><div id=wrap style='width:400px'>{h}</div>"), "body { margin: 0 }");
            let wrap = doc.id("wrap");
            let before = super::tree::T958_COMPUTES.load(Relaxed);
            for (i, w) in [300, 350, 320].iter().enumerate() {
                doc.store.set_attribute(wrap, "style", &format!("width:{w}px")).unwrap();
                doc.relayout(i as f64 + 2.0);
            }
            counts.push(super::tree::T958_COMPUTES.load(Relaxed) - before);
        }
        eprintln!("{name}: {counts:?}");
    }
}
''')
