//! JS bindings for lakebi-core → npm `@lakebi/core`. Thin: every function takes/returns plain data.
use serde::Serialize;
use wasm_bindgen::prelude::*;

fn to_js<T: Serialize>(v: &T) -> Result<JsValue, JsError> {
    v.serialize(&serde_wasm_bindgen::Serializer::json_compatible())
        .map_err(|e| JsError::new(&e.to_string()))
}

/// Versions of the core and the specs it implements.
#[wasm_bindgen]
pub fn versions() -> Result<JsValue, JsError> {
    #[derive(Serialize)]
    #[serde(rename_all = "camelCase")]
    struct V {
        core: &'static str,
        ossie: &'static str,
        report_schema: u64,
    }
    to_js(&V {
        core: env!("CARGO_PKG_VERSION"),
        ossie: lakebi_core::ossie::SPEC_VERSION,
        report_schema: lakebi_core::report::SCHEMA_VERSION,
    })
}

/// Validate Ossie YAML. Returns `{ model?, diagnostics: [{severity, code, message, path, line?, col?}] }`.
#[wasm_bindgen(js_name = validateOssie)]
pub fn validate_ossie(src: &str) -> Result<JsValue, JsError> {
    to_js(&lakebi_core::ossie::validate(src))
}

/// Validate report JSON text. Returns `{ report?, diagnostics }`.
#[wasm_bindgen(js_name = validateReport)]
pub fn validate_report(src: &str) -> Result<JsValue, JsError> {
    to_js(&lakebi_core::report::validate(src))
}
