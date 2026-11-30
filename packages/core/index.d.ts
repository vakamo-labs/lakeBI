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
