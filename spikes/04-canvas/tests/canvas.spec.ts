import { test, expect, type Page } from '@playwright/test';

const cases = [
  { mode: 'transform', z: 0.5 }, { mode: 'transform', z: 0.75 }, { mode: 'transform', z: 1.25 },
  { mode: 'zoom', z: 0.75 }, { mode: 'zoom', z: 1.25 },
  { mode: 'fit', vw: 1440, vh: 900 }, { mode: 'fit', vw: 1280, vh: 800 },
];
const model = (p: Page, id: string) => p.evaluate((i) => ({ ...(window as any).__canvas.visuals.find((v: any) => v.id === i) }), id);

async function setup(p: Page, c: any) {
  if (c.vw) await p.setViewportSize({ width: c.vw, height: c.vh });
  await p.goto(`/?mode=${c.mode}&z=${c.z ?? 1}`);
  const pb = (await p.locator('.page').boundingBox())!;
  return 1280 / pb.width; // page units per screen px
}
/** Drag from the centre of `sel` by (dx,dy) page units. */
async function drag(p: Page, sel: string, dx: number, dy: number, k: number, opts: { alt?: boolean } = {}) {
  const b = (await p.locator(sel).first().boundingBox())!;
  const x = b.x + b.width / 2, y = b.y + b.height / 2;
  if (opts.alt) await p.keyboard.down('Alt');
  await p.mouse.move(x, y); await p.mouse.down();
  for (let i = 1; i <= 5; i++) await p.mouse.move(x + (dx / k) * i / 5, y + (dy / k) * i / 5);
  await p.mouse.up();
  if (opts.alt) await p.keyboard.up('Alt');
}

for (const c of cases) {
  const name = `${c.mode} ${c.z ?? `${c.vw}x${c.vh}`}`;
  test.describe(name, () => {
    test('move maps screen px to page units (no snap)', async ({ page }) => {
      const k = await setup(page, c);
      await drag(page, '[data-id=kpi]', 100, 50, k, { alt: true });
      const m = await model(page, 'kpi');
      expect(Math.abs(m.x - 140)).toBeLessThanOrEqual(k + 0.5);
      expect(Math.abs(m.y - 90)).toBeLessThanOrEqual(k + 0.5);
    });
    test('snaps to another visual edge within 6 screen px', async ({ page }) => {
      const k = await setup(page, c);
      await drag(page, '[data-id=kpi]', 0, 360 - 3 * k, k); // lands 3 screen px above table top (400)
      expect((await model(page, 'kpi')).y).toBe(400);
    });
    test('resize se handle', async ({ page }) => {
      const k = await setup(page, c);
      await page.locator('[data-id=kpi]').click();
      await drag(page, '[data-id=kpi] [data-handle=se]', 50, 30, k, { alt: true });
      const m = await model(page, 'kpi');
      expect(Math.abs(m.w - 290)).toBeLessThanOrEqual(k + 0.5);
      expect(Math.abs(m.h - 150)).toBeLessThanOrEqual(k + 0.5);
    });
    test('resize keeps minimum size', async ({ page }) => {
      const k = await setup(page, c);
      await page.locator('[data-id=kpi]').click();
      await drag(page, '[data-id=kpi] [data-handle=se]', -200, -110, k, { alt: true });
      const m = await model(page, 'kpi');
      expect([m.w, m.h]).toEqual([40, 24]);
    });
    test('move is clamped to the page', async ({ page }) => {
      const k = await setup(page, c);
      await drag(page, '[data-id=kpi]', -100, -100, k, { alt: true });
      const m = await model(page, 'kpi');
      expect([m.x, m.y]).toEqual([0, 0]);
    });
    test('group move with shift-select', async ({ page }) => {
      const k = await setup(page, c);
      await page.locator('[data-id=kpi]').click();
      await page.locator('[data-id=bar]').click({ modifiers: ['Shift'] });
      await drag(page, '[data-id=kpi]', 0, 16, k, { alt: true });
      const [a, b] = [await model(page, 'kpi'), await model(page, 'bar')];
      expect(Math.abs(a.y - 56)).toBeLessThanOrEqual(k + 0.5);
      expect(a.y).toBeCloseTo(b.y, 5);
    });
    test('arrow keys nudge in page units', async ({ page }) => {
      await setup(page, c);
      await page.locator('[data-id=kpi]').click();
      await page.keyboard.press('ArrowRight'); await page.keyboard.press('Shift+ArrowDown');
      const m = await model(page, 'kpi');
      expect([m.x, m.y]).toEqual([41, 48]);
    });
  });
}
