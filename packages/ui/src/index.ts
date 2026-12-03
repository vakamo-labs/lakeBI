// @lakebi/ui — mounted by the Lakekeeper consoles under /reports (ADR-0015).
export { default as ReportViewer } from './components/ReportViewer.vue';
export { default as VisualFrame } from './components/VisualFrame.vue';
export { ReportSession, pointFilters, addGrain, type CrossFilter, type SessionOptions } from './engine/session';
export { formatNumber, formatDimension, toNumber } from './engine/format';
export { chartSpec, type ChartData, type ChartSpec } from './charts/options';
export * from './engine/types';
export type * from './engine/report';
// Builder: Ossie model editor and SQL view editor.
export { default as ModelEditor, default as ModelStudio } from './studio/ModelStudio.vue';
export { default as CodeEditor } from './studio/CodeEditor.vue';
export { default as SqlViewEditor } from './builder/SqlViewEditor.vue';
export { default as ReportBuilder } from './builder/ReportBuilder.vue';
export { WELLS, VISUAL_TYPES, changeType } from './builder/wells';
export { ModelDoc, ModelEditError, OSSIE_VERSION } from './builder/modelDoc';
export type { DatasetSpec, FieldSpec, MetricSpec, RelationshipSpec, ModelJs } from './builder/modelDoc';
export { ossieType, icebergType, datasetFromTable, suggestRelationships } from './builder/catalog';
export * from './builder/host';
