// Report JSON types (schema/report.schema.json, schemaVersion 1). Loose where the
// viewer only passes values through to @lakebi/core.
import type { Filter, Measure } from '@lakebi/core';

export interface Report {
  schemaVersion: 1;
  name: string;
  description?: string;
  locale?: string;
  sources: ReportSource[];
  links?: Array<{ a: string; b: string }>;
  filters?: Filter[];
  pages: Page[];
}

export interface ReportSource {
  id: string;
  model?: string;
  view?: string;
}

export interface Page {
  id: string;
  name: string;
  description?: string;
  size: { preset?: string; w: number; h: number };
  filters?: Filter[];
  visuals: Visual[];
}

export interface NumberFormat {
  type?: 'number' | 'currency' | 'percent' | 'compact';
  currency?: string;
  decimals?: number;
}

export interface VisualFormat {
  title?: string;
  subtitle?: string;
  showTitle?: boolean;
  legend?: boolean;
  dataLabels?: boolean;
  numberFormat?: NumberFormat;
}

export interface Visual {
  id: string;
  type: VisualType;
  source?: string;
  position: { x: number; y: number; w: number; h: number; z?: number };
  encoding?: Record<string, unknown>;
  filters?: Filter[];
  sort?: { by: string | Measure; dir?: 'asc' | 'desc' };
  limit?: number;
  format?: VisualFormat;
  interactions?: { crossFilter?: boolean; receiveFilters?: boolean; drillDown?: boolean };
  text?: string;
}

export type VisualType =
  | 'bar' | 'line' | 'area' | 'combo' | 'pie' | 'scatter' | 'kpi' | 'table'
  | 'matrix' | 'treemap' | 'heatmap' | 'map' | 'slicer' | 'text';
