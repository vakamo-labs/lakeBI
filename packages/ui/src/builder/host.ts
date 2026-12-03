// What the builder needs from its host (the Lakekeeper console or the dev harness).
// The host owns catalog access, credentials and writes; the builder never sees a secret.

export interface CatalogTable {
  namespace: string[];
  name: string;
}

export interface CatalogColumn {
  name: string;
  /** Iceberg type string: `int`, `long`, `decimal(10,2)`, `timestamptz`, … */
  type: string;
  doc?: string;
}

export interface TableDescription {
  columns: CatalogColumn[];
  /** Iceberg identifier fields, used as the dataset's primary key when present. */
  identifier?: string[];
}

/** Browses the tables a model can be built on. */
export interface CatalogBrowser {
  /** Display name of the catalog (the warehouse). */
  name: string;
  listNamespaces(): Promise<string[][]>;
  listTables(namespace: string[]): Promise<CatalogTable[]>;
  describe(table: CatalogTable): Promise<TableDescription>;
  /** Ossie `source` for a table, e.g. `warehouse.ns.table`. */
  sourceOf(table: CatalogTable): string;
  /** SQL relation the execution backend reads for an Ossie `source` (previews). */
  relationOf(source: string): string;
}

/** Thrown by `save` when someone else saved a newer version first. */
export class SaveConflict extends Error {
  constructor(
    public currentVersion: number,
    message = `Someone else saved version ${currentVersion} while you were editing.`,
  ) {
    super(message);
    this.name = 'SaveConflict';
  }
}

export function isSaveConflict(e: unknown): e is SaveConflict {
  return e instanceof SaveConflict || (e as Error | null)?.name === 'SaveConflict';
}

/** Saves the edited text on top of `baseVersion` (null: first save). Throws `SaveConflict`. */
export type SaveFn = (text: string, baseVersion: number | null) => Promise<{ version: number }>;
/** Loads the latest saved text (for the conflict dialog's "load theirs"). */
export type LoadFn = () => Promise<{ text: string; version: number }>;

export interface ViewSpec {
  namespace: string[];
  name: string;
  /** The SQL as written; unqualified names resolve against `namespace`. */
  sql: string;
  /** Output columns with Iceberg types (the view schema). */
  columns: CatalogColumn[];
  description?: string;
}

/** Creates an Iceberg view with a `duckdb` representation (ADR-0012). */
export type CreateViewFn = (spec: ViewSpec) => Promise<void>;

/** A model or view a report can use as a source. */
export interface SourceOption {
  kind: 'model' | 'view';
  /** Generic table UUID (model) or view UUID. */
  uuid: string;
  name: string;
  namespace: string[];
}
/** Lists the models and views the reader may build on. */
export type ListSourcesFn = () => Promise<SourceOption[]>;

/** One saved version of a LakeBI object. */
export interface VersionInfo {
  version: number;
  file: string;
  size?: number;
  savedAt?: string;
}
/** Lists saved versions, newest first. */
export type HistoryFn = () => Promise<VersionInfo[]>;
/** Reads the text of one version file. */
export type ReadVersionFn = (file: string) => Promise<string>;
