//! Report documents (`lakebi-report`, schemaVersion 1): JSON Schema + rules the schema can't express.
use crate::diag::{Diagnostic, Severity};
use crate::yaml::{self, Spans};
use serde::Serialize;
use serde_json::Value;
use std::collections::{HashMap, HashSet};
use std::sync::OnceLock;

pub const SCHEMA_VERSION: u64 = 1;
const SCHEMA: &str = include_str!("../../../../schema/report.schema.json");

fn validator() -> &'static crate::schema::Schema {
    static V: OnceLock<crate::schema::Schema> = OnceLock::new();
    V.get_or_init(|| {
        crate::schema::Schema::compile("https://lakebi.dev/schema/report.schema.json", SCHEMA)
    })
}

#[derive(Debug, Serialize)]
pub struct Validation {
    #[serde(skip_serializing_if = "Option::is_none")]
    pub report: Option<Value>,
    pub diagnostics: Vec<Diagnostic>,
}
impl Validation {
    pub fn is_valid(&self) -> bool {
        self.report.is_some()
            && !self
                .diagnostics
                .iter()
                .any(|d| d.severity == Severity::Error)
    }
}

/// Validate report JSON text (positions included).
pub fn validate(src: &str) -> Validation {
    match yaml::parse(src) {
        Ok((v, spans)) => validate_value(v, &spans),
        Err(d) => Validation {
            report: None,
            diagnostics: vec![d],
        },
    }
}

/// Validate an already-parsed report (e.g. after applying a JSON Patch); no positions.
pub fn validate_value(v: Value, spans: &Spans) -> Validation {
    let mut diags: Vec<Diagnostic> = validator()
        .errors(&v)
        .into_iter()
        .map(|(path, msg)| {
            Diagnostic::error("report.schema", path.clone(), msg).at(spans.find(&path))
        })
        .collect();
    if diags.is_empty() {
        rules(&v, spans, &mut diags);
    }
    diags.sort_by_key(|d| (d.line, d.col));
    let ok = !diags.iter().any(|d| d.code == "report.schema");
    Validation {
        report: ok.then_some(v),
        diagnostics: diags,
    }
}

#[derive(Clone, Copy, PartialEq)]
enum Kind {
    Model,
    View,
}

fn arr<'a>(v: &'a Value, k: &str) -> &'a [Value] {
    v.get(k)
        .and_then(Value::as_array)
        .map(Vec::as_slice)
        .unwrap_or(&[])
}
fn s<'a>(v: &'a Value, k: &str) -> Option<&'a str> {
    v.get(k).and_then(Value::as_str)
}

struct Cx<'a> {
    spans: &'a Spans,
    out: &'a mut Vec<Diagnostic>,
    sources: HashMap<String, Kind>,
}
impl Cx<'_> {
    fn err(&mut self, code: &'static str, path: String, msg: String) {
        let at = self.spans.find(&path);
        self.out.push(Diagnostic::error(code, path, msg).at(at));
    }
    fn source_ref(&mut self, id: &str, path: String) -> Option<Kind> {
        let k = self.sources.get(id).copied();
        if k.is_none() {
            self.err(
                "report.unknown_source",
                path,
                format!("source `{id}` is not defined"),
            );
        }
        k
    }
}

/// Measure-only encoding wells per visual type (strings there are metric refs).
fn measure_wells(t: &str) -> &'static [&'static str] {
    match t {
        "bar" | "line" | "area" | "pie" | "treemap" | "heatmap" | "map" => &["value"],
        "combo" => &["bars", "lines"],
        "scatter" => &["x", "y", "size"],
        "kpi" => &["value", "comparison", "target"],
        "matrix" => &["values"],
        _ => &[],
    }
}

fn rules(r: &Value, spans: &Spans, out: &mut Vec<Diagnostic>) {
    let mut cx = Cx {
        spans,
        out,
        sources: HashMap::new(),
    };
    for (i, src) in arr(r, "sources").iter().enumerate() {
        let id = s(src, "id").unwrap_or_default().to_string();
        let kind = if src.get("model").is_some() {
            Kind::Model
        } else {
            Kind::View
        };
        if cx.sources.insert(id.clone(), kind).is_some() {
            cx.err(
                "report.duplicate_id",
                format!("/sources/{i}/id"),
                format!("duplicate source id `{id}`"),
            );
        }
    }
    let multi = cx.sources.len() > 1;

    for (i, l) in arr(r, "links").iter().enumerate() {
        let (a, b) = (s(l, "a").unwrap_or_default(), s(l, "b").unwrap_or_default());
        let sa = a.split(':').next().unwrap_or_default();
        let sb = b.split(':').next().unwrap_or_default();
        cx.source_ref(sa, format!("/links/{i}/a"));
        cx.source_ref(sb, format!("/links/{i}/b"));
        if sa == sb {
            cx.err(
                "report.link_same_source",
                format!("/links/{i}/b"),
                "a link must connect two different sources".into(),
            );
        }
    }
    filters(&mut cx, arr(r, "filters"), "/filters", None, multi);

    let mut page_ids = HashSet::new();
    let mut visual_ids: HashMap<String, String> = HashMap::new();
    for (pi, page) in arr(r, "pages").iter().enumerate() {
        let pp = format!("/pages/{pi}");
        let pid = s(page, "id").unwrap_or_default();
        if !page_ids.insert(pid.to_string()) {
            cx.err(
                "report.duplicate_id",
                format!("{pp}/id"),
                format!("duplicate page id `{pid}`"),
            );
        }
        let (pw, ph) = (
            page["size"]["w"].as_i64().unwrap_or(0),
            page["size"]["h"].as_i64().unwrap_or(0),
        );
        filters(
            &mut cx,
            arr(page, "filters"),
            &format!("{pp}/filters"),
            None,
            multi,
        );

        for (vi, vis) in arr(page, "visuals").iter().enumerate() {
            let vp = format!("{pp}/visuals/{vi}");
            let vid = s(vis, "id").unwrap_or_default().to_string();
            if let Some(first) = visual_ids.insert(vid.clone(), vp.clone()) {
                cx.err(
                    "report.duplicate_id",
                    format!("{vp}/id"),
                    format!("visual id `{vid}` is already used at {first}"),
                );
            }
            let pos = &vis["position"];
            let (x, y, w, h) = (
                pos["x"].as_i64().unwrap_or(0),
                pos["y"].as_i64().unwrap_or(0),
                pos["w"].as_i64().unwrap_or(0),
                pos["h"].as_i64().unwrap_or(0),
            );
            if x + w > pw || y + h > ph {
                cx.err(
                    "report.out_of_page",
                    format!("{vp}/position"),
                    format!(
                        "visual ends at ({}, {}) outside the {pw}×{ph} page",
                        x + w,
                        y + h
                    ),
                );
            }
            let kind = s(vis, "source").and_then(|sid| cx.source_ref(sid, format!("{vp}/source")));
            let t = s(vis, "type").unwrap_or_default();
            if let (Some(kind), Some(enc)) = (kind, vis.get("encoding")) {
                for well in measure_wells(t) {
                    if let Some(m) = enc.get(*well) {
                        measure(&mut cx, m, &format!("{vp}/encoding/{well}"), kind, true);
                    }
                }
                // mixed wells (table columns, …): only the aggregate-on-model rule applies
                if t == "table" {
                    for (ci, c) in arr(enc, "columns").iter().enumerate() {
                        measure(
                            &mut cx,
                            c,
                            &format!("{vp}/encoding/columns/{ci}"),
                            kind,
                            false,
                        );
                    }
                }
                if t == "slicer" {
                    if let Some(d) = enc.get("default") {
                        filters(
                            &mut cx,
                            std::slice::from_ref(d),
                            &format!("{vp}/encoding/default"),
                            Some(kind),
                            false,
                        );
                    }
                }
            }
            filters(
                &mut cx,
                arr(vis, "filters"),
                &format!("{vp}/filters"),
                kind,
                false,
            );
            if let (Some(kind), Some(by)) = (kind, vis.pointer("/sort/by")) {
                measure(&mut cx, by, &format!("{vp}/sort/by"), kind, false);
            }
        }
    }
}

/// `strict`: position holds only measures, so a bare string is a metric ref.
fn measure(cx: &mut Cx, m: &Value, path: &str, kind: Kind, strict: bool) {
    match m {
        Value::Array(items) => for (i, it) in items.iter().enumerate() { measure(cx, it, &format!("{path}/{i}"), kind, strict) },
        Value::Object(o) if o.contains_key("of") => measure(cx, &o["of"], &format!("{path}/of"), kind, true),
        Value::Object(o) if o.contains_key("agg") && kind == Kind::Model =>
            cx.err("report.aggregate_on_model", path.to_string(), "aggregates ({agg, column}) are for SQL-view sources; use an Ossie metric".into()),
        Value::String(name) if strict && kind == Kind::View =>
            cx.err("report.metric_on_view", path.to_string(), format!("`{name}` looks like a metric, but SQL-view sources have none; use {{\"agg\": …, \"column\": …}}")),
        _ => {}
    }
}

/// `kind`: the owning visual's source kind (visual-level filters); None at report/page level.
fn filters(cx: &mut Cx, fs: &[Value], base: &str, kind: Option<Kind>, multi: bool) {
    for (i, f) in fs.iter().enumerate() {
        let fp = format!("{base}/{i}");
        let k = match s(f, "source") {
            Some(sid) => cx.source_ref(sid, format!("{fp}/source")),
            None if kind.is_none() && multi => {
                cx.err(
                    "report.filter_source_required",
                    fp.clone(),
                    "report and page filters need `source` when the report has several sources"
                        .into(),
                );
                None
            }
            None => kind.or_else(|| cx.sources.values().next().copied()),
        };
        if let Some(k) = k {
            if let Some(m) = f.get("metric") {
                measure(cx, m, &format!("{fp}/metric"), k, true);
            }
            if let Some(by) = f.pointer("/topN/by") {
                measure(cx, by, &format!("{fp}/topN/by"), k, true);
            }
        }
    }
}
