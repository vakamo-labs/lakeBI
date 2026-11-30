//! YAML → JSON value plus a JSON-Pointer → (line, col) map, so schema and semantic
//! errors can point at the source.
use crate::diag::{ptr_push, Diagnostic};
use saphyr::{LoadableYamlNode, MarkedYamlOwned, ScalarOwned, YamlDataOwned};
use serde_json::{Map, Number, Value};
use std::collections::HashMap;

#[derive(Debug, Default)]
pub struct Spans(HashMap<String, (u32, u32)>);

impl Spans {
    /// Position for a pointer, falling back to the closest ancestor.
    pub fn find(&self, ptr: &str) -> Option<(u32, u32)> {
        let mut p = ptr;
        loop {
            if let Some(s) = self.0.get(p) {
                return Some(*s);
            }
            match p.rfind('/') {
                Some(i) => p = &p[..i],
                None => return self.0.get("").copied(),
            }
        }
    }
}

pub fn parse(src: &str) -> Result<(Value, Spans), Diagnostic> {
    let docs = MarkedYamlOwned::load_from_str(src).map_err(|e| {
        let m = e.marker();
        Diagnostic::error("yaml.syntax", "", e.info().to_string())
            .at(Some((m.line() as u32, m.col() as u32 + 1)))
    })?;
    let doc = match docs.len() {
        0 => return Err(Diagnostic::error("yaml.empty", "", "document is empty")),
        1 => docs.into_iter().next().unwrap(),
        _ => {
            return Err(Diagnostic::error(
                "yaml.multi_doc",
                "",
                "expected a single YAML document",
            ))
        }
    };
    let mut spans = Spans::default();
    let v = convert(&doc, "", &mut spans)?;
    Ok((v, spans))
}

fn pos(n: &MarkedYamlOwned) -> (u32, u32) {
    (n.span.start.line() as u32, n.span.start.col() as u32 + 1)
}

fn convert(n: &MarkedYamlOwned, ptr: &str, spans: &mut Spans) -> Result<Value, Diagnostic> {
    spans.0.entry(ptr.to_string()).or_insert(pos(n));
    Ok(match &n.data {
        YamlDataOwned::Value(s) => scalar(s),
        YamlDataOwned::Representation(s, ..) => Value::String(s.clone()),
        YamlDataOwned::Sequence(items) => Value::Array(
            items
                .iter()
                .enumerate()
                .map(|(i, it)| convert(it, &ptr_push(ptr, i), spans))
                .collect::<Result<_, _>>()?,
        ),
        YamlDataOwned::Mapping(m) => {
            let mut out = Map::new();
            for (k, v) in m.iter() {
                let key = match &k.data {
                    YamlDataOwned::Value(s) => match scalar(s) {
                        Value::String(s) => s,
                        other => other.to_string(),
                    },
                    _ => {
                        return Err(Diagnostic::error(
                            "yaml.complex_key",
                            ptr,
                            "mapping keys must be scalars",
                        )
                        .at(Some(pos(k))))
                    }
                };
                let child = ptr_push(ptr, &key);
                if out.contains_key(&key) {
                    return Err(Diagnostic::error(
                        "yaml.duplicate_key",
                        child,
                        format!("duplicate key `{key}`"),
                    )
                    .at(Some(pos(k))));
                }
                spans.0.insert(child.clone(), pos(k)); // point at the key, not the value
                out.insert(key, convert(v, &child, spans)?);
            }
            Value::Object(out)
        }
        YamlDataOwned::Tagged(_, inner) => convert(inner, ptr, spans)?,
        YamlDataOwned::Alias(_) => {
            return Err(
                Diagnostic::error("yaml.alias", ptr, "YAML aliases are not supported")
                    .at(Some(pos(n))),
            )
        }
        YamlDataOwned::BadValue => {
            return Err(
                Diagnostic::error("yaml.bad_value", ptr, "invalid YAML value").at(Some(pos(n))),
            )
        }
    })
}

fn scalar(s: &ScalarOwned) -> Value {
    match s {
        ScalarOwned::Null => Value::Null,
        ScalarOwned::Boolean(b) => Value::Bool(*b),
        ScalarOwned::Integer(i) => Value::Number((*i).into()),
        ScalarOwned::FloatingPoint(f) => Number::from_f64(f.into_inner())
            .map(Value::Number)
            .unwrap_or(Value::Null),
        ScalarOwned::String(s) => Value::String(s.clone()),
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn spans_point_at_keys() {
        let (v, s) = parse("a: 1\nb:\n  - x: true\n    y: [1, 2]\n").unwrap();
        assert_eq!(v["b"][0]["y"][1], 2);
        assert_eq!(s.find("/b/0/y"), Some((4, 5)));
        assert_eq!(s.find("/b/0/y/1"), Some((4, 12)));
        assert_eq!(s.find("/b/0/missing"), Some((3, 5)));
    }
    #[test]
    fn rejects_duplicates_and_syntax() {
        let d = parse("a: 1\na: 2\n").unwrap_err();
        assert!(
            d.message.to_lowercase().contains("duplicate") && d.line == Some(2),
            "{d:?}"
        );
        let e = parse("a: [1, 2\n").unwrap_err();
        assert_eq!(e.code, "yaml.syntax");
        assert!(e.line.is_some());
    }
}
