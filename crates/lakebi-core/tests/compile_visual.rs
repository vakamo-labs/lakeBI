//! Every visual type maps to a query that compiles against the golden model.
use lakebi_core::compile::{compile, visual_query, CompileOptions, Filter};
use lakebi_core::ossie;
use serde_json::{json, Value};

fn model() -> ossie::SemanticModel {
    let p = concat!(
        env!("CARGO_MANIFEST_DIR"),
        "/../../testdata/golden/shop/model.ossie.yaml"
    );
    ossie::validate(&std::fs::read_to_string(p).unwrap())
        .model
        .unwrap()
}

fn visuals() -> Vec<Value> {
    let pos = json!({ "x": 0, "y": 0, "w": 100, "h": 100 });
    let v = |id: &str, ty: &str, enc: Value| json!({ "id": id, "type": ty, "source": "s", "position": pos, "encoding": enc });
    vec![
        v(
            "bar",
            "bar",
            json!({ "category": "customers.country", "series": "products.category", "value": ["revenue", "order_lines.units"] }),
        ),
        v(
            "line",
            "line",
            json!({ "x": "orders.order_date@month", "value": ["revenue"] }),
        ),
        v(
            "area",
            "area",
            json!({ "x": "orders.order_date@quarter", "series": "customers.segment", "value": ["revenue"], "stack": "stacked" }),
        ),
        v(
            "combo",
            "combo",
            json!({ "x": "orders.order_date@month", "bars": ["revenue"], "lines": [{ "of": "revenue", "calc": "running_total" }] }),
        ),
        v(
            "pie",
            "pie",
            json!({ "category": "products.category", "value": "revenue" }),
        ),
        v(
            "scatter",
            "scatter",
            json!({ "x": "revenue", "y": "orders.order_count", "detail": "customers.name", "size": "order_lines.units" }),
        ),
        v(
            "kpi",
            "kpi",
            json!({ "value": "revenue", "comparison": { "type": "year_over_year" } }),
        ),
        v(
            "kpi2",
            "kpi",
            json!({ "value": "revenue", "target": "orders.order_count" }),
        ),
        v(
            "table",
            "table",
            json!({ "columns": ["customers.name", "orders.order_count", "revenue", "customers.country"] }),
        ),
        v(
            "matrix",
            "matrix",
            json!({ "rows": ["customers.country", "customers.name"], "columns": ["orders.order_date@year"], "values": ["revenue"] }),
        ),
        v(
            "treemap",
            "treemap",
            json!({ "group": ["products.category", "products.name"], "value": "revenue" }),
        ),
        v(
            "heatmap",
            "heatmap",
            json!({ "x": "orders.order_date@month", "y": "customers.country", "value": "orders.order_count" }),
        ),
        v(
            "map",
            "map",
            json!({ "region": "customers.country", "value": "revenue" }),
        ),
        v(
            "slicer",
            "slicer",
            json!({ "field": "customers.segment", "mode": "list" }),
        ),
    ]
}

fn duckdb() -> Option<String> {
    let bin = std::env::var("LAKEBI_DUCKDB").unwrap_or_else(|_| "duckdb".into());
    let ok = std::process::Command::new(&bin)
        .arg("--version")
        .output()
        .is_ok_and(|o| o.status.success());
    ok.then_some(bin)
}

/// Compiles, and runs in DuckDB when available.
#[test]
fn every_visual_type_compiles() {
    let m = model();
    let year: Filter = serde_json::from_value(json!({ "field": "orders.order_date", "op": "relative", "relative": { "last": 1, "unit": "year" } })).unwrap();
    let opts = CompileOptions {
        today: Some("2024-07-15".into()),
        ..Default::default()
    };
    for v in visuals() {
        let id = v["id"].as_str().unwrap().to_string();
        let vq = visual_query(&v, std::slice::from_ref(&year), Some(&m))
            .unwrap_or_else(|e| panic!("{id}: {e}"))
            .unwrap();
        let c = compile(&m, &vq.query, &opts).unwrap_or_else(|e| panic!("{id}: {e}"));
        if let Some(bin) = duckdb() {
            let data = concat!(
                env!("CARGO_MANIFEST_DIR"),
                "/../../testdata/golden/shop/data.sql"
            );
            let out = std::process::Command::new(bin)
                .args(["-json", "-c", &format!(".read {data}"), "-c", &c.sql])
                .output()
                .unwrap();
            assert!(
                out.status.success(),
                "{id}: {}\n{}",
                String::from_utf8_lossy(&out.stderr),
                c.sql
            );
        }
        for w in &vq.wells {
            assert!(
                c.columns.iter().any(|col| col.name == w.column),
                "{id}: well {} → missing {}",
                w.well,
                w.column
            );
        }
    }
}

#[test]
fn table_columns_split_into_dimensions_and_measures() {
    let m = model();
    let v = &visuals()[8];
    let vq = visual_query(v, &[], Some(&m)).unwrap().unwrap();
    assert_eq!(
        vq.query.dimensions,
        vec!["customers.name", "customers.country"]
    );
    assert_eq!(vq.query.measures.len(), 2);
    let cols: Vec<&str> = vq.wells.iter().map(|w| w.column.as_str()).collect();
    assert_eq!(cols, vec!["d0", "m0", "m1", "d1"]);
}

#[test]
fn text_visual_has_no_query() {
    let v = json!({ "id": "t", "type": "text", "position": {}, "text": "# Hi" });
    assert!(visual_query(&v, &[], None).unwrap().is_none());
}

#[test]
fn kpi_year_over_year_becomes_previous_year_calc() {
    let v = &visuals()[6];
    let vq = visual_query(v, &[], Some(&model())).unwrap().unwrap();
    assert_eq!(
        serde_json::to_value(&vq.query.measures[1]).unwrap(),
        json!({ "of": "revenue", "calc": "previous_year" })
    );
}
