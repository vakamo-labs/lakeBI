//! Semantic compiler: Ossie model + semantic query → one DuckDB SQL statement.
//!
//! Plan (see docs/decisions/0031-compiler-semantics.md):
//! - Each measure has a base dataset (its grain). Dimensions and filters are joined
//!   to the base along many-to-one relationships only, so rows never fan out.
//! - Measures with different bases are aggregated separately and joined on the
//!   dimensions (multi-grain / conformed dimensions).
//! - Calculations (percent of total, previous period/year, filter overrides) are
//!   extra aggregate contexts joined on the dimensions they keep; running totals
//!   and ranks are window functions over the aggregated result.
mod filter;
pub mod query;
mod resolve;
mod visual;

pub use query::*;
pub use visual::{visual_query, VisualQuery};

use crate::ossie::{DataType, Dataset, Expression, Field, SemanticModel};
use resolve::{q, MetricPlan, MetricSql, Model};
use std::collections::{BTreeMap, BTreeSet};

/// Compile a query against an Ossie model.
pub fn compile(
    model: &SemanticModel,
    query: &SemanticQuery,
    opts: &CompileOptions,
) -> Result<Compiled> {
    let m = Model::new(model, opts);
    let today = filter::today_sql(opts.today.as_deref())?;
    let sql = Planner {
        m: &m,
        today: &today,
    }
    .plan(query)?;
    Ok(finish(&m, sql.0, sql.1))
}

/// Compile a query against an (already expanded) SQL view: `name` is the prefix
/// used in field references (`name.column`), `sql` the SELECT to read from.
pub fn compile_view(
    name: &str,
    sql: &str,
    query: &SemanticQuery,
    opts: &CompileOptions,
) -> Result<Compiled> {
    let model = view_model(name, query)?;
    let mut opts = opts.clone();
    opts.relations.insert(String::new(), format!("({sql})"));
    compile(&model, query, &opts)
}

fn finish(m: &Model, sql: String, columns: Vec<OutColumn>) -> Compiled {
    let tables = m
        .used
        .borrow()
        .iter()
        .filter_map(|(ds, cols)| {
            let d = m.dataset(ds).ok()?;
            Some(TableUse {
                dataset: ds.clone(),
                source: d.source.clone(),
                relation: m.relation(d),
                columns: cols.iter().cloned().collect(),
            })
        })
        .collect();
    Compiled {
        sql,
        columns,
        tables,
    }
}

// ---------------------------------------------------------------- planning

struct Planner<'a, 'm> {
    m: &'a Model<'m>,
    today: &'a str,
}

#[derive(Clone)]
struct DimP {
    r: String,
    ds: String,
    field: String,
    grain: Option<Grain>,
    expr: String,
    datatype: Option<DataType>,
    is_time: bool,
}

impl DimP {
    fn key(&self) -> String {
        format!("{}.{}", self.ds, self.field)
    }
    /// SQL for this dimension, with the time field optionally shifted.
    fn sql(&self, shift: Option<&Shift>) -> String {
        let x = match shift {
            Some(s) if s.field == self.key() => format!("({} + {})", self.expr, s.interval),
            _ => self.expr.clone(),
        };
        match self.grain {
            Some(g) => format!("CAST(DATE_TRUNC('{}', {x}) AS DATE)", g.as_str()),
            None if shift.is_some_and(|s| s.field == self.key())
                && self.datatype == Some(DataType::Date) =>
            {
                format!("CAST({x} AS DATE)")
            }
            None => x,
        }
    }
}

#[derive(Clone, PartialEq, Eq, PartialOrd, Ord, Debug)]
struct Shift {
    field: String,
    interval: String,
}

enum FilterP {
    /// Field filter, already compiled for a placeholder expression.
    Field {
        ds: String,
        field: String,
        expr: String,
        f: Box<Filter>,
    },
    /// `field IN (top N values)`.
    TopN {
        ds: String,
        field: String,
        expr: String,
        sub: String,
    },
}

impl FilterP {
    fn key(&self) -> String {
        match self {
            FilterP::Field { ds, field, .. } | FilterP::TopN { ds, field, .. } => {
                format!("{ds}.{field}")
            }
        }
    }
    fn ds(&self) -> &str {
        match self {
            FilterP::Field { ds, .. } | FilterP::TopN { ds, .. } => ds,
        }
    }
    fn sql(&self, shift: Option<&Shift>, today: &str) -> Result<String> {
        match self {
            FilterP::Field { expr, f, .. } => {
                let x = match shift {
                    Some(s) if s.field == self.key() => format!("({expr} + {})", s.interval),
                    _ => expr.clone(),
                };
                filter::field_filter(&x, f, today)
            }
            FilterP::TopN { expr, sub, .. } => {
                Ok(format!("{expr} IN (SELECT d0 FROM ({sub}) AS t)"))
            }
        }
    }
}

struct MeasP {
    r: serde_json::Value,
    plan: MetricPlan,
    /// Base dataset per component.
    bases: Vec<String>,
    calc: Option<Calc>,
    /// Aux context computing this measure's displayed value (calc / overrides).
    aux: Option<AuxSpec>,
}

impl MeasP {
    fn comps(&self, i: usize) -> impl Iterator<Item = (usize, usize)> + '_ {
        (0..self.bases.len()).map(move |k| (i, k))
    }
}

/// How an aux context differs from the main one (base comes per component).
#[derive(Clone, PartialEq, Eq, PartialOrd, Ord, Debug)]
struct AuxSpec {
    dims: Vec<usize>,
    drop: Vec<String>,
    drop_all: bool,
    shift: Option<Shift>,
}

#[derive(Clone, PartialEq, Eq, PartialOrd, Ord, Debug)]
struct CtxKey {
    base: String,
    /// Indices into the query dimensions kept by this context.
    dims: Vec<usize>,
    /// `ds.field` keys whose filters are dropped.
    drop: Vec<String>,
    drop_all: bool,
    shift: Option<Shift>,
}

impl<'a, 'm> Planner<'a, 'm> {
    /// Returns SQL and output columns.
    fn plan(&self, q: &SemanticQuery) -> Result<(String, Vec<OutColumn>)> {
        let dims = q
            .dimensions
            .iter()
            .map(|d| self.dim(d))
            .collect::<Result<Vec<_>>>()?;
        let mut seen = BTreeSet::new();
        for d in &dims {
            if !seen.insert(d.r.clone()) {
                return Err(CompileError::new(
                    "duplicate_dimension",
                    format!("dimension `{}` listed twice", d.r),
                ));
            }
        }

        // Filters: field + topN go to contexts, metric filters to the final WHERE.
        let mut filters = Vec::new();
        let mut having = Vec::new(); // (measure index, op, value)
        let mut measures: Vec<MeasP> = Vec::new();
        for f in &q.filters {
            if let Some(mm) = &f.metric {
                let i = measures.len();
                measures.push(self.measure(mm, true)?);
                let op = f.op.clone().unwrap_or_default();
                if !["=", "!=", "<", "<=", ">", ">="].contains(&op.as_str()) {
                    return Err(CompileError::new(
                        "bad_filter",
                        format!("metric filter: unknown operator `{op}`"),
                    ));
                }
                let v = f.value.as_ref().and_then(|v| v.as_f64()).ok_or_else(|| {
                    CompileError::new("bad_filter", "metric filter needs a numeric `value`")
                })?;
                having.push((i, op, v));
                continue;
            }
            let fr = f.field.as_deref().ok_or_else(|| {
                CompileError::new("bad_filter", "filter needs `field` or `metric`")
            })?;
            let (ds, field, _) = split_ref(fr)?;
            let expr = self.m.field_sql(&ds, &field)?.to_string();
            if let Some(t) = &f.top_n {
                let others: Vec<Filter> = q
                    .filters
                    .iter()
                    .filter(|o| !std::ptr::eq(*o, f) && o.metric.is_none())
                    .cloned()
                    .collect();
                let sub = SemanticQuery {
                    dimensions: vec![format!("{ds}.{field}")],
                    measures: vec![t.by.clone()],
                    filters: others,
                    sort: vec![Sort {
                        by: serde_json::to_value(&t.by).unwrap(),
                        dir: if t.bottom {
                            SortDir::Asc
                        } else {
                            SortDir::Desc
                        },
                    }],
                    limit: Some(t.n as u64),
                };
                let (sub, _) = self.plan(&sub)?;
                filters.push(FilterP::TopN {
                    ds,
                    field,
                    expr,
                    sub,
                });
            } else {
                // Validate now so errors surface even if a context drops the filter.
                filter::field_filter("x", f, self.today)?;
                filters.push(FilterP::Field {
                    ds,
                    field,
                    expr,
                    f: Box::new(f.clone()),
                });
            }
        }

        let out_start = measures.len();
        for mm in &q.measures {
            measures.push(self.measure(mm, false)?);
        }
        let out_measures: Vec<usize> = (out_start..measures.len()).collect();

        // Sort targets; unknown measures become hidden measures.
        let mut order: Vec<(String, SortDir)> = Vec::new();
        for s in &q.sort {
            let by = &s.by;
            if let Some(i) = by.as_str().and_then(|b| dims.iter().position(|d| d.r == b)) {
                order.push((format!("d{i}"), s.dir));
                continue;
            }
            let mm: Measure = serde_json::from_value(by.clone())
                .map_err(|_| CompileError::new("bad_sort", format!("cannot sort by {by}")))?;
            let key = measure_key(&mm);
            if let Some(pos) = out_measures
                .iter()
                .position(|&i| measure_key_of(&measures[i]) == key)
            {
                order.push((format!("m{pos}"), s.dir));
            } else {
                let i = measures.len();
                let mp = self.measure(&mm, true)?;
                order.push((mp.plan.value(|k| format!("j.v{i}_{k}")), s.dir));
                measures.push(mp);
            }
        }

        // Aux contexts for calcs and overrides.
        for mm in measures.iter_mut() {
            mm.aux = self.aux_ctx(mm, &dims, &filters, q)?;
        }

        // Bases: main contexts, one per base (in first-use order).
        let mut bases: Vec<String> = Vec::new();
        for b in measures.iter().flat_map(|m| m.bases.iter()) {
            if !bases.contains(b) {
                bases.push(b.clone());
            }
        }
        if bases.is_empty() {
            bases.push(self.dims_base(&dims, &filters)?);
        }

        let all_dims: Vec<usize> = (0..dims.len()).collect();
        let mut ctes: Vec<String> = Vec::new();
        let mut main_names = Vec::new();
        for (g, base) in bases.iter().enumerate() {
            let key = CtxKey {
                base: base.clone(),
                dims: all_dims.clone(),
                drop: vec![],
                drop_all: false,
                shift: None,
            };
            let vals: Vec<(usize, usize)> = measures
                .iter()
                .enumerate()
                .flat_map(|(i, m)| m.comps(i))
                .filter(|&(i, k)| measures[i].bases[k] == *base)
                .collect();
            let name = format!("g{g}");
            ctes.push(format!(
                "{name} AS ({})",
                self.ctx_sql(&key, &dims, &filters, &measures, &vals)?
            ));
            main_names.push(name);
        }

        let mut aux: Vec<(CtxKey, Vec<(usize, usize)>)> = Vec::new();
        for (i, mm) in measures.iter().enumerate() {
            let Some(spec) = &mm.aux else { continue };
            for (_, k) in mm.comps(i) {
                let key = CtxKey {
                    base: mm.bases[k].clone(),
                    dims: spec.dims.clone(),
                    drop: spec.drop.clone(),
                    drop_all: spec.drop_all,
                    shift: spec.shift.clone(),
                };
                match aux.iter_mut().find(|(ak, _)| *ak == key) {
                    Some((_, v)) => v.push((i, k)),
                    None => aux.push((key, vec![(i, k)])),
                }
            }
        }
        let mut aux_alias: BTreeMap<(usize, usize), String> = BTreeMap::new();
        for (c, (k, vals)) in aux.iter().enumerate() {
            let name = format!("c{c}");
            ctes.push(format!(
                "{name} AS ({})",
                self.ctx_sql(k, &dims, &filters, &measures, vals)?
            ));
            for &ik in vals {
                aux_alias.insert(ik, name.clone());
            }
        }

        // j: all main contexts combined on the dimensions.
        let dcols: Vec<String> = (0..dims.len()).map(|i| format!("d{i}")).collect();
        let from_j = if main_names.len() == 1 {
            format!("{} AS j", main_names[0])
        } else if dims.is_empty() {
            ctes.push(format!(
                "j AS (SELECT * FROM {})",
                main_names.join(" CROSS JOIN ")
            ));
            "j".into()
        } else {
            let keys = main_names
                .iter()
                .map(|g| format!("SELECT {} FROM {g}", dcols.join(", ")))
                .collect::<Vec<_>>()
                .join(" UNION ");
            ctes.push(format!("k AS ({keys})"));
            let mut sel: Vec<String> = dcols.iter().map(|d| format!("k.{d}")).collect();
            let mut joins = String::new();
            for (g, name) in main_names.iter().enumerate() {
                for (i, mm) in measures.iter().enumerate() {
                    for (_, k) in mm.comps(i) {
                        if mm.bases[k] == bases[g] {
                            sel.push(format!("{name}.v{i}_{k}"));
                        }
                    }
                }
                joins.push_str(&format!(" LEFT JOIN {name} ON {}", on(&dcols, "k", name)));
            }
            ctes.push(format!("j AS (SELECT {} FROM k{joins})", sel.join(", ")));
            "j".into()
        };

        // Final select.
        let time_dim = dims.iter().position(|d| d.is_time);
        let mut select: Vec<String> = dcols.iter().map(|d| format!("j.{d} AS {d}")).collect();
        let mut columns: Vec<OutColumn> = dims
            .iter()
            .enumerate()
            .map(|(i, d)| OutColumn {
                name: format!("d{i}"),
                role: Role::Dimension,
                r#ref: serde_json::Value::String(d.r.clone()),
                datatype: if d.grain.is_some() {
                    Some("Date".into())
                } else {
                    d.datatype.map(|t| format!("{t:?}"))
                },
                calc: None,
            })
            .collect();
        for (pos, &i) in out_measures.iter().enumerate() {
            let mm = &measures[i];
            let v = mm.plan.value(|k| format!("j.v{i}_{k}"));
            let aux_v = mm.aux.as_ref().map(|_| {
                mm.plan
                    .value(|k| format!("{}.v{i}_{k}", aux_alias[&(i, k)]))
            });
            let expr = match mm.calc {
                None => aux_v.unwrap_or(v),
                Some(Calc::PercentOfTotal) => format!("({v}) / NULLIF({}, 0)", aux_v.unwrap()),
                Some(Calc::PreviousPeriod | Calc::PreviousYear) => aux_v.unwrap(),
                Some(c @ (Calc::RunningTotal | Calc::Rank)) => {
                    if dims.is_empty() {
                        return Err(CompileError::new(
                            "unsupported",
                            format!("`{}` needs at least one dimension", measure_key_of(mm)),
                        ));
                    }
                    let along = if c == Calc::RunningTotal {
                        time_dim.unwrap_or(0)
                    } else {
                        0
                    };
                    // Running totals restart per series; ranks run over all rows.
                    let part: Vec<String> = (0..dims.len())
                        .filter(|&d| d != along && c == Calc::RunningTotal)
                        .map(|d| format!("j.d{d}"))
                        .collect();
                    let part = if part.is_empty() {
                        String::new()
                    } else {
                        format!("PARTITION BY {} ", part.join(", "))
                    };
                    if c == Calc::RunningTotal {
                        format!("SUM({v}) OVER ({part}ORDER BY j.d{along} ROWS BETWEEN UNBOUNDED PRECEDING AND CURRENT ROW)")
                    } else {
                        format!("RANK() OVER ({part}ORDER BY {v} DESC NULLS LAST)")
                    }
                }
            };
            select.push(format!("{expr} AS m{pos}"));
            columns.push(OutColumn {
                name: format!("m{pos}"),
                role: Role::Measure,
                r#ref: mm.r.clone(),
                datatype: match mm.calc {
                    Some(Calc::PercentOfTotal) => Some("Float".into()),
                    Some(Calc::Rank) => Some("Integer".into()),
                    _ => mm.plan.datatype.clone(),
                },
                calc: mm.calc,
            });
        }

        let mut sql = format!(
            "WITH {} SELECT {} FROM {from_j}",
            ctes.join(", "),
            select.join(", ")
        );
        for (c, (k, _)) in aux.iter().enumerate() {
            let cols: Vec<String> = k.dims.iter().map(|i| format!("d{i}")).collect();
            let cond = if cols.is_empty() {
                "TRUE".to_string()
            } else {
                on(&cols, "j", &format!("c{c}"))
            };
            sql.push_str(&format!(" LEFT JOIN c{c} ON {cond}"));
        }
        if !having.is_empty() {
            let w: Vec<String> = having
                .iter()
                .map(|(i, op, v)| {
                    let x = measures[*i].plan.value(|k| format!("j.v{i}_{k}"));
                    format!("({x}) {} {v}", if op == "!=" { "<>" } else { op })
                })
                .collect();
            sql.push_str(&format!(" WHERE {}", w.join(" AND ")));
        }
        // Deterministic order: requested sort, then time dimension, then all dims.
        let mut ob: Vec<String> = order
            .iter()
            .map(|(c, d)| {
                format!(
                    "{c} {} NULLS LAST",
                    if *d == SortDir::Desc { "DESC" } else { "ASC" }
                )
            })
            .collect();
        for i in time_dim.into_iter().chain(0..dims.len()) {
            let s = format!("d{i} ASC NULLS LAST");
            if !ob.iter().any(|o| o.starts_with(&format!("d{i} "))) && !ob.contains(&s) {
                ob.push(s);
            }
        }
        if !ob.is_empty() {
            sql.push_str(&format!(" ORDER BY {}", ob.join(", ")));
        }
        if let Some(n) = q.limit {
            sql.push_str(&format!(" LIMIT {n}"));
        }
        Ok((sql, columns))
    }

    fn dim(&self, r: &str) -> Result<DimP> {
        let (ds, field, grain) = split_ref(r)?;
        let f: &Field = self.m.field(&ds, &field)?;
        if grain.is_some() && !f.is_time() && f.datatype.is_some() {
            return Err(CompileError::new(
                "bad_grain",
                format!(
                    "`{r}`: a time grain needs a time field (dimension.is_time or a date type)"
                ),
            ));
        }
        Ok(DimP {
            r: r.to_string(),
            expr: self.m.field_sql(&ds, &field)?.to_string(),
            is_time: f.is_time() || grain.is_some(),
            datatype: f.datatype,
            ds,
            field,
            grain,
        })
    }

    fn measure(&self, mm: &Measure, hidden: bool) -> Result<MeasP> {
        let r = serde_json::to_value(mm).unwrap();
        let (plan, calc) = match mm {
            Measure::Metric(name) => (self.m.metric(name)?, None),
            Measure::Aggregate(a) => (MetricPlan::single(self.aggregate(a)?), None),
            Measure::Calc(c) => {
                let inner = match c.of.as_ref() {
                    Measure::Metric(name) => self.m.metric(name)?,
                    Measure::Aggregate(a) => MetricPlan::single(self.aggregate(a)?),
                    Measure::Calc(_) => {
                        return Err(CompileError::new(
                            "unsupported",
                            "calculations cannot be nested",
                        ));
                    }
                };
                if c.calc.is_some() && !c.ignore_filters.is_empty() {
                    return Err(CompileError::new(
                        "unsupported",
                        format!(
                            "`{}`: a calculation and ignoreFilters cannot be combined yet",
                            measure_key(mm)
                        ),
                    ));
                }
                (inner, c.calc)
            }
        };
        if hidden && calc.is_some() {
            return Err(CompileError::new(
                "unsupported",
                format!(
                    "`{}`: calculations cannot be used in filters or sorting",
                    measure_key(mm)
                ),
            ));
        }
        let bases = plan
            .comps
            .iter()
            .map(|c| self.metric_base(c, &measure_key(mm)))
            .collect::<Result<Vec<_>>>()?;
        Ok(MeasP {
            r,
            plan,
            bases,
            calc,
            aux: None,
        })
    }

    fn aggregate(&self, a: &Aggregate) -> Result<MetricSql> {
        let (ds, field, _) = split_ref(&a.column)?;
        let x = self.m.field_sql(&ds, &field)?;
        let text = match a.agg {
            AggFn::Sum => format!("SUM({x})"),
            AggFn::Count => format!("COUNT({x})"),
            AggFn::CountDistinct => format!("COUNT(DISTINCT {x})"),
            AggFn::Avg => format!("AVG({x})"),
            AggFn::Min => format!("MIN({x})"),
            AggFn::Max => format!("MAX({x})"),
        };
        let dialect = sqlparser::dialect::DuckDbDialect {};
        let expr = sqlparser::parser::Parser::new(&dialect)
            .try_with_sql(&text)
            .and_then(|mut p| p.parse_expr())
            .map_err(|e| CompileError::new("bad_expression", e.to_string()))?;
        Ok(MetricSql {
            expr,
            datasets: BTreeSet::from([ds]),
            datatype: None,
        })
    }

    /// The dataset whose rows a metric aggregates: the one from which every other
    /// dataset it reads is reachable many-to-one.
    fn metric_base(&self, metric: &MetricSql, what: &str) -> Result<String> {
        if metric.datasets.is_empty() {
            return Err(CompileError::new(
                "unsupported",
                format!("`{what}` reads no dataset"),
            ));
        }
        for b in &metric.datasets {
            let paths = self.paths(b);
            if metric
                .datasets
                .iter()
                .all(|d| d == b || matches!(paths.get(d), Some(Some(_))))
            {
                return Ok(b.clone());
            }
        }
        Err(CompileError::new(
            "fan_out",
            format!(
                "`{what}` combines datasets {} that are not joined many-to-one; split it into dataset metrics",
                metric.datasets.iter().map(|d| format!("`{d}`")).collect::<Vec<_>>().join(", ")
            ),
        ))
    }

    /// Base for a query without measures (slicer values): the dimension dataset that
    /// reaches all others, else any dataset that does, with the fewest joins.
    fn dims_base(&self, dims: &[DimP], filters: &[FilterP]) -> Result<String> {
        let need: BTreeSet<&str> = dims
            .iter()
            .map(|d| d.ds.as_str())
            .chain(filters.iter().map(|f| f.ds()))
            .collect();
        if need.is_empty() {
            return Err(CompileError::new(
                "empty_query",
                "query has no dimensions and no measures",
            ));
        }
        let mut best: Option<(usize, bool, String)> = None;
        for d in &self.m.m.datasets {
            let paths = self.paths(&d.name);
            let ok = need
                .iter()
                .all(|n| *n == d.name || matches!(paths.get(*n), Some(Some(_))));
            if !ok {
                continue;
            }
            let joins = need
                .iter()
                .filter(|n| **n != d.name)
                .map(|n| paths[*n].as_ref().unwrap().len())
                .sum();
            let cand = (joins, !need.contains(d.name.as_str()), d.name.clone());
            if best.as_ref().is_none_or(|b| (cand.0, cand.1) < (b.0, b.1)) {
                best = Some(cand);
            }
        }
        best.map(|b| b.2).ok_or_else(|| {
            CompileError::new(
                "no_path",
                format!(
                    "no dataset joins {} many-to-one",
                    need.iter()
                        .map(|n| format!("`{n}`"))
                        .collect::<Vec<_>>()
                        .join(", ")
                ),
            )
        })
    }

    /// Context for a measure's calc / filter override, if any.
    fn aux_ctx(
        &self,
        mm: &MeasP,
        dims: &[DimP],
        filters: &[FilterP],
        q: &SemanticQuery,
    ) -> Result<Option<AuxSpec>> {
        let all: Vec<usize> = (0..dims.len()).collect();
        let ignore: Vec<String> = match &mm.r {
            serde_json::Value::Object(o) => o
                .get("ignoreFilters")
                .and_then(|v| v.as_array())
                .map(|a| {
                    a.iter()
                        .filter_map(|x| x.as_str())
                        .map(|s| split_ref(s).map(|(d, f, _)| format!("{d}.{f}")))
                        .collect::<Result<Vec<_>>>()
                })
                .transpose()?
                .unwrap_or_default(),
            _ => vec![],
        };
        if !ignore.is_empty() {
            let keep = all
                .iter()
                .copied()
                .filter(|&i| !ignore.contains(&dims[i].key()))
                .collect();
            return Ok(Some(AuxSpec {
                dims: keep,
                drop: ignore,
                drop_all: false,
                shift: None,
            }));
        }
        let what = || measure_key_of(mm);
        Ok(match mm.calc {
            None | Some(Calc::RunningTotal | Calc::Rank) => None,
            Some(Calc::PercentOfTotal) => Some(AuxSpec {
                dims: vec![],
                drop: vec![],
                drop_all: false,
                shift: None,
            }),
            Some(c @ (Calc::PreviousPeriod | Calc::PreviousYear)) => {
                let time_ref = match &mm.r {
                    serde_json::Value::Object(o) => {
                        o.get("time").and_then(|t| t.as_str()).map(String::from)
                    }
                    _ => None,
                };
                let time = self.comparison_time(time_ref, dims, filters, &mm.bases[0], &what())?;
                let dim = dims.iter().find(|d| d.key() == time);
                let interval = match (c, dim) {
                    (Calc::PreviousYear, Some(d)) if d.grain == Some(Grain::Week) => {
                        return Err(CompileError::new(
                            "time_comparison",
                            format!(
                                "`{}`: previous year is not defined for weeks; use previous period",
                                what()
                            ),
                        ))
                    }
                    (Calc::PreviousYear, _) => Grain::Year.interval(1),
                    (_, Some(d)) => d.grain.unwrap_or(Grain::Day).interval(1),
                    (_, None) => {
                        let rel = q.filters.iter().find_map(|f| {
                            let fr = f.field.as_deref()?;
                            let (ds, fl, _) = split_ref(fr).ok()?;
                            (format!("{ds}.{fl}") == time).then_some(f.relative.as_ref()?)
                        });
                        match rel {
                            Some(r) => {
                                let (n, g) = filter::relative_span(r);
                                g.interval(n)
                            }
                            None => {
                                return Err(CompileError::new(
                                    "time_comparison",
                                    format!("`{}`: previous period needs a time axis or a relative date filter on `{time}`", what()),
                                ))
                            }
                        }
                    }
                };
                if dim.is_none() && !filters.iter().any(|f| f.key() == time) {
                    return Err(CompileError::new(
                        "time_comparison",
                        format!(
                            "`{}`: needs a time axis or a date filter on `{time}`",
                            what()
                        ),
                    ));
                }
                Some(AuxSpec {
                    dims: all,
                    drop: vec![],
                    drop_all: false,
                    shift: Some(Shift {
                        field: time,
                        interval,
                    }),
                })
            }
        })
    }

    fn comparison_time(
        &self,
        explicit: Option<String>,
        dims: &[DimP],
        filters: &[FilterP],
        base: &str,
        what: &str,
    ) -> Result<String> {
        if let Some(t) = explicit {
            let (ds, f, _) = split_ref(&t)?;
            return Ok(format!("{ds}.{f}"));
        }
        if let Some(d) = dims.iter().find(|d| d.is_time) {
            return Ok(d.key());
        }
        for fp in filters {
            if let FilterP::Field { ds, field, f, .. } = fp {
                let is_time = self
                    .m
                    .field(ds, field)
                    .map(|x| x.is_time())
                    .unwrap_or(false);
                if is_time && (f.relative.is_some() || f.op.as_deref() == Some("between")) {
                    return Ok(fp.key());
                }
            }
        }
        let d = self.m.dataset(base)?;
        let times: Vec<&Field> = d.fields.iter().filter(|f| f.is_time()).collect();
        match times.as_slice() {
            [f] => Ok(format!("{base}.{}", f.name)),
            _ => Err(CompileError::new(
                "time_comparison",
                format!("`{what}`: cannot tell which time field to compare on; set `time`"),
            )),
        }
    }

    /// One aggregate context: SELECT dims, values FROM base + joins WHERE filters GROUP BY ALL.
    fn ctx_sql(
        &self,
        k: &CtxKey,
        dims: &[DimP],
        filters: &[FilterP],
        measures: &[MeasP],
        vals: &[(usize, usize)],
    ) -> Result<String> {
        let shift = k.shift.as_ref();
        let applied: Vec<&FilterP> = if k.drop_all {
            vec![]
        } else {
            filters
                .iter()
                .filter(|f| !k.drop.contains(&f.key()))
                .collect()
        };
        let mut need: BTreeSet<String> = BTreeSet::new();
        for &i in &k.dims {
            need.insert(dims[i].ds.clone());
        }
        for f in &applied {
            need.insert(f.ds().to_string());
        }
        for &(i, c) in vals {
            need.extend(measures[i].plan.comps[c].datasets.iter().cloned());
        }
        let joins = self.joins(&k.base, &need, || {
            vals.first()
                .map(|&(i, _)| measure_key_of(&measures[i]))
                .unwrap_or_else(|| "query".into())
        })?;
        let mut sel: Vec<String> = k
            .dims
            .iter()
            .map(|&i| format!("{} AS d{i}", dims[i].sql(shift)))
            .collect();
        for &(i, c) in vals {
            sel.push(format!("{} AS v{i}_{c}", measures[i].plan.comps[c].expr));
        }
        let base = self.m.dataset(&k.base)?;
        let mut sql = format!(
            "SELECT {} FROM {} AS {}{joins}",
            sel.join(", "),
            self.m.relation(base),
            q(&base.name)
        );
        let preds = applied
            .iter()
            .map(|f| f.sql(shift, self.today))
            .collect::<Result<Vec<_>>>()?;
        if !preds.is_empty() {
            sql.push_str(&format!(" WHERE {}", preds.join(" AND ")));
        }
        if !k.dims.is_empty() {
            sql.push_str(" GROUP BY ALL");
        }
        Ok(sql)
    }

    /// LEFT JOINs from `base` to every dataset in `need` along unique many-to-one paths.
    fn joins(
        &self,
        base: &str,
        need: &BTreeSet<String>,
        what: impl Fn() -> String,
    ) -> Result<String> {
        let paths = self.paths(base);
        let mut edges: Vec<usize> = Vec::new();
        let mut targets: Vec<(&String, &Vec<usize>)> = Vec::new();
        for n in need.iter().filter(|n| n.as_str() != base) {
            match paths.get(n) {
                Some(Some(p)) => targets.push((n, p)),
                Some(None) => {
                    return Err(CompileError::new(
                        "ambiguous_path",
                        format!(
                            "`{}`: more than one relationship path from `{base}` to `{n}`",
                            what()
                        ),
                    ))
                }
                None => {
                    self.m.dataset(n)?;
                    return Err(CompileError::new(
                        "no_path",
                        format!(
                            "`{}`: `{n}` is not reachable from `{base}` through many-to-one relationships",
                            what()
                        ),
                    ));
                }
            }
        }
        targets.sort_by_key(|(_, p)| p.len());
        for (_, p) in targets {
            for &e in p {
                if !edges.contains(&e) {
                    edges.push(e);
                }
            }
        }
        let mut out = String::new();
        for e in edges {
            let r = &self.m.m.relationships[e];
            let to: &Dataset = self.m.dataset(&r.to)?;
            let conds = r
                .from_columns
                .iter()
                .zip(&r.to_columns)
                .map(|(a, b)| {
                    Ok(format!(
                        "{} = {}",
                        self.m.field_sql(&r.from, a)?,
                        self.m.field_sql(&r.to, b)?
                    ))
                })
                .collect::<Result<Vec<_>>>()?;
            out.push_str(&format!(
                " LEFT JOIN {} AS {} ON {}",
                self.m.relation(to),
                q(&r.to),
                conds.join(" AND ")
            ));
        }
        Ok(out)
    }

    /// All datasets reachable from `start` via relationships (from → to), with the
    /// relationship path; `None` when two different paths exist.
    fn paths(&self, start: &str) -> BTreeMap<String, Option<Vec<usize>>> {
        let rels = &self.m.m.relationships;
        let mut out: BTreeMap<String, Option<Vec<usize>>> = BTreeMap::new();
        let mut stack: Vec<(String, Vec<usize>)> = vec![(start.to_string(), vec![])];
        while let Some((at, path)) = stack.pop() {
            if path.len() > 8 {
                continue;
            }
            for (i, r) in rels.iter().enumerate() {
                if r.from != at || r.to == start || path.iter().any(|&p| rels[p].to == r.to) {
                    continue;
                }
                let mut p = path.clone();
                p.push(i);
                match out.get(&r.to) {
                    Some(Some(existing)) if *existing != p => {
                        out.insert(r.to.clone(), None);
                    }
                    Some(_) => {}
                    None => {
                        out.insert(r.to.clone(), Some(p.clone()));
                    }
                }
                stack.push((r.to.clone(), p));
            }
        }
        out
    }
}

fn measure_key_of(m: &MeasP) -> String {
    serde_json::from_value::<Measure>(m.r.clone())
        .map(|x| measure_key(&x))
        .unwrap_or_default()
}

fn on(cols: &[String], a: &str, b: &str) -> String {
    cols.iter()
        .map(|c| format!("{a}.{c} IS NOT DISTINCT FROM {b}.{c}"))
        .collect::<Vec<_>>()
        .join(" AND ")
}

/// `dataset.field[@grain]` → parts.
pub fn split_ref(r: &str) -> Result<(String, String, Option<Grain>)> {
    let (path, grain) = match r.split_once('@') {
        Some((p, g)) => (
            p,
            Some(Grain::parse(g).ok_or_else(|| {
                CompileError::new("bad_grain", format!("`{r}`: unknown time grain `{g}`"))
            })?),
        ),
        None => (r, None),
    };
    match path.split_once('.') {
        Some((d, f)) if !d.is_empty() && !f.is_empty() && !f.contains('.') => {
            Ok((d.into(), f.into(), grain))
        }
        _ => Err(CompileError::new(
            "bad_ref",
            format!("`{r}` is not `dataset.field`"),
        )),
    }
}

/// Synthetic one-dataset model for a SQL view: every referenced column is a field.
fn view_model(name: &str, query: &SemanticQuery) -> Result<SemanticModel> {
    let mut cols: BTreeSet<String> = BTreeSet::new();
    let mut add = |r: &str| -> Result<()> {
        let (d, f, _) = split_ref(r)?;
        if d != name {
            return Err(CompileError::new(
                "bad_ref",
                format!("`{r}`: SQL source columns are written `{name}.column`"),
            ));
        }
        cols.insert(f);
        Ok(())
    };
    fn walk_measure(m: &Measure, add: &mut dyn FnMut(&str) -> Result<()>) -> Result<()> {
        match m {
            Measure::Metric(s) => Err(CompileError::new(
                "metric_on_view",
                format!("`{s}`: SQL sources have no metrics; use an aggregate like {{\"agg\": \"sum\", \"column\": …}}"),
            )),
            Measure::Aggregate(a) => add(&a.column),
            Measure::Calc(c) => {
                walk_measure(&c.of, add)?;
                for f in &c.ignore_filters {
                    add(f)?;
                }
                if let Some(t) = &c.time {
                    add(t)?;
                }
                Ok(())
            }
        }
    }
    for d in &query.dimensions {
        add(d)?;
    }
    for m in &query.measures {
        walk_measure(m, &mut add)?;
    }
    for f in &query.filters {
        if let Some(fr) = &f.field {
            add(fr)?;
        }
        if let Some(m) = &f.metric {
            walk_measure(m, &mut add)?;
        }
        if let Some(t) = &f.top_n {
            walk_measure(&t.by, &mut add)?;
        }
    }
    for s in &query.sort {
        if let Some(b) = s.by.as_str() {
            add(b)?;
        } else if let Ok(m) = serde_json::from_value::<Measure>(s.by.clone()) {
            walk_measure(&m, &mut add)?;
        }
    }
    Ok(SemanticModel {
        version: crate::ossie::SPEC_VERSION.into(),
        name: name.into(),
        description: None,
        ai_context: None,
        datasets: vec![Dataset {
            name: name.into(),
            source: String::new(),
            primary_key: None,
            unique_keys: None,
            description: None,
            ai_context: None,
            fields: cols
                .into_iter()
                .map(|c| Field {
                    expression: Expression {
                        sql: Some(q(&c)),
                        dialects: vec![],
                    },
                    name: c,
                    dimension: None,
                    label: None,
                    description: None,
                    datatype: None,
                    ai_context: None,
                    nonportable_extensions: vec![],
                })
                .collect(),
            metrics: vec![],
            nonportable_extensions: vec![],
        }],
        relationships: vec![],
        metrics: vec![],
        nonportable_extensions: vec![],
    })
}
