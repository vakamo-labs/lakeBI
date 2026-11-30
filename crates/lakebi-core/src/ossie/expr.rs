use sqlparser::ast::{CastKind, Expr, Query, UnaryOperator, Value, Visit, Visitor};
use sqlparser::dialect::GenericDialect;
use sqlparser::parser::Parser;
use sqlparser::tokenizer::Token;
use std::ops::ControlFlow;

/// Parse one OSSIE_SQL_2026 / ANSI_SQL expression (no statements, no trailing tokens)
/// and reject vendor syntax outside the portable grammar.
pub fn parse_expression(sql: &str) -> Result<Expr, String> {
    let dialect = GenericDialect {};
    let mut p = Parser::new(&dialect)
        .try_with_sql(sql)
        .map_err(|e| e.to_string())?;
    let expr = p.parse_expr().map_err(|e| e.to_string())?;
    if let t @ Token::Word(_) | t @ Token::Number(..) | t @ Token::SingleQuotedString(_) =
        p.peek_token().token
    {
        return Err(format!("unexpected `{t}` after expression"));
    }
    if p.peek_token().token != Token::EOF {
        return Err(format!(
            "unexpected `{}` after expression",
            p.peek_token().token
        ));
    }
    let mut v = Portable(None);
    let _ = expr.visit(&mut v);
    match v.0 {
        Some(what) => Err(format!("{what} is not portable OSSIE_SQL_2026")),
        None => Ok(expr),
    }
}

/// GenericDialect accepts more than the Ossie grammar; reject the extras.
struct Portable(Option<&'static str>);
impl Visitor for Portable {
    type Break = ();
    fn pre_visit_query(&mut self, _: &Query) -> ControlFlow<()> {
        self.0 = Some("subquery");
        ControlFlow::Break(())
    }
    fn pre_visit_expr(&mut self, e: &Expr) -> ControlFlow<()> {
        let bad = match e {
            Expr::Cast {
                kind: CastKind::DoubleColon,
                ..
            } => Some("`::` cast (use CAST)"),
            Expr::Cast {
                kind: CastKind::SafeCast,
                ..
            } => Some("SAFE_CAST (use TRY_CAST)"),
            Expr::Identifier(i)
                if i.quote_style.is_none()
                    && (i.value.starts_with('@') || i.value.starts_with('$')) =>
            {
                Some("variable reference")
            }
            Expr::UnaryOp {
                op: UnaryOperator::PGAbs,
                ..
            } => Some("variable reference"),
            Expr::Interval(_) => Some("INTERVAL literal"),
            Expr::Array(_) => Some("array literal"),
            Expr::Dictionary(_) | Expr::Map(_) => Some("map/struct literal"),
            Expr::CompoundFieldAccess { .. } => Some("subscript / field access"),
            Expr::Subquery(_) | Expr::Exists { .. } => Some("subquery"),
            Expr::Like {
                escape_char: Some(_),
                ..
            }
            | Expr::ILike {
                escape_char: Some(_),
                ..
            } => Some("LIKE … ESCAPE"),
            Expr::Value(v) if matches!(v.value, Value::Placeholder(_)) => {
                Some("parameter placeholder")
            }
            _ => None,
        };
        match bad {
            Some(b) => {
                self.0 = Some(b);
                ControlFlow::Break(())
            }
            None => ControlFlow::Continue(()),
        }
    }
}
