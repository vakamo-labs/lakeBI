// stdin: JSON lines {"sql": "..."} → stdout: JSON lines {"ok": "...", "err": "..."}
use std::io::{BufRead, Write};
use view_spike::{expand, ViewCtx};
fn main() {
    let ctx = ViewCtx { default_catalog: Some("demo"), default_namespace: &["sales"], alias: "lk" };
    let out = std::io::stdout();
    for line in std::io::stdin().lock().lines() {
        let line = line.unwrap();
        let sql = line.trim();
        if sql.is_empty() { continue; }
        let sql: String = serde_json::from_str::<serde_json::Value>(sql).unwrap()["sql"].as_str().unwrap().to_string();
        let v = match expand(&sql, &ctx) {
            Ok(s) => serde_json::json!({ "ok": s }),
            Err(e) => serde_json::json!({ "err": format!("{e:?}") }),
        };
        writeln!(out.lock(), "{v}").unwrap();
    }
}
