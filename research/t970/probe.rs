
#[test]
#[ignore]
fn zz_t970() {
    // t970 review probe: T970_IN = css line + one case per line (html \t id \t op ...).
    // Per step: incremental rects vs a fresh full layout ("#stale" lines), then final rects.
    let text = std::fs::read_to_string(std::env::var("T970_IN").unwrap()).unwrap();
    let mut lines = text.lines();
    let css = lines.next().unwrap().to_owned();
    fn rects(doc: &Doc, layout: &LayoutEngine) -> Vec<(String, Option<(f32, f32, f32, f32)>)> {
        crate::query_selector_all(&doc.store, doc.store.document_node(), "[id]")
            .unwrap()
            .into_iter()
            .map(|id| {
                let name = doc.store.attribute(id, "id").unwrap().unwrap().to_owned();
                (name, layout.geometry(id).map(|g| (g.x, g.y, g.width, g.height)))
            })
            .collect()
    }
    let mut out = String::new();
    for (n, case) in lines.enumerate() {
        if case.trim().is_empty() {
            continue;
        }
        let r = std::panic::catch_unwind(std::panic::AssertUnwindSafe(|| {
            let mut o = String::new();
            let mut parts = case.split('\t');
            let html = parts.next().unwrap();
            let mut doc = layout(&format!("<!DOCTYPE html>{html}"), &css);
            let mut version = 2.0;
            let mut step = 1;
            while let (Some(id), Some(op)) = (parts.next(), parts.next()) {
                let node = doc.id(id);
                if let Some(m) = op.strip_prefix('>') {
                    let child = doc.id(m);
                    doc.store.append_child(node, child).unwrap();
                } else if let Some(m) = op.strip_prefix('<') {
                    let (c, r) = m.split_once(',').unwrap();
                    let (child, reference) = (doc.id(c), doc.id(r));
                    doc.store.insert_before(node, child, Some(reference)).unwrap();
                } else if let Some(a) = op.strip_prefix('@') {
                    match a.split_once('=') {
                        Some((k, v)) => doc.store.set_attribute(node, k, v).unwrap(),
                        None => {
                            doc.store.remove_attribute(node, a).unwrap();
                        }
                    }
                } else {
                    doc.store.set_attribute(node, "style", op).unwrap();
                }
                doc.styles.flush(&mut doc.store, version);
                let vr = std::panic::catch_unwind(std::panic::AssertUnwindSafe(|| {
                    doc.layout.update(&doc.store, &doc.styles, version, (800, 600));
                }));
                if let Err(e) = vr {
                    let m = e.downcast_ref::<String>().cloned().or_else(|| e.downcast_ref::<&str>().map(|s| s.to_string())).unwrap_or_default();
                    o.push_str(&format!("{n} #verify {step} {}\n", m.replace('\n', " ").chars().take(200).collect::<String>()));
                    // Engine state after a panic is unknown: stop the sequence.
                    return o;
                }
                let mut full = LayoutEngine::new();
                full.verify = false;
                full.update(&doc.store, &doc.styles, version, (800, 600));
                let a = rects(&doc, &doc.layout);
                let b = rects(&doc, &full);
                for ((name, x), (_, y)) in a.iter().zip(&b) {
                    if x != y {
                        o.push_str(&format!("{n} #stale {step} {name} {x:?} {y:?}\n"));
                    }
                }
                version += 1.0;
                step += 1;
            }
            for (name, r) in rects(&doc, &doc.layout) {
                match r {
                    Some((x, y, w, h)) => o.push_str(&format!("{n} {name} {x} {y} {w} {h}\n")),
                    None => o.push_str(&format!("{n} {name} none\n")),
                }
            }
            o
        }));
        match r {
            Ok(o) => out.push_str(&o),
            Err(e) => {
                let m = e.downcast_ref::<String>().cloned().or_else(|| e.downcast_ref::<&str>().map(|s| s.to_string())).unwrap_or_default();
                out.push_str(&format!("{n} #panic {}\n", m.replace('\n', " ").chars().take(200).collect::<String>()));
            }
        }
    }
    std::fs::write(std::env::var("T970_OUT").unwrap(), out).unwrap();
}
