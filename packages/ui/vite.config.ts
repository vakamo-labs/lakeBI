// Library build: @lakebi/ui for the Lakekeeper consoles.
import { defineConfig, type Plugin } from 'vite';
import vue from '@vitejs/plugin-vue';

/**
 * Ship the CSS inside the JS. Vue's scoped styles only match the build that
 * produced them; as a separate file a host can load a stale stylesheet next to
 * new components (dev servers, caches, half-done upgrades) and the UI falls
 * apart. Injected from the module, the two cannot drift. `style.css` is still
 * emitted for hosts that import it; the rules are the same.
 */
function injectCss(): Plugin {
  return {
    name: 'lakebi-inject-css',
    apply: 'build',
    enforce: 'post',
    generateBundle(_opts, bundle) {
      const css = Object.values(bundle)
        .filter((f) => f.type === 'asset' && f.fileName.endsWith('.css'))
        .map((f) => (f.type === 'asset' ? String(f.source) : ''))
        .join('\n');
      if (!css) return;
      for (const f of Object.values(bundle)) {
        if (f.type !== 'chunk' || !f.isEntry) continue;
        f.code += `\n;(() => { if (typeof document === 'undefined') return; const id = 'lakebi-ui-css'; let s = document.getElementById(id); if (!s) { s = document.createElement('style'); s.id = id; document.head.appendChild(s); } s.textContent = ${JSON.stringify(css)}; })();\n`;
      }
    },
  };
}

export default defineConfig({
  plugins: [vue(), injectCss()],
  build: {
    lib: { entry: 'src/index.ts', formats: ['es'], fileName: () => 'lakebi-ui.js', cssFileName: 'lakebi-ui' },
    rollupOptions: { external: [/^vue($|\/)/, /^vuetify($|\/)/, /^echarts($|\/)/, 'vue-echarts', 'marked', 'dompurify', 'yaml', /^@xyflow\/vue($|\/)/, /^@codemirror\//, 'codemirror', /^@lezer\//, '@lakebi/core'] },
    sourcemap: true,
  },
  test: { environment: 'node', include: ['test/**/*.test.ts'] },
});
