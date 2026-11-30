//! Name resolution: Ossie fields and metrics → qualified DuckDB expressions.
use super::query::{CompileError, CompileOptions, Result};
use crate::ossie::{parse_expression, Dataset, Expression, Field, Metric, SemanticModel};
use sqlparser::ast::{
    visit_expressions_mut, BinaryOperator, Expr, FunctionArg, FunctionArgExpr, FunctionArguments,
    Ident, Value, Visit, VisitMut, Visitor, VisitorMut,
};
use sqlparser::dialect::DuckDbDialect;
use sqlparser::parser::Parser;
use std::cell::RefCell;
use std::collections::{BTreeMap, BTreeSet};
use std::ops::ControlFlow;

/// Quote an SQL identifier for DuckDB.
pub fn q(name: &str) -> String {
    format!("\"{}\"", name.replace('"', "\"\""))
}

fn qident(name: &str) -> Ident {
    Ident::with_quote('"', name)
}

/// Words GenericDialect parses as identifiers that are really SQL keywords/functions.
const KEYWORD_IDENTS: &[&str] = &[
    "CURRENT_DATE",
    "CURRENT_TIME",
    "CURRENT_TIMESTAMP",
    "LOCALTIME",
    "LOCALTIMESTAMP",
    "TRUE",
    "FALSE",
    "NULL",
];

pub struct Model<'m> {
    pub m: &'m SemanticModel,
    pub opts: &'m CompileOptions,
    /// dataset → source columns read.
    pub used: RefCell<BTreeMap<String, BTreeSet<String>>>,
}

/// A resolved metric: aggregate expression (over dataset aliases) and the
/// datasets it reads.
#[derive(Debug, Clone)]
pub struct MetricSql {
    pub expr: Expr,
    pub datasets: BTreeSet<String>,
    pub datatype: Option<String>,
}

/// A metric split into aggregate components, each evaluated at its own grain, and
/// the expression combining them (`{0}`, `{1}`, … stand for component values).
#[derive(Debug, Clone)]
pub struct MetricPlan {
    pub comps: Vec<MetricSql>,
    pub post: String,
    pub datatype: Option<String>,
}

impl MetricPlan {
    pub fn single(m: MetricSql) -> Self {
        let datatype = m.datatype.clone();
        MetricPlan {
            comps: vec![m],
            post: "{0}".into(),
            datatype,
        }
    }
    /// Combine component SQL (one per component) into the metric value.
    pub fn value(&self, comp: impl Fn(usize) -> String) -> String {
        let mut out = self.post.clone();
        for k in (0..self.comps.len()).rev() {
            out = out.replace(&format!("{{{k}}}"), &comp(k));
        }
        out
    }
}

/// Aggregate functions: each top-level call in a model metric is one component.
const AGGREGATES: &[&str] = &[
    "AGG",
    "SUM",
    "COUNT",
    "AVG",
    "MIN",
    "MAX",
    "MEDIAN",
    "MODE",
    "PERCENTILE_CONT",
    "PERCENTILE_DISC",
    "APPROX_COUNT_DISTINCT",
    "APPROX_PERCENTILE",
    "APPROX_QUANTILE",
    "STDDEV",
    "STDDEV_POP",
    "STDDEV_SAMP",
    "VARIANCE",
    "VAR_POP",
    "VAR_SAMP",
    "ANY_VALUE",
    "BOOL_AND",
    "BOOL_OR",
    "COUNT_IF",
    "STRING_AGG",
    "LISTAGG",
    "ARRAY_AGG",
    "CORR",
    "COVAR_POP",
    "COVAR_SAMP",
    "ARG_MIN",
    "ARG_MAX",
    "PRODUCT",
    "FIRST",
    "LAST",
];

fn is_aggregate(e: &Expr) -> bool {
    matches!(e, Expr::Function(f) if f.over.is_none()
        && AGGREGATES.iter().any(|a| f.name.to_string().eq_ignore_ascii_case(a)))
}

/// Replaces each top-level aggregate call with a `__cK` placeholder.
struct Split {
    depth: usize,
    comps: Vec<Expr>,
}
impl VisitorMut for Split {
    type Break = ();
    fn pre_visit_expr(&mut self, e: &mut Expr) -> ControlFlow<()> {
        if is_aggregate(e) {
            self.depth += 1;
        }
        ControlFlow::Continue(())
    }
    fn post_visit_expr(&mut self, e: &mut Expr) -> ControlFlow<()> {
        if is_aggregate(e) {
            self.depth -= 1;
            if self.depth == 0 {
                let k = self.comps.len();
                self.comps.push(e.clone());
                *e = Expr::Identifier(Ident::new(format!("__c{k}")));
            }
        }
        ControlFlow::Continue(())
    }
}

/// Finds identifiers left outside aggregates (and window functions).
struct Leftover(Option<String>);
impl Visitor for Leftover {
    type Break = ();
    fn pre_visit_expr(&mut self, e: &Expr) -> ControlFlow<()> {
        match e {
            Expr::Function(f) if f.over.is_some() => {
                self.0 = Some("OVER".into());
                ControlFlow::Break(())
            }
            Expr::Identifier(i) if !i.value.starts_with("__c") && !is_keyword(i) => {
                self.0 = Some(i.value.clone());
                ControlFlow::Break(())
            }
            Expr::CompoundIdentifier(p) => {
                self.0 = Some(join_idents(p));
                ControlFlow::Break(())
            }
            _ => ControlFlow::Continue(()),
        }
    }
}

impl<'m> Model<'m> {
    pub fn new(m: &'m SemanticModel, opts: &'m CompileOptions) -> Self {
        Model {
            m,
            opts,
            used: RefCell::new(BTreeMap::new()),
        }
    }

    pub fn dataset(&self, name: &str) -> Result<&'m Dataset> {
        self.m
            .datasets
            .iter()
            .find(|d| d.name == name)
            .ok_or_else(|| {
                CompileError::new("unknown_dataset", format!("unknown dataset `{name}`"))
            })
    }

    pub fn field(&self, ds: &str, name: &str) -> Result<&'m Field> {
        let d = self.dataset(ds)?;
        d.fields.iter().find(|f| f.name == name).ok_or_else(|| {
            CompileError::new("unknown_field", format!("unknown field `{ds}.{name}`"))
        })
    }

    fn ds_metric(&self, ds: &str, name: &str) -> Option<&'m Metric> {
        self.m
            .datasets
            .iter()
            .find(|d| d.name == ds)?
            .metrics
            .iter()
            .find(|m| m.name == name)
    }

    /// SQL relation for a dataset (FROM item, without alias).
    pub fn relation(&self, ds: &Dataset) -> String {
        if let Some(r) = self.opts.relations.get(&ds.source) {
            return r.clone();
        }
        ds.source.split('.').map(q).collect::<Vec<_>>().join(".")
    }

    /// Field expression qualified with the dataset alias (`"orders"."amount"`).
    pub fn field_sql(&self, ds: &str, name: &str) -> Result<Expr> {
        let f = self.field(ds, name)?;
        let mut e = parse_expr(&f.expression, &format!("field `{ds}.{name}`"))?;
        let mut err = None;
        let mut cols = Vec::new();
        let _ = visit_expressions_mut(&mut e, |e| {
            match e {
                Expr::Identifier(i) if !is_keyword(i) => {
                    cols.push(i.value.clone());
                    *e = Expr::CompoundIdentifier(vec![qident(ds), qident(&i.value)]);
                }
                Expr::CompoundIdentifier(parts)
                    if parts.len() == 2 && parts[0].value.eq_ignore_ascii_case("source") =>
                {
                    cols.push(parts[1].value.clone());
                    *e = Expr::CompoundIdentifier(vec![qident(ds), qident(&parts[1].value)]);
                }
                Expr::CompoundIdentifier(parts) => {
                    err = Some(CompileError::new(
                        "unsupported",
                        format!(
                            "field `{ds}.{name}`: qualified name `{}` is not supported in field expressions",
                            join_idents(parts)
                        ),
                    ));
                    return ControlFlow::Break(());
                }
                _ => {}
            }
            ControlFlow::Continue(())
        });
        if let Some(e) = err {
            return Err(e);
        }
        self.used
            .borrow_mut()
            .entry(ds.to_string())
            .or_default()
            .extend(cols);
        Ok(e)
    }

    /// Resolve a metric reference: `metric` (model-scoped) or `dataset.metric`.
    pub fn metric(&self, r: &str) -> Result<MetricPlan> {
        if let Some((ds, name)) = r.split_once('.') {
            let m = self.ds_metric(ds, name).ok_or_else(|| {
                CompileError::new("unknown_metric", format!("unknown metric `{r}`"))
            })?;
            return self.dataset_metric(ds, m).map(MetricPlan::single);
        }
        if let Some(m) = self.m.metrics.iter().find(|m| m.name == r) {
            return self.model_metric(m);
        }
        // A bare name that is a dataset-scoped metric in exactly one dataset.
        let hits: Vec<_> = self
            .m
            .datasets
            .iter()
            .filter_map(|d| d.metrics.iter().find(|m| m.name == r).map(|m| (d, m)))
            .collect();
        match hits.as_slice() {
            [(d, m)] => self.dataset_metric(&d.name, m).map(MetricPlan::single),
            [] => Err(CompileError::new(
                "unknown_metric",
                format!("unknown metric `{r}`"),
            )),
            _ => Err(CompileError::new(
                "ambiguous_metric",
                format!("metric `{r}` exists in several datasets; write `dataset.{r}`"),
            )),
        }
    }

    fn dataset_metric(&self, ds: &str, m: &Metric) -> Result<MetricSql> {
        let what = format!("metric `{ds}.{}`", m.name);
        let mut e = parse_expr(&m.expression, &what)?;
        let mut err: Option<CompileError> = None;
        let mut cols = Vec::new();
        let _ = visit_expressions_mut(&mut e, |e| {
            let r: Result<()> = (|| {
                match e {
                    Expr::Identifier(i) if !is_keyword(i) => {
                        if self.ds_metric(ds, &i.value).is_some() {
                            return Err(CompileError::new(
                                "unsupported",
                                format!("{what}: metrics cannot reference metric `{}`", i.value),
                            ));
                        }
                        *e = Expr::Nested(Box::new(self.field_sql(ds, &i.value)?));
                    }
                    Expr::CompoundIdentifier(p)
                        if p.len() == 2 && p[0].value.eq_ignore_ascii_case("source") =>
                    {
                        cols.push(p[1].value.clone());
                        *e = Expr::CompoundIdentifier(vec![qident(ds), qident(&p[1].value)]);
                    }
                    Expr::CompoundIdentifier(p) => {
                        return Err(CompileError::new(
                            "unsupported",
                            format!(
                                "{what}: `{}` — dataset metrics use unqualified field names",
                                join_idents(p)
                            ),
                        ))
                    }
                    Expr::Function(f) if f.over.is_some() => {
                        return Err(CompileError::new(
                            "window_in_metric",
                            format!("{what}: window functions are not supported in metric definitions; use a report calculation"),
                        ))
                    }
                    Expr::Function(f) if f.name.to_string().eq_ignore_ascii_case("agg") => {
                        return Err(CompileError::new(
                            "unsupported",
                            format!("{what}: AGG(source.measure) (measure relations) is not supported yet"),
                        ))
                    }
                    _ => {}
                }
                Ok(())
            })();
            match r {
                Ok(()) => ControlFlow::Continue(()),
                Err(x) => {
                    err = Some(x);
                    ControlFlow::Break(())
                }
            }
        });
        if let Some(x) = err {
            return Err(x);
        }
        self.used
            .borrow_mut()
            .entry(ds.to_string())
            .or_default()
            .extend(cols);
        Ok(MetricSql {
            expr: e,
            datasets: BTreeSet::from([ds.to_string()]),
            datatype: m.datatype.map(|d| format!("{d:?}")),
        })
    }

    fn model_metric(&self, m: &Metric) -> Result<MetricPlan> {
        let what = format!("metric `{}`", m.name);
        let mut e = parse_expr(&m.expression, &what)?;
        let mut split = Split {
            depth: 0,
            comps: vec![],
        };
        let _ = VisitMut::visit(&mut e, &mut split);
        let mut left = Leftover(None);
        let _ = Visit::visit(&e, &mut left);
        if left.0.as_deref() == Some("OVER") {
            return Err(CompileError::new(
                "window_in_metric",
                format!("{what}: window functions are not supported in metric definitions; use a report calculation"),
            ));
        }
        if let Some(x) = left.0 {
            return Err(CompileError::new(
                "unsupported",
                format!("{what}: `{x}` must be inside an aggregate"),
            ));
        }
        if split.comps.is_empty() {
            return Err(CompileError::new(
                "unsupported",
                format!("{what}: no aggregate"),
            ));
        }
        // Blank instead of ±Infinity when a combined metric divides by zero.
        let _ = visit_expressions_mut(&mut e, |x| {
            if let Expr::BinaryOp {
                op: BinaryOperator::Divide,
                right,
                ..
            } = x
            {
                let inner = std::mem::replace(right.as_mut(), Expr::value(Value::Null));
                **right = nullif_zero(inner);
            }
            ControlFlow::<()>::Continue(())
        });
        let mut post = e.to_string();
        for k in (0..split.comps.len()).rev() {
            post = post.replace(&format!("__c{k}"), &format!("{{{k}}}"));
        }
        let comps = split
            .comps
            .into_iter()
            .map(|c| self.model_component(c, &what))
            .collect::<Result<Vec<_>>>()?;
        Ok(MetricPlan {
            comps,
            post,
            datatype: m.datatype.map(|d| format!("{d:?}")),
        })
    }

    /// One aggregate of a model metric, with field and AGG references resolved.
    fn model_component(&self, mut e: Expr, what: &str) -> Result<MetricSql> {
        let mut err: Option<CompileError> = None;
        let mut datasets = BTreeSet::new();
        let mut pending: Vec<String> = Vec::new();
        let _ = visit_expressions_mut(&mut e, |e| {
            let r: Result<()> = (|| {
                match e {
                    Expr::Identifier(i) if !is_keyword(i) => {
                        return Err(CompileError::new(
                            "unsupported",
                            format!(
                                "{what}: `{}` must be qualified as dataset.field",
                                i.value
                            ),
                        ))
                    }
                    Expr::CompoundIdentifier(p) if p.len() == 2 => {
                        let (ds, name) = (&p[0].value, &p[1].value);
                        if self.ds_metric(ds, name).is_some() {
                            pending.push(format!("{ds}.{name}"));
                        } else {
                            let f = self.field_sql(ds, name)?;
                            datasets.insert(ds.clone());
                            *e = Expr::Nested(Box::new(f));
                        }
                    }
                    Expr::CompoundIdentifier(p) => {
                        return Err(CompileError::new(
                            "unsupported",
                            format!("{what}: `{}` is not a dataset.field reference", join_idents(p)),
                        ))
                    }
                    Expr::Function(f) if f.over.is_some() => {
                        return Err(CompileError::new(
                            "window_in_metric",
                            format!("{what}: window functions are not supported in metric definitions; use a report calculation"),
                        ))
                    }
                    Expr::Function(f) if f.name.to_string().eq_ignore_ascii_case("agg") => {
                        let Some(r) = agg_arg(&f.args) else {
                            return Err(CompileError::new(
                                "unsupported",
                                format!("{what}: AGG takes one dataset.metric reference"),
                            ));
                        };
                        pending.retain(|p| p != &r);
                        let (ds, name) = r.split_once('.').unwrap();
                        let dm = self.ds_metric(ds, name).ok_or_else(|| {
                            CompileError::new("unknown_metric", format!("{what}: unknown metric `{r}`"))
                        })?;
                        let inner = self.dataset_metric(ds, dm)?;
                        datasets.extend(inner.datasets);
                        *e = Expr::Nested(Box::new(inner.expr));
                    }
                    _ => {}
                }
                Ok(())
            })();
            match r {
                Ok(()) => ControlFlow::Continue(()),
                Err(x) => {
                    err = Some(x);
                    ControlFlow::Break(())
                }
            }
        });
        if let Some(x) = err {
            return Err(x);
        }
        if let Some(p) = pending.first() {
            return Err(CompileError::new(
                "unsupported",
                format!("{what}: metric `{p}` can only be used as AGG({p})"),
            ));
        }
        Ok(MetricSql {
            expr: e,
            datasets,
            datatype: None,
        })
    }
}

fn nullif_zero(e: Expr) -> Expr {
    let text = format!("NULLIF({e}, 0)");
    let dialect = DuckDbDialect {};
    Parser::new(&dialect)
        .try_with_sql(&text)
        .and_then(|mut p| p.parse_expr())
        .unwrap_or(e)
}

fn is_keyword(i: &Ident) -> bool {
    i.quote_style.is_none()
        && KEYWORD_IDENTS
            .iter()
            .any(|k| i.value.eq_ignore_ascii_case(k))
}

fn join_idents(p: &[Ident]) -> String {
    p.iter()
        .map(|i| i.value.as_str())
        .collect::<Vec<_>>()
        .join(".")
}

fn agg_arg(args: &FunctionArguments) -> Option<String> {
    let FunctionArguments::List(l) = args else {
        return None;
    };
    match l.args.as_slice() {
        [FunctionArg::Unnamed(FunctionArgExpr::Expr(Expr::CompoundIdentifier(p)))]
            if p.len() == 2 =>
        {
            Some(format!("{}.{}", p[0].value, p[1].value))
        }
        _ => None,
    }
}

/// Expression text to compile: a `DuckDB` dialect entry wins, else the portable form.
fn parse_expr(x: &Expression, what: &str) -> Result<Expr> {
    if let Some(d) = x
        .dialects
        .iter()
        .find(|d| d.dialect.eq_ignore_ascii_case("duckdb"))
    {
        let dialect = DuckDbDialect {};
        return Parser::new(&dialect)
            .try_with_sql(&d.expression)
            .and_then(|mut p| p.parse_expr())
            .map_err(|e| CompileError::new("bad_expression", format!("{what}: {e}")));
    }
    let Some(sql) = x.portable() else {
        return Err(CompileError::new(
            "unsupported_dialect",
            format!("{what}: no OSSIE_SQL_2026 or DuckDB expression"),
        ));
    };
    parse_expression(sql).map_err(|e| CompileError::new("bad_expression", format!("{what}: {e}")))
}
