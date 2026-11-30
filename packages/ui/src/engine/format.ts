// Locale formatting via Intl (ADR-0027). Report `locale` overrides the browser.
import type { NumberFormat } from './report';

const cache = new Map<string, Intl.NumberFormat>();

function nf(locale: string | undefined, f: NumberFormat | undefined, calcPercent: boolean): Intl.NumberFormat {
  const key = `${locale}|${JSON.stringify(f)}|${calcPercent}`;
  let fmt = cache.get(key);
  if (fmt) return fmt;
  const type = calcPercent ? 'percent' : (f?.type ?? 'number');
  const d = f?.decimals;
  const o: Intl.NumberFormatOptions = {};
  if (type === 'currency') Object.assign(o, { style: 'currency', currency: f?.currency ?? 'EUR' });
  if (type === 'percent') Object.assign(o, { style: 'percent' });
  if (type === 'compact') Object.assign(o, { notation: 'compact' });
  if (d !== undefined) Object.assign(o, { minimumFractionDigits: d, maximumFractionDigits: d });
  else if (type === 'percent') Object.assign(o, { maximumFractionDigits: 1 });
  else if (type === 'number') Object.assign(o, { maximumFractionDigits: 2 });
  fmt = new Intl.NumberFormat(locale, o);
  cache.set(key, fmt);
  return fmt;
}

export function toNumber(v: unknown): number | null {
  if (v === null || v === undefined || v === '') return null;
  if (typeof v === 'number') return v;
  if (typeof v === 'bigint') return Number(v);
  const n = Number(v);
  return Number.isFinite(n) ? n : null;
}

/** Format a measure value. `calc` = percent_of_total formats as a percentage. */
export function formatNumber(v: unknown, f?: NumberFormat, locale?: string, calc?: string): string {
  const n = toNumber(v);
  if (n === null) return '–';
  if (calc === 'rank') return String(n);
  return nf(locale, f, calc === 'percent_of_total').format(n);
}

const dateFmt = new Map<string, Intl.DateTimeFormat>();

/** Format a dimension value; dates follow the grain in the field ref (`x@month`). */
export function formatDimension(v: unknown, ref: string, locale?: string): string {
  if (v === null || v === undefined) return '(blank)';
  const grain = ref.split('@')[1];
  if (grain && typeof v === 'string' && /^\d{4}-\d{2}-\d{2}/.test(v)) {
    const d = new Date(`${v.slice(0, 10)}T00:00:00Z`);
    if (grain === 'year') return String(d.getUTCFullYear());
    if (grain === 'quarter') return `Q${Math.floor(d.getUTCMonth() / 3) + 1} ${d.getUTCFullYear()}`;
    const opts: Intl.DateTimeFormatOptions =
      grain === 'month' ? { year: 'numeric', month: 'short', timeZone: 'UTC' } : { dateStyle: 'medium', timeZone: 'UTC' };
    const key = `${locale}|${grain}`;
    let f = dateFmt.get(key);
    if (!f) dateFmt.set(key, (f = new Intl.DateTimeFormat(locale, opts)));
    return f.format(d);
  }
  return String(v);
}
