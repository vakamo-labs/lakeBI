// Pure layout math for the free canvas (page units, not screen px).
export interface Rect { x: number; y: number; w: number; h: number }
export interface Guide { axis: 'x' | 'y'; pos: number }
export const MIN_W = 40, MIN_H = 24, GRID = 8;

type Edge = 'start' | 'mid' | 'end';
const edges = (s: number, len: number): Record<Edge, number> => ({ start: s, mid: s + len / 2, end: s + len });

function targets(others: Rect[], page: { w: number; h: number }, axis: 'x' | 'y') {
  const t = axis === 'x' ? [0, page.w / 2, page.w] : [0, page.h / 2, page.h];
  for (const o of others) {
    const e = axis === 'x' ? edges(o.x, o.w) : edges(o.y, o.h);
    t.push(e.start, e.mid, e.end);
  }
  return t;
}

/** Best snap offset for the given moving edge positions; guide wins over grid. */
function snapAxis(moving: number[], tgts: number[], threshold: number, grid: boolean) {
  let best: { d: number; pos: number } | null = null;
  for (const m of moving) for (const t of tgts) {
    const d = t - m;
    if (Math.abs(d) <= threshold && (!best || Math.abs(d) < Math.abs(best.d))) best = { d, pos: t };
  }
  if (best) return { d: best.d, guide: best.pos };
  if (grid) { const m = moving[0]; return { d: Math.round(m / GRID) * GRID - m, guide: null }; }
  return { d: 0, guide: null };
}

export const round = (r: Rect): Rect => ({ ...r, x: Math.round(r.x), y: Math.round(r.y), w: Math.round(r.w), h: Math.round(r.h) });

export function clamp(r: Rect, page: { w: number; h: number }): Rect {
  r = round(r);
  const w = Math.min(Math.max(r.w, MIN_W), page.w), h = Math.min(Math.max(r.h, MIN_H), page.h);
  return { x: Math.min(Math.max(r.x, 0), page.w - w), y: Math.min(Math.max(r.y, 0), page.h - h), w, h };
}

/** Move a group (its bounding box snaps), returns per-item rects + guides. */
export function move(start: Rect[], dx: number, dy: number, others: Rect[], page: { w: number; h: number },
  opt: { snap: boolean; threshold: number }) {
  const bb = bbox(start);
  let x = bb.x + dx, y = bb.y + dy;
  const guides: Guide[] = [];
  if (opt.snap) {
    const ex = edges(x, bb.w), ey = edges(y, bb.h);
    const sx = snapAxis([ex.start, ex.mid, ex.end], targets(others, page, 'x'), opt.threshold, true);
    const sy = snapAxis([ey.start, ey.mid, ey.end], targets(others, page, 'y'), opt.threshold, true);
    x += sx.d; y += sy.d;
    if (sx.guide !== null) guides.push({ axis: 'x', pos: sx.guide });
    if (sy.guide !== null) guides.push({ axis: 'y', pos: sy.guide });
  }
  const c = clamp({ x, y, w: bb.w, h: bb.h }, page);
  return { rects: start.map((r) => ({ ...r, x: r.x + c.x - bb.x, y: r.y + c.y - bb.y })), guides };
}

export type Handle = 'n' | 's' | 'e' | 'w' | 'ne' | 'nw' | 'se' | 'sw';
export function resize(r: Rect, h: Handle, dx: number, dy: number, others: Rect[], page: { w: number; h: number },
  opt: { snap: boolean; threshold: number }) {
  let { x, y, w, h: hh } = r;
  let left = x, right = x + w, top = y, bottom = y + hh;
  if (h.includes('w')) left += dx; if (h.includes('e')) right += dx;
  if (h.includes('n')) top += dy; if (h.includes('s')) bottom += dy;
  const guides: Guide[] = [];
  if (opt.snap) {
    const tx = targets(others, page, 'x'), ty = targets(others, page, 'y');
    if (h.includes('w') || h.includes('e')) {
      const s = snapAxis([h.includes('w') ? left : right], tx, opt.threshold, true);
      if (h.includes('w')) left += s.d; else right += s.d;
      if (s.guide !== null) guides.push({ axis: 'x', pos: s.guide });
    }
    if (h.includes('n') || h.includes('s')) {
      const s = snapAxis([h.includes('n') ? top : bottom], ty, opt.threshold, true);
      if (h.includes('n')) top += s.d; else bottom += s.d;
      if (s.guide !== null) guides.push({ axis: 'y', pos: s.guide });
    }
  }
  // enforce minimum size by pinning the opposite edge
  if (right - left < MIN_W) { if (h.includes('w')) left = right - MIN_W; else right = left + MIN_W; }
  if (bottom - top < MIN_H) { if (h.includes('n')) top = bottom - MIN_H; else bottom = top + MIN_H; }
  left = Math.max(0, left); top = Math.max(0, top);
  right = Math.min(page.w, right); bottom = Math.min(page.h, bottom);
  return { rect: round({ x: left, y: top, w: right - left, h: bottom - top }), guides };
}

export function bbox(rs: Rect[]): Rect {
  const x = Math.min(...rs.map((r) => r.x)), y = Math.min(...rs.map((r) => r.y));
  return { x, y, w: Math.max(...rs.map((r) => r.x + r.w)) - x, h: Math.max(...rs.map((r) => r.y + r.h)) - y };
}
