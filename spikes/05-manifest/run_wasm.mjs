import { readFileSync, readdirSync } from 'node:fs';
const wasm = readFileSync('target/wasm32-unknown-unknown/release/manifest_spike.wasm');
const { instance } = await WebAssembly.instantiate(wasm, {});
const x = instance.exports;
const exp = JSON.parse(readFileSync('testdata/expected.json'));
const put = (bytes) => { const p = x.alloc(bytes.length); new Uint8Array(x.memory.buffer, p, bytes.length).set(bytes); return p; };
const ids = new Int32Array([2, 3]); const idsP = put(new Uint8Array(ids.buffer));
const manifests = readdirSync('testdata').filter((f) => f.endsWith('-m0.avro')).map((f) => readFileSync('testdata/' + f));
const t0 = performance.now(); const N = 1000;
for (let i = 0; i < N; i++) {
  x.reset();
  for (const m of manifests) { const p = put(m); if (x.scan(p, m.length, idsP, 2) !== 0) throw new Error('parse'); x.dealloc(p, m.length); }
}
const ms = (performance.now() - t0) / (N * manifests.length);
const [files, rows, bytes, sel] = new BigUint64Array(x.memory.buffer, x.result(), 4);
const ok = Number(files) === exp.files && Number(rows) === exp.rows && Number(bytes) === exp.bytes && Number(sel) === exp.column_bytes['2'] + exp.column_bytes['3'];
console.log(ok ? 'PASS' : 'FAIL', { files, rows, bytes, sel }, `${ms.toFixed(3)} ms/manifest`);
