
#[test]
#[ignore]
fn zz_t968_depth() {
    // Nested tables whose baseline cells hold their next level in a fixed-height block, so
    // each cell's measure has no baseline. Times a first layout and two relayouts per depth.
    fn level(k: usize, block: &str) -> String {
        if k == 0 {
            return "x".to_owned();
        }
        format!(
            "<table><tbody><tr><td style='vertical-align:baseline'><div style='{block}'>{}</div></td><td style='vertical-align:baseline'>y</td></tr></tbody></table>",
            level(k - 1, block)
        )
    }
    let max: usize = std::env::var("DEPTH_MAX").map(|v| v.parse().unwrap()).unwrap_or(12);
    for block in ["height:10px", "height:10px;overflow:hidden", "display:flex;height:10px"] {
        for d in 1..=max {
            let html = format!("<!DOCTYPE html><div id=w style='width:700px'><div id=f>{}</div></div>", level(d, block));
            let t0 = std::time::Instant::now();
            let mut doc = layout(&html, "body{margin:0;font:16px/1 monospace} td{padding:1px}");
            doc.layout.verify = false;
            let t1 = t0.elapsed();
            let w = doc.id("w");
            doc.store.set_attribute(w, "style", "width:650px").unwrap();
            let t2 = std::time::Instant::now();
            doc.relayout(2.0);
            let t3 = t2.elapsed();
            doc.store.set_attribute(w, "style", "width:30px").unwrap();
            let t4 = std::time::Instant::now();
            doc.relayout(3.0);
            let t5 = t4.elapsed();
            let g = doc.layout.geometry(doc.id("f")).map(|g| (g.width, g.height));
            println!("{block}\tdepth {d}\tfirst {:?}\trelayout {:?}\tnarrow {:?}\t{g:?}", t1, t3, t5);
        }
    }
}
