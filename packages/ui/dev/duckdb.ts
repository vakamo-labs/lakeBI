// Dev-only ExecutionBackend: DuckDB-WASM in this tab (the console uses LoQE instead).
import * as duckdb from '@duckdb/duckdb-wasm';
import mvpWasm from '@duckdb/duckdb-wasm/dist/duckdb-mvp.wasm?url';
import mvpWorker from '@duckdb/duckdb-wasm/dist/duckdb-browser-mvp.worker.js?url';
import ehWasm from '@duckdb/duckdb-wasm/dist/duckdb-eh.wasm?url';
import ehWorker from '@duckdb/duckdb-wasm/dist/duckdb-browser-eh.worker.js?url';
import type { ExecutionBackend, QueryResult } from '../src';

export async function createDuckDbBackend(setupSql: string): Promise<ExecutionBackend & { log: string[] }> {
  const bundle = await duckdb.selectBundle({
    mvp: { mainModule: mvpWasm, mainWorker: mvpWorker },
    eh: { mainModule: ehWasm, mainWorker: ehWorker },
  });
  const db = new duckdb.AsyncDuckDB(new duckdb.VoidLogger(), new Worker(bundle.mainWorker!));
  await db.instantiate(bundle.mainModule, bundle.pthreadWorker);
  await db.open({ query: { castBigIntToDouble: true, castDecimalToDouble: true } });
  const conn = await db.connect();
  const statements = setupSql.replace(/^--.*$/gm, '').split(';').map((s) => s.trim()).filter(Boolean);
  for (const stmt of statements) await conn.query(stmt);
  const log: string[] = [];
  return {
    log,
    async run(sql: string): Promise<QueryResult> {
      log.push(sql);
      const t = await conn.query(sql);
      const fields = t.schema.fields;
      const columns = fields.map((f) => f.name);
      const read = fields.map((f) => {
        const ty = String(f.type);
        if (ty.startsWith('Date')) return (v: unknown) => (v == null ? null : new Date(Number(v)).toISOString().slice(0, 10));
        if (ty.startsWith('Timestamp')) return (v: unknown) => (v == null ? null : new Date(Number(v)).toISOString());
        return (v: unknown) => (typeof v === 'bigint' ? Number(v) : v);
      });
      const rows: unknown[][] = [];
      for (let r = 0; r < t.numRows; r++) {
        const row = t.get(r)!;
        rows.push(columns.map((c, j) => read[j]((row as unknown as Record<string, unknown>)[c])));
      }
      return { columns, rows };
    },
  };
}
