use lakebi_core::ossie::{parse_expression, validate};
use std::fs;

const TD: &str = concat!(env!("CARGO_MANIFEST_DIR"), "/../../testdata/ossie");

fn lines(file: &str) -> Vec<String> {
    fs::read_to_string(format!("{TD}/compliance/{file}"))
        .unwrap()
        .lines()
        .map(str::trim)
        .filter(|l| !l.is_empty() && !l.starts_with('#'))
        .map(String::from)
        .collect()
}

#[test]
fn upstream_models_are_valid() {
    let mut files: Vec<_> = fs::read_dir(format!("{TD}/examples"))
        .unwrap()
        .chain(fs::read_dir(format!("{TD}/compliance")).unwrap())
        .map(|e| e.unwrap().path())
        // core semantic models only: flights.yaml is an ontology-layer document, manifest.yaml is the grader index
        .filter(|p| {
            p.extension().is_some_and(|x| x == "yaml")
                && !p.ends_with("flights.yaml")
                && !p.ends_with("manifest.yaml")
        })
        .collect();
    files.sort();
    let mut bad = vec![];
    for f in &files {
        let v = validate(&fs::read_to_string(f).unwrap());
        let errs: Vec<_> = v
            .diagnostics
            .iter()
            .filter(|d| d.severity == lakebi_core::Severity::Error)
            .collect();
        if !v.is_valid() {
            bad.push(format!("{}: {:?}", f.display(), errs));
        }
    }
    assert!(files.len() >= 15, "found {}", files.len());
    assert!(bad.is_empty(), "{}", bad.join("\n"));
}

#[test]
fn expression_compliance() {
    let accepted: Vec<_> = lines("valid.txt")
        .into_iter()
        .filter(|e| parse_expression(e).is_err())
        .collect();
    let rejected: Vec<_> = lines("invalid.txt")
        .into_iter()
        .filter(|e| parse_expression(e).is_ok())
        .collect();
    println!(
        "valid but rejected ({}):\n  {}",
        accepted.len(),
        accepted.join("\n  ")
    );
    println!(
        "invalid but accepted ({}):\n  {}",
        rejected.len(),
        rejected.join("\n  ")
    );
    assert!(accepted.is_empty() && rejected.is_empty());
}

fn codes(src: &str) -> Vec<(String, Option<u32>)> {
    validate(src)
        .diagnostics
        .into_iter()
        .map(|d| (d.code.to_string(), d.line))
        .collect()
}

#[test]
fn located_errors() {
    // schema: unknown property points at the key
    let src = "version: \"0.3.0.dev0\"\nname: m\ndatasets:\n  - name: a\n    source: t\n    colour: red\n";
    assert_eq!(codes(src), vec![("ossie.schema".into(), Some(6))]);
    // wrong version: one dedicated message at the version line
    assert_eq!(
        codes("version: \"0.1\"\nname: m\ndatasets:\n  - {name: a, source: t}\n"),
        vec![("ossie.version".into(), Some(1))]
    );
    // semantic: duplicate field/metric name, unknown pk, bad relationship, bad expression
    let src = r#"version: "0.3.0.dev0"
name: m
datasets:
  - name: orders
    source: s.orders
    primary_key: [id]
    fields:
      - name: amount
        expression: {sql: amount}
    metrics:
      - name: amount
        expression: {sql: "SUM(amount"}
relationships:
  - name: r
    from: orders
    to: customers
    from_columns: [amount]
    to_columns: [id]
"#;
    let got = codes(src);
    assert!(
        got.contains(&("ossie.unknown_field".into(), Some(6))),
        "{got:?}"
    );
    assert!(
        got.contains(&("ossie.duplicate_name".into(), Some(11))),
        "{got:?}"
    );
    assert!(
        got.contains(&("ossie.expression".into(), Some(12))),
        "{got:?}"
    );
    assert!(
        got.contains(&("ossie.unknown_dataset".into(), Some(16))),
        "{got:?}"
    );
    // LakeBI extension typo → warning, model still valid
    let src = "version: \"0.3.0.dev0\"\nname: m\ndatasets:\n  - name: a\n    source: t\n    fields:\n      - name: c\n        expression: {sql: c}\n        nonportable_extensions:\n          - vendor_name: LakeBI\n            data: {formt: \"0.0\"}\n";
    let v = validate(src);
    assert!(v.is_valid());
    assert_eq!(v.diagnostics[0].code, "lakebi.extension");
    assert_eq!(v.diagnostics[0].line, Some(11));
}
