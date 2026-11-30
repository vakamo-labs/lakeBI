//! Spike 5: parse Iceberg manifest list + manifests (Avro) for a scan-size estimate.
//! Native and wasm32-unknown-unknown; wasm API is plain extern "C" (no wasm-bindgen).
use apache_avro::{types::Value, Reader};

#[derive(Debug, Default, Clone, PartialEq)]
pub struct Stats {
    pub files: u64,
    pub rows: u64,
    pub bytes: u64,
    /// Sum of column_sizes for the requested field ids (falls back to `bytes` if absent).
    pub selected_bytes: u64,
}

fn field<'a>(v: &'a Value, name: &str) -> Option<&'a Value> {
    match v {
        Value::Record(f) => f.iter().find(|(k, _)| k == name).map(|(_, v)| unwrap_union(v)),
        _ => None,
    }
}
fn unwrap_union(v: &Value) -> &Value {
    match v { Value::Union(_, inner) => inner, other => other }
}
fn as_i64(v: &Value) -> Option<i64> {
    match unwrap_union(v) { Value::Long(n) => Some(*n), Value::Int(n) => Some(*n as i64), _ => None }
}

/// Manifest paths from a manifest list (data manifests only, content == 0).
pub fn manifest_paths(bytes: &[u8]) -> Result<Vec<String>, String> {
    let reader = Reader::new(bytes).map_err(|e| e.to_string())?;
    let mut out = vec![];
    for rec in reader {
        let rec = rec.map_err(|e| e.to_string())?;
        if field(&rec, "content").and_then(as_i64).unwrap_or(0) != 0 { continue; }
        if let Some(Value::String(p)) = field(&rec, "manifest_path") { out.push(p.clone()); }
    }
    Ok(out)
}

/// Add one manifest's live data files to `acc`.
pub fn scan_manifest(bytes: &[u8], field_ids: &[i32], acc: &mut Stats) -> Result<(), String> {
    let reader = Reader::new(bytes).map_err(|e| e.to_string())?;
    for entry in reader {
        let entry = entry.map_err(|e| e.to_string())?;
        if field(&entry, "status").and_then(as_i64) == Some(2) { continue; } // DELETED
        let Some(df) = field(&entry, "data_file") else { continue };
        if field(df, "content").and_then(as_i64).unwrap_or(0) != 0 { continue; } // delete files
        let size = field(df, "file_size_in_bytes").and_then(as_i64).unwrap_or(0) as u64;
        acc.files += 1;
        acc.rows += field(df, "record_count").and_then(as_i64).unwrap_or(0) as u64;
        acc.bytes += size;
        let mut sel = None;
        if let Some(Value::Array(kvs)) = field(df, "column_sizes") {
            let s: i64 = kvs.iter().filter_map(|kv| {
                let k = field(kv, "key").and_then(as_i64)? as i32;
                field_ids.contains(&k).then(|| field(kv, "value").and_then(as_i64)).flatten()
            }).sum();
            sel = Some(s as u64);
        }
        acc.selected_bytes += sel.unwrap_or(size);
    }
    Ok(())
}

// ---------- wasm32 extern "C" API ----------
#[no_mangle]
pub extern "C" fn alloc(len: usize) -> *mut u8 {
    let mut v = Vec::<u8>::with_capacity(len);
    let p = v.as_mut_ptr(); std::mem::forget(v); p
}
#[no_mangle]
pub unsafe extern "C" fn dealloc(p: *mut u8, len: usize) { drop(Vec::from_raw_parts(p, 0, len)); }

static mut ACC: [u64; 4] = [0; 4];
#[no_mangle]
pub extern "C" fn reset() { unsafe { ACC = [0; 4] } }
/// Returns 0 on success, -1 on parse error. Results via `result()` → ptr to [files, rows, bytes, selected].
#[no_mangle]
pub unsafe extern "C" fn scan(p: *const u8, len: usize, ids: *const i32, ids_len: usize) -> i32 {
    let bytes = std::slice::from_raw_parts(p, len);
    let ids = std::slice::from_raw_parts(ids, ids_len);
    let a = ACC;
    let mut s = Stats { files: a[0], rows: a[1], bytes: a[2], selected_bytes: a[3] };
    match scan_manifest(bytes, ids, &mut s) {
        Ok(()) => { ACC = [s.files, s.rows, s.bytes, s.selected_bytes]; 0 }
        Err(_) => -1,
    }
}
#[no_mangle]
pub extern "C" fn result() -> *const u64 { &raw const ACC as *const u64 }

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn matches_pyiceberg() {
        let td = concat!(env!("CARGO_MANIFEST_DIR"), "/testdata/");
        let exp: serde_json::Value = serde_json::from_str(&std::fs::read_to_string(format!("{td}expected.json")).unwrap()).unwrap();
        let paths = manifest_paths(&std::fs::read(format!("{td}manifest-list.avro")).unwrap()).unwrap();
        assert_eq!(paths.len(), 3);
        let ids = [2, 3]; // country, net_amount
        let mut s = Stats::default();
        for p in paths {
            let name = p.rsplit('/').next().unwrap();
            scan_manifest(&std::fs::read(format!("{td}{name}")).unwrap(), &ids, &mut s).unwrap();
        }
        let cb = &exp["column_bytes"];
        assert_eq!(s.files, exp["files"].as_u64().unwrap());
        assert_eq!(s.rows, exp["rows"].as_u64().unwrap());
        assert_eq!(s.bytes, exp["bytes"].as_u64().unwrap());
        assert_eq!(s.selected_bytes, cb["2"].as_u64().unwrap() + cb["3"].as_u64().unwrap());
        println!("{s:?}");
    }
}
