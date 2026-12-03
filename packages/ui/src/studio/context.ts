// Shared state of the model studio, provided to its panes.
import { inject, type ComputedRef, type InjectionKey, type Ref } from 'vue';
import type { Diagnostic, OssieModel } from '@lakebi/core';
import type { ExecutionBackend } from '../engine/types';
import type { CatalogBrowser } from '../builder/host';
import type { ModelDoc, ModelJs, RelationshipSpec } from '../builder/modelDoc';
import type { EditorCompletion } from './CodeEditor.vue';

export type Sel =
  | { kind: 'model' }
  | { kind: 'dataset'; ds: string }
  | { kind: 'field'; ds: string; name: string }
  | { kind: 'metric'; ds: string | null; name: string }
  | { kind: 'relationship'; name: string };

export interface Studio {
  js: ComputedRef<ModelJs>;
  validModel: Ref<OssieModel | null>;
  diagnostics: Ref<Diagnostic[]>;
  selection: Ref<Sel>;
  select(s: Sel): void;
  /** Apply an edit; returns an error message or null. */
  edit(fn: (d: ModelDoc) => void, opts?: { quiet?: boolean }): string | null;
  catalog: CatalogBrowser;
  backend?: ExecutionBackend;
  today?: string;
  relationOf(ds: string): string;
  completionsFor(ds: string | null): EditorCompletion[];
  // actions
  addTables(): void;
  newMeasure(ds: string | null): void;
  newColumn(ds: string): void;
  editRelationship(name: string | null, prefill?: Partial<RelationshipSpec>): void;
  removeDataset(ds: string): void;
  syncTables(ds?: string): Promise<void>;
  showData(ds: string, field?: string): void;
  notify(type: 'success' | 'info' | 'warning' | 'error', text: string): void;
  /** Datasets whose source table is missing or not visible, and why. */
  missingSources: Ref<Record<string, string>>;
  /** Repoint a dataset at another table. */
  pickSource(ds: string): void;
}

export const STUDIO: InjectionKey<Studio> = Symbol('lakebi-studio');
export function useStudio(): Studio {
  const s = inject(STUDIO);
  if (!s) throw new Error('useStudio outside the model studio');
  return s;
}

export const sameSel = (a: Sel | null, b: Sel | null) => JSON.stringify(a) === JSON.stringify(b);
