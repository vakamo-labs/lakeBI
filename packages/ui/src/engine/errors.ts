// Error text from hosts reads "<explanation>\n\n<engine line>" (LoQE: "DuckDB reported:").
// Visuals show the headline; a cause several visuals share is shown once, as a banner.
import type { VisualState } from './types';

export interface SplitError {
  /** First sentence: fits a small visual. */
  headline: string;
  /** What the host explained (all of it). */
  explanation: string;
  /** What the engine itself said, if the host added it. */
  raw: string;
}

export function splitError(message: string): SplitError {
  const [explanation, ...rest] = message.split(/\n\n/);
  const raw = rest.join('\n\n').replace(/^[^\n]*reported:\n/i, '').trim();
  const m = /^(.+?[.!?])(\s|$)/s.exec(explanation.trim());
  const headline = (m ? m[1] : explanation).trim();
  return { headline: headline.length > 160 ? `${headline.slice(0, 157)}…` : headline, explanation: explanation.trim(), raw };
}

/** A failure most visuals share (e.g. storage blocked by CORS): shown once for the page. */
export function sharedError(states: VisualState[]): SplitError | null {
  const errors = states.filter((s): s is Extract<VisualState, { status: 'error' }> => s.status === 'error');
  if (errors.length < 2) return null;
  const by = new Map<string, { e: SplitError; n: number }>();
  for (const s of errors) {
    const e = splitError(s.message);
    const k = e.explanation;
    by.set(k, { e, n: (by.get(k)?.n ?? 0) + 1 });
  }
  const top = [...by.values()].sort((a, b) => b.n - a.n)[0];
  return top && top.n >= 2 ? top.e : null;
}
