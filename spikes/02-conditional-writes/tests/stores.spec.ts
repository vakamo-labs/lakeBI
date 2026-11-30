// Stores come from env STORES_JSON: [{name, endpoint, bucket, accessKeyId, secretAccessKey, region?}]
import { test, expect } from '@playwright/test';
import { writeFileSync, mkdirSync } from 'node:fs';
const stores = JSON.parse(process.env.STORES_JSON ?? '[]');
for (const s of stores) {
  test(`${s.name}: conditional writes from the browser`, async ({ page, browserName }) => {
    await page.goto('/');
    await page.waitForFunction(() => (window as any).probe);
    const r: any = s.azureSasUrl
      ? await page.evaluate((u) => (window as any).probeAzure(u), s.azureSasUrl)
      : await page.evaluate((cfg) => (window as any).probe(cfg), s);
    mkdirSync('results', { recursive: true });
    writeFileSync(`results/${s.name}-${browserName}.json`, JSON.stringify(r, null, 1));
    expect.soft(r.v1_create.status, 'create-only PUT').toBe(s.azureSasUrl ? 201 : 200);
    expect.soft([409, 412], 'second create-only PUT must fail (Azure: 409)').toContain(r.v1_create_again.status);
    expect.soft(r.etag_readable, 'ETag exposed via CORS').toBe(true);
    expect.soft(r.ptr_cas_ok.status, 'If-Match with current ETag').toBe(s.azureSasUrl ? 201 : 200);
    expect.soft(r.ptr_cas_stale.status, 'If-Match with stale ETag must fail').toBe(412);
    expect.soft(r.race, 'exactly one racing writer wins').toEqual(s.azureSasUrl ? [201, 412] : [200, 412]);
  });
}
