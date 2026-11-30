"""Oracle: run each view SQL as written (USE lk.sales) and expanded (from memory) in DuckDB 1.5; results must match.
Usage: python oracle.py  (needs duckdb>=1.5,<1.6 and `cargo build`)"""
import duckdb, json, subprocess, sys

CASES = [
  # (name, sql, mode)  mode: "compare" | "err:<Kind>" | "contains:<text>"
  ("simple", "SELECT country, SUM(net_amount) AS rev FROM orders GROUP BY country", "compare"),
  ("join+alias", "SELECT c.segment, COUNT(*) n FROM orders o JOIN customers c USING (customer_id) GROUP BY ALL", "compare"),
  ("other namespace", "SELECT dept, COUNT(*) FROM hr.employees GROUP BY dept", "compare"),
  ("cte shadows table", "WITH orders AS (SELECT * FROM sales.orders WHERE net_amount > 50) SELECT COUNT(*) FROM orders", "compare"),
  ("nested cte", "WITH a AS (SELECT * FROM orders), b AS (SELECT country, SUM(net_amount) s FROM a GROUP BY 1) SELECT * FROM b", "compare"),
  ("qualify+window", "SELECT customer_id, net_amount FROM orders QUALIFY row_number() OVER (PARTITION BY customer_id ORDER BY net_amount DESC) = 1", "compare"),
  ("casts+intervals", "SELECT order_ts::DATE d, date_trunc('month', order_ts) m, order_ts + INTERVAL 1 DAY nx FROM orders", "compare"),
  ("exclude/replace", "SELECT * EXCLUDE (tags, info) REPLACE (round(net_amount) AS net_amount) FROM orders", "compare"),
  ("columns()", "SELECT max(COLUMNS('net_.*')) FROM orders", "compare"),
  ("lists+lambda", "SELECT list_transform(tags, x -> upper(x)) t, len(tags) FROM orders", "compare"),
  ("struct access", "SELECT info.channel, info['device'] FROM orders", "compare"),
  ("filter clause", "SELECT count(*) FILTER (WHERE country = 'DE') de, count(*) FROM orders", "compare"),
  ("ilike+concat", "SELECT country || '-' || customer_id k FROM orders WHERE country ILIKE 'd%'", "compare"),
  ("subquery in where", "SELECT * FROM customers WHERE customer_id IN (SELECT customer_id FROM orders WHERE net_amount > 90)", "compare"),
  ("lateral/unnest", "SELECT order_id, unnest(tags) tag FROM orders", "compare"),
  ("union", "SELECT country FROM orders UNION SELECT 'XX' FROM customers", "compare"),
  ("order by all", "SELECT country, customer_id FROM orders ORDER BY ALL", "compare"),
  ("asof join", "SELECT o.order_id, c.segment FROM orders o ASOF JOIN customers c ON o.customer_id >= c.customer_id", "err:Parse"),  # sqlparser 0.64 gap
  ("quoted names", 'SELECT "country" FROM "orders"', "compare"),
  ("pivot", "PIVOT orders ON country USING sum(net_amount) GROUP BY customer_id", "err:Parse"),  # sqlparser 0.64 gap
  ("pivot (standard form)", "SELECT * FROM orders PIVOT (sum(net_amount) FOR country IN ('DE', 'FR'))", "compare"),
  ("table-qualified columns", "SELECT orders.country, customers.segment FROM orders JOIN customers ON orders.customer_id = customers.customer_id", "compare"),
  ("schema-qualified columns", "SELECT sales.orders.country FROM sales.orders", "compare"),
  ("from-first", "FROM orders SELECT country", "compare"),
  ("catalog-qualified", "SELECT * FROM demo.sales.orders", 'contains:FROM "lk"."sales"."orders"'),
  ("multi-level ns", "SELECT * FROM sales.eu.orders_eu", 'contains:FROM "lk"."sales.eu"."orders_eu"'),
  ("table function rejected", "SELECT * FROM read_parquet('s3://x/*.parquet')", "err:TableFunction"),
  ("insert rejected", "INSERT INTO orders VALUES (1)", "err:NotAQuery"),
  ("two statements rejected", "SELECT 1; SELECT 2", "err:MultipleStatements"),
  ("ddl rejected", "DROP TABLE orders", "err:NotAQuery"),
]

def setup():
    con = duckdb.connect()
    con.execute("""
      ATTACH ':memory:' AS lk;
      CREATE SCHEMA lk.sales; CREATE SCHEMA lk.hr; CREATE SCHEMA lk."sales.eu";
      CREATE TABLE lk.sales.orders AS SELECT i AS order_id, i % 7 AS customer_id,
        ['DE','FR','PL','US'][1 + i % 4] AS country, (i * 37 % 100)::DOUBLE AS net_amount,
        TIMESTAMP '2026-01-01' + to_hours(i * 5) AS order_ts, ['a','b'][1:1 + i % 2] AS tags,
        {'channel': CASE WHEN i % 2 = 0 THEN 'web' ELSE 'shop' END, 'device': 'x'} AS info
        FROM range(200) t(i);
      CREATE TABLE lk.sales.customers AS SELECT i AS customer_id, ['smb','ent'][1 + i % 2] AS segment FROM range(7) t(i);
      CREATE TABLE lk.hr.employees AS SELECT i AS id, ['eng','ops'][1 + i % 2] AS dept FROM range(10) t(i);
      CREATE TABLE lk."sales.eu".orders_eu AS SELECT 1 AS id;
    """)
    return con

def run(con, sql, use):
    con.execute(f"USE {use}")
    return sorted(map(repr, con.execute(sql).fetchall()))

def main():
    inp = "\n".join(json.dumps({"sql": s}) for _, s, _ in CASES)
    out = subprocess.run(["target/debug/expand"], input=inp, capture_output=True, text=True, check=True).stdout.splitlines()
    con = setup(); fails = 0
    for (name, sql, mode), line in zip(CASES, out):
        r = json.loads(line); ok, note = False, ""
        try:
            if mode == "compare":
                if "ok" not in r: note = r["err"]
                else:
                    a, b = run(con, sql, "lk.sales"), run(con, r["ok"], "memory")
                    ok = a == b and len(a) > 0; note = f"{len(a)} rows" if ok else f"mismatch {len(a)} vs {len(b)}"
            elif mode.startswith("err:"):
                ok = "err" in r and r["err"].startswith(mode[4:]); note = r.get("err", r.get("ok"))
            elif mode.startswith("contains:"):
                ok = mode[9:] in r.get("ok", ""); note = r.get("ok", r.get("err"))
        except Exception as e:
            note = f"{type(e).__name__}: {e}".splitlines()[0][:160]
        fails += not ok
        print(("PASS" if ok else "FAIL"), name, "—", note if not ok or not mode == "compare" else note)
        if not ok and "ok" in r: print("      expanded:", r["ok"])
    print(f"\n{len(CASES) - fails}/{len(CASES)} pass (duckdb {duckdb.__version__})"); sys.exit(1 if fails else 0)

main()
