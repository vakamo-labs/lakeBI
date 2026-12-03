// Contracts between the viewer and its host (the Lakekeeper console or the dev harness).
import type { Compiled, CompileError, Filter, OssieModel, OutColumn, ViewContext } from '@lakebi/core';

/** Query result in row-major form; column names match the compiled SQL (d0…, m0…). */
export interface QueryResult {
  columns: string[];
  rows: unknown[][];
}

/** What a query is for. Hosts may record it (the console keeps it in LoQE's history). */
export interface QueryMeta {
  /** The visual, measure, preview… that ran it. */
  label?: string;
  /** Plumbing (schema lookups) a host should not record. */
  internal?: boolean;
}

/** Runs SQL. MVP implementation: LoQE (DuckDB-WASM) in the console. */
export interface ExecutionBackend {
  run(sql: string, signal?: AbortSignal, meta?: QueryMeta): Promise<QueryResult>;
}

/** A model source as the host loaded it. */
export interface LoadedModel {
  model: OssieModel;
  /** Ossie `source` → SQL relation under LoQE's catalog alias. */
  relations?: Record<string, string>;
  name?: string;
}

/** An Iceberg view source: its `duckdb` SQL plus what expansion needs. */
export interface LoadedView {
  name: string;
  sql: string;
  context: ViewContext;
}

/** Loads report sources by generic-table / view UUID. Throw `AccessDenied` when the user lacks read. */
export interface SourceResolver {
  loadModel(uuid: string): Promise<LoadedModel>;
  loadView(uuid: string): Promise<LoadedView>;
  /** Fully qualified tables (namespace…, table) that are views, for the nested-view refusal. */
  isView?(path: string[]): Promise<boolean>;
}

/** True for `AccessDenied` from any copy of this package or a host (matched by name). */
export function isAccessDenied(e: unknown): boolean {
  return e instanceof AccessDenied || (e as Error | null)?.name === 'AccessDenied';
}

export class AccessDenied extends Error {
  constructor(message = 'You do not have access to this source') {
    super(message);
    this.name = 'AccessDenied';
  }
}

export type SourceState =
  | { id: string; kind: 'model'; status: 'ready'; model: OssieModel; relations: Record<string, string>; name?: string }
  | { id: string; kind: 'view'; status: 'ready'; viewName: string; sql: string }
  | { id: string; kind: 'model' | 'view'; status: 'denied' | 'error'; message: string };

export type VisualState =
  | { status: 'idle' | 'loading' }
  | { status: 'ready'; columns: OutColumn[]; rows: unknown[][]; wells: Array<{ well: string; column: string }>; compiled: Compiled }
  | { status: 'denied'; message: string }
  | { status: 'error'; message: string; code?: string };

export type { Compiled, CompileError, Filter, OutColumn };
