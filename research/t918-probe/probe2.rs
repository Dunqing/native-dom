
#[test]
#[ignore]
fn zz_probe() {
    let path = std::env::var("PROBE").unwrap();
    let text = std::fs::read_to_string(path).unwrap();
    let mut lines = text.lines();
    let css = lines.next().unwrap();
    let mut out = String::new();
    for (n, html) in lines.enumerate() {
        if html.trim().is_empty() { continue; }
        let t = std::time::Instant::now();
        let mut parts = html.split('\t');
        let html = parts.next().unwrap();
        let mut doc = layout(&format!("<!DOCTYPE html>{html}"), css);
        let mut v = 2.0;
        while let (Some(id), Some(st)) = (parts.next(), parts.next()) {
            let node = doc.id(id);
            doc.store.set_attribute(node, "style", st).unwrap();
            doc.relayout(v);
            v += 1.0;
        }
        let ms = t.elapsed().as_secs_f64() * 1000.0;
        let ids = crate::query_selector_all(&doc.store, doc.store.document_node(), "[id]").unwrap();
        for id in ids {
            let name = doc.store.attribute(id, "id").unwrap().unwrap().to_owned();
            match doc.layout.geometry(id) {
                Some(g) => out.push_str(&format!("{n} {name} {} {} {} {}\n", g.x, g.y, g.width, g.height)),
                None => out.push_str(&format!("{n} {name} none\n")),
            }
        }
        out.push_str(&format!("{n} #ms {ms:.2}\n"));
    }
    std::fs::write(std::env::var("PROBE_OUT").unwrap(), out).unwrap();
}
