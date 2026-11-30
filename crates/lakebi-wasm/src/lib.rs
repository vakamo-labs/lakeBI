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

fn from_js<T: serde::de::DeserializeOwned>(v: JsValue, what: &str) -> Result<T, JsError> {
    serde_wasm_bindgen::from_value(v).map_err(|e| JsError::new(&format!("{what}: {e}")))
}

/// `{ ok }` or `{ error: {code, message} }` — compile errors are data, not exceptions.
#[derive(Serialize)]
struct Outcome<T: Serialize, E: Serialize> {
    #[serde(skip_serializing_if = "Option::is_none")]
    ok: Option<T>,
    #[serde(skip_serializing_if = "Option::is_none")]
    error: Option<E>,
}

fn outcome<T: Serialize, E: Serialize>(r: Result<T, E>) -> Result<JsValue, JsError> {
    to_js(&match r {
        Ok(v) => Outcome {
            ok: Some(v),
            error: None,
        },
        Err(e) => Outcome {
            ok: None,
            error: Some(e),
        },
    })
}

/// Compile a semantic query against an Ossie model (the `model` from `validateOssie`).
#[wasm_bindgen(js_name = compileQuery)]
pub fn compile_query(model: JsValue, query: JsValue, options: JsValue) -> Result<JsValue, JsError> {
    use lakebi_core::compile::*;
    let model: lakebi_core::ossie::SemanticModel = from_js(model, "model")?;
    let query: SemanticQuery = from_js(query, "query")?;
    let opts: CompileOptions = if options.is_undefined() {
        Default::default()
    } else {
        from_js(options, "options")?
    };
    outcome(compile(&model, &query, &opts))
}

/// Compile a semantic query against an expanded SQL view (`name.column` refs).
#[wasm_bindgen(js_name = compileViewQuery)]
pub fn compile_view_query(
    name: &str,
    sql: &str,
    query: JsValue,
    options: JsValue,
) -> Result<JsValue, JsError> {
    use lakebi_core::compile::*;
    let query: SemanticQuery = from_js(query, "query")?;
    let opts: CompileOptions = if options.is_undefined() {
        Default::default()
    } else {
        from_js(options, "options")?
    };
    outcome(compile_view(name, sql, &query, &opts))
}

/// Derive a visual's semantic query from its encoding. `model` is optional
/// (needed to tell table columns from dataset metrics).
#[wasm_bindgen(js_name = visualQuery)]
pub fn visual_query(
    visual: JsValue,
    extra_filters: JsValue,
    model: JsValue,
) -> Result<JsValue, JsError> {
    use lakebi_core::compile::*;
    let visual: serde_json::Value = from_js(visual, "visual")?;
    let extra: Vec<Filter> = if extra_filters.is_undefined() || extra_filters.is_null() {
        vec![]
    } else {
        from_js(extra_filters, "extraFilters")?
    };
    let model: Option<lakebi_core::ossie::SemanticModel> =
        if model.is_undefined() || model.is_null() {
            None
        } else {
            Some(from_js(model, "model")?)
        };
    outcome(lakebi_core::compile::visual_query(
        &visual,
        &extra,
        model.as_ref(),
    ))
}

/// Expand an Iceberg view's SQL for DuckDB (ADR-0012).
#[wasm_bindgen(js_name = expandView)]
pub fn expand_view(sql: &str, context: JsValue) -> Result<JsValue, JsError> {
    let ctx: lakebi_core::view::ViewContext = from_js(context, "context")?;
    outcome(lakebi_core::view::expand(sql, &ctx))
}
