//! Filter conditions → SQL predicates over an already-qualified expression.
use super::query::{CompileError, Condition, Filter, Grain, RelativeDate, Result};
use serde_json::Value;

/// One `{op, value|values|relative}` condition on expression `x`.
pub fn condition(x: &str, c: &Condition, today: &str) -> Result<String> {
    let one = || -> Result<String> {
        c.value
            .as_ref()
            .ok_or_else(|| bad(&c.op, "needs `value`"))
            .and_then(lit)
    };
    let many = || -> Result<Vec<String>> {
        c.values
            .as_ref()
            .ok_or_else(|| bad(&c.op, "needs `values`"))?
            .iter()
            .map(lit)
            .collect()
    };
    Ok(match c.op.as_str() {
        "in" => {
            let v = many()?;
            if v.is_empty() {
                "FALSE".into()
            } else {
                format!("{x} IN ({})", v.join(", "))
            }
        }
        "not_in" => {
            let v = many()?;
            if v.is_empty() {
                "TRUE".into()
            } else {
                format!("({x} IS NULL OR {x} NOT IN ({}))", v.join(", "))
            }
        }
        "=" => format!("{x} = {}", one()?),
        "!=" => format!("{x} <> {}", one()?),
        "<" | "<=" | ">" | ">=" => format!("{x} {} {}", c.op, one()?),
        "between" => match many()?.as_slice() {
            [a, b] => format!("{x} BETWEEN {a} AND {b}"),
            _ => return Err(bad("between", "needs exactly two `values`")),
        },
        "is_null" => format!("{x} IS NULL"),
        "is_not_null" => format!("{x} IS NOT NULL"),
        "contains" => format!("contains(lower(CAST({x} AS VARCHAR)), lower({}))", one()?),
        "starts_with" => format!(
            "starts_with(lower(CAST({x} AS VARCHAR)), lower({}))",
            one()?
        ),
        "relative" => {
            let r = c
                .relative
                .as_ref()
                .ok_or_else(|| bad("relative", "needs `relative`"))?;
            let (lo, hi) = relative_bounds(r, today)?;
            format!("({x} >= {lo} AND {x} < {hi})")
        }
        other => return Err(bad(other, "unknown operator")),
    })
}

/// A field filter (`op` form or `any` form) on expression `x`.
pub fn field_filter(x: &str, f: &Filter, today: &str) -> Result<String> {
    if let Some(any) = &f.any {
        let parts = any
            .iter()
            .map(|c| condition(x, c, today))
            .collect::<Result<Vec<_>>>()?;
        return Ok(format!("({})", parts.join(" OR ")));
    }
    let c = Condition {
        op: f.op.clone().ok_or_else(|| bad("filter", "needs `op`"))?,
        value: f.value.clone(),
        values: f.values.clone(),
        relative: f.relative.clone(),
    };
    condition(x, &c, today)
}

/// Half-open date range [lo, hi) for a relative date, as DuckDB DATE expressions.
pub fn relative_bounds(r: &RelativeDate, today: &str) -> Result<(String, String)> {
    let u = r.unit;
    let anchor = format!("CAST(DATE_TRUNC('{}', {today}) AS DATE)", u.as_str());
    let at = |n: i64| -> String {
        match n {
            0 => anchor.clone(),
            n if n > 0 => format!("CAST({anchor} + {} AS DATE)", u.interval(n as u32)),
            n => format!("CAST({anchor} - {} AS DATE)", u.interval((-n) as u32)),
        }
    };
    let tomorrow = format!("CAST({today} + INTERVAL '1 day' AS DATE)");
    let cur = if r.include_current { 1 } else { 0 };
    Ok(match (r.last, r.next) {
        (Some(_), Some(_)) => return Err(bad("relative", "use either `last` or `next`, not both")),
        (Some(n), None) => {
            let n = n as i64;
            let lo = at(-(n - cur));
            let hi = if r.to_date && r.include_current {
                tomorrow
            } else {
                at(cur)
            };
            (lo, hi)
        }
        (None, Some(n)) => {
            let n = n as i64;
            (at(1 - cur), at(n + 1 - cur))
        }
        (None, None) if r.to_date => (anchor.clone(), tomorrow),
        (None, None) => (anchor.clone(), at(1)),
    })
}

/// Length of the period a relative filter selects (for "previous period" on a KPI).
pub fn relative_span(r: &RelativeDate) -> (u32, Grain) {
    (r.last.or(r.next).unwrap_or(1), r.unit)
}

pub fn lit(v: &Value) -> Result<String> {
    Ok(match v {
        Value::String(s) => format!("'{}'", s.replace('\'', "''")),
        Value::Number(n) => n.to_string(),
        Value::Bool(b) => if *b { "TRUE" } else { "FALSE" }.into(),
        Value::Null => "NULL".into(),
        _ => {
            return Err(CompileError::new(
                "bad_filter",
                "filter values must be strings, numbers or booleans",
            ))
        }
    })
}

/// SQL for "today": a fixed date in tests, else CURRENT_DATE.
pub fn today_sql(today: Option<&str>) -> Result<String> {
    match today {
        None => Ok("CURRENT_DATE".into()),
        Some(d) if d.len() == 10 && d.chars().all(|c| c.is_ascii_digit() || c == '-') => {
            Ok(format!("DATE '{d}'"))
        }
        Some(d) => Err(CompileError::new(
            "bad_option",
            format!("`today` must be YYYY-MM-DD, got `{d}`"),
        )),
    }
}

fn bad(op: &str, msg: &str) -> CompileError {
    CompileError::new("bad_filter", format!("`{op}`: {msg}"))
}
