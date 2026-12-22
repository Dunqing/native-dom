
#[test]
#[ignore]
fn zz_fuzz() {
    // t965: like zz_probe, but prints every element's rect after each step too.
    let path = std::env::var("PROBE").unwrap();
    let text = std::fs::read_to_string(path).unwrap();
    let mut lines = text.lines();
    let css = lines.next().unwrap();
    let mut out = String::new();
    fn dump(doc: &Doc, n: usize, step: &str, out: &mut String) {
        let ids = crate::query_selector_all(&doc.store, doc.store.document_node(), "[id]").unwrap();
        for id in ids {
            let name = doc.store.attribute(id, "id").unwrap().unwrap().to_owned();
            match doc.layout.geometry(id) {
                Some(g) => out.push_str(&format!("{n} {step}{name} {} {} {} {}\n", g.x, g.y, g.width, g.height)),
                None => out.push_str(&format!("{n} {step}{name} none\n")),
            }
        }
    }
    for (n, html) in lines.enumerate() {
        if html.trim().is_empty() { continue; }
        let r = std::panic::catch_unwind(std::panic::AssertUnwindSafe(|| {
            let mut out = String::new();
            let mut parts = html.split('\t');
            let html = parts.next().unwrap();
            let mut doc = layout(&format!("<!DOCTYPE html>{html}"), css);
            dump(&doc, n, "~0:", &mut out);
            let mut v = 2.0;
            let mut step = 1;
            while let (Some(id), Some(st)) = (parts.next(), parts.next()) {
                let node = doc.id(id);
                if let Some(m) = st.strip_prefix('>') {
                    let child = doc.id(m);
                    doc.store.append_child(node, child).unwrap();
                } else if let Some(a) = st.strip_prefix('@') {
                    match a.split_once('=') {
                        Some((k, v)) => doc.store.set_attribute(node, k, v).unwrap(),
                        None => { doc.store.remove_attribute(node, a).unwrap(); }
                    }
                } else {
                    doc.store.set_attribute(node, "style", st).unwrap();
                }
                doc.relayout(v);
                v += 1.0;
                dump(&doc, n, &format!("~{step}:"), &mut out);
                step += 1;
            }
            dump(&doc, n, "", &mut out);
            out
        }));
        match r { Ok(o) => out.push_str(&o), Err(e) => {
            let m = e.downcast_ref::<String>().cloned().or_else(|| e.downcast_ref::<&str>().map(|s| s.to_string())).unwrap_or_default();
            out.push_str(&format!("{n} #panic {}\n", m.replace('\n', " ").chars().take(300).collect::<String>()));
        } }
    }
    std::fs::write(std::env::var("PROBE_OUT").unwrap(), out).unwrap();
}
