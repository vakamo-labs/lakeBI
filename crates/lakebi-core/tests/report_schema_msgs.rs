use lakebi_core::report::validate_value;
use lakebi_core::yaml::Spans;
use serde_json::{json, Value};

fn msgs(v: Value) -> Vec<String> {
    validate_value(v, &Spans::default())
        .diagnostics
        .into_iter()
        .map(|d| format!("{} {}: {}", d.code, d.path, d.message))
        .collect()
}

type Mutation<'a> = Box<dyn Fn(&mut Value) + 'a>;

/// The phase-0 negative cases, now as tests, with readable messages.
#[test]
fn negative_cases_have_readable_messages() {
    let base: Value =
        serde_json::from_str(include_str!("../../../schema/examples/sales-overview.json")).unwrap();
    let vis = |v: &Value, t: &str| {
        v["pages"][0]["visuals"]
            .as_array()
            .unwrap()
            .iter()
            .position(|x| x["type"] == t)
            .unwrap()
    };
    let cases: Vec<(&str, Mutation)> = vec![
        (
            "fieldRef without dot",
            Box::new(|v| {
                let i = vis(v, "bar");
                v["pages"][0]["visuals"][i]["encoding"]["category"] = json!("country");
            }),
        ),
        (
            "model and view",
            Box::new(|v| {
                v["sources"][0]["view"] = json!("0195f0a1-0000-7000-8000-000000000001");
            }),
        ),
        (
            "between with 1 value",
            Box::new(|v| {
                v["filters"][0] = json!({"source": "sales", "field": "orders.amount", "op": "between", "values": [1]});
            }),
        ),
        (
            "text with encoding",
            Box::new(|v| {
                let i = vis(v, "text");
                v["pages"][0]["visuals"][i]["encoding"] = json!({"value": "x"});
            }),
        ),
        (
            "unknown property",
            Box::new(|v| {
                v["pages"][0]["colour"] = json!("red");
            }),
        ),
        (
            "bar without source",
            Box::new(|v| {
                let i = vis(v, "bar");
                v["pages"][0]["visuals"][i]
                    .as_object_mut()
                    .unwrap()
                    .remove("source");
            }),
        ),
    ];
    for (name, f) in cases {
        let mut v = base.clone();
        f(&mut v);
        let m = msgs(v);
        println!("{name}:\n  {}", m.join("\n  "));
        assert!(
            !m.is_empty() && m.len() <= 4,
            "{name}: {} messages",
            m.len()
        );
    }
}
