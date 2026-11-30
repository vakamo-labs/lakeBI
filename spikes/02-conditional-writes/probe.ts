// Runs in the browser (cross-origin to the store), exactly as LakeBI would with vended creds.
import { AwsClient } from 'aws4fetch';

export interface Cfg { endpoint: string; bucket: string; accessKeyId: string; secretAccessKey: string; region?: string }

async function probe(cfg: Cfg) {
  const aws = new AwsClient({ accessKeyId: cfg.accessKeyId, secretAccessKey: cfg.secretAccessKey, service: 's3', region: cfg.region ?? 'us-east-1' });
  const base = `${cfg.endpoint}/${cfg.bucket}/spike-${Date.now()}`;
  const r: Record<string, unknown> = {};
  const req = async (name: string, url: string, init: RequestInit) => {
    try {
      const res = await aws.fetch(url, { cache: 'no-store', ...init });
      const out = { status: res.status, etag: res.headers.get('etag') };
      r[name] = out; return out;
    } catch (e) { r[name] = { error: String(e) }; return { status: 0, etag: null }; }
  };
  const json = (o: unknown) => ({ body: JSON.stringify(o), headers: { 'content-type': 'application/json' } });

  // versioned file: create-only
  await req('v1_create', `${base}/v1.json`, { method: 'PUT', ...json({ v: 1 }), headers: { 'content-type': 'application/json', 'if-none-match': '*' } });
  await req('v1_create_again', `${base}/v1.json`, { method: 'PUT', ...json({ v: 1 }), headers: { 'content-type': 'application/json', 'if-none-match': '*' } });
  // pointer: create, read etag, compare-and-swap
  const c = await req('ptr_create', `${base}/current.json`, { method: 'PUT', body: '{"v":1}', headers: { 'if-none-match': '*' } });
  const g = await req('ptr_get', `${base}/current.json`, { method: 'GET' });
  const etag = g.etag ?? c.etag;
  r.etag_readable = !!g.etag;
  const u = await req('ptr_cas_ok', `${base}/current.json`, { method: 'PUT', body: '{"v":2}', headers: { 'if-match': etag ?? '"none"' } });
  await req('ptr_cas_stale', `${base}/current.json`, { method: 'PUT', body: '{"v":3}', headers: { 'if-match': etag ?? '"none"' } });
  // race: two writers with the same etag
  const e2 = u.etag ?? (await req('ptr_get2', `${base}/current.json`, { method: 'GET' })).etag;
  const [a, b] = await Promise.all([
    aws.fetch(`${base}/current.json`, { method: 'PUT', body: '{"v":"a"}', headers: { 'if-match': e2 ?? '' }, cache: 'no-store' }).then((x) => x.status).catch(() => 0),
    aws.fetch(`${base}/current.json`, { method: 'PUT', body: '{"v":"b"}', headers: { 'if-match': e2 ?? '' }, cache: 'no-store' }).then((x) => x.status).catch(() => 0),
  ]);
  r.race = [a, b].sort();
  // fresh read (no-store) returns the winner
  const final = await aws.fetch(`${base}/current.json`, { cache: 'no-store' }).then((x) => x.json()).catch((e) => String(e));
  r.final = final;
  return r;
}
(window as any).probe = probe;

/** Azure Blob with a container SAS URL (Lakekeeper vends SAS for ADLS). */
async function probeAzure(sasUrl: string) {
  const u = new URL(sasUrl);
  const at = (name: string) => `${u.origin}${u.pathname}/spike-${stamp}/${name}${u.search}`;
  const stamp = Date.now();
  const r: Record<string, unknown> = {};
  const put = async (name: string, file: string, body: string, cond: Record<string, string>) => {
    try {
      const res = await fetch(at(file), { method: 'PUT', body, cache: 'no-store', headers: { 'x-ms-blob-type': 'BlockBlob', 'content-type': 'application/json', ...cond } });
      return (r[name] = { status: res.status, etag: res.headers.get('etag') });
    } catch (e) { return (r[name] = { status: 0, etag: null, error: String(e) }); }
  };
  await put('v1_create', 'v1.json', '{"v":1}', { 'if-none-match': '*' });
  await put('v1_create_again', 'v1.json', '{"v":1}', { 'if-none-match': '*' });
  const c = await put('ptr_create', 'current.json', '{"v":1}', { 'if-none-match': '*' });
  const g = await fetch(at('current.json'), { cache: 'no-store' });
  r.etag_readable = !!g.headers.get('etag');
  const etag = g.headers.get('etag') ?? c.etag ?? '';
  const ok = await put('ptr_cas_ok', 'current.json', '{"v":2}', { 'if-match': etag });
  await put('ptr_cas_stale', 'current.json', '{"v":3}', { 'if-match': etag });
  const st = (b: string) => fetch(at('current.json'), { method: 'PUT', body: b, cache: 'no-store',
    headers: { 'x-ms-blob-type': 'BlockBlob', 'if-match': ok.etag ?? '' } }).then((x) => x.status).catch(() => 0);
  r.race = (await Promise.all([st('{"v":"a"}'), st('{"v":"b"}')])).sort();
  r.final = await fetch(at('current.json'), { cache: 'no-store' }).then((x) => x.json()).catch((e) => String(e));
  return r;
}
(window as any).probeAzure = probeAzure;
