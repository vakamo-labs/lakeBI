//! Semantic query: what a visual asks for. Field, measure and filter shapes match
//! `schema/report.schema.json`, so a visual's encoding maps onto this directly.
use serde::{Deserialize, Serialize};
use serde_json::Value;
use std::collections::BTreeMap;

#[derive(Debug, Clone, Default, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", default)]
pub struct SemanticQuery {
    /// `dataset.field`, optionally with a time grain: `orders.order_date@month`.
    pub dimensions: Vec<String>,
    pub measures: Vec<Measure>,
    /// All ANDed (report, page, visual, slicer and cross-filter levels flattened).
    pub filters: Vec<Filter>,
    pub sort: Vec<Sort>,
    pub limit: Option<u64>,
}

/// A measure: an Ossie metric name, a simple aggregate over a column (SQL-view
/// sources), or one of those with a calculation / filter override on top.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(untagged)]
pub enum Measure {
    Metric(String),
    Aggregate(Aggregate),
    Calc(CalcMeasure),
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct Aggregate {
    pub agg: AggFn,
    pub column: String,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum AggFn {
    Sum,
    Count,
    CountDistinct,
    Avg,
    Min,
    Max,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct CalcMeasure {
    /// The underlying metric or aggregate.
    pub of: Box<Measure>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub calc: Option<Calc>,
    /// Time field for `previous_period` / `previous_year` when the query has no
    /// time dimension. Default: the time filter's field, else the base dataset's
    /// only `is_time` field.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub time: Option<String>,
    /// Evaluate without the filters on these fields (and without grouping by them):
    /// "revenue of all countries" next to a per-country breakdown.
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub ignore_filters: Vec<String>,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum Calc {
    /// Share of the total under the same filters (0..1).
    PercentOfTotal,
    /// Running sum along the time dimension (else the first dimension).
    RunningTotal,
    /// Rank by value, highest = 1, within each combination of the other dimensions.
    Rank,
    /// Value one grain earlier (or one filtered period earlier on a KPI).
    PreviousPeriod,
    /// Value one year earlier.
    PreviousYear,
}

#[derive(Debug, Clone, Default, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", default)]
pub struct Filter {
    /// Ignored by the compiler; the viewer routes filters to their source.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub source: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub field: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub metric: Option<Measure>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub op: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub value: Option<Value>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub values: Option<Vec<Value>>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub relative: Option<RelativeDate>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub any: Option<Vec<Condition>>,
    #[serde(rename = "topN", skip_serializing_if = "Option::is_none")]
    pub top_n: Option<TopN>,
}

#[derive(Debug, Clone, Default, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", default)]
pub struct Condition {
    pub op: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub value: Option<Value>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub values: Option<Vec<Value>>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub relative: Option<RelativeDate>,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct RelativeDate {
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub last: Option<u32>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub next: Option<u32>,
    pub unit: Grain,
    #[serde(default = "yes")]
    pub include_current: bool,
    #[serde(default)]
    pub to_date: bool,
}
fn yes() -> bool {
    true
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct TopN {
    pub n: u32,
    pub by: Measure,
    #[serde(default)]
    pub bottom: bool,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, PartialOrd, Ord, Hash, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum Grain {
    Day,
    Week,
    Month,
    Quarter,
    Year,
}

impl Grain {
    pub fn parse(s: &str) -> Option<Grain> {
        Some(match s {
            "day" => Grain::Day,
            "week" => Grain::Week,
            "month" => Grain::Month,
            "quarter" => Grain::Quarter,
            "year" => Grain::Year,
            _ => return None,
        })
    }
    pub fn as_str(self) -> &'static str {
        match self {
            Grain::Day => "day",
            Grain::Week => "week",
            Grain::Month => "month",
            Grain::Quarter => "quarter",
            Grain::Year => "year",
        }
    }
    /// DuckDB interval literal for `n` units.
    pub fn interval(self, n: u32) -> String {
        let (n, unit) = match self {
            Grain::Day => (n, "day"),
            Grain::Week => (n * 7, "day"),
            Grain::Month => (n, "month"),
            Grain::Quarter => (n * 3, "month"),
            Grain::Year => (n, "year"),
        };
        format!("INTERVAL '{n} {unit}'")
    }
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct Sort {
    /// A dimension or measure of the query (same spelling as in the query).
    pub by: Value,
    #[serde(default)]
    pub dir: SortDir,
}

#[derive(Debug, Clone, Copy, Default, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum SortDir {
    #[default]
    Asc,
    Desc,
}

#[derive(Debug, Clone, Default, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", default)]
pub struct CompileOptions {
    /// Ossie `source` → SQL relation, e.g. `"sales.public.orders"` →
    /// `"lakekeeper"."public"."orders"`. Unlisted sources are quoted part by part.
    pub relations: BTreeMap<String, String>,
    /// ISO date used for relative date filters instead of CURRENT_DATE (tests).
    pub today: Option<String>,
}

/// Compiled query: DuckDB SQL plus what each output column means.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Compiled {
    pub sql: String,
    pub columns: Vec<OutColumn>,
    /// Physical tables read, with the source columns used (import cache, access).
    pub tables: Vec<TableUse>,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct OutColumn {
    /// SQL column name: `d0`, `d1`, … for dimensions, `m0`, `m1`, … for measures.
    pub name: String,
    pub role: Role,
    /// The dimension or measure as written in the query.
    pub r#ref: Value,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub datatype: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub calc: Option<Calc>,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum Role {
    Dimension,
    Measure,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct TableUse {
    pub dataset: String,
    /// Ossie `source` as written in the model (empty for SQL views).
    pub source: String,
    pub relation: String,
    pub columns: Vec<String>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct CompileError {
    pub code: String,
    pub message: String,
}

impl CompileError {
    pub fn new(code: &str, message: impl Into<String>) -> Self {
        CompileError {
            code: format!("compile.{code}"),
            message: message.into(),
        }
    }
}

impl std::fmt::Display for CompileError {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        write!(f, "{}: {}", self.code, self.message)
    }
}

pub type Result<T> = std::result::Result<T, CompileError>;

/// Stable text key of a measure (sorting, error messages).
pub fn measure_key(m: &Measure) -> String {
    match m {
        Measure::Metric(s) => s.clone(),
        Measure::Aggregate(a) => format!("{}({})", agg_name(a.agg), a.column),
        Measure::Calc(c) => {
            let mut k = measure_key(&c.of);
            if let Some(calc) = c.calc {
                k = format!(
                    "{}:{k}",
                    serde_json::to_value(calc).unwrap().as_str().unwrap()
                );
            }
            if !c.ignore_filters.is_empty() {
                k = format!("{k}!{}", c.ignore_filters.join(","));
            }
            k
        }
    }
}

pub fn agg_name(a: AggFn) -> &'static str {
    match a {
        AggFn::Sum => "sum",
        AggFn::Count => "count",
        AggFn::CountDistinct => "count_distinct",
        AggFn::Avg => "avg",
        AggFn::Min => "min",
        AggFn::Max => "max",
    }
}
