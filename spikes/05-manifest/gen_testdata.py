# Generates a small Iceberg table (3 appends) with pyiceberg and copies the
# manifest list + manifests into testdata/. Usage: python gen_testdata.py <workdir>
import sys, shutil, json, pathlib
import pyarrow as pa
from pyiceberg.catalog.sql import SqlCatalog

work = pathlib.Path(sys.argv[1]); work.mkdir(parents=True, exist_ok=True)
cat = SqlCatalog("t", uri=f"sqlite:///{work}/cat.db", warehouse=f"file://{work}/wh")
cat.create_namespace_if_not_exists("s")
if cat.table_exists("s.orders"): cat.drop_table("s.orders")
schema = pa.schema([("order_id", pa.int64()), ("country", pa.string()), ("net_amount", pa.float64()), ("note", pa.string())])
t = cat.create_table("s.orders", schema=schema)
for i in range(3):
    n = 50_000 * (i + 1)
    t.append(pa.table({"order_id": list(range(n)), "country": ["DE", "FR", "PL", "US"] * (n // 4),
                       "net_amount": [float(x % 997) for x in range(n)], "note": ["x" * (x % 40) for x in range(n)]}, schema=schema))
snap = t.current_snapshot()
out = pathlib.Path(__file__).parent / "testdata"; shutil.rmtree(out, ignore_errors=True); out.mkdir()
ml = snap.manifest_list.removeprefix("file://"); shutil.copy(ml, out / "manifest-list.avro")
expected = {"files": 0, "rows": 0, "bytes": 0, "column_bytes": {}}
fields = {f.name: f.field_id for f in t.schema().fields}
for m in snap.manifests(t.io):
    shutil.copy(m.manifest_path.removeprefix("file://"), out / pathlib.Path(m.manifest_path).name)
    for e in m.fetch_manifest_entry(t.io):
        df = e.data_file; expected["files"] += 1; expected["rows"] += df.record_count; expected["bytes"] += df.file_size_in_bytes
        for fid, sz in df.column_sizes.items(): expected["column_bytes"][str(fid)] = expected["column_bytes"].get(str(fid), 0) + sz
expected["field_ids"] = fields
(out / "expected.json").write_text(json.dumps(expected, indent=1))
print(json.dumps(expected))
