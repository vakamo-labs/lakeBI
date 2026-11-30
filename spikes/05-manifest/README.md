# Spike 5 — Iceberg manifest (Avro) parsing on wasm32 for the scan estimate

Run:
```
python gen_testdata.py <workdir>   # needs pyiceberg[sql-sqlite,pyarrow]; regenerates testdata/
cargo test --lib -- --nocapture
cargo build --release --target wasm32-unknown-unknown && node run_wasm.mjs
```

## Result: pass
- `apache-avro` 0.21 (`default-features = false`, `snappy`) builds for
  `wasm32-unknown-unknown` with **no imports** (no wasm-bindgen, no getrandom).
- Manifest list → data-manifest paths; manifests → live data files (skips
  `status = DELETED` and delete files) → files, rows, total bytes, and bytes
  for the selected columns from `column_sizes`.
- Native and wasm results match pyiceberg exactly (3 files, 300 000 rows,
  992 698 bytes; 91 290 bytes for 2 of 4 columns).
- Speed: 0.14 ms per (small) manifest in Node — not a concern.
- Size: 586 KB raw / 199 KB gzip standalone (most of it is shared with the
  rest of lakebi-core).

## Notes for lakebi-core
- Codecs: deflate (Iceberg Java default) and snappy are pure Rust. **zstd is
  C** — not enabled; if a table uses zstd manifests, fall back to "estimate
  unavailable" rather than blocking the query.
- Column selection uses field ids, so the estimate needs the current schema
  (from loadTable) to map column names → ids.
- Fetching manifests: browser reads them from storage with the vended
  credentials LoQE already has; one GET per manifest, cache by path (manifests
  are immutable).
- Not yet tested: manifests written by Spark/Trino (v2 with deletes) and
  format v3. Add a Spark-written fixture before Phase 2.
