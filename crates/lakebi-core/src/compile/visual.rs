//! Report visual (encoding) → semantic query. The report stores only `encoding`;
//! the query is always derived here (ADR-0026).
use super::query::{
    Calc, CalcMeasure, CompileError, Filter, Measure, Result, SemanticQuery, Sort, SortDir,
};
use crate::ossie::SemanticModel;
use serde::{Deserialize, Serialize};
use serde_json::Value;

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct VisualQuery {
    pub query: SemanticQuery,
    /// Which output column feeds which well, in encoding order.
    pub wells: Vec<Well>,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct Well {
    pub well: String,
    pub column: String,
}

/// Build the query for one visual. `extra` = report/page/slicer/cross-filter
/// filters already routed to this visual's source by the viewer.
/// Returns `None` for visuals without data (text).
/// `model` tells table columns apart (`orders.amount` field vs `orders.revenue`
/// dataset metric); without it (SQL sources) every `x.y` is a column.
pub fn visual_query(
    visual: &Value,
    extra: &[Filter],
    model: Option<&SemanticModel>,
) -> Result<Option<VisualQuery>> {
    let ty = visual
        .get("type")
        .and_then(Value::as_str)
        .unwrap_or_default();
    if ty == "text" {
        return Ok(None);
    }
    let enc = visual.get("encoding").ok_or_else(|| {
        CompileError::new(
            "bad_visual",
            format!("visual `{}` has no encoding", id(visual)),
        )
    })?;
    let mut b = Builder::default();
    let field = |k: &str| enc.get(k).and_then(Value::as_str);
    match ty {
        "bar" => {
            b.dim("category", field("category"))?;
            b.dim("series", field("series"))?;
            b.measures("value", enc.get("value"))?;
        }
        "line" | "area" => {
            b.dim("x", field("x"))?;
            b.dim("series", field("series"))?;
            b.measures("value", enc.get("value"))?;
        }
        "combo" => {
            b.dim("x", field("x"))?;
            b.measures("bars", enc.get("bars"))?;
            b.measures("lines", enc.get("lines"))?;
        }
        "pie" => {
            b.dim("category", field("category"))?;
            b.measure("value", enc.get("value"))?;
        }
        "scatter" => {
            b.dim("detail", field("detail"))?;
            b.dim("color", field("color"))?;
            b.measure("x", enc.get("x"))?;
            b.measure("y", enc.get("y"))?;
            b.measure("size", enc.get("size"))?;
        }
        "kpi" => {
            b.measure("value", enc.get("value"))?;
            match enc.get("comparison") {
                Some(c) if c.get("type").is_some() => {
                    let calc = match c["type"].as_str() {
                        Some("previous_period") => Calc::PreviousPeriod,
                        Some("year_over_year") => Calc::PreviousYear,
                        other => {
                            return Err(CompileError::new(
                                "bad_visual",
                                format!("unknown comparison {other:?}"),
                            ))
                        }
                    };
                    let of: Measure = parse_measure(&enc["value"])?;
                    let m = Measure::Calc(CalcMeasure {
                        of: Box::new(of),
                        calc: Some(calc),
                        time: c.get("time").and_then(Value::as_str).map(String::from),
                        ignore_filters: vec![],
                    });
                    b.push_measure("comparison", m);
                }
                other => b.measure("comparison", other)?,
            }
            b.measure("target", enc.get("target"))?;
        }
        "table" => {
            for c in enc
                .get("columns")
                .and_then(Value::as_array)
                .into_iter()
                .flatten()
            {
                if c.as_str().is_some_and(|s| is_field_ref(s, model)) {
                    b.dim("columns", c.as_str())?;
                } else {
                    b.measure("columns", Some(c))?;
                }
            }
        }
        "matrix" => {
            for r in arr(enc.get("rows")) {
                b.dim("rows", r.as_str())?;
            }
            for c in arr(enc.get("columns")) {
                b.dim("columns", c.as_str())?;
            }
            b.measures("values", enc.get("values"))?;
        }
        "treemap" => {
            for g in arr(enc.get("group")) {
                b.dim("group", g.as_str())?;
            }
            b.measure("value", enc.get("value"))?;
        }
        "heatmap" => {
            b.dim("x", field("x"))?;
            b.dim("y", field("y"))?;
            b.measure("value", enc.get("value"))?;
        }
        "map" => {
            b.dim("region", field("region"))?;
            b.measure("value", enc.get("value"))?;
        }
        "slicer" => {
            b.dim("field", field("field"))?;
        }
        other => {
            return Err(CompileError::new(
                "bad_visual",
                format!("unknown visual type `{other}`"),
            ))
        }
    }

    let mut filters: Vec<Filter> = Vec::new();
    for f in arr(visual.get("filters")) {
        filters.push(serde_json::from_value(f.clone()).map_err(|e| {
            CompileError::new("bad_filter", format!("visual `{}`: {e}", id(visual)))
        })?);
    }
    filters.extend(extra.iter().cloned());

    let mut sort = Vec::new();
    if let Some(s) = visual.get("sort").filter(|s| !s.is_null()) {
        sort.push(
            serde_json::from_value::<Sort>(s.clone()).map_err(|e| {
                CompileError::new("bad_sort", format!("visual `{}`: {e}", id(visual)))
            })?,
        );
    } else if ty == "slicer" {
        sort.push(Sort {
            by: Value::String(b.dims[0].clone()),
            dir: SortDir::Asc,
        });
    }

    let limit = visual.get("limit").and_then(Value::as_u64);
    let wells = b.wells;
    Ok(Some(VisualQuery {
        query: SemanticQuery {
            dimensions: b.dims,
            measures: b.measures,
            filters,
            sort,
            limit,
        },
        wells,
    }))
}

#[derive(Default)]
struct Builder {
    dims: Vec<String>,
    measures: Vec<Measure>,
    wells: Vec<Well>,
}

impl Builder {
    fn dim(&mut self, well: &str, r: Option<&str>) -> Result<()> {
        let Some(r) = r else { return Ok(()) };
        let column = match self.dims.iter().position(|d| d == r) {
            Some(i) => format!("d{i}"),
            None => {
                self.dims.push(r.to_string());
                format!("d{}", self.dims.len() - 1)
            }
        };
        self.wells.push(Well {
            well: well.into(),
            column,
        });
        Ok(())
    }
    fn push_measure(&mut self, well: &str, m: Measure) {
        let column = match self.measures.iter().position(|x| *x == m) {
            Some(i) => format!("m{i}"),
            None => {
                self.measures.push(m);
                format!("m{}", self.measures.len() - 1)
            }
        };
        self.wells.push(Well {
            well: well.into(),
            column,
        });
    }
    fn measure(&mut self, well: &str, v: Option<&Value>) -> Result<()> {
        let Some(v) = v else { return Ok(()) };
        let m = parse_measure(v)?;
        self.push_measure(well, m);
        Ok(())
    }
    fn measures(&mut self, well: &str, v: Option<&Value>) -> Result<()> {
        match v {
            Some(Value::Array(a)) => a.iter().try_for_each(|x| self.measure(well, Some(x))),
            other => self.measure(well, other),
        }
    }
}

fn parse_measure(v: &Value) -> Result<Measure> {
    serde_json::from_value(v.clone())
        .map_err(|_| CompileError::new("bad_measure", format!("not a measure: {v}")))
}

fn arr(v: Option<&Value>) -> impl Iterator<Item = &Value> {
    v.and_then(Value::as_array).into_iter().flatten()
}

fn id(v: &Value) -> &str {
    v.get("id").and_then(Value::as_str).unwrap_or("?")
}

/// `dataset.field[@grain]` (a dimension) as opposed to a metric name.
fn is_field_ref(s: &str, model: Option<&SemanticModel>) -> bool {
    let Some((ds, f)) = s.split('@').next().unwrap_or(s).split_once('.') else {
        return false;
    };
    match model {
        None => true,
        Some(m) => m
            .datasets
            .iter()
            .any(|d| d.name == ds && d.fields.iter().any(|x| x.name == f)),
    }
}
