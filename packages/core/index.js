// Typed, lazily-initialised wrapper around the wasm-bindgen output.
import init, * as raw from './dist/lakebi_core.js';

let ready = null;

/** Load the wasm once. Browsers fetch it next to this file; Node passes the bytes. */
export function initCore(input) {
  if (!ready) ready = init(input ? { module_or_path: input } : undefined).then(() => undefined);
  return ready;
}

export async function versions() { await initCore(); return raw.versions(); }
export async function validateOssie(src) { await initCore(); return raw.validateOssie(src); }
export async function validateReport(src) { await initCore(); return raw.validateReport(src); }
