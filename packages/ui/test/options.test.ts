import { describe, expect, it } from 'vitest';
import type { OutColumn } from '@lakebi/core';
import { chartSpec, type ChartData } from '../src/charts/options';
import { formatDimension, formatNumber } from '../src/engine/format';
import type { Visual } from '../src/engine/report';

const pos = { x: 0, y: 0, w: 10, h: 10 };
const dim = (name: string, ref: string): OutColumn => ({ name, role: 'dimension', ref });
const mea = (name: string, ref: OutColumn['ref'], calc?: OutColumn['calc']): OutColumn => ({ name, role: 'measure', ref, calc });

describe('category charts', () => {
  const data: ChartData = {
    columns: [dim('d0', 'customers.country'), dim('d1', 'products.category'), mea('m0', 'revenue')],
    rows: [['DE', 'A', 10], ['DE', 'B', 30], ['FR', 'A', 5]],
    wells: [{ well: 'category', column: 'd0' }, { well: 'series', column: 'd1' }, { well: 'value', column: 'm0' }],
  };

  it('pivots the series dimension into one series per value', () => {
    const v: Visual = { id: 'b', type: 'bar', source: 's', position: pos, encoding: { stack: 'stacked' } };
    const spec = chartSpec(v, data)!;
    const series = spec.option.series as Array<{ name: string; data: unknown[]; stack?: string }>;
    expect(series.map((s) => s.name)).toEqual(['A', 'B']);
    expect(series[1].data).toEqual([30, null]);
    expect(series[0].stack).toBe('total');
    expect(spec.pick({ dataIndex: 1 })).toEqual({ field: 'customers.country', value: 'FR' });
  });

  it('normalises 100% stacks per category', () => {
    const v: Visual = { id: 'b', type: 'bar', source: 's', position: pos, encoding: { stack: 'percent' } };
    const series = chartSpec(v, data)!.option.series as Array<{ data: number[] }>;
    expect(series[0].data[0]).toBeCloseTo(0.25);
    expect(series[1].data[0]).toBeCloseTo(0.75);
  });

  it('puts combo lines on a secondary axis', () => {
    const d: ChartData = {
      columns: [dim('d0', 'orders.order_date@month'), mea('m0', 'revenue'), mea('m1', { of: 'revenue', calc: 'running_total' }, 'running_total')],
      rows: [['2024-01-01', 1, 1], ['2024-02-01', 2, 3]],
      wells: [{ well: 'x', column: 'd0' }, { well: 'bars', column: 'm0' }, { well: 'lines', column: 'm1' }],
    };
    const v: Visual = { id: 'c', type: 'combo', source: 's', position: pos, encoding: { secondaryAxis: true } };
    const o = chartSpec(v, d, 'en-US')!.option;
    const series = o.series as Array<{ type: string; yAxisIndex?: number; name: string }>;
    expect(series.map((s) => [s.type, s.yAxisIndex])).toEqual([['bar', undefined], ['line', 1]]);
    expect(series[1].name).toBe('revenue (running total)');
    expect((o.xAxis as { data: string[] }).data).toEqual(['Jan 2024', 'Feb 2024']);
  });
});

describe('formatting', () => {
  it('formats measures and percent-of-total calcs', () => {
    expect(formatNumber(1375, { type: 'currency', currency: 'EUR', decimals: 0 }, 'en-US')).toBe('€1,375');
    expect(formatNumber(0.389, undefined, 'en-US', 'percent_of_total')).toBe('38.9%');
    expect(formatNumber(null)).toBe('–');
  });
  it('formats time grains', () => {
    expect(formatDimension('2024-04-01', 'o.d@quarter')).toBe('Q2 2024');
    expect(formatDimension('2024-04-01', 'o.d@year')).toBe('2024');
    expect(formatDimension(null, 'c.country')).toBe('(blank)');
  });
});
