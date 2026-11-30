//! LakeBI core. Pure logic, no I/O: runs natively and in the browser (wasm32).
pub mod compile;
pub mod diag;
pub mod ossie;
pub mod report;
pub mod schema;
pub mod view;
pub mod yaml;

pub use diag::{Diagnostic, Severity};
