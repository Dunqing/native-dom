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
        let r = std::panic::catch_unwind(std::panic::AssertUnwindSafe(|| {
        let mut out = String::new();
        let mut parts = html.split('\t');
        let html = parts.next().unwrap();
        let mut doc = layout(&format!("<!DOCTYPE html>{html}"), css);
        if std::env::var_os("PROBE_NOVERIFY").is_some() { doc.layout.verify = false; }
        let mut v = 2.0;
        while let (Some(id), Some(st)) = (parts.next(), parts.next()) {
            let (id, batch) = match id.strip_prefix('+') { Some(i) => (i, true), None => (id, false) };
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
            if batch { continue; }
            doc.relayout(v);
            v += 1.0;
        }
        if std::env::var_os("PROBE_FRESH").is_some() { doc.layout = LayoutEngine::new(); doc.layout.verify = false; doc.layout.update(&doc.store, &doc.styles, v, (800, 600)); }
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
        out
        }));
        match r { Ok(o) => out.push_str(&o), Err(e) => {
            let m = e.downcast_ref::<String>().cloned().or_else(|| e.downcast_ref::<&str>().map(|s| s.to_string())).unwrap_or_default();
            out.push_str(&format!("{n} #panic {}\n", m.replace('\n', " ").chars().take(3000).collect::<String>()));
        } }
    }
    std::fs::write(std::env::var("PROBE_OUT").unwrap(), out).unwrap();
}
