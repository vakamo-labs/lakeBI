// Dev-only host pieces for the builder: a catalog over the DuckDB demo database
// and an in-memory object store with version checks (the console uses Lakekeeper).
import { icebergType, SaveConflict, type CatalogBrowser, type ExecutionBackend, type ViewSpec } from '../src';

const q = (s: string) => `"${s.replace(/"/g, '""')}"`;
const lit = (s: string) => `'${s.replace(/'/g, "''")}'`;

export function duckCatalog(backend: ExecutionBackend, catalog: string): CatalogBrowser {
  return {
    name: catalog,
    async listNamespaces() {
      const r = await backend.run(`SELECT DISTINCT schema_name FROM information_schema.schemata WHERE catalog_name = ${lit(catalog)}`);
      return r.rows.map((x) => [String(x[0])]);
    },
    async listTables(ns) {
      const r = await backend.run(`SELECT table_name FROM information_schema.tables WHERE table_catalog = ${lit(catalog)} AND table_schema = ${lit(ns.join('.'))} ORDER BY 1`);
      return r.rows.map((x) => ({ namespace: ns, name: String(x[0]) }));
    },
    async describe(t) {
      const r = await backend.run(
        `SELECT column_name, data_type FROM information_schema.columns WHERE table_catalog = ${lit(catalog)} AND table_schema = ${lit(t.namespace.join('.'))} AND table_name = ${lit(t.name)} ORDER BY ordinal_position`,
      );
      return { columns: r.rows.map((x) => ({ name: String(x[0]), type: icebergType(String(x[1])) })) };
    },
    sourceOf: (t) => [catalog, ...t.namespace, t.name].join('.'),
    relationOf(source) {
      const parts = source.split('.');
      if (parts[0] === catalog) parts.shift();
      const table = parts.pop()!;
      return [catalog, parts.join('.'), table].map(q).join('.');
    },
  };
}

export interface MemoryStore {
  version: number | null;
  text: string;
  views: ViewSpec[];
  /** Every saved version, like the vN files in object storage. */
  versions: Array<{ version: number; text: string; savedAt: string }>;
  /** Simulates another user saving a newer version. */
  bump(text?: string): void;
}

export function memoryStore(): MemoryStore {
  const s: MemoryStore = {
    version: null,
    text: '',
    views: [],
    versions: [],
    bump(text) {
      s.version = (s.version ?? 0) + 1;
      if (text !== undefined) s.text = text;
      s.versions.push({ version: s.version, text: s.text, savedAt: new Date().toISOString() });
    },
  };
  return s;
}

export function saveTo(s: MemoryStore) {
  return async (text: string, base: number | null) => {
    await new Promise((r) => setTimeout(r, 150));
    if (base !== s.version) throw new SaveConflict(s.version ?? 0);
    s.version = (s.version ?? 0) + 1;
    s.text = text;
    s.versions.push({ version: s.version, text, savedAt: new Date().toISOString() });
    return { version: s.version };
  };
}

export function historyOf(s: MemoryStore) {
  return async () => [...s.versions].reverse().map((v) => ({ version: v.version, file: `v${v.version}.txt`, size: v.text.length, savedAt: v.savedAt }));
}
export function readVersionOf(s: MemoryStore) {
  return async (file: string) => s.versions.find((v) => `v${v.version}.txt` === file)?.text ?? '';
}
