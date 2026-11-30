// Library build: @lakebi/ui for the Lakekeeper consoles.
import { defineConfig } from 'vite';
import vue from '@vitejs/plugin-vue';

export default defineConfig({
  plugins: [vue()],
  build: {
    lib: { entry: 'src/index.ts', formats: ['es'], fileName: () => 'lakebi-ui.js', cssFileName: 'lakebi-ui' },
    rollupOptions: { external: [/^vue($|\/)/, /^vuetify($|\/)/, /^echarts($|\/)/, 'vue-echarts', 'marked', 'dompurify', '@lakebi/core'] },
    sourcemap: true,
  },
  test: { environment: 'node', include: ['test/**/*.test.ts'] },
});
