//! Apache Ossie 0.3.0.dev0 (pinned, see schema/ossie/0.3.0.dev0/COMMIT).
//! `validate` = YAML parse → official JSON Schema → semantic rules, all located.
mod expr;
mod types;
mod validate;

pub use expr::parse_expression;
pub use types::*;
pub use validate::{validate, Validation};

pub const SPEC_VERSION: &str = "0.3.0.dev0";
pub const LAKEBI_VENDOR: &str = "LakeBI";
