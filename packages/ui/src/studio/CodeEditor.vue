<template>
  <div ref="host" class="lb-cm" :class="{ 'lb-cm--inline': inline, 'lb-cm--ro': readonly }" :data-test="dataTest" />
</template>

<script setup lang="ts">
// CodeMirror 6 for YAML, SQL and formula editing, themed from Vuetify's CSS variables
// so it follows light/dark and white-label themes.
import { onBeforeUnmount, onMounted, ref, watch } from 'vue';
import { EditorState, Compartment, type Extension } from '@codemirror/state';
import { EditorView, keymap, lineNumbers, highlightActiveLine, highlightActiveLineGutter, drawSelection, placeholder as cmPlaceholder } from '@codemirror/view';
import { defaultKeymap, history, historyKeymap, indentWithTab } from '@codemirror/commands';
import { bracketMatching, foldGutter, foldKeymap, indentOnInput, syntaxHighlighting, HighlightStyle } from '@codemirror/language';
import { autocompletion, closeBrackets, completionKeymap, type CompletionContext, type CompletionResult, type Completion } from '@codemirror/autocomplete';
import { linter, lintGutter, type Diagnostic as CmDiagnostic } from '@codemirror/lint';
import { highlightSelectionMatches, searchKeymap } from '@codemirror/search';
import { sql, StandardSQL } from '@codemirror/lang-sql';
import { yaml } from '@codemirror/lang-yaml';
import { tags as t } from '@lezer/highlight';

export interface EditorDiagnostic {
  line: number;
  col?: number;
  message: string;
  severity: 'error' | 'warning';
}
export interface EditorCompletion {
  label: string;
  type?: 'table' | 'column' | 'measure' | 'function' | 'keyword';
  detail?: string;
  info?: string;
  apply?: string;
}

const props = defineProps<{
  modelValue: string;
  language: 'yaml' | 'sql';
  readonly?: boolean;
  placeholder?: string;
  diagnostics?: EditorDiagnostic[];
  /** Words to complete; `prefixDot` items complete after `dataset.` */
  completions?: EditorCompletion[];
  /** One-line formula field (no gutters, grows with content). */
  inline?: boolean;
  /** Soft-wrap long lines. */
  wrap?: boolean;
  dataTest?: string;
}>();
const emit = defineEmits<{ 'update:modelValue': [v: string]; run: []; blur: [] }>();

const host = ref<HTMLElement>();
let view: EditorView | null = null;
const lint = new Compartment();
const complete = new Compartment();
const ro = new Compartment();
const wrapping = new Compartment();

const style = HighlightStyle.define([
  { tag: [t.keyword, t.operatorKeyword, t.modifier], color: 'var(--lb-cm-keyword)', fontWeight: '600' },
  { tag: [t.string, t.special(t.string)], color: 'var(--lb-cm-string)' },
  { tag: [t.number, t.bool, t.null], color: 'var(--lb-cm-number)' },
  { tag: [t.comment, t.lineComment, t.blockComment], color: 'var(--lb-cm-comment)', fontStyle: 'italic' },
  { tag: [t.propertyName, t.definition(t.propertyName)], color: 'var(--lb-cm-property)' },
  { tag: [t.function(t.variableName), t.standard(t.name)], color: 'var(--lb-cm-function)' },
  { tag: [t.typeName, t.className], color: 'var(--lb-cm-type)' },
  { tag: [t.punctuation, t.separator, t.bracket], color: 'var(--lb-cm-punct)' },
]);

const theme = EditorView.theme({
  '&': { height: '100%', fontSize: '13px', backgroundColor: 'transparent', color: 'rgb(var(--v-theme-on-surface))' },
  '.cm-scroller': { fontFamily: 'ui-monospace, SFMono-Regular, Menlo, Consolas, monospace', lineHeight: '1.6' },
  '.cm-content': { caretColor: 'rgb(var(--v-theme-primary))' },
  '.cm-gutters': { backgroundColor: 'rgba(var(--v-theme-on-surface), 0.03)', color: 'rgba(var(--v-theme-on-surface), 0.4)', border: 'none' },
  '.cm-activeLine': { backgroundColor: 'rgba(var(--v-theme-primary), 0.05)' },
  '.cm-activeLineGutter': { backgroundColor: 'rgba(var(--v-theme-primary), 0.08)', color: 'rgb(var(--v-theme-on-surface))' },
  '&.cm-focused .cm-selectionBackground, .cm-selectionBackground, ::selection': { backgroundColor: 'rgba(var(--v-theme-primary), 0.22) !important' },
  '.cm-tooltip': { backgroundColor: 'rgb(var(--v-theme-surface))', color: 'rgb(var(--v-theme-on-surface))', border: '1px solid rgba(var(--v-border-color), 0.2)', borderRadius: '6px', boxShadow: '0 4px 16px rgba(0,0,0,.18)' },
  '.cm-tooltip-autocomplete ul li[aria-selected]': { backgroundColor: 'rgba(var(--v-theme-primary), 0.16)', color: 'rgb(var(--v-theme-on-surface))' },
  '.cm-completionDetail': { opacity: 0.6, marginLeft: '8px', fontStyle: 'normal' },
  '.cm-foldPlaceholder': { backgroundColor: 'rgba(var(--v-theme-on-surface), 0.08)', border: 'none', color: 'inherit' },
  '.cm-placeholder': { color: 'rgba(var(--v-theme-on-surface), 0.4)' },
  '.cm-diagnostic-error': { borderLeftColor: 'rgb(var(--v-theme-error))' },
  '.cm-diagnostic-warning': { borderLeftColor: 'rgb(var(--v-theme-warning))' },
  '.cm-lintRange-error': { backgroundImage: 'none', textDecoration: 'underline wavy rgb(var(--v-theme-error))' },
});

function completionSource(ctx: CompletionContext): CompletionResult | null {
  const items = props.completions ?? [];
  if (!items.length) return null;
  const word = ctx.matchBefore(/[A-Za-z_][\w.]*/);
  if (!word && !ctx.explicit) return null;
  const from = word ? word.from : ctx.pos;
  const typed = word?.text ?? '';
  const dot = typed.lastIndexOf('.');
  const options: Completion[] = items
    .filter((i) => (dot >= 0 ? i.label.startsWith(typed.slice(0, dot + 1)) : true))
    .map((i) => ({ label: i.label, type: i.type === 'measure' ? 'variable' : i.type === 'column' ? 'property' : (i.type ?? 'text'), detail: i.detail, info: i.info, apply: i.apply, boost: i.type === 'measure' ? 2 : i.type === 'column' ? 1 : 0 }));
  return { from, options, validFor: /^[\w.]*$/ };
}

function lintSource() {
  return (v: EditorView): CmDiagnostic[] =>
    (props.diagnostics ?? [])
      .filter((d) => d.line >= 1 && d.line <= v.state.doc.lines)
      .map((d) => {
        const line = v.state.doc.line(d.line);
        const from = Math.min(line.to, line.from + Math.max(0, (d.col ?? 1) - 1));
        return { from, to: Math.max(from + 1, line.to), severity: d.severity, message: d.message };
      });
}

function extensions(): Extension[] {
  const base: Extension[] = [
    history(),
    drawSelection(),
    bracketMatching(),
    closeBrackets(),
    highlightSelectionMatches(),
    syntaxHighlighting(style),
    theme,
    props.language === 'yaml' ? yaml() : sql({ dialect: StandardSQL, upperCaseKeywords: true }),
    keymap.of([
      { key: 'Mod-Enter', run: () => (emit('run'), true) },
      indentWithTab,
      ...completionKeymap,
      ...searchKeymap,
      ...historyKeymap,
      ...foldKeymap,
      ...defaultKeymap,
    ]),
    complete.of(autocompletion({ override: [completionSource], activateOnTyping: true, icons: true })),
    lint.of(linter(lintSource(), { delay: 0 })),
    ro.of(EditorState.readOnly.of(!!props.readonly)),
    EditorView.updateListener.of((u) => {
      if (u.docChanged) emit('update:modelValue', u.state.doc.toString());
      if (u.focusChanged && !u.view.hasFocus) emit('blur');
    }),
  ];
  if (props.placeholder) base.push(cmPlaceholder(props.placeholder));
  base.push(wrapping.of(props.inline || props.wrap ? EditorView.lineWrapping : []));
  if (!props.inline) base.push(lineNumbers(), highlightActiveLine(), highlightActiveLineGutter(), foldGutter(), indentOnInput(), lintGutter());
  return base;
}

onMounted(() => {
  view = new EditorView({ parent: host.value!, state: EditorState.create({ doc: props.modelValue, extensions: extensions() }) });
});
onBeforeUnmount(() => view?.destroy());

watch(
  () => props.modelValue,
  (v) => {
    if (!view || v === view.state.doc.toString()) return;
    view.dispatch({ changes: { from: 0, to: view.state.doc.length, insert: v } });
  },
);
watch(
  () => props.diagnostics,
  () => view?.dispatch({ effects: lint.reconfigure(linter(lintSource(), { delay: 0 })) }),
  { deep: true },
);
watch(
  () => props.wrap,
  (w) => view?.dispatch({ effects: wrapping.reconfigure(props.inline || w ? EditorView.lineWrapping : []) }),
);
watch(
  () => props.readonly,
  (r) => view?.dispatch({ effects: ro.reconfigure(EditorState.readOnly.of(!!r)) }),
);

/** Put the caret on `line` and scroll it into the middle. */
function jump(line: number, col = 1) {
  if (!view) return;
  const l = view.state.doc.line(Math.min(Math.max(1, line), view.state.doc.lines));
  const pos = Math.min(l.to, l.from + col - 1);
  view.dispatch({ selection: { anchor: pos }, effects: EditorView.scrollIntoView(pos, { y: 'center' }) });
  view.focus();
}
function insert(text: string) {
  if (!view) return;
  const { from, to } = view.state.selection.main;
  view.dispatch({ changes: { from, to, insert: text }, selection: { anchor: from + text.length } });
  view.focus();
}
function insertAtCursor(text: string) {
  insert(text);
}
function focus() {
  view?.focus();
}
defineExpose({ jump, insert, insertAtCursor, focus });
</script>

<style>
:root,
.v-theme--light {
  --lb-cm-keyword: #8b3fd9;
  --lb-cm-string: #0a7f45;
  --lb-cm-number: #b35c00;
  --lb-cm-comment: #7a8290;
  --lb-cm-property: #1a5fb4;
  --lb-cm-function: #a3307a;
  --lb-cm-type: #0b7a8a;
  --lb-cm-punct: #6b7280;
}
.v-theme--dark {
  --lb-cm-keyword: #c792ea;
  --lb-cm-string: #9ccc65;
  --lb-cm-number: #f9a35a;
  --lb-cm-comment: #7d8799;
  --lb-cm-property: #82aaff;
  --lb-cm-function: #f07178;
  --lb-cm-type: #4dd0e1;
  --lb-cm-punct: #a0a8b8;
}
</style>
<style scoped>
.lb-cm {
  height: 100%;
  min-height: 0;
  overflow: hidden;
}
.lb-cm :deep(.cm-editor) {
  height: 100%;
}
.lb-cm :deep(.cm-editor.cm-focused) {
  outline: none;
}
.lb-cm--inline {
  height: auto;
  border: 1px solid rgba(var(--v-border-color), 0.25);
  border-radius: 6px;
  padding: 2px 4px;
  background: rgb(var(--v-theme-surface));
}
.lb-cm--inline:focus-within {
  border-color: rgb(var(--v-theme-primary));
  box-shadow: 0 0 0 1px rgb(var(--v-theme-primary));
}
.lb-cm--inline :deep(.cm-editor) {
  height: auto;
  max-height: 160px;
}
</style>
