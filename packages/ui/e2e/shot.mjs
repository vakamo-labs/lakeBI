// Ad-hoc screenshot helper: node e2e/shot.mjs <url> <out.png> [click-text]
import { chromium } from '@playwright/test';
const [url, out, click] = process.argv.slice(2);
const b = await chromium.launch();
const p = await b.newPage({ viewport: { width: 1440, height: 900 } });
const logs = [];
p.on('console', (m) => (m.type() === 'error' || m.type() === 'warning') && logs.push(`${m.type()}: ${m.text().slice(0, 300)}`));
p.on('pageerror', (e) => logs.push(`pageerror: ${e.message}`));
await p.goto(url);
await p.waitForTimeout(5000);
if (click) { await p.getByText(click, { exact: true }).first().click(); await p.waitForTimeout(3000); }
await p.screenshot({ path: out });
const errs = await p.locator('[data-test=visual-error]').allInnerTexts();
console.log(JSON.stringify({ errs, logs: logs.slice(0, 15) }, null, 1));
await b.close();
