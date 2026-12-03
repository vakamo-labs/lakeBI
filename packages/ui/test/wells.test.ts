import { describe, expect, it } from 'vitest';
import { changeType, missingWells, placeNew, setWell, wellFor, wellItems, itemLabel } from '../src/builder/wells';
import type { Visual } from '../src/engine/report';

const isField = (i: unknown) => typeof i === 'string' && i.includes('.') && !i.startsWith('orders.order_count');
const bar = (): Visual => ({
  id: 'b',
  type: 'bar',
  source: 's',
  position: { x: 0, y: 0, w: 400, h: 260 },
  encoding: { category: 'customers.country', value: ['revenue', 'orders.order_count'], series: 'products.category' },
  sort: { by: 'revenue', dir: 'desc' },
});

describe('wells', () => {
  it('carries fields and measures across types', () => {
    const t = changeType(bar(), 'table', isField);
    expect(t.encoding).toEqual({ columns: ['customers.country', 'products.category', 'revenue', 'orders.order_count'] });
    const m = changeType(bar(), 'matrix', isField);
    expect(m.encoding).toEqual({ rows: ['customers.country', 'products.category'], values: ['revenue', 'orders.order_count'] });
    const p = changeType(bar(), 'pie', isField);
    expect(p.encoding).toEqual({ category: 'customers.country', value: 'revenue' });
    expect(p.sort).toEqual({ by: 'revenue', dir: 'desc' });
    const k = changeType(bar(), 'kpi', isField);
    expect(k.encoding).toEqual({ value: 'revenue' });
    expect(k.sort).toBeUndefined();
    const back = changeType(changeType(bar(), 'table', isField), 'bar', isField);
    expect(back.encoding).toEqual(bar().encoding);
    const txt = changeType(bar(), 'text', isField);
    expect(txt.source).toBeUndefined();
    expect(txt.text).toBeTruthy();
  });

  it('knows what is missing and where an item goes', () => {
    const v: Visual = { id: 'x', type: 'line', source: 's', position: { x: 0, y: 0, w: 1, h: 1 }, encoding: {} };
    expect(missingWells(v).map((w) => w.key)).toEqual(['x', 'value']);
    expect(wellFor(v, 'orders.order_date@month', true)?.key).toBe('x');
    setWell(v, 'x', ['orders.order_date@month']);
    expect(wellFor(v, 'customers.country', true)?.key).toBe('series');
    expect(wellFor(v, 'revenue', false)?.key).toBe('value');
    setWell(v, 'value', ['revenue']);
    setWell(v, 'value', [...wellItems(v, 'value'), { of: 'revenue', calc: 'previous_year' }]);
    expect(v.encoding!.value).toEqual(['revenue', { of: 'revenue', calc: 'previous_year' }]);
    expect(missingWells(v)).toEqual([]);
    expect(itemLabel('orders.order_date@month')).toBe('orders.order_date (month)');
    expect(itemLabel({ of: 'revenue', calc: 'percent_of_total' })).toBe('revenue · % of total');
    expect(itemLabel({ agg: 'sum', column: 'amount' })).toBe('Sum of amount');
  });

  it('places new visuals below the others, inside the page', () => {
    expect(placeNew([bar()], { w: 300, h: 100 }, { w: 1280, h: 720 })).toEqual({ x: 16, y: 276, w: 300, h: 100 });
    expect(placeNew([{ ...bar(), position: { x: 0, y: 650, w: 10, h: 60 } }], { w: 300, h: 100 }, { w: 1280, h: 720 }).y).toBe(620);
  });
});
