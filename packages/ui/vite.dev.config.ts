// Dev harness: the viewer on DuckDB-WASM with the golden shop data, no Lakekeeper needed.
import { defineConfig } from 'vite';
import vue from '@vitejs/plugin-vue';
import vuetify from 'vite-plugin-vuetify';

export default defineConfig({
  root: 'dev',
  plugins: [vue(), vuetify({ autoImport: true })],
  server: { port: 5199, fs: { allow: ['../../..'] } },
  optimizeDeps: { exclude: ['@lakebi/core', '@duckdb/duckdb-wasm'] },
});
