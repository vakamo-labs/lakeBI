export type Severity = 'error' | 'warning';

export interface Diagnostic {
  severity: Severity;
  /** Stable code, e.g. `ossie.unknown_field`, `report.out_of_page`. */
  code: string;
  message: string;
  /** JSON Pointer into the document. */
  path: string;
  /** 1-based. */
  line?: number;
  col?: number;
}

export interface Versions { core: string; ossie: string; reportSchema: number }

/** Ossie 0.3.0.dev0 semantic model, as parsed (see schema/ossie). */
export interface OssieModel {
  version: string;
  name: string;
  description?: string;
  datasets: Array<Record<string, unknown> & { name: string; source: string }>;
  relationships?: Array<Record<string, unknown>>;
  metrics?: Array<Record<string, unknown>>;
  nonportable_extensions?: Array<{ vendor_name: string; data: Record<string, unknown> }>;
  [k: string]: unknown;
}

export interface OssieValidation { model?: OssieModel; diagnostics: Diagnostic[] }
export interface ReportValidation { report?: Record<string, unknown>; diagnostics: Diagnostic[] }

export function initCore(input?: RequestInfo | URL | Response | BufferSource | WebAssembly.Module): Promise<void>;
export function versions(): Promise<Versions>;
export function validateOssie(src: string): Promise<OssieValidation>;
export function validateReport(src: string): Promise<ReportValidation>;

// ---- semantic compiler -------------------------------------------------------

export type Outcome<T, E = CompileError> = { ok: T; error?: never } | { ok?: never; error: E };
export interface CompileError { code: string; message: string }

export type AggFn = 'sum' | 'count' | 'count_distinct' | 'avg' | 'min' | 'max';
export type Calc = 'percent_of_total' | 'running_total' | 'rank' | 'previous_period' | 'previous_year';
export type Grain = 'day' | 'week' | 'month' | 'quarter' | 'year';
/** Ossie metric (`revenue`, `orders.order_count`), aggregate over a SQL-view column, or a calculation. */
export type Measure =
  | string
  | { agg: AggFn; column: string }
  | { of: string | { agg: AggFn; column: string }; calc?: Calc; time?: string; ignoreFilters?: string[] };

export interface RelativeDate { last?: number; next?: number; unit: Grain; includeCurrent?: boolean; toDate?: boolean }
export interface Condition { op: string; value?: unknown; values?: unknown[]; relative?: RelativeDate }
export interface Filter {
  source?: string;
  field?: string;
  metric?: Measure;
  op?: string;
  value?: unknown;
  values?: unknown[];
  relative?: RelativeDate;
  any?: Condition[];
  topN?: { n: number; by: Measure; bottom?: boolean };
}

export interface SemanticQuery {
  /** `dataset.field`, optionally `@day|week|month|quarter|year`. */
  dimensions?: string[];
  measures?: Measure[];
  filters?: Filter[];
  sort?: Array<{ by: string | Measure; dir?: 'asc' | 'desc' }>;
  limit?: number;
}

export interface CompileOptions {
  /** Ossie source → SQL relation, e.g. `{"sales.public.orders": '"lk"."public"."orders"'}`. */
  relations?: Record<string, string>;
  /** YYYY-MM-DD instead of CURRENT_DATE (tests, snapshots). */
  today?: string;
}

export interface OutColumn {
  /** `d0`, `d1`, … dimensions; `m0`, `m1`, … measures. */
  name: string;
  role: 'dimension' | 'measure';
  ref: string | Measure;
  datatype?: string;
  calc?: Calc;
}
export interface TableUse { dataset: string; source: string; relation: string; columns: string[] }
export interface Compiled { sql: string; columns: OutColumn[]; tables: TableUse[] }

export interface VisualQuery { query: SemanticQuery; wells: Array<{ well: string; column: string }> }

export interface ViewContext { defaultCatalog?: string; defaultNamespace?: string[]; alias: string }
export interface Expanded { sql: string; tables: string[][] }

export function compileQuery(model: OssieModel, query: SemanticQuery, options?: CompileOptions): Promise<Outcome<Compiled>>;
export function compileViewQuery(name: string, sql: string, query: SemanticQuery, options?: CompileOptions): Promise<Outcome<Compiled>>;
/** `null` result for visuals without data (text). */
export function visualQuery(visual: Record<string, unknown>, extraFilters?: Filter[], model?: OssieModel): Promise<Outcome<VisualQuery | null>>;
export function expandView(sql: string, context: ViewContext): Promise<Outcome<Expanded>>;
