//! Golden compiler tests (testdata/golden/shop/cases.yaml).
//!
//! Every case compiles a semantic query and runs it in DuckDB next to an
//! independently written reference query; the results must match row by row.
//! Needs the `duckdb` CLI on PATH (or `LAKEBI_DUCKDB`). Without it the result
//! comparison is skipped unless `LAKEBI_REQUIRE_DUCKDB=1` (set in CI).
use lakebi_core::compile::{compile, compile_view, CompileOptions, SemanticQuery};
use lakebi_core::ossie::{self, SemanticModel};
use serde_json::Value;
use std::path::{Path, PathBuf};
use std::process::Command;

fn dir() -> PathBuf {
    Path::new(env!("CARGO_MANIFEST_DIR")).join("../../testdata/golden/shop")
}

fn model(file: &str) -> SemanticModel {
    let src = std::fs::read_to_string(dir().join(file)).unwrap();
    let v = ossie::validate(&src);
    assert!(
        v.is_valid(),
        "{file} must be valid Ossie: {:#?}",
        v.diagnostics
    );
    v.model.unwrap()
}

fn cases() -> Value {
    let src = std::fs::read_to_string(dir().join("cases.yaml")).unwrap();
    lakebi_core::yaml::parse(&src).unwrap().0
}

fn duckdb() -> Option<String> {
    let bin = std::env::var("LAKEBI_DUCKDB").unwrap_or_else(|_| "duckdb".into());
    match Command::new(&bin).arg("--version").output() {
        Ok(o) if o.status.success() => Some(bin),
        _ => {
            assert!(
                std::env::var("LAKEBI_REQUIRE_DUCKDB").is_err(),
                "duckdb CLI not found but LAKEBI_REQUIRE_DUCKDB is set"
            );
            None
        }
    }
}

fn run(bin: &str, sql: &str) -> Vec<Value> {
    let data = dir().join("data.sql");
    let out = Command::new(bin)
        .args(["-json", "-c"])
        .arg(format!(".read {}", data.display()))
        .arg("-c")
        .arg(sql)
        .output()
        .unwrap();
    assert!(
        out.status.success(),
        "duckdb failed:\n{}\n--- SQL ---\n{sql}",
        String::from_utf8_lossy(&out.stderr)
    );
    let text = String::from_utf8_lossy(&out.stdout);
    // DuckDB prints non-finite doubles bare; they never belong in results.
    let text = text
        .trim()
        .replace(":Infinity", ":\"Infinity\"")
        .replace(":-Infinity", ":\"-Infinity\"")
        .replace(":NaN", ":\"NaN\"");
    let text = text.as_str();
    if text.is_empty() {
        return vec![];
    }
    serde_json::from_str(text).unwrap_or_else(|e| panic!("bad JSON from duckdb: {e}\n{text}"))
}

/// Numbers (incl. decimals printed as strings) compare with a tolerance.
fn same(a: &Value, b: &Value) -> bool {
    let num = |v: &Value| match v {
        Value::Number(n) => n.as_f64(),
        Value::String(s) => s.parse::<f64>().ok(),
        _ => None,
    };
    match (num(a), num(b)) {
        (Some(x), Some(y)) => (x - y).abs() <= 1e-9 * x.abs().max(y.abs()).max(1.0),
        _ => a == b,
    }
}

fn compile_case(
    case: &Value,
    opts: &CompileOptions,
) -> Result<lakebi_core::compile::Compiled, lakebi_core::compile::CompileError> {
    let query: SemanticQuery = serde_json::from_value(case["query"].clone()).expect("query shape");
    if let Some(view) = case.get("view") {
        return compile_view(
            view["name"].as_str().unwrap(),
            view["sql"].as_str().unwrap(),
            &query,
            opts,
        );
    }
    let file = case
        .get("model")
        .and_then(Value::as_str)
        .unwrap_or("model.ossie.yaml");
    compile(&model(file), &query, opts)
}

#[test]
fn golden_cases_match_reference_sql() {
    let all = cases();
    let opts = CompileOptions {
        today: all["today"].as_str().map(String::from),
        ..Default::default()
    };
    let bin = duckdb();
    let mut failures = Vec::new();
    for case in all["cases"].as_array().unwrap() {
        let name = case["name"].as_str().unwrap();
        let compiled = match compile_case(case, &opts) {
            Ok(c) => c,
            Err(e) => {
                failures.push(format!("{name}: compile error {e}"));
                continue;
            }
        };
        let Some(bin) = &bin else { continue };
        let got = run(bin, &compiled.sql);
        let want = run(bin, case["reference"].as_str().unwrap());
        if got.len() != want.len() {
            failures.push(format!(
                "{name}: {} rows, expected {}\n got: {got:?}\nwant: {want:?}\n sql: {}",
                got.len(),
                want.len(),
                compiled.sql
            ));
            continue;
        }
        for (i, (g, w)) in got.iter().zip(&want).enumerate() {
            let w = w.as_object().unwrap();
            for (col, wv) in w {
                let gv = g.get(col).unwrap_or(&Value::Null);
                if !same(gv, wv) {
                    failures.push(format!(
                        "{name}: row {i} column {col}: got {gv}, expected {wv}\n got: {got:?}\nwant: {want:?}\n sql: {}",
                        compiled.sql
                    ));
                }
            }
        }
    }
    assert!(failures.is_empty(), "\n{}", failures.join("\n\n"));
    if bin.is_none() {
        eprintln!("duckdb CLI not found: compiled all golden cases, skipped result comparison");
    }
}

#[test]
fn refusals_fail_loudly_with_their_code() {
    let all = cases();
    let opts = CompileOptions::default();
    let mut failures = Vec::new();
    for case in all["refusals"].as_array().unwrap() {
        let name = case["name"].as_str().unwrap();
        let want = case["code"].as_str().unwrap();
        match compile_case(case, &opts) {
            Ok(c) => failures.push(format!("{name}: compiled, expected {want}\n{}", c.sql)),
            Err(e) if e.code != want => failures.push(format!("{name}: got {e}, expected {want}")),
            Err(e) => assert!(!e.message.is_empty(), "{name}: empty message"),
        }
    }
    assert!(failures.is_empty(), "\n{}", failures.join("\n"));
}

#[test]
fn reports_tables_and_columns_read() {
    let all = cases();
    let case = &all["cases"][0];
    let c = compile_case(case, &CompileOptions::default()).unwrap();
    let tables: Vec<(String, Vec<String>)> = c
        .tables
        .iter()
        .map(|t| (t.dataset.clone(), t.columns.clone()))
        .collect();
    assert_eq!(
        tables,
        vec![
            (
                "customers".into(),
                vec!["country".into(), "customer_id".into()]
            ),
            (
                "order_lines".into(),
                vec!["amount".into(), "order_id".into()]
            ),
            (
                "orders".into(),
                vec!["customer_id".into(), "order_id".into()]
            ),
        ]
    );
    assert_eq!(c.tables[0].relation, r#""shop"."main"."customers""#);
}

#[test]
fn relations_override_rewrites_sources() {
    let all = cases();
    let mut opts = CompileOptions::default();
    opts.relations
        .insert("shop.main.orders".into(), r#""lk"."sales"."orders""#.into());
    let c = compile_case(&all["cases"][1], &opts).unwrap();
    assert!(
        c.sql.contains(r#"FROM "lk"."sales"."orders" AS "orders""#),
        "{}",
        c.sql
    );
}
