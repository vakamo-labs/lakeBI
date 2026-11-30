//! Iceberg view expansion (ADR-0012): LoQE's DuckDB 1.5 cannot read Iceberg views,
//! so LakeBI reads the view's `duckdb` SQL, checks it is a plain query over catalog
//! tables, and rewrites table names to the catalog alias LoQE attached.
use serde::{Deserialize, Serialize};
use sqlparser::ast::{
    visit_relations_mut, Ident, ObjectName, ObjectNamePart, Query, SetExpr, Statement, TableFactor,
    Visit, Visitor,
};
use sqlparser::dialect::DuckDbDialect;
use sqlparser::parser::Parser;
use std::collections::HashSet;
use std::ops::ControlFlow;

#[derive(Debug, Clone, Default, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", default)]
pub struct ViewContext {
    /// Iceberg view `default-catalog` (warehouse name), if set.
    pub default_catalog: Option<String>,
    /// Iceberg view `default-namespace`.
    pub default_namespace: Vec<String>,
    /// Alias the catalog is ATTACHed under in DuckDB.
    pub alias: String,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Expanded {
    pub sql: String,
    /// Tables read, as (namespace parts…, table). The caller must check that none
    /// of them is itself a view: nested views are refused (ADR-0012).
    pub tables: Vec<Vec<String>>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct ViewError {
    pub code: String,
    pub message: String,
}

fn err(code: &str, message: impl Into<String>) -> ViewError {
    ViewError {
        code: format!("view.{code}"),
        message: message.into(),
    }
}

/// Collect CTE names anywhere in the query (conservative: a CTE name shadows tables everywhere).
struct Ctes(HashSet<String>);
impl Visitor for Ctes {
    type Break = ();
    fn pre_visit_query(&mut self, q: &Query) -> ControlFlow<()> {
        if let Some(w) = &q.with {
            for c in &w.cte_tables {
                self.0.insert(c.alias.name.value.to_lowercase());
            }
        }
        ControlFlow::Continue(())
    }
}

/// Reject table functions (`read_parquet('s3://…')`, …): views may only read catalog tables.
struct NoTableFns(Option<String>);
impl Visitor for NoTableFns {
    type Break = ();
    fn pre_visit_table_factor(&mut self, t: &TableFactor) -> ControlFlow<()> {
        let hit = match t {
            TableFactor::Table {
                name,
                args: Some(_),
                ..
            } => Some(name.to_string()),
            TableFactor::Function { name, .. } => Some(name.to_string()),
            TableFactor::TableFunction { expr, .. } => Some(expr.to_string()),
            _ => None,
        };
        match hit {
            Some(h) => {
                self.0 = Some(h);
                ControlFlow::Break(())
            }
            None => ControlFlow::Continue(()),
        }
    }
}

fn ident(s: &str) -> ObjectNamePart {
    ObjectNamePart::Identifier(Ident::with_quote('"', s))
}

/// Expand view SQL for use as a subquery in DuckDB.
pub fn expand(sql: &str, ctx: &ViewContext) -> Result<Expanded, ViewError> {
    let mut stmts =
        Parser::parse_sql(&DuckDbDialect {}, sql).map_err(|e| err("parse", e.to_string()))?;
    if stmts.len() != 1 {
        return Err(err(
            "multiple_statements",
            "a SQL source must be exactly one SELECT statement",
        ));
    }
    let Statement::Query(mut q) = stmts.remove(0) else {
        return Err(err("not_a_query", "a SQL source must be a SELECT query"));
    };
    if matches!(
        *q.body,
        SetExpr::Insert(_) | SetExpr::Update(_) | SetExpr::Delete(_)
    ) {
        return Err(err("not_a_query", "a SQL source must be a SELECT query"));
    }
    let mut tf = NoTableFns(None);
    let _ = q.visit(&mut tf);
    if let Some(f) = tf.0 {
        return Err(err(
            "table_function",
            format!("`{f}`: SQL sources may only read catalog tables"),
        ));
    }
    let mut ctes = Ctes(HashSet::new());
    let _ = q.visit(&mut ctes);

    let mut tables: Vec<Vec<String>> = Vec::new();
    let _ = visit_relations_mut(&mut q, |name: &mut ObjectName| {
        let parts: Vec<String> = name
            .0
            .iter()
            .map(|p| match p {
                ObjectNamePart::Identifier(i) => i.value.clone(),
                other => other.to_string(),
            })
            .collect();
        if parts.len() == 1 && ctes.0.contains(&parts[0].to_lowercase()) {
            return ControlFlow::<()>::Continue(());
        }
        let mut path: Vec<String> = match parts.as_slice() {
            [t] => ctx
                .default_namespace
                .iter()
                .cloned()
                .chain([t.clone()])
                .collect(),
            [first, rest @ ..]
                if ctx
                    .default_catalog
                    .as_deref()
                    .is_some_and(|c| c.eq_ignore_ascii_case(first)) =>
            {
                rest.to_vec()
            }
            all => all.to_vec(),
        };
        if !tables.contains(&path) {
            tables.push(path.clone());
        }
        // DuckDB attaches multi-level namespaces as one schema named "a.b".
        let table = path.pop().unwrap();
        let schema = path.join(".");
        name.0 = vec![ident(&ctx.alias), ident(&schema), ident(&table)];
        ControlFlow::Continue(())
    });
    Ok(Expanded {
        sql: q.to_string(),
        tables,
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    fn ctx() -> ViewContext {
        ViewContext {
            default_catalog: Some("demo".into()),
            default_namespace: vec!["sales".into()],
            alias: "lk".into(),
        }
    }

    #[test]
    fn rewrites_relative_and_qualified_names() {
        let e = expand(
            "SELECT o.id FROM orders o JOIN crm.customers c ON o.cid = c.id JOIN demo.sales.items i ON i.oid = o.id",
            &ctx(),
        )
        .unwrap();
        assert!(e.sql.contains(r#""lk"."sales"."orders""#), "{}", e.sql);
        assert!(e.sql.contains(r#""lk"."crm"."customers""#), "{}", e.sql);
        assert!(e.sql.contains(r#""lk"."sales"."items""#), "{}", e.sql);
        assert_eq!(e.tables.len(), 3);
    }

    #[test]
    fn leaves_ctes_alone() {
        let e = expand("WITH t AS (SELECT * FROM orders) SELECT * FROM t", &ctx()).unwrap();
        assert!(e.sql.contains("FROM t"), "{}", e.sql);
        assert_eq!(
            e.tables,
            vec![vec!["sales".to_string(), "orders".to_string()]]
        );
    }

    #[test]
    fn multi_level_namespace_becomes_one_schema() {
        let mut c = ctx();
        c.default_namespace = vec!["a".into(), "b".into()];
        let e = expand("SELECT * FROM t", &c).unwrap();
        assert!(e.sql.contains(r#""lk"."a.b"."t""#), "{}", e.sql);
    }

    #[test]
    fn refuses_non_queries_and_table_functions() {
        for (sql, code) in [
            ("DELETE FROM orders", "view.not_a_query"),
            ("SELECT 1; SELECT 2", "view.multiple_statements"),
            (
                "SELECT * FROM read_parquet('s3://x/y.parquet')",
                "view.table_function",
            ),
            ("SELEC 1", "view.parse"),
        ] {
            assert_eq!(expand(sql, &ctx()).unwrap_err().code, code, "{sql}");
        }
    }
}
