// SQL the model studio runs for data preview, column profiles and relationship checks.
// Relations come from the host (quoted); expressions are the model's own field SQL.

export const previewSql = (relation: string, limit = 100) => `SELECT * FROM ${relation} LIMIT ${limit}`;

export const profileSql = (relation: string, expr: string) =>
  `SELECT COUNT(*) AS n, COUNT(DISTINCT ${expr}) AS d, COUNT(*) FILTER (WHERE (${expr}) IS NULL) AS nulls, MIN(${expr})::VARCHAR AS lo, MAX(${expr})::VARCHAR AS hi FROM ${relation}`;

export const topValuesSql = (relation: string, expr: string, limit = 12) =>
  `SELECT (${expr})::VARCHAR AS v, COUNT(*) AS c FROM ${relation} GROUP BY 1 ORDER BY 2 DESC, 1 LIMIT ${limit}`;

const tuple = (exprs: string[]) => (exprs.length === 1 ? exprs[0] : `(${exprs.join(', ')})`);

/** Rows, distinct key values and rows with a NULL key part. */
export const keyStatsSql = (relation: string, exprs: string[]) =>
  `SELECT COUNT(*) AS n, COUNT(DISTINCT ${tuple(exprs)}) AS d, COUNT(*) FILTER (WHERE ${exprs.map((e) => `(${e}) IS NULL`).join(' OR ')}) AS nulls FROM ${relation}`;

/** Keys on the many side with no match on the one side. */
export const orphanSql = (fromRel: string, fromExprs: string[], toRel: string, toExprs: string[]) => {
  const ka = fromExprs.map((e, i) => `${e} AS k${i}`).join(', ');
  const kb = toExprs.map((e, i) => `${e} AS k${i}`).join(', ');
  const on = fromExprs.map((_, i) => `b.k${i} = a.k${i}`).join(' AND ');
  const notNull = fromExprs.map((_, i) => `a.k${i} IS NOT NULL`).join(' AND ');
  return `WITH a AS (SELECT ${ka} FROM ${fromRel}), b AS (SELECT DISTINCT ${kb} FROM ${toRel}) SELECT COUNT(*) AS orphans, COUNT(DISTINCT ${fromExprs.length === 1 ? 'a.k0' : `(${fromExprs.map((_, i) => `a.k${i}`).join(', ')})`}) AS orphan_keys FROM a WHERE ${notNull} AND NOT EXISTS (SELECT 1 FROM b WHERE ${on})`;
};

export interface KeyStats {
  n: number;
  d: number;
  nulls: number;
}
export type Cardinality = 'many-to-one' | 'one-to-one' | 'one-to-many' | 'many-to-many';

/** Cardinality from each side's key uniqueness (NULL keys do not count against uniqueness). */
export function cardinality(from: KeyStats, to: KeyStats): Cardinality {
  const uniq = (s: KeyStats) => s.d >= s.n - s.nulls;
  const a = uniq(from);
  const b = uniq(to);
  if (a && b) return 'one-to-one';
  if (b) return 'many-to-one';
  if (a) return 'one-to-many';
  return 'many-to-many';
}

export const CARDINALITY_LABEL: Record<Cardinality, string> = {
  'many-to-one': 'Many to one (*:1)',
  'one-to-one': 'One to one (1:1)',
  'one-to-many': 'One to many (1:*)',
  'many-to-many': 'Many to many (*:*)',
};

export const num = (v: unknown) => (typeof v === 'bigint' ? Number(v) : Number(v ?? 0));
