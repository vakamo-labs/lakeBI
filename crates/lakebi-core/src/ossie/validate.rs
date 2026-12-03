use super::{expr::parse_expression, Extension, SemanticModel, LAKEBI_VENDOR};
use crate::diag::{ptr_push, Diagnostic, Severity};
use crate::yaml::{self, Spans};
use serde::Serialize;
use serde_json::Value;
use std::collections::{HashMap, HashSet};
use std::sync::OnceLock;

const SCHEMA: &str = include_str!("../../../../schema/ossie/0.3.0.dev0/ossie-schema.json");

/// Ossie versions LakeBI reads (ADR-0007). Others are refused with one clear
/// message instead of a cascade of schema errors from a different shape.
pub const SUPPORTED_VERSIONS: &[&str] = &["0.3.0.dev0"];

/// `None` when the document's `version` is one LakeBI reads.
fn version_problem(value: &Value) -> Option<String> {
    let want = SUPPORTED_VERSIONS.join(", ");
    match value.get("version") {
        None | Some(Value::Null) => Some(format!(
            "this file has no `version`; LakeBI reads Ossie {want}. Add `version: \"{}\"` if the model is written for it.",
            SUPPORTED_VERSIONS[0]
        )),
        Some(Value::String(v)) if SUPPORTED_VERSIONS.contains(&v.as_str()) => None,
        Some(v) => {
            let v = v.as_str().map(str::to_string).unwrap_or_else(|| v.to_string());
            let older = v.starts_with("0.1") || v.starts_with("0.2");
            Some(if older {
                format!(
                    "Ossie {v} is not supported: LakeBI reads {want}. Versions 0.1 (used by dbt) and 0.2 have a different shape (e.g. expressions); convert the model to {want} first."
                )
            } else {
                format!("Ossie {v} is not supported: LakeBI reads {want}.")
            })
        }
    }
}

fn validator() -> &'static crate::schema::Schema {
    static V: OnceLock<crate::schema::Schema> = OnceLock::new();
    V.get_or_init(|| {
        crate::schema::Schema::compile(
            "https://github.com/apache/ossie/core-spec/ossie-schema.json",
            SCHEMA,
        )
    })
}

#[derive(Debug, Serialize)]
pub struct Validation {
    /// Present when the document is structurally valid (semantic errors may still exist).
    #[serde(skip_serializing_if = "Option::is_none")]
    pub model: Option<SemanticModel>,
    pub diagnostics: Vec<Diagnostic>,
}

impl Validation {
    pub fn is_valid(&self) -> bool {
        self.model.is_some()
            && !self
                .diagnostics
                .iter()
                .any(|d| d.severity == Severity::Error)
    }
}

/// Validate an Ossie YAML document.
pub fn validate(src: &str) -> Validation {
    let (value, spans) = match yaml::parse(src) {
        Ok(x) => x,
        Err(d) => {
            return Validation {
                model: None,
                diagnostics: vec![d],
            }
        }
    };
    if let Some(msg) = version_problem(&value) {
        return Validation {
            model: None,
            diagnostics: vec![
                Diagnostic::error("ossie.version", "/version", msg).at(spans.find("/version"))
            ],
        };
    }
    let mut diags: Vec<Diagnostic> = validator()
        .errors(&value)
        .into_iter()
        .map(|(path, msg)| {
            Diagnostic::error("ossie.schema", path.clone(), msg).at(spans.find(&path))
        })
        .collect();
    if !diags.is_empty() {
        diags.sort_by_key(|d| (d.line, d.col));
        return Validation {
            model: None,
            diagnostics: diags,
        };
    }
    let model: SemanticModel = match serde_json::from_value(value) {
        Ok(m) => m,
        Err(e) => {
            return Validation {
                model: None,
                diagnostics: vec![Diagnostic::error("ossie.schema", "", e.to_string())],
            }
        }
    };
    semantic(&model, &spans, &mut diags);
    diags.sort_by_key(|d| (d.line, d.col));
    Validation {
        model: Some(model),
        diagnostics: diags,
    }
}

struct Ctx<'a> {
    spans: &'a Spans,
    out: &'a mut Vec<Diagnostic>,
}
impl Ctx<'_> {
    fn err(&mut self, code: &'static str, path: String, msg: String) {
        let at = self.spans.find(&path);
        self.out.push(Diagnostic::error(code, path, msg).at(at));
    }
    fn warn(&mut self, code: &'static str, path: String, msg: String) {
        let at = self.spans.find(&path);
        self.out.push(Diagnostic::warning(code, path, msg).at(at));
    }
}

fn semantic(m: &SemanticModel, spans: &Spans, out: &mut Vec<Diagnostic>) {
    let mut cx = Ctx { spans, out };
    unique(
        &mut cx,
        m.datasets.iter().map(|d| d.name.as_str()),
        "/datasets",
        "dataset",
    );
    unique(
        &mut cx,
        m.relationships.iter().map(|r| r.name.as_str()),
        "/relationships",
        "relationship",
    );
    unique(
        &mut cx,
        m.metrics.iter().map(|r| r.name.as_str()),
        "/metrics",
        "model metric",
    );

    let mut fields_by_ds: HashMap<&str, HashSet<&str>> = HashMap::new();
    for (di, ds) in m.datasets.iter().enumerate() {
        let dp = format!("/datasets/{di}");
        // fields and dataset metrics share one namespace
        let mut seen: HashMap<&str, String> = HashMap::new();
        for (kind, names) in [
            (
                "fields",
                ds.fields
                    .iter()
                    .map(|f| f.name.as_str())
                    .collect::<Vec<_>>(),
            ),
            (
                "metrics",
                ds.metrics.iter().map(|f| f.name.as_str()).collect(),
            ),
        ] {
            for (i, n) in names.into_iter().enumerate() {
                let p = format!("{dp}/{kind}/{i}/name");
                if let Some(first) = seen.get(n) {
                    cx.err(
                        "ossie.duplicate_name",
                        p,
                        format!(
                            "`{n}` is already defined in dataset `{}` ({first})",
                            ds.name
                        ),
                    );
                } else {
                    seen.insert(n, p);
                }
            }
        }
        let fields: HashSet<&str> = ds.fields.iter().map(|f| f.name.as_str()).collect();
        if !ds.fields.is_empty() {
            for (i, k) in ds.primary_key.iter().flatten().enumerate() {
                if !fields.contains(k.as_str()) {
                    cx.err(
                        "ossie.unknown_field",
                        format!("{dp}/primary_key/{i}"),
                        format!("primary key `{k}` is not a field of `{}`", ds.name),
                    );
                }
            }
            for (ui, key) in ds.unique_keys.iter().flatten().enumerate() {
                for (i, k) in key.iter().enumerate() {
                    if !fields.contains(k.as_str()) {
                        cx.err(
                            "ossie.unknown_field",
                            format!("{dp}/unique_keys/{ui}/{i}"),
                            format!("unique key `{k}` is not a field of `{}`", ds.name),
                        );
                    }
                }
            }
        }
        for (i, f) in ds.fields.iter().enumerate() {
            let fp = format!("{dp}/fields/{i}");
            check_expr(&mut cx, &f.expression, &fp);
            lakebi_ext(
                &mut cx,
                &f.nonportable_extensions,
                &fp,
                &["format", "hidden", "folder", "geo"],
            );
        }
        for (i, mt) in ds.metrics.iter().enumerate() {
            let mp = format!("{dp}/metrics/{i}");
            check_expr(&mut cx, &mt.expression, &mp);
            lakebi_ext(&mut cx, &mt.nonportable_extensions, &mp, &["format"]);
        }
        lakebi_ext(&mut cx, &ds.nonportable_extensions, &dp, &[]);
        fields_by_ds.insert(ds.name.as_str(), fields);
    }

    for (ri, r) in m.relationships.iter().enumerate() {
        let rp = format!("/relationships/{ri}");
        for (end, cols, key) in [
            (&r.from, &r.from_columns, "from"),
            (&r.to, &r.to_columns, "to"),
        ] {
            match fields_by_ds.get(end.as_str()) {
                None => cx.err(
                    "ossie.unknown_dataset",
                    format!("{rp}/{key}"),
                    format!("dataset `{end}` does not exist"),
                ),
                Some(fields) if !fields.is_empty() => {
                    for (i, c) in cols.iter().enumerate() {
                        if !fields.contains(c.as_str()) {
                            cx.err(
                                "ossie.unknown_field",
                                format!("{rp}/{key}_columns/{i}"),
                                format!("`{c}` is not a field of `{end}`"),
                            );
                        }
                    }
                }
                _ => {}
            }
        }
        if r.from_columns.len() != r.to_columns.len() {
            cx.err(
                "ossie.relationship_arity",
                format!("{rp}/to_columns"),
                format!(
                    "{} from_columns but {} to_columns",
                    r.from_columns.len(),
                    r.to_columns.len()
                ),
            );
        }
    }
    for (i, mt) in m.metrics.iter().enumerate() {
        let mp = format!("/metrics/{i}");
        check_expr(&mut cx, &mt.expression, &mp);
        lakebi_ext(&mut cx, &mt.nonportable_extensions, &mp, &["format"]);
    }
    lakebi_ext(&mut cx, &m.nonportable_extensions, "", &["erLayout"]);
}

fn unique<'a>(cx: &mut Ctx, names: impl Iterator<Item = &'a str>, base: &str, what: &str) {
    let mut seen = HashSet::new();
    for (i, n) in names.enumerate() {
        if !seen.insert(n) {
            cx.err(
                "ossie.duplicate_name",
                format!("{base}/{i}/name"),
                format!("duplicate {what} name `{n}`"),
            );
        }
    }
}

/// OSSIE_SQL_2026 (`sql` or dialect entry) and ANSI_SQL entries must parse; other dialects are opaque.
fn check_expr(cx: &mut Ctx, e: &super::Expression, base: &str) {
    if let Some(sql) = &e.sql {
        if let Err(msg) = parse_expression(sql) {
            cx.err("ossie.expression", format!("{base}/expression/sql"), msg);
        }
    }
    for (i, d) in e.dialects.iter().enumerate() {
        if d.dialect == "OSSIE_SQL_2026" || d.dialect == "ANSI_SQL" {
            if let Err(msg) = parse_expression(&d.expression) {
                cx.err(
                    "ossie.expression",
                    format!("{base}/expression/dialects/{i}/expression"),
                    format!("{}: {msg}", d.dialect),
                );
            }
        }
    }
}

/// LakeBI's own extension section (ADR-0028): known keys only, so typos surface.
fn lakebi_ext(cx: &mut Ctx, exts: &[Extension], base: &str, allowed: &[&str]) {
    let lakebi: Vec<_> = exts
        .iter()
        .enumerate()
        .filter(|(_, e)| e.vendor_name == LAKEBI_VENDOR)
        .collect();
    if lakebi.len() > 1 {
        cx.warn(
            "lakebi.extension",
            format!("{base}/nonportable_extensions/{}", lakebi[1].0),
            "more than one LakeBI extension; only the first is used".into(),
        );
    }
    if let Some((i, e)) = lakebi.first() {
        if let Value::Object(map) = &e.data {
            for k in map.keys() {
                if !allowed.contains(&k.as_str()) {
                    cx.warn(
                        "lakebi.extension",
                        ptr_push(&format!("{base}/nonportable_extensions/{i}/data"), k),
                        format!(
                            "unknown LakeBI key `{k}` here (allowed: {})",
                            if allowed.is_empty() {
                                "none".into()
                            } else {
                                allowed.join(", ")
                            }
                        ),
                    );
                }
            }
        }
    }
}

#[cfg(test)]
mod version_tests {
    use super::*;
    fn code(src: &str) -> Vec<String> {
        validate(src)
            .diagnostics
            .into_iter()
            .map(|d| format!("{}: {}", d.code, d.message))
            .collect()
    }
    #[test]
    fn refuses_other_versions_with_one_message() {
        let d = code("version: \"0.1.0\"\nname: m\ndatasets: []\n");
        assert_eq!(d.len(), 1);
        assert!(
            d[0].starts_with("ossie.version: Ossie 0.1.0 is not supported"),
            "{d:?}"
        );
        assert!(d[0].contains("dbt"));
        let d = code("name: m\ndatasets: []\n");
        assert!(
            d[0].starts_with("ossie.version: this file has no `version`"),
            "{d:?}"
        );
        let d = code("version: 0.4.0\nname: m\n");
        assert_eq!(
            d,
            vec![
                "ossie.version: Ossie 0.4.0 is not supported: LakeBI reads 0.3.0.dev0.".to_string()
            ]
        );
    }
}
