use lakebi_core::report::{validate, validate_value};
use lakebi_core::yaml::Spans;
use serde_json::{json, Value};

const EXAMPLE: &str = include_str!("../../../schema/examples/sales-overview.json");

fn example() -> Value {
    serde_json::from_str(EXAMPLE).unwrap()
}
fn codes(v: Value) -> Vec<String> {
    validate_value(v, &Spans::default())
        .diagnostics
        .into_iter()
        .map(|d| format!("{} {}", d.code, d.path))
        .collect()
}
fn find_visual(v: &Value, ty: &str) -> String {
    let vis = v["pages"][0]["visuals"].as_array().unwrap();
    format!(
        "/pages/0/visuals/{}",
        vis.iter().position(|x| x["type"] == ty).unwrap()
    )
}

#[test]
fn example_is_valid_with_positions() {
    let r = validate(EXAMPLE);
    assert!(r.is_valid(), "{:?}", r.diagnostics);
}

#[test]
fn schema_errors_are_located() {
    let src = EXAMPLE.replacen("\"schemaVersion\": 1", "\"schemaVersion\": 2", 1);
    let r = validate(&src);
    assert_eq!(r.diagnostics[0].code, "report.schema");
    assert!(r.diagnostics[0].line.is_some());
}

#[test]
fn rules() {
    // duplicate visual id
    let mut v = example();
    let id = v["pages"][0]["visuals"][0]["id"].clone();
    v["pages"][0]["visuals"][1]["id"] = id;
    assert_eq!(codes(v), ["report.duplicate_id /pages/0/visuals/1/id"]);

    // visual outside the page
    let mut v = example();
    v["pages"][0]["visuals"][0]["position"]["x"] = json!(5000);
    assert_eq!(codes(v), ["report.out_of_page /pages/0/visuals/0/position"]);

    // unknown source on a visual
    let mut v = example();
    let p = find_visual(&v, "bar");
    *v.pointer_mut(&format!("{p}/source")).unwrap() = json!("nope");
    assert_eq!(codes(v), [format!("report.unknown_source {p}/source")]);

    // link to an unknown source
    let mut v = example();
    v["links"][0]["a"] = json!("ghost:orders.country");
    assert_eq!(codes(v), ["report.unknown_source /links/0/a"]);

    // multi-source report: page/report filter without source
    let mut v = example();
    v["filters"][0].as_object_mut().unwrap().remove("source");
    assert_eq!(codes(v), ["report.filter_source_required /filters/0"]);

    // aggregateRef on a model source
    let mut v = example();
    let p = find_visual(&v, "kpi");
    *v.pointer_mut(&format!("{p}/encoding/value")).unwrap() =
        json!({"agg": "sum", "column": "orders.amount"});
    assert_eq!(
        codes(v),
        [format!("report.aggregate_on_model {p}/encoding/value")]
    );

    // metric name on a SQL-view source (table visual in the example uses the view)
    let mut v = example();
    let p = find_visual(&v, "table");
    v.pointer_mut(&format!("{p}/filters"))
        .unwrap()
        .as_array_mut()
        .unwrap()
        .push(json!({"metric": "revenue", "op": ">", "value": 1}));
    let got = codes(v);
    assert!(
        got.iter().any(|c| c.starts_with("report.metric_on_view")),
        "{got:?}"
    );
}
