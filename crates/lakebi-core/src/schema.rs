//! JSON Schema validation (boon — chosen over `jsonschema` for wasm size: ~0.5 MB vs ~0.95 MB gzipped).
use crate::diag::ptr_push;
use boon::{Compiler, ErrorKind, SchemaIndex, Schemas, ValidationError};
use serde_json::Value;

pub struct Schema {
    schemas: Schemas,
    idx: SchemaIndex,
}

impl Schema {
    pub fn compile(url: &str, text: &str) -> Self {
        let mut schemas = Schemas::new();
        let mut c = Compiler::new();
        c.add_resource(url, serde_json::from_str(text).expect("schema is JSON"))
            .expect("schema resource");
        let idx = c.compile(url, &mut schemas).expect("schema compiles");
        Self { schemas, idx }
    }

    /// Leaf errors as (JSON Pointer, message).
    pub fn errors(&self, v: &Value) -> Vec<(String, String)> {
        let Err(e) = self.schemas.validate(v, self.idx) else {
            return vec![];
        };
        let mut out = vec![];
        collect(&e, &mut out);
        out
    }
}

/// True if this branch failed on a `const` at `<loc>/type`, i.e. it is the wrong discriminator branch.
fn wrong_type_branch(e: &ValidationError, type_ptr: &str) -> bool {
    if e.causes.is_empty() {
        return matches!(e.kind, ErrorKind::Const { .. })
            && e.instance_location.to_string() == type_ptr;
    }
    e.causes.iter().any(|c| wrong_type_branch(c, type_ptr))
}

fn collect(e: &ValidationError, out: &mut Vec<(String, String)>) {
    if e.causes.is_empty() {
        let mut p = e.instance_location.to_string();
        if let ErrorKind::AdditionalProperties { got } = &e.kind {
            if let Some(first) = got.first() {
                p = ptr_push(&p, first);
            }
        }
        let m = match &e.kind {
            ErrorKind::Not => "this combination of properties is not allowed".to_string(),
            k => k.to_string(),
        };
        if !out.iter().any(|(q, n)| *q == p && *n == m) {
            out.push((p, m));
        }
        return;
    }
    let mut causes: Vec<&ValidationError> = e.causes.iter().collect();
    if matches!(e.kind, ErrorKind::OneOf(None) | ErrorKind::AnyOf) {
        // keep only the branch(es) whose `type` matched, e.g. the "bar" branch for a bar visual
        let type_ptr = format!("{}/type", e.instance_location);
        let right: Vec<_> = causes
            .iter()
            .copied()
            .filter(|c| !wrong_type_branch(c, &type_ptr))
            .collect();
        if !right.is_empty() && right.len() < causes.len() {
            causes = right;
        }
        // no discriminator: report the closest branch (fewest leaf errors)
        if causes.len() > 1 {
            let min = causes.iter().map(|c| leaves(c)).min().unwrap_or(0);
            causes.retain(|c| leaves(c) == min);
        }
    }
    for c in causes {
        collect(c, out);
    }
}

fn leaves(e: &ValidationError) -> usize {
    if e.causes.is_empty() {
        1
    } else {
        e.causes.iter().map(leaves).sum()
    }
}
