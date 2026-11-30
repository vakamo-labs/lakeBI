//! Spike 1: expand an Iceberg view's SQL (duckdb dialect) so DuckDB 1.5 can run it as a subquery.
//! Rewrites table names relative to the view's default catalog/namespace to the
//! catalog alias LoQE attached, and rejects anything that isn't a plain query over catalog tables.
use sqlparser::ast::{visit_relations_mut, Ident, ObjectName, ObjectNamePart, Query, SetExpr, Statement, TableFactor, Visit, Visitor};
use sqlparser::dialect::DuckDbDialect;
use sqlparser::parser::Parser;
use std::collections::HashSet;
use std::ops::ControlFlow;

pub struct ViewCtx<'a> {
    /// Iceberg view `default-catalog` (warehouse name), if set.
    pub default_catalog: Option<&'a str>,
    /// Iceberg view `default-namespace`.
    pub default_namespace: &'a [&'a str],
    /// Alias the catalog is ATTACHed under in DuckDB.
    pub alias: &'a str,
}

#[derive(Debug, PartialEq)]
pub enum ExpandError { Parse(String), NotAQuery, MultipleStatements, TableFunction(String) }

/// Collect CTE names anywhere in the query (conservative: a CTE name shadows tables everywhere).
struct Ctes(HashSet<String>);
impl Visitor for Ctes {
    type Break = ();
    fn pre_visit_query(&mut self, q: &Query) -> ControlFlow<()> {
        if let Some(w) = &q.with { for c in &w.cte_tables { self.0.insert(c.alias.name.value.to_lowercase()); } }
        ControlFlow::Continue(())
    }
}
/// Reject table functions (read_parquet('s3://…'), etc.): views may only read catalog tables.
struct NoTableFns(Option<String>);
impl Visitor for NoTableFns {
    type Break = ();
    fn pre_visit_table_factor(&mut self, t: &TableFactor) -> ControlFlow<()> {
        match t {
            TableFactor::Table { name, args: Some(_), .. } => { self.0 = Some(name.to_string()); ControlFlow::Break(()) }
            TableFactor::Function { name, .. } => { self.0 = Some(name.to_string()); ControlFlow::Break(()) }
            TableFactor::TableFunction { expr, .. } => { self.0 = Some(expr.to_string()); ControlFlow::Break(()) }
            _ => ControlFlow::Continue(()),
        }
    }
}

fn ident(s: &str) -> ObjectNamePart { ObjectNamePart::Identifier(Ident::with_quote('"', s)) }

pub fn expand(sql: &str, ctx: &ViewCtx) -> Result<String, ExpandError> {
    let mut stmts = Parser::parse_sql(&DuckDbDialect {}, sql).map_err(|e| ExpandError::Parse(e.to_string()))?;
    if stmts.len() != 1 { return Err(ExpandError::MultipleStatements); }
    let Statement::Query(mut q) = stmts.remove(0) else { return Err(ExpandError::NotAQuery) };
    if matches!(*q.body, SetExpr::Insert(_) | SetExpr::Update(_) | SetExpr::Delete(_)) { return Err(ExpandError::NotAQuery); }

    let mut tf = NoTableFns(None);
    let _ = q.visit(&mut tf);
    if let Some(f) = tf.0 { return Err(ExpandError::TableFunction(f)); }
    let mut ctes = Ctes(HashSet::new());
    let _ = q.visit(&mut ctes);

    let _ = visit_relations_mut(&mut q, |name: &mut ObjectName| {
        let parts: Vec<String> = name.0.iter().map(|p| match p { ObjectNamePart::Identifier(i) => i.value.clone(), other => other.to_string() }).collect();
        if parts.len() == 1 && ctes.0.contains(&parts[0].to_lowercase()) { return ControlFlow::<()>::Continue(()); }
        let mut path: Vec<String> = match parts.as_slice() {
            [t] => ctx.default_namespace.iter().map(|s| s.to_string()).chain([t.clone()]).collect(),
            [first, rest @ ..] if ctx.default_catalog.is_some_and(|c| c.eq_ignore_ascii_case(first)) => rest.to_vec(),
            all => all.to_vec(), // namespace-qualified, relative to the default catalog
        };
        // DuckDB attaches multi-level namespaces as one schema named "a.b"
        let table = path.pop().unwrap();
        let schema = path.join(".");
        name.0 = vec![ident(ctx.alias), ident(&schema), ident(&table)];
        ControlFlow::Continue(())
    });
    Ok(q.to_string())
}

/// Wrap an expanded view as a derived table usable in FROM.
pub fn as_subquery(expanded: &str, view_name: &str) -> String {
    format!("({expanded}) AS \"{}\"", view_name.replace('"', "\"\""))
}
