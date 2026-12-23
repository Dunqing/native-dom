
// t968 probe (review harness, not committed). Cases file: first line CSS, then one case per
// line: html, then tab-separated steps; a step is ops joined by " ;; ", an op's fields by '|'.
// Ops: s|id|style, a|id|name|value, r|id|name, ap|parent|child, ib|parent|child|ref,
// rm|id, tx|id|text. T968_MODE=verify keeps debug verify on; fresh turns it off and compares
// every element with a fresh engine after each relayout.
#[test]
#[ignore]
fn zz_t968() {
    let text = std::fs::read_to_string(std::env::var("T968_CASES").unwrap()).unwrap();
    let fresh_mode = std::env::var("T968_MODE").as_deref() == Ok("fresh");
    let mut lines = text.lines();
    let css = lines.next().unwrap().to_owned();
    let mut out = String::new();
    let geom = |e: &LayoutEngine, id: NodeId| e.geometry(id).map(|g| (g.x, g.y, g.width, g.height));
    for (n, line) in lines.enumerate() {
        if line.trim().is_empty() {
            continue;
        }
        let step_at = std::cell::Cell::new(0usize);
        let r = std::panic::catch_unwind(std::panic::AssertUnwindSafe(|| {
            let mut fields = line.split('\t');
            let html = fields.next().unwrap();
            let mut doc = layout(&format!("<!DOCTYPE html>{html}"), &css);
            if fresh_mode {
                doc.layout.verify = false;
            }
            let mut first_diff = None;
            let mut detached: std::collections::HashMap<String, NodeId> = Default::default();
            let mut v = 2.0;
            for (k, step) in fields.enumerate() {
                step_at.set(k + 1);
                for op in step.split(" ;; ").filter(|o| !o.is_empty()) {
                    let f: Vec<&str> = op.split('|').collect();
                    match f[0] {
                        "s" => doc.store.set_attribute(doc.id(f[1]), "style", f[2]).unwrap(),
                        "a" => doc.store.set_attribute(doc.id(f[1]), f[2], f[3]).unwrap(),
                        "r" => {
                            doc.store.remove_attribute(doc.id(f[1]), f[2]).unwrap();
                        }
                        "ap" => {
                            let (p, c) = (doc.id(f[1]), detached.get(f[2]).copied().unwrap_or_else(|| doc.id(f[2])));
                            doc.store.append_child(p, c).unwrap();
                        }
                        "ib" => {
                            let (p, c, r) = (doc.id(f[1]), detached.get(f[2]).copied().unwrap_or_else(|| doc.id(f[2])), doc.id(f[3]));
                            doc.store.insert_before(p, c, Some(r)).unwrap();
                        }
                        "rm" => {
                            let c = doc.id(f[1]);
                            let p = doc.store.node(c).unwrap().parent.unwrap();
                            doc.store.remove_child(p, c).unwrap();
                            detached.insert(f[1].to_owned(), c);
                        }
                        "tx" => doc.store.set_text_content(doc.id(f[1]), f[2]).unwrap(),
                        o => panic!("bad op {o}"),
                    }
                }
                doc.relayout(v);
                if fresh_mode && first_diff.is_none() {
                    let mut fresh = LayoutEngine::new();
                    fresh.verify = false;
                    fresh.update(&doc.store, &doc.styles, v, (800, 600));
                    let all = crate::query_selector_all(&doc.store, doc.store.document_node(), "*").unwrap();
                    for &id in &all {
                        let (a, b) = (geom(&doc.layout, id), geom(&fresh, id));
                        if a != b {
                            let name = doc.store.attribute(id, "id").ok().flatten().unwrap_or("?").to_owned();
                            first_diff = Some(format!("diff step {} {name} {a:?} fresh {b:?}", k + 1));
                            break;
                        }
                    }
                }
                v += 1.0;
            }
            let all = crate::query_selector_all(&doc.store, doc.store.document_node(), "[id]").unwrap();
            let mut final_geom = String::new();
            for &id in &all {
                let name = doc.store.attribute(id, "id").unwrap().unwrap();
                final_geom.push_str(&format!("{name}={:?};", geom(&doc.layout, id)));
            }
            (first_diff, final_geom)
        }));
        match r {
            Ok((Some(d), g)) => out.push_str(&format!("{n}\t{d}\t{g}\n")),
            Ok((None, g)) => out.push_str(&format!("{n}\tok\t{g}\n")),
            Err(e) => {
                let m = e
                    .downcast_ref::<String>()
                    .cloned()
                    .or_else(|| e.downcast_ref::<&str>().map(|s| s.to_string()))
                    .unwrap_or_default();
                let m: String = m.replace(['\n', '\t'], " ").chars().take(240).collect();
                out.push_str(&format!("{n}\tpanic step {} {m}\t\n", step_at.get()));
            }
        }
    }
    std::fs::write(std::env::var("T968_OUT").unwrap(), out).unwrap();
}

#[test]
#[ignore]
fn zz_probe() {
    // t967: like t962's probe; with PROBE_FRESH, verify is off and each relayout is
    // compared with a fresh engine on the same DOM (release-like geometry).
    let path = std::env::var("PROBE").unwrap();
    let text = std::fs::read_to_string(path).unwrap();
    let fresh_check = std::env::var_os("PROBE_FRESH").is_some();
    let mut lines = text.lines();
    let css = lines.next().unwrap();
    let mut out = String::new();
    for (n, html) in lines.enumerate() {
        if html.trim().is_empty() { continue; }
        let r = std::panic::catch_unwind(std::panic::AssertUnwindSafe(|| {
        let mut out = String::new();
        let mut parts = html.split('\t');
        let html = parts.next().unwrap();
        let mut doc = layout(&format!("<!DOCTYPE html>{html}"), css);
        if fresh_check || std::env::var_os("PROBE_NOVERIFY").is_some() { doc.layout.verify = false; }
        let ids = crate::query_selector_all(&doc.store, doc.store.document_node(), "[id]").unwrap();
        let mut v = 2.0;
        let mut step = 0;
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
            step += 1;
            if fresh_check {
                let mut fresh = LayoutEngine::new();
                fresh.verify = false;
                fresh.update(&doc.store, &doc.styles, v, (800, 600));
                for &id in &ids {
                    let a = doc.layout.geometry(id).map(|g| (g.x, g.y, g.width, g.height));
                    let b = fresh.geometry(id).map(|g| (g.x, g.y, g.width, g.height));
                    if a != b {
                        let name = doc.store.attribute(id, "id").unwrap().unwrap().to_owned();
                        out.push_str(&format!("{n} #diff step {step} {name} {a:?} fresh {b:?}\n"));
                        break;
                    }
                }
            }
            v += 1.0;
        }
        for &id in &ids {
            let name = doc.store.attribute(id, "id").unwrap().unwrap().to_owned();
            match doc.layout.geometry(id) {
                Some(g) => out.push_str(&format!("{n} {name} {} {} {} {}\n", g.x, g.y, g.width, g.height)),
                None => out.push_str(&format!("{n} {name} none\n")),
            }
        }
        out
        }));
        match r { Ok(o) => out.push_str(&o), Err(e) => {
            let m = e.downcast_ref::<String>().cloned().or_else(|| e.downcast_ref::<&str>().map(|s| s.to_string())).unwrap_or_default();
            out.push_str(&format!("{n} #panic {}\n", m.replace('\n', " ").chars().take(300).collect::<String>()));
        } }
    }
    std::fs::write(std::env::var("PROBE_OUT").unwrap(), out).unwrap();
}
